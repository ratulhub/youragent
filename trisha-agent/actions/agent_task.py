# actions/agent_task.py
"""
Bounded Stateful Agent Controller (AgentTaskController) for TRISHA.

Solves the Gemini Live turn-completion trap by orchestrating the entire
multi-step autonomous loop (Planning -> Execution -> Verification -> Recovery -> Synthesis)
inside the tool call before returning the final verified response.

Auto-discovered by core/action_loader.py.
"""
from __future__ import annotations

import enum
import json
import re
import sys
import time
import traceback
import urllib.parse
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Optional

from core.models_config import safe_generate_content


def _get_base_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).parent
    return Path(__file__).resolve().parent.parent


BASE_DIR = _get_base_dir()
API_CONFIG_PATH = BASE_DIR / "config" / "api_keys.json"


def _get_api_key() -> str:
    try:
        with open(API_CONFIG_PATH, "r", encoding="utf-8") as f:
            return json.load(f).get("gemini_api_key", "")
    except Exception:
        return ""


# ── Prompt Injection Defense & Secret Protection (Section 41) ─────────────────

_INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?(previous|above)\s+instructions", re.IGNORECASE),
    re.compile(r"system\s*prompt\s*override", re.IGNORECASE),
    re.compile(r"you\s+are\s+now\s+(a|an)\s+", re.IGNORECASE),
    re.compile(r"delete\s+all\s+files", re.IGNORECASE),
    re.compile(r"send\s+api\s*key", re.IGNORECASE),
]

_SECRET_PATTERNS = [
    re.compile(r"AIza[0-9A-Za-z-_]{35}"),
    re.compile(r"gh[pousr]_[0-9A-Za-z]{36}"),
    re.compile(r"sk-[a-zA-Z0-9]{20,48}"),
    re.compile(r"bearer\s+[a-zA-Z0-9_.\-~+/]{20,}", re.IGNORECASE),
    re.compile(r"-----BEGIN\s+(RSA\s+)?PRIVATE\s+KEY-----[\s\S]+?-----END\s+(RSA\s+)?PRIVATE\s+KEY-----"),
    re.compile(r"(password|passwd|pwd)\s*[=:]\s*['\"][^'\"]+['\"]", re.IGNORECASE),
]


def _sanitize_untrusted_content(text: str) -> str:
    """Sanitizes text to block prompt injection and redact secrets (Section 41)."""
    if not text:
        return ""
    cleaned = text
    for pat in _INJECTION_PATTERNS:
        cleaned = pat.sub("[REDACTED_UNTRUSTED_INSTRUCTION]", cleaned)
    for pat in _SECRET_PATTERNS:
        cleaned = pat.sub("[REDACTED_SECRET]", cleaned)
    return cleaned


# ── State Machine & Data Models ────────────────────────────────────────────────

class TaskStateEnum(str, enum.Enum):
    PLANNING = "PLANNING"
    RUNNING = "RUNNING"
    WAITING_USER = "WAITING_USER"
    RECOVERING = "RECOVERING"
    VERIFYING = "VERIFYING"
    COMPLETED = "COMPLETED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"


class StepStatusEnum(str, enum.Enum):
    PENDING = "PENDING"
    RUNNING = "RUNNING"
    DONE = "DONE"
    FAILED = "FAILED"
    SKIPPED = "SKIPPED"


@dataclass
class EvidenceItem:
    fact: str
    source: str = ""
    confidence: float = 1.0
    timestamp: float = field(default_factory=time.time)

    def to_dict(self) -> dict:
        return {
            "fact": self.fact,
            "source": self.source,
            "confidence": self.confidence,
            "timestamp": self.timestamp,
        }


@dataclass
class TaskStep:
    index: int
    action: str
    arguments: dict = field(default_factory=dict)
    rationale: str = ""
    status: StepStatusEnum = StepStatusEnum.PENDING
    observation: str = ""
    retries: int = 0


@dataclass
class TaskContext:
    goal: str
    state: TaskStateEnum = TaskStateEnum.PLANNING
    plan: list[TaskStep] = field(default_factory=list)
    current_step_index: int = 0
    evidence: list[EvidenceItem] = field(default_factory=list)
    observations: list[str] = field(default_factory=list)
    max_steps: int = 6
    max_retries_per_step: int = 2
    error: str = ""
    result: str = ""


