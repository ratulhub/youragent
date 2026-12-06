import os
import glob
from typing import List
from ..core.models import Application

class LinuxAppDiscovery:
    """Discovers installed applications on Linux by parsing .desktop files."""

    def __init__(self):
        self.desktop_dirs = [
            "/usr/share/applications",
            "/usr/local/share/applications",
            os.path.expanduser("~/.local/share/applications"),
            "/var/lib/flatpak/exports/share/applications",
            os.path.expanduser("~/.local/share/flatpak/exports/share/applications"),
            "/snap/bin"
        ]

    def list_applications(self) -> List[Application]:
        apps = {}

        for dir_path in self.desktop_dirs:
            if not os.path.exists(dir_path):
                continue

            for desktop_file in glob.glob(os.path.join(dir_path, "*.desktop")):
                try:
                    name = None
                    exec_cmd = None
                    version = None
                    nodisplay = False

                    with open(desktop_file, "r", encoding="utf-8", errors="ignore") as f:
                        for line in f:
                            line = line.strip()
                            if line == "[Desktop Entry]":
                                in_entry = True
                            elif line.startswith("[") and line.endswith("]"):
                                in_entry = False
                            elif in_entry:
                                if line.startswith("Name=") and not name:
                                    name = line.split("=", 1)[1].strip()
                                elif line.startswith("Exec=") and not exec_cmd:
                                    exec_cmd = line.split("=", 1)[1].strip()
                                elif line.startswith("Version="):
                                    version = line.split("=", 1)[1].strip()
                                elif line.startswith("NoDisplay=true"):
                                    nodisplay = True

                    if name and exec_cmd and not nodisplay:
                        # Clean exec string (remove %u, %f flags)
                        exec_clean = exec_cmd.split("%")[0].strip()
                        if name not in apps:
                            apps[name] = Application(
                                name=name,
                                install_path=exec_clean,
                                version=version,
                                publisher=None
                            )
                except Exception:
                    continue

        return sorted(list(apps.values()), key=lambda app: app.name.lower())
