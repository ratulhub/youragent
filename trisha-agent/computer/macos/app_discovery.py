import os
import glob
import subprocess
import shutil
from typing import List
from ..core.models import Application

class MacOSAppDiscovery:
    """Discovers installed applications on macOS via /Applications, Spotlight, and System Information."""

    def __init__(self):
        self.app_dirs = [
            "/Applications",
            "/System/Applications",
            "/System/Applications/Utilities",
            os.path.expanduser("~/Applications")
        ]

    def list_applications(self) -> List[Application]:
        apps = {}

        # 1. Scan /Applications folders
        for app_dir in self.app_dirs:
            if not os.path.exists(app_dir):
                continue
            for item in os.listdir(app_dir):
                if item.endswith(".app"):
                    app_name = item[:-4]
                    app_path = os.path.join(app_dir, item)
                    apps[app_name] = Application(
                        name=app_name,
                        install_path=app_path,
                        version=None,
                        publisher="Apple" if "/System/" in app_path else None
                    )

        # 2. Spotlight search fallback if mdfind is available
        mdfind = shutil.which("mdfind")
        if mdfind:
            try:
                cmd = [mdfind, "kMDItemKind == Application"]
                res = subprocess.run(cmd, capture_output=True, text=True, timeout=5)
                if res.returncode == 0:
                    for line in res.stdout.splitlines():
                        line = line.strip()
                        if line.endswith(".app"):
                            app_name = os.path.splitext(os.path.basename(line))[0]
                            if app_name not in apps:
                                apps[app_name] = Application(
                                    name=app_name,
                                    install_path=line,
                                    version=None,
                                    publisher=None
                                )
            except Exception:
                pass

        return sorted(list(apps.values()), key=lambda app: app.name.lower())
