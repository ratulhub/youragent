# actions/system_discovery.py
from typing import Dict, Any, Optional
import platform
import subprocess

from computer import get_computer_provider

def system_discovery(parameters: dict = None, player=None) -> str:
    """
    Discovers the system's specs, screens, installed applications, and running processes.
    Returns a rich markdown summary of the environment.
    """
    params = parameters or {}
    include_apps = params.get("include_apps", True)
    include_processes = params.get("include_processes", False)
    check_cli_tools = params.get("check_cli_tools", False)

    if player:
        player.write_log("[System Discovery] Scanning environment...")

    provider = get_computer_provider()
    
    # 1. System Info
    sys_info = provider.get_system_info()
    
    # 2. Screens
    screens = provider.get_screens()
    
    markdown_lines = [
        f"## System Discovery Manifest",
        f"**OS:** {sys_info.os_name} {sys_info.os_version}",
        f"**Architecture:** {sys_info.architecture}",
        f"**CPU Cores:** {sys_info.cpu_cores}",
        f"**Total Memory:** {sys_info.total_memory_mb / 1024:.2f} GB",
        f"**Hostname:** {sys_info.hostname}",
        "",
        "### Screens",
    ]
    
    for i, s in enumerate(screens):
        primary_str = " (Primary)" if s.is_primary else ""
        markdown_lines.append(f"- Screen {i+1}{primary_str}: {s.width}x{s.height} @ {s.scale_factor}x scale")
        
    markdown_lines.append("")

    # 3. CLI Tools (Optional but useful for development)
    if check_cli_tools:
        markdown_lines.append("### Developer Tools")
        tools = ["python", "node", "git", "npm"]
        for tool in tools:
            try:
                # E.g., 'python --version' or 'git --version'
                result = subprocess.run([tool, "--version"], capture_output=True, text=True, timeout=2)
                if result.returncode == 0:
                    version = result.stdout.strip()
                    markdown_lines.append(f"- **{tool}**: Installed ({version})")
                else:
                    markdown_lines.append(f"- **{tool}**: Error/Not accessible")
            except (subprocess.SubprocessError, FileNotFoundError):
                markdown_lines.append(f"- **{tool}**: Not found in PATH")
        markdown_lines.append("")
    
    # 4. Installed Applications
    if include_apps:
        apps = provider.list_applications()
        markdown_lines.append(f"### Installed Applications ({len(apps)})")
        
        # Filter high-value apps based on a quick heuristic to avoid blowing up context window
        high_value_keywords = ["browser", "chrome", "firefox", "brave", "edge", 
                               "code", "studio", "python", "java", "sql", "git", 
                               "adobe", "player", "spotify", "slack", "discord", "zoom"]
                               
        high_value_apps = []
        for app in apps:
            name_lower = app.name.lower()
            if any(k in name_lower for k in high_value_keywords):
                high_value_apps.append(app)
                
        markdown_lines.append(f"*Showing {len(high_value_apps)} high-value applications (out of {len(apps)} total):*")
        for app in high_value_apps:
            path_str = f" (`{app.install_path}`)" if app.install_path else ""
            markdown_lines.append(f"- **{app.name}**{path_str}")
        markdown_lines.append("")

    # 5. Running Processes
    if include_processes:
        procs = provider.list_processes()
        markdown_lines.append(f"### Running Processes ({len(procs)})")
        # Show top 10 by CPU or Memory
        top_procs = sorted(procs, key=lambda p: p.memory_mb, reverse=True)[:10]
        markdown_lines.append("*Top 10 by Memory Usage:*")
        for p in top_procs:
            markdown_lines.append(f"- **{p.name}** (PID {p.pid}): {p.memory_mb:.1f} MB, {p.cpu_percent}% CPU")
        markdown_lines.append("")

    final_output = "\n".join(markdown_lines)
    return final_output


TOOL = {
    "name": "system_discovery",
    "description": (
        "Discovers the state of the local computer, including OS specifications, "
        "hardware details, installed applications, available screens, and running processes."
    ),
    "parameters": {
        "type": "OBJECT",
        "properties": {
            "include_apps": {
                "type": "BOOLEAN",
                "description": "Whether to list installed applications."
            },
            "include_processes": {
                "type": "BOOLEAN",
                "description": "Whether to list top running processes."
            },
            "check_cli_tools": {
                "type": "BOOLEAN",
                "description": "Whether to check for installed CLI dev tools (python, node, git, etc)."
            }
        }
    },
    "handler": system_discovery,
}
