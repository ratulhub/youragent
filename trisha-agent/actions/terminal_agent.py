"""
actions/terminal_agent.py
Universal Terminal Agent & Process Supervision for TRISHA.

Enables safe command execution, persistent working directory tracking,
live process management, and network awareness.
Auto-discovered by core/action_loader.py.
"""
from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Optional

try:
    from computer import get_computer_provider
    _PROVIDER_AVAILABLE = True
except Exception:
    _PROVIDER_AVAILABLE = False


def _get_workspace_root() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).parent
    return Path(__file__).resolve().parent.parent


_CURRENT_CWD: Path = _get_workspace_root()
MAX_OUTPUT_CHARS = 30000


def _execute_command(
    command: str,
    cwd: Optional[str] = None,
    timeout: float = 30.0,
) -> str:
    global _CURRENT_CWD

    cmd_stripped = command.strip()
    if not cmd_stripped:
        return "Error: Empty command provided."

    # Handle 'cd' command directly to persist state across invocations
    if cmd_stripped == "cd" or cmd_stripped.startswith("cd ") or cmd_stripped.startswith("cd\t"):
        parts = cmd_stripped.split(maxsplit=1)
        if len(parts) == 1 or not parts[1].strip():
            target_dir = Path.home()
        else:
            raw_path = parts[1].strip().strip('"').strip("'")
            if os.path.isabs(raw_path):
                target_dir = Path(raw_path).resolve()
            else:
                target_dir = (_CURRENT_CWD / raw_path).resolve()

        if target_dir.is_dir():
            _CURRENT_CWD = target_dir
            return f"Changed directory to: {_CURRENT_CWD}"
        else:
            return f"Error: Directory does not exist: {target_dir}"

    # Determine execution directory
    work_dir = _CURRENT_CWD
    if cwd:
        custom_dir = Path(cwd).expanduser().resolve()
        if custom_dir.is_dir():
            work_dir = custom_dir
        else:
            return f"Error: Specified cwd does not exist: {custom_dir}"

    timeout = max(1.0, min(float(timeout), 120.0))

    creationflags = 0
    if sys.platform == "win32":
        creationflags = subprocess.CREATE_NO_WINDOW

    try:
        proc = subprocess.run(
            cmd_stripped,
            shell=True,
            cwd=str(work_dir),
            capture_output=True,
            text=True,
            timeout=timeout,
            creationflags=creationflags,
            encoding="utf-8",
            errors="replace",
        )

        stdout_text = proc.stdout or ""
        stderr_text = proc.stderr or ""
        exit_code = proc.returncode

        output_body = []
        if stdout_text:
            output_body.append(stdout_text)
        if stderr_text:
            output_body.append(f"[STDERR]\n{stderr_text}")

        combined_output = "\n".join(output_body).strip()
        if not combined_output:
            combined_output = "(no output produced)"
        elif len(combined_output) > MAX_OUTPUT_CHARS:
            combined_output = (
                combined_output[:MAX_OUTPUT_CHARS]
                + f"\n\n... [Output truncated: {len(combined_output)} chars total] ..."
            )

        # Redact secrets (Section 41)
        for pattern in (
            r"AIza[0-9A-Za-z-_]{35}",
            r"gh[pousr]_[0-9A-Za-z]{36}",
            r"sk-[a-zA-Z0-9]{20,48}",
            r"-----BEGIN\s+(RSA\s+)?PRIVATE\s+KEY-----[\s\S]+?-----END\s+(RSA\s+)?PRIVATE\s+KEY-----",
        ):
            combined_output = re.sub(pattern, "[REDACTED_SECRET]", combined_output)

        status_str = "SUCCESS" if exit_code == 0 else f"FAILED (exit code {exit_code})"
        return (
            f"Command: {cmd_stripped}\n"
            f"Directory: {work_dir}\n"
            f"Status: {status_str}\n"
            f"Output:\n{combined_output}"
        )

    except subprocess.TimeoutExpired:
        return (
            f"Command: {cmd_stripped}\n"
            f"Directory: {work_dir}\n"
            f"Status: TIMEOUT (exceeded {timeout}s)\n"
            f"Error: Command execution timed out."
        )
    except Exception as e:
        return (
            f"Command: {cmd_stripped}\n"
            f"Directory: {work_dir}\n"
            f"Status: ERROR\n"
            f"Error: {e}"
        )


def _format_processes(processes, max_count: int = 30) -> str:
    if not processes:
        return "No matching processes found."

    lines = [f"Found {len(processes)} processes (showing up to {max_count}):"]
    for p in processes[:max_count]:
        cpu = f"{p.cpu_percent:.1f}%" if hasattr(p, 'cpu_percent') else "0%"
        mem = f"{p.memory_mb:.1f}MB" if hasattr(p, 'memory_mb') else "0MB"
        exe = f" ({p.executable})" if getattr(p, 'executable', None) else ""
        lines.append(f"- PID: {p.pid:6d} | Name: {p.name:<25} | CPU: {cpu:<6} | Mem: {mem:<8}{exe}")

    if len(processes) > max_count:
        lines.append(f"... and {len(processes) - max_count} more.")
    return "\n".join(lines)


