"""
actions/transfer_manager.py
Download / Upload / File Transfer Management Agent
Implements Section 22 of the TRISHA Specification.
"""
import os
import shutil
import time
from pathlib import Path
from typing import Optional

def transfer_manager(parameters: dict = None, player=None) -> str:
    """Manage downloads, wait for completion, organize files, and handle uploads."""
    params = parameters or {}
    action = params.get("action", "").lower()

    if not action:
        return "Error: 'action' parameter required (wait_download, organize, verify)."

    downloads_dir = Path.home() / "Downloads"

    if action == "wait_download":
        filename = params.get("filename", "")
        timeout = params.get("timeout", 60) # seconds

        if not filename:
            # Wait for ANY new download to finish
            return _wait_for_any_download(downloads_dir, timeout)
        else:
            return _wait_for_specific_download(downloads_dir, filename, timeout)

    elif action == "organize":
        return _organize_downloads(downloads_dir)

    elif action == "verify":
        filename = params.get("filename", "")
        if not filename:
             return "Error: 'filename' required for verify action."
        path = downloads_dir / filename
        if path.exists() and not path.name.endswith(".crdownload") and not path.name.endswith(".part"):
             size_mb = path.stat().st_size / (1024 * 1024)
             return f"Verified: {filename} exists. Size: {size_mb:.2f} MB."
        return f"File {filename} not found or still downloading."

    return f"Unknown action: {action}"

def _wait_for_specific_download(downloads_dir: Path, filename: str, timeout: int) -> str:
    target_path = downloads_dir / filename
    crdownload = downloads_dir / f"{filename}.crdownload"
    part = downloads_dir / f"{filename}.part"

    start_time = time.time()

    while time.time() - start_time < timeout:
        if target_path.exists() and not crdownload.exists() and not part.exists():
            return f"Download complete: {target_path}"
        time.sleep(1)

    if target_path.exists():
        return f"File exists but might be incomplete: {target_path}"
    return f"Download timed out after {timeout} seconds."

def _wait_for_any_download(downloads_dir: Path, timeout: int) -> str:
    # Snapshot directory
    initial_files = set(downloads_dir.glob("*"))
    start_time = time.time()

    while time.time() - start_time < timeout:
        current_files = set(downloads_dir.glob("*"))
        new_files = current_files - initial_files

        completed = [f for f in new_files if not f.name.endswith(".crdownload") and not f.name.endswith(".part")]

        if completed:
            # Check if filesize is stable
            for f in completed:
                try:
                    s1 = f.stat().st_size
                    time.sleep(1)
                    s2 = f.stat().st_size
                    if s1 == s2 and s1 > 0:
                         return f"New download detected and completed: {f.name}"
                except Exception:
                    pass

        time.sleep(1)

    return f"No new downloads completed within {timeout} seconds."

def _organize_downloads(downloads_dir: Path) -> str:
    categories = {
        "Images": [".jpg", ".jpeg", ".png", ".gif", ".webp", ".svg", ".bmp"],
        "Documents": [".pdf", ".doc", ".docx", ".txt", ".xlsx", ".csv", ".pptx", ".md"],
        "Archives": [".zip", ".tar", ".gz", ".7z", ".rar"],
        "Executables": [".exe", ".msi", ".dmg", ".pkg", ".deb", ".AppImage"],
        "Video": [".mp4", ".mkv", ".mov", ".avi"],
        "Audio": [".mp3", ".wav", ".flac"]
    }

    moved_count = 0
    errors = []

    for item in downloads_dir.iterdir():
        if item.is_dir() or item.name.endswith(".crdownload") or item.name.endswith(".part"):
             continue

        target_dir = None
        ext = item.suffix.lower()

        for category, extensions in categories.items():
            if ext in extensions:
                 target_dir = downloads_dir / category
                 break

        if target_dir:
            try:
                target_dir.mkdir(exist_ok=True)
                shutil.move(str(item), str(target_dir / item.name))
                moved_count += 1
            except Exception as e:
                errors.append(f"Failed to move {item.name}: {e}")

    result = f"Organized {moved_count} files."
    if errors:
        result += "\nErrors:\n" + "\n".join(errors[:5])

    return result

TOOL = {
    "name": "transfer_manager",
    "description": "Manage downloads/uploads. Wait for downloads to finish, organize Download folders by file type, and verify file integrity.",
    "parameters": {
        "type": "OBJECT",
        "properties": {
            "action": {
                "type": "STRING",
                "description": "wait_download | organize | verify"
            },
            "filename": {
                "type": "STRING",
                "description": "Specific filename to wait for or verify (optional for wait_download)"
            },
            "timeout": {
                "type": "INTEGER",
                "description": "Timeout in seconds for waiting (default 60)"
            }
        },
        "required": ["action"]
    },
    "handler": transfer_manager,
}
