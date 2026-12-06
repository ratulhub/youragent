# TRISHA AUTONOMY AUDIT

## 1. Executive Summary
This document provides a technical audit of TRISHA, explaining why the assistant exhibited "lazy", half-completed execution during complex web tasks (such as visiting Daffodil University's website to extract and summarize CSE admission details), and outlining the concrete architectural changes required.

---

## 2. Current Execution Flow & Runtime Path

The runtime path from user voice command to execution currently operates as follows:

```
Microphone Audio (sounddevice 16kHz PCM)
  │
  ▼
main.py: _listen_audio() callback
  │
  ▼
main.py: _send_realtime() -> WebSocket to Gemini Live API
  │
  ▼
Gemini Live Server (models/gemini-3.1-flash-live-preview)
  │
  ├── Parses intent and issues tool call (e.g. browser_control: go_to)
  │
  ▼
main.py: _receive_audio() receives response.tool_call
  │
  ▼
main.py: _execute_tool(fc)
  │
  ├── Dispatches to core.action_loader -> actions.browser_control.go_to(url)
  ├── browser_control navigates Playwright to the homepage
  └── Returns string: "Opened: https://daffodilvarsity.edu.bd"
  │
  ▼
main.py: session.send_tool_response(function_responses) -> WebSocket to Gemini Live
  │
  ▼
Gemini Live Server:
  ├── Receives tool response: "Opened: https://daffodilvarsity.edu.bd"
  ├── Generates verbal response: "আমি ড্যাফোডিল ইউনিভার্সিটির ওয়েবসাইটে গিয়েছি... তথ্য বের করে দিচ্ছি।"
  └── Emits response.server_content.turn_complete = True
  │
  ▼
main.py: _receive_audio():
  ├── Processes turn_complete
  ├── Drains audio output through _play_audio()
  └── Sets UI state back to "LISTENING"
  │
  ▼
[EXECUTION TERMINATES PREMATURELY]
  The assistant is now silent, listening for user input.
  No secondary tool call is made.
  The actual CSE admission information is NEVER searched, extracted, or delivered.
```

---

## 3. The Turn-Completion Trap & Root Causes

### A. Conversational Live API Bias
The Gemini Live API (`models/gemini-3.1-flash-live-preview`) is designed primarily as a conversational streaming speech model. When it receives a single tool response (`"Opened: ..."`), its conversational instinct is to acknowledge the action aloud to the user. Because it utters words ("আমি বের করে দিচ্ছি") and does not simultaneously emit a new `tool_call` in the same packet, the server marks `turn_complete=True`. Once `turn_complete=True` arrives, the WebSocket loop considers the turn finished and opens the microphone for human response.

### B. Missing Orchestration Layer: No `agent_task`
`core/prompt.txt` repeatedly instructs Trisha:
```
agent_task: ONLY for complex, multi-step planning (3+ steps) and call it if user it really spesifize it.
Do not call agent_task while you can accomplish it with a tool
```
However, **`actions/agent_task.py` did not exist**. The action was never registered in `ActionRegistry`. Therefore, when complex multi-step instructions were given, Gemini could not invoke an autonomous planner and was forced to invoke atomic tools (`browser_control` or `web_search`).

### C. Low-Level Browser Primitives
`actions/browser_control.py` provided only atomic single-page operations:
- `go_to`, `click`, `type`, `scroll`, `get_text`, `smart_click`.
There were no high-level autonomous capabilities:
- No `extract_info` to parse structured tables, remove DOM noise, or isolate relevant sections.
- No `research_site` to parse navigation links, rank them by keyword relevance (e.g. `admission`, `cse`, `fees`, `tuition`), follow subpages, and extract evidence.
As a result, visiting a university homepage yielded only the top header navigation menu text, completely lacking admission criteria, fee structures, or program syllabi.

### D. Web Search Lacked Domain Targeting & Deep Fetching
`actions/web_search.py` relied on broad Gemini Grounding or DuckDuckGo text snippets. It lacked:
- Domain-restricted search (`site:<domain>`).
- Direct HTML fetching and extraction when a specific institutional portal is queried.
- Structured evidence accumulation.

### E. Greeting Protocol Defect
The system prompt in `core/prompt.txt` had no language-specific religious/cultural greeting rules. The user specifically required:
- In Bangla or Muslim-majority context: Greet with **"Assalamu Alaikum" (আসসালামু আলাইকুম)**.
- In English or other contexts: Greet warmly with **"Hello dear, Ratul"** (or "Hello dear").
- Do not repeat the greeting on every follow-up message in an ongoing session.

---

## 4. Architecture & Action Registry Analysis

1. **Auto-Discovery (`core/action_loader.py`)**:
   - Scans `actions/*.py` dynamically at startup.
   - Requires each module to define a module-level `TOOL` dictionary containing `name`, `description`, `parameters`, and `handler`.
   - Handler signatures are inspected for context arguments (`player`, `speak`, `response`, `session_memory`).
   - Adding `actions/agent_task.py` with standard `TOOL` metadata allows automatic integration without modifying dispatch tables.

2. **Execution Context**:
   - `main.py` executes actions inside an executor thread (`loop.run_in_executor`).
   - This architecture allows `agent_task` to execute a synchronous, bounded, multi-step controller loop (taking 5–25 seconds) without blocking the Qt UI thread or async event loop.
   - When `agent_task` completes all planning, discovery, extraction, verification, and synthesis steps internally, it returns the **complete, verified answer** as the tool response.
   - Gemini Live then reads the comprehensive answer directly to the user in a single, authoritative turn.

---

## 5. Exact Files to be Modified or Created

| File | Status | Purpose |
|------|--------|---------|
| `actions/agent_task.py` | **NEW** | Bounded stateful agent controller (Plan, Execute, Observe, Verify, Recover, Synthesize). |
| `actions/browser_control.py` | **MODIFY** | Implement `research_site` and `extract_info`, update `TOOL` schema. |
| `actions/web_search.py` | **MODIFY** | Add domain-restricted search (`site:`) and direct page extraction. |
| `core/prompt.txt` | **MODIFY** | Implement Greeting Protocol, Anti-Empty-Promise directive, and explicit tool routing. |
| `tests/test_*.py` | **NEW** | Comprehensive unit & integration test suite covering agent autonomy, research, and recovery. |
| `TRISHA_AGENT_ARCHITECTURE.md` | **NEW** | Architectural specification of the agent state machine and tool orchestration. |
| `TRISHA_RESEARCH_SYSTEM.md` | **NEW** | Documentation of crawling, link scoring, and evidence collection. |
| `TRISHA_TEST_REPORT.md` | **NEW** | Test execution and verification results. |
| `TRISHA_AUTONOMY_STATUS.md` | **NEW** | Final implementation status report. |

---

## 6. Runtime Dependencies
- `playwright`: Headless/headed browser automation.
- `beautifulsoup4`: Clean HTML extraction, DOM parsing, link harvesting.
- `google-genai`: Gemini API client for LLM reasoning, planning, and synthesis.
- `requests` / `httpx`: Fast HTTP page fetching and fallback crawling.
- `duckduckgo-search`: Web search fallback for domain and keyword queries.
