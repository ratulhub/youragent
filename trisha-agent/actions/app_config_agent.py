"""
actions/app_config_agent.py
Universal Application Configuration Engine for configuring software
settings dynamically across Windows, macOS, and Linux.
Implements Section 33 of the TRISHA Specification.
"""
import os
import json
import logging
from pathlib import Path
from typing import Optional, Any


def get_common_appdata_paths() -> dict:
    if os.name == 'nt':
        roaming = Path(os.environ.get('APPDATA', ''))
        local = Path(os.environ.get('LOCALAPPDATA', ''))
        return {"roaming": roaming, "local": local, "user": Path.home()}
    else:
        # macOS / Linux conventions
        return {
            "roaming": Path.home() / ".config",
            "local": Path.home() / ".local" / "share",
            "user": Path.home(),
            "mac_prefs": Path.home() / "Library" / "Preferences",
            "mac_appsup": Path.home() / "Library" / "Application Support"
        }

def read_json_config(path: Path) -> dict:
    if not path.exists():
        return {}
    try:
        with open(path, 'r', encoding='utf-8') as f:
            content = f.read()
            # Remove simple C-style comments if present (common in VS Code JSONC)
            import re
            content = re.sub(r'//.*', '', content)
            content = re.sub(r'/\*.*?\*/', '', content, flags=re.DOTALL)
            return json.loads(content)
    except Exception:
        return {}

def write_json_config(path: Path, data: dict) -> bool:
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(data, f, indent=4)
        return True
    except Exception:
        return False

def configure_vscode(key: str, value: Any) -> str:
    paths = get_common_appdata_paths()
    if os.name == 'nt':
        cfg_path = paths["roaming"] / "Code" / "User" / "settings.json"
    elif "mac" in str(paths.get("mac_appsup", "")).lower() or os.uname().sysname == 'Darwin':
        cfg_path = paths.get("mac_appsup", Path.home()) / "Code" / "User" / "settings.json"
    else:
        cfg_path = paths["roaming"] / "Code" / "User" / "settings.json"

    data = read_json_config(cfg_path)
    data[key] = value

    if write_json_config(cfg_path, data):
        return f"VS Code configured: {key} = {value}"
    return f"Failed to configure VS Code at {cfg_path}"

def configure_cursor(key: str, value: Any) -> str:
    paths = get_common_appdata_paths()
    if os.name == 'nt':
        cfg_path = paths["roaming"] / "Cursor" / "User" / "settings.json"
    elif "mac" in str(paths.get("mac_appsup", "")).lower() or os.uname().sysname == 'Darwin':
        cfg_path = paths.get("mac_appsup", Path.home()) / "Cursor" / "User" / "settings.json"
    else:
        cfg_path = paths["roaming"] / "Cursor" / "User" / "settings.json"

    data = read_json_config(cfg_path)
    data[key] = value

    if write_json_config(cfg_path, data):
        return f"Cursor configured: {key} = {value}"
    return f"Failed to configure Cursor at {cfg_path}"

def app_config_agent(parameters: dict = None, player=None) -> str:
    """Configures application settings dynamically."""
    params = parameters or {}
    app = params.get("application", "").lower()
    key = params.get("key")
    value = params.get("value")

    if not app:
        return "Error: Application name required (vscode, cursor)."

    # Safely cast string value to intrinsic type if applicable
    if isinstance(value, str):
        if value.lower() == 'true':
            value = True
        elif value.lower() == 'false':
            value = False
        elif value.isdigit():
            value = int(value)
        else:
            try:
                # floats
                value = float(value)
            except ValueError:
                pass

    if app in ("vscode", "code"):
        return configure_vscode(key, value)
    elif app in ("cursor"):
        return configure_cursor(key, value)
    else:
        return f"Unsupported application for automated configuration: {app}"

TOOL = {
    "name": "app_config_agent",
    "description": "Configure local application settings automatically (e.g. VS Code, Cursor). Changes preferences like themes, fonts, browser download paths, etc.",
    "parameters": {
        "type": "OBJECT",
        "properties": {
            "application": {
                "type": "STRING",
                "description": "The application to configure: vscode, cursor"
            },
            "key": {
                "type": "STRING",
                "description": "The settings key to change (e.g., 'workbench.colorTheme')"
            },
            "value": {
                "type": "STRING",
                "description": "The new value to set it to (e.g., 'Default Dark+', 'true')"
            }
        },
        "required": ["application", "key", "value"]
    },
    "handler": app_config_agent,
}