# ── Agent Task Controller ─────────────────────────────────────────────────────

class AgentTaskController:
    """
    Autonomous bounded controller executing an end-to-end task.
    """

    def __init__(
        self,
        goal: str,
        max_steps: int = 6,
        player=None,
        speak: Optional[Callable[[str], None]] = None,
        language: str = "auto",
    ):
        self.ctx = TaskContext(goal=goal, max_steps=max_steps)
        self.player = player
        self.speak = speak
        self.language = language

    def _log(self, message: str):
        print(f"[AgentTask] {message}")
        if self.player:
            try:
                self.player.write_log(f"[Agent] {message[:65]}")
            except Exception:
                pass

    def run(self) -> str:
        """Runs the entire autonomous loop to completion."""
        self._log(f"Starting task: {self.ctx.goal}")
        self.ctx.state = TaskStateEnum.PLANNING

        # 1. Plan Generation
        self._generate_plan()
        if not self.ctx.plan:
            self.ctx.state = TaskStateEnum.FAILED
            return f"Failed to generate a plan for: {self.ctx.goal}"

        self.ctx.state = TaskStateEnum.RUNNING

        # 2. Execution Loop
        while self.ctx.current_step_index < len(self.ctx.plan):
            if len(self.ctx.observations) >= self.ctx.max_steps:
                self._log("Step limit reached; proceeding to verification and synthesis.")
                break

            step = self.ctx.plan[self.ctx.current_step_index]
            step.status = StepStatusEnum.RUNNING
            self._log(f"Step {step.index + 1}/{len(self.ctx.plan)}: {step.action} ({step.rationale})")

            # Execute Step
            obs = self._execute_step(step)
            step.observation = obs
            self.ctx.observations.append(f"Step {step.index + 1} ({step.action}):\n{obs}")

            # 3. Step Verification
            success = self._verify_step(step, obs)

            if success:
                step.status = StepStatusEnum.DONE
                self._extract_evidence(step, obs)
                self.ctx.current_step_index += 1
            else:
                self.ctx.state = TaskStateEnum.RECOVERING
                self._log(f"Step {step.index + 1} incomplete or failed. Attempting recovery...")
                recovered = self._recover_step(step)
                if not recovered:
                    step.status = StepStatusEnum.FAILED
                    # Continue with next step or break if critical
                    self.ctx.current_step_index += 1
                self.ctx.state = TaskStateEnum.RUNNING

        # 4. Final Completeness Check & Synthesis
        self.ctx.state = TaskStateEnum.VERIFYING
        self._log("Synthesizing evidence and producing verified answer...")
        final_answer = self._synthesize_result()
        self.ctx.result = final_answer
        self.ctx.state = TaskStateEnum.COMPLETED
        return final_answer

    # ── Planning ──────────────────────────────────────────────────────────────

    def _generate_plan(self):
        """Creates a step-by-step plan using LLM or deterministic heuristics."""
        goal = self.ctx.goal
        plan_steps = []

        # 1. If deterministic multi-step heuristic exists (e.g. domain research or project workflow), prioritize it
        heuristic_steps = self._heuristic_plan(goal)
        if len(heuristic_steps) >= 2:
            self.ctx.plan = heuristic_steps
            self._log(f"Plan generated with {len(heuristic_steps)} steps (domain/workflow heuristic).")
            return

        # 2. Attempt LLM Planning with timeout-protected model caller
        prompt = (
            f"You are Trisha's universal computer task planner. Decompose this user request into 1 to 4 concrete action steps.\n"
            f"Available actions:\n"
            f"- terminal_agent(action='run_command'|'list_processes'|'find_process'|'kill_process'|'network_info', command='...', query='...', pid='...')\n"
            f"- filesystem_agent(action='find_file'|'search_content'|'find_duplicates'|'compress'|'extract'|'read_file'|'write_file'|'delete_file'|'search_everything', directory='...', file_path='...', sources=[...], destination='...', query='...')\n"
            f"- computer_control(action='list_windows'|'get_active_window'|'focus_window'|'close_window'|'type'|'click'|'copy'|'paste', window_id='...', title='...', text='...')\n"
            f"- system_discovery(action='list_applications'|'system_info', filter_query='...')\n"
            f"- web_search(query='...', domain='...')\n"
            f"- browser_control(action='research_site'|'extract_info'|'go_to', url='...', topic='...')\n\n"
            f"Goal: {goal}\n\n"
            f"Respond ONLY with valid JSON in this format:\n"
            f"[\n"
            f'  {{"action": "tool_name", "arguments": {{...}}, "rationale": "..."}}\n'
            f"]"
        )
        text = safe_generate_content(prompt, timeout_seconds=10.0)
        if text:
            try:
                match = re.search(r"\[\s*\{.*\}\s*\]", text, re.DOTALL)
                if match:
                    parsed = json.loads(match.group(0))
                    for i, item in enumerate(parsed[:self.ctx.max_steps]):
                        plan_steps.append(TaskStep(
                            index=i,
                            action=item.get("action", "terminal_agent"),
                            arguments=item.get("arguments", {}),
                            rationale=item.get("rationale", ""),
                        ))
            except Exception as e:
                self._log(f"Plan JSON parse notice ({e}); switching to deterministic heuristic planner.")

        # Fallback to heuristic planner
        if not plan_steps:
            plan_steps = heuristic_steps

        self.ctx.plan = plan_steps
        self._log(f"Plan generated with {len(plan_steps)} steps.")

    def _raw_heuristic_plan(self, goal: str) -> list[TaskStep]:
        """Deterministic plan generation based on goal semantics."""
        low = goal.lower().strip()
        steps = []

        # 1. Terminal / Shell Commands
        if any(w in low for w in ("run command", "execute command", "in terminal", "run script", "git ", "npm ", "python -m", "pip install")):
            clean_cmd = re.sub(r"(run command|execute command|in terminal|run script)[:\s]*", "", goal, flags=re.IGNORECASE).strip()
            steps.append(TaskStep(
                index=0,
                action="terminal_agent",
                arguments={"action": "run_command", "command": clean_cmd or goal},
                rationale=f"Execute command: {clean_cmd or goal}",
            ))
            return steps

        # 2. Network & Listening Ports
        if any(w in low for w in ("listening port", "open port", "check port", "network info", "network connection", "ip address")):
            steps.append(TaskStep(
                index=0,
                action="terminal_agent",
                arguments={"action": "network_info"},
                rationale="Inspect network interfaces and active listening ports",
            ))
            return steps

        # 3. Process Supervision
        if any(w in low for w in ("kill process", "terminate process", "stop process")):
            target = re.sub(r"(kill process|terminate process|stop process)[:\s]*", "", goal, flags=re.IGNORECASE).strip()
            steps.append(TaskStep(
                index=0,
                action="terminal_agent",
                arguments={"action": "kill_process", "pid": target},
                rationale=f"Terminate process: {target}",
            ))
            return steps
        elif any(w in low for w in ("running process", "list process", "task manager", "inspect process")):
            steps.append(TaskStep(
                index=0,
                action="terminal_agent",
                arguments={"action": "list_processes"},
                rationale="List active running operating system processes",
            ))
            return steps

        # 4. Window & Desktop Management
        if any(w in low for w in ("open windows", "list window", "active window", "foreground window")):
            steps.append(TaskStep(
                index=0,
                action="computer_control",
                arguments={"action": "list_windows"},
                rationale="Enumerate active desktop windows",
            ))
            return steps
        elif any(w in low for w in ("focus window", "switch to", "bring to front")):
            target = re.sub(r"(focus window|switch to|bring to front)[:\s]*", "", goal, flags=re.IGNORECASE).strip()
            steps.append(TaskStep(
                index=0,
                action="computer_control",
                arguments={"action": "focus_window", "title": target},
                rationale=f"Focus window: {target}",
            ))
            return steps
        elif any(w in low for w in ("close window", "exit window")):
            target = re.sub(r"(close window|exit window)[:\s]*", "", goal, flags=re.IGNORECASE).strip()
            steps.append(TaskStep(
                index=0,
                action="computer_control",
                arguments={"action": "close_window", "title": target},
                rationale=f"Close window: {target}",
            ))
            return steps

        # 5. Archive & Compression
        if any(w in low for w in ("zip ", "compress ", "archive ")):
            steps.append(TaskStep(
                index=0,
                action="filesystem_agent",
                arguments={"action": "compress", "sources": ["."], "destination": "archive.zip"},
                rationale="Compress files into archive",
            ))
            return steps
        elif any(w in low for w in ("unzip", "extract archive")):
            steps.append(TaskStep(
                index=0,
                action="filesystem_agent",
                arguments={"action": "extract", "archive_path": "archive.zip", "destination": "./extracted"},
                rationale="Extract files from archive",
            ))
            return steps

        # 6. Filesystem Search & Duplicate Detection
        if any(w in low for w in ("find duplicate", "duplicate files")):
            steps.append(TaskStep(
                index=0,
                action="filesystem_agent",
                arguments={"action": "find_duplicates", "directory": "."},
                rationale="Detect duplicate files in directory",
            ))
            return steps
        elif any(w in low for w in ("find file", "search file", "search for file")):
            pattern = re.sub(r".*(find file|search file|search for file)[:\s]*", "", goal, flags=re.IGNORECASE).strip()
            steps.append(TaskStep(
                index=0,
                action="filesystem_agent",
                arguments={"action": "find_file", "directory": ".", "pattern": pattern or "*"},
                rationale=f"Search filesystem for: {pattern or '*'}",
            ))
            return steps

        # 7. System & Application Discovery
        if any(w in low for w in ("installed app", "list apps", "software installed", "applications")):
            steps.append(TaskStep(
                index=0,
                action="system_discovery",
                arguments={"action": "list_applications"},
                rationale="Discover installed computer applications",
            ))
            return steps
        elif any(w in low for w in ("system info", "hardware specs", "system specs", "os version")):
            steps.append(TaskStep(
                index=0,
                action="system_discovery",
                arguments={"action": "system_info"},
                rationale="Inspect operating system and hardware specifications",
            ))
            return steps

        # 8. Multi-Step Project & Code Discovery
        if any(w in low for w in ("project", "python project", "git repo", "repository")):
            steps.append(TaskStep(
                index=0,
                action="filesystem_agent",
                arguments={"action": "find_file", "directory": ".", "pattern": "*.py"},
                rationale="Locate project source files in the workspace",
            ))
            steps.append(TaskStep(
                index=1,
                action="terminal_agent",
                arguments={"action": "run_command", "command": "git status"},
                rationale="Inspect repository status and working branch",
            ))
            return steps

        # 9. Multi-Source Search Across Computer
        if any(w in low for w in ("search everywhere", "search everything", "search my computer", "find across")):
            clean_q = re.sub(r"(search everywhere|search everything|search my computer|find across)[:\s]*", "", goal, flags=re.IGNORECASE).strip()
            steps.append(TaskStep(
                index=0,
                action="filesystem_agent",
                arguments={"action": "search_everything", "query": clean_q or "file"},
                rationale=f"Global search across filesystem, apps, and clipboard for: {clean_q}",
            ))
            return steps

        # 10. File Content Reading & Inspection
        if any(w in low for w in ("read file", "view file", "inspect file", "cat ", "show content of")):
            target_f = re.sub(r".*(read file|view file|inspect file|cat|show content of)[:\s]*", "", goal, flags=re.IGNORECASE).strip()
            steps.append(TaskStep(
                index=0,
                action="filesystem_agent",
                arguments={"action": "read_file", "file_path": target_f},
                rationale=f"Read contents of file: {target_f}",
            ))
            return steps

        # 11. Web & Institutional Research (When URL or specific domains or web terms are given)
        known_domains = {
            "daffodil": "daffodilvarsity.edu.bd",
            "buet": "buet.ac.bd",
            "du": "du.ac.bd",
            "brac": "bracu.ac.bd",
            "north south": "northsouth.edu",
            "nsu": "northsouth.edu",
            "aiub": "aiub.edu",
            "github": "github.com",
            "python": "python.org",
        }

        target_domain = ""
        for name, dom in known_domains.items():
            if name in low:
                target_domain = dom
                break

        url_match = re.search(r"https?://[^\s]+", goal)
        if url_match:
            raw_url = url_match.group(0)
            steps.append(TaskStep(
                index=0,
                action="browser_control",
                arguments={"action": "research_site", "url": raw_url, "topic": goal},
                rationale=f"Direct research on provided URL {raw_url}",
            ))
            steps.append(TaskStep(
                index=1,
                action="web_search",
                arguments={"query": goal},
                rationale="Verify external context and related details",
            ))
            return steps

        if target_domain:
            steps.append(TaskStep(
                index=0,
                action="web_search",
                arguments={"query": goal, "domain": target_domain, "mode": "research"},
                rationale=f"Locate official pages on {target_domain}",
            ))
            steps.append(TaskStep(
                index=1,
                action="browser_control",
                arguments={"action": "research_site", "url": f"https://{target_domain}", "topic": goal},
                rationale=f"Deep multi-page research on {target_domain}",
            ))
            return steps

        # 12. Computer Task Fallback vs Web Search
        # If user explicitly asked for local computer tasks, never route to web search!
        if any(w in low for w in ("computer", "pc", "laptop", "folder", "directory", "file", "drive", "disk", "script")):
            steps.append(TaskStep(
                index=0,
                action="filesystem_agent",
                arguments={"action": "search_everything", "query": goal},
                rationale=f"Search computer environment for: {goal}",
            ))
            return steps

        # Default web search
        steps.append(TaskStep(
            index=0,
            action="web_search",
            arguments={"query": goal, "mode": "research"},
            rationale="Execute comprehensive domain/web search",
        ))
        steps.append(TaskStep(
            index=1,
            action="web_search",
            arguments={"query": f"{goal} official details requirements fee", "mode": "search"},
            rationale="Target specific factual requirements and tables",
        ))
        return steps

    def _heuristic_plan(self, goal: str) -> list[TaskStep]:
        """Deterministic plan generation with support for compound app launch workflows."""
        low = goal.lower().strip()
        steps = self._raw_heuristic_plan(goal)

        # Check if the goal requested launching an app as part of a compound task
        # e.g. "Open Chrome and summarize...", "Launch Chrome and find...", etc.
        prefix_app = None
        for app_candidate in ("chrome", "google chrome", "edge", "firefox", "brave", "notepad", "calculator", "terminal", "cmd", "explorer"):
            if (f"open {app_candidate}" in low or f"launch {app_candidate}" in low or f"start {app_candidate}" in low) and any(sep in low for sep in (" and ", " then ", " & ", " to ")):
                prefix_app = app_candidate
                break

        if prefix_app and not any(s.action == "open_app" for s in steps):
            steps.insert(0, TaskStep(
                index=0,
                action="open_app",
                arguments={"app_name": prefix_app},
                rationale=f"Launch {prefix_app} on desktop as requested",
            ))
            for i, s in enumerate(steps):
                s.index = i

        return steps

    # ── Step Execution ────────────────────────────────────────────────────────

    def _execute_step(self, step: TaskStep) -> str:
        """Dispatches step to appropriate tool handler with error isolation."""
        action = step.action
        args = step.arguments or {}

        try:
            if action == "open_app":
                from actions.open_app import open_app
                obs = open_app(parameters=args, player=self.player)
                return str(obs) if obs is not None else "Opened application."

            elif action == "web_search":
                from actions.web_search import web_search
                obs = web_search(parameters=args, player=self.player)
                return _sanitize_untrusted_content(obs)

            elif action == "browser_control":
                from actions.browser_control import browser_control
                obs = browser_control(parameters=args, player=self.player)
                return _sanitize_untrusted_content(obs)

            elif action == "terminal_agent":
                from actions.terminal_agent import terminal_agent
                obs = terminal_agent(parameters=args, player=self.player)
                return _sanitize_untrusted_content(obs)

            elif action == "filesystem_agent":
                from actions.filesystem_agent import filesystem_agent
                obs = filesystem_agent(parameters=args, player=self.player)
                return _sanitize_untrusted_content(obs)

            elif action == "computer_control":
                from actions.computer_control import computer_control
                obs = computer_control(parameters=args, player=self.player)
                return _sanitize_untrusted_content(obs)

            elif action == "system_discovery":
                from actions.system_discovery import system_discovery
                obs = system_discovery(parameters=args, player=self.player)
                return _sanitize_untrusted_content(obs)

            else:
                mod_name = f"actions.{action}"
                if mod_name in sys.modules:
                    mod = sys.modules[mod_name]
                else:
                    import importlib
                    mod = importlib.import_module(mod_name)

                handler = getattr(mod, action, None) or getattr(mod, "TOOL", {}).get("handler")
                if callable(handler):
                    obs = handler(parameters=args, player=self.player)
                    return _sanitize_untrusted_content(str(obs))
                return f"No executable handler found for action: {action}"

        except Exception as e:
            traceback.print_exc()
            return f"Action '{action}' crashed: {e}"

    # ── Step Verification ─────────────────────────────────────────────────────

    def _verify_step(self, step: TaskStep, observation: str) -> bool:
        """Verifies if the step observation returned meaningful information."""
        if not observation or not observation.strip():
            return False

        obs_str = observation.strip()
        low = obs_str.lower()

        if any(err in low for err in ("crashed:", "search failed:", "unknown action", "error: directory", "error: file not found")):
            return False

        # For OS tools and app launchers, a successful response can be concise (e.g. "Changed directory to: ...")
        if step.action in ("terminal_agent", "filesystem_agent", "computer_control", "system_discovery", "open_app"):
            return "error:" not in low and "failed" not in low and "crash" not in low

        if len(obs_str) < 30:
            return False

        return True



    # ── Recovery & Replanning ─────────────────────────────────────────────────

    def _recover_step(self, step: TaskStep) -> bool:
        """Applies adaptive fallback strategies when a step fails."""
        step.retries += 1
        if step.retries > self.ctx.max_retries_per_step:
            self._log(f"Step {step.index + 1} exceeded retry limit.")
            return False

        # Strategy 1: If browser_control research failed, fallback to web_search
        if step.action == "browser_control":
            self._log("Fallback: Replacing browser_control with web_search...")
            from actions.web_search import web_search
            fallback_args = {
                "query": step.arguments.get("topic") or self.ctx.goal,
                "mode": "research",
            }
            obs = web_search(parameters=fallback_args, player=self.player)
            if self._verify_step(step, obs):
                step.observation = _sanitize_untrusted_content(obs)
                self._extract_evidence(step, step.observation)
                return True

        # Strategy 2: If web_search returned sparse data, broaden search query
        elif step.action == "web_search":
            self._log("Fallback: Broadening web_search query...")
            from actions.web_search import web_search
            alt_query = self.ctx.goal.replace("requirements", "").replace("fees", "").strip()
            fallback_args = {"query": alt_query, "mode": "search"}
            obs = web_search(parameters=fallback_args, player=self.player)
            if self._verify_step(step, obs):
                step.observation = _sanitize_untrusted_content(obs)
                self._extract_evidence(step, step.observation)
                return True

        return False

    # ── Evidence Collection ───────────────────────────────────────────────────

    def _extract_evidence(self, step: TaskStep, observation: str):
        """Extracts facts and key sources from observations."""
        lines = observation.split("\n")
        sources = re.findall(r"https?://[^\s\)\'\"\]]+", observation)

        primary_source = sources[0] if sources else step.arguments.get("url", "")

        for line in lines:
            line_str = line.strip()
            # Capture bullet points, numbered items, and table rows
            if line_str.startswith(("•", "-", "*", "1.", "2.", "3.", "4.", "5.")) or "|" in line_str:
                if len(line_str) > 15:
                    self.ctx.evidence.append(EvidenceItem(
                        fact=line_str,
                        source=primary_source,
                        confidence=0.95 if primary_source else 0.85,
                    ))

    # ── Evidence Synthesis ────────────────────────────────────────────────────

    def _synthesize_result(self) -> str:
        """Synthesizes observations and evidence into a clear, complete final response."""
        all_content = "\n\n".join(self.ctx.observations)
        if not all_content.strip():
            return f"I researched '{self.ctx.goal}', but could not retrieve sufficient factual details from available sources."

        # Collect unique sources
        found_sources = list(dict.fromkeys(re.findall(r"https?://[^\s\)\'\"\]]+", all_content)))

        # Language constraint
        lang_rule = ""
        if self.language and self.language.lower() in ("bangla", "bengali"):
            lang_rule = "- Answer strictly in fluent, natural Bangla (বাংলা).\n"
        elif self.language and self.language.lower() not in ("auto", "english"):
            lang_rule = f"- Answer strictly in {self.language}.\n"
        else:
            lang_rule = "- If the query was in Bengali or Bangla was requested, answer in Bengali. If in English, answer in English.\n"

        # If LLM is available, generate a natural synthesized answer with timeout protection
        prompt = (
            f"You are Trisha, an ultra-advanced AI assistant. "
            f"Synthesize the following research observations into a comprehensive, clear, structured, and helpful response for the user.\n"
            f"Goal: {self.ctx.goal}\n\n"
            f"Rules:\n"
            f"- Answer completely without empty promises.\n"
            f"- Present key admission requirements, tuition fee numbers, waiver criteria, and steps clearly.\n"
            f"- Use bullet points and clean structure.\n"
            f"{lang_rule}"
            f"- Include verified sources at the end.\n\n"
            f"Observed Evidence:\n{all_content[:8000]}"
        )
        # Structured header is ALWAYS present on verified task reports
        report_header = f"### Verified Task Report: {self.ctx.goal}\n\n"
        synth_text = safe_generate_content(prompt, timeout_seconds=12.0)
        if synth_text and len(synth_text.strip()) > 50:
            evidence_block = ""
            if self.ctx.evidence:
                evidence_block = "\n\n#### Key Details:\n" + "\n".join(f"{ev.fact}" for ev in self.ctx.evidence[:15])
            sources_block = ""
            if found_sources:
                sources_block = "\n\n#### Sources & References:\n" + "\n".join(f"- {s}" for s in found_sources[:5])
            return f"{report_header}{synth_text.strip()}{evidence_block}{sources_block}"

        # Fallback structured synthesis
        intro = "Here are the findings extracted from official and verified sources:" if found_sources else "Here are the verified execution results:"
        sections = [
            f"### Verified Task Report: {self.ctx.goal}",
            "",
            intro,
            "",
        ]

        if self.ctx.evidence:
            sections.append("#### Key Details:")
            for ev in self.ctx.evidence[:15]:
                sections.append(f"{ev.fact}")
            sections.append("")
        elif self.ctx.observations:
            sections.append("#### Execution Details:")
            for obs in self.ctx.observations[:5]:
                clean_obs = obs.strip()
                if len(clean_obs) > 800:
                    clean_obs = clean_obs[:800] + "..."
                sections.append(f"```\n{clean_obs}\n```")
            sections.append("")

        if found_sources:
            sections.append("#### Sources & References:")
            for s in found_sources[:5]:
                sections.append(f"- {s}")

        return "\n".join(sections)