def _format_network_info(info: dict) -> str:
    interfaces = info.get("interfaces", {})
    listening = info.get("listening_ports", [])

    lines = ["=== Network Interfaces & IPs ==="]
    if interfaces:
        for iface, ips in interfaces.items():
            lines.append(f"- {iface}: {', '.join(ips)}")
    else:
        lines.append("No active IPv4 interfaces found.")

    lines.append(f"\n=== Active Listening Ports ({len(listening)}) ===")
    for item in listening[:25]:
        proc = f" ({item['process']})" if item.get("process") else ""
        pid = f" [PID {item['pid']}]" if item.get("pid") else ""
        lines.append(f"- {item['ip']}:{item['port']}{proc}{pid}")

    if len(listening) > 25:
        lines.append(f"... and {len(listening) - 25} more listening ports.")
    return "\n".join(lines)


def terminal_agent(parameters: dict = None, player=None) -> str:
    """
    Universal terminal execution and process supervision tool.
    """
    params = parameters or {}
    action = params.get("action", "run_command").lower().strip()

    if player:
        player.write_log(f"[Terminal] {action}")

    # 1. Run Command
    if action in ("run_command", "execute", "run", "cmd"):
        cmd = params.get("command") or params.get("cmd") or ""
        cwd = params.get("cwd") or params.get("directory")
        timeout = float(params.get("timeout", 30.0))
        return _execute_command(cmd, cwd=cwd, timeout=timeout)

    # 2. Directory Navigation
    elif action in ("get_cwd", "pwd"):
        return f"Current working directory: {_CURRENT_CWD}"

    elif action in ("set_cwd", "cd"):
        target = params.get("directory") or params.get("cwd") or params.get("path") or ""
        return _execute_command(f"cd {target}")

    # 3. Process Management
    elif action in ("list_processes", "ps"):
        if not _PROVIDER_AVAILABLE:
            return "Computer provider unavailable."
        provider = get_computer_provider()
        processes = provider.list_processes()
        return _format_processes(processes)

    elif action in ("find_process", "search_process"):
        query = params.get("query") or params.get("name") or params.get("pid") or ""
        if not query:
            return "Error: 'query' parameter is required for find_process."
        if not _PROVIDER_AVAILABLE:
            return "Computer provider unavailable."
        provider = get_computer_provider()
        matched = provider.find_processes(query)
        return _format_processes(matched)

    elif action in ("kill_process", "kill", "terminate"):
        target = params.get("pid") or params.get("name") or params.get("target") or ""
        force = bool(params.get("force", False))
        if not target:
            return "Error: 'pid' or 'name' parameter is required for kill_process."
        if not _PROVIDER_AVAILABLE:
            return "Computer provider unavailable."
        provider = get_computer_provider()
        success = provider.kill_process(target, force=force)
        if success:
            return f"Successfully terminated process: {target} (force={force})"
        return f"Failed to terminate process or process not found: {target}"

    # 4. Network Awareness
    elif action in ("network_info", "ports", "connections"):
        if not _PROVIDER_AVAILABLE:
            return "Computer provider unavailable."
        provider = get_computer_provider()
        info = provider.get_network_info()
        return _format_network_info(info)

    return f"Error: Unknown terminal_agent action '{action}'"


TOOL = {
    "name": "terminal_agent",
    "description": (
        "Universal Terminal Agent for running shell commands, persistent directory navigation, "
        "inspecting and killing processes, and detecting active network ports and IPs."
    ),
    "parameters": {
        "type": "OBJECT",
        "properties": {
            "action": {
                "type": "STRING",
                "description": "run_command | get_cwd | set_cwd | list_processes | find_process | kill_process | network_info"
            },
            "command": {
                "type": "STRING",
                "description": "The shell command to execute (for run_command)"
            },
            "cwd": {
                "type": "STRING",
                "description": "Optional working directory for command execution"
            },
            "directory": {
                "type": "STRING",
                "description": "Target directory path for set_cwd"
            },
            "query": {
                "type": "STRING",
                "description": "Process name or PID to search for in find_process"
            },
            "pid": {
                "type": "STRING",
                "description": "Process ID or name for kill_process"
            },
            "force": {
                "type": "BOOLEAN",
                "description": "Whether to force-kill process (default false)"
            },
            "timeout": {
                "type": "NUMBER",
                "description": "Command execution timeout in seconds (default 30.0)"
            }
        },
        "required": ["action"]
    },
    "handler": terminal_agent,
}