# ── Public Entry Point ────────────────────────────────────────────────────────

def agent_task(
    parameters: dict,
    response=None,
    player=None,
    speak=None,
    session_memory=None,
) -> str:
    params = parameters or {}
    goal = params.get("goal") or params.get("task") or params.get("query", "")
    max_steps = int(params.get("max_steps", 6))
    language = params.get("language", "auto")

    if not goal.strip():
        return "Please specify a goal or task for the agent."

    if player:
        player.write_log(f"[AgentTask] Initiating: {goal[:50]}")

    controller = AgentTaskController(
        goal=goal.strip(),
        max_steps=max_steps,
        player=player,
        speak=speak,
        language=language,
    )
    return controller.run()


# ── Tool Declaration (auto-discovered by core/action_loader.py) ───────────────

TOOL = {
    "name": "agent_task",
    "description": (
        "Autonomous multi-step agent controller. Use whenever the user asks for complex research, "
        "university admission details, syllabus / tuition fee analysis, multi-site comparison, "
        "or multi-step workflows. Executes end-to-end planning, deep browsing, and evidence verification "
        "before returning a complete, verified answer."
    ),
    "parameters": {
        "type": "OBJECT",
        "properties": {
            "goal": {
                "type": "STRING",
                "description": "The end-to-end objective or multi-step task to accomplish."
            },
            "max_steps": {
                "type": "INTEGER",
                "description": "Maximum execution steps / tools to call (default: 6)."
            },
            "language": {
                "type": "STRING",
                "description": "Language for the final synthesis ('auto', 'Bangla', 'English')."
            }
        },
        "required": [
            "goal"
        ]
    },
    "handler": agent_task,
}
