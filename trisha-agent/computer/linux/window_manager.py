import subprocess
import shutil
from typing import List, Optional
from ..core.models import Window, WindowState, Screen

class LinuxWindowManager:
    """Linux Window Manager supporting wmctrl, xdotool, and xrandr."""

    def __init__(self):
        self.wmctrl = shutil.which("wmctrl")
        self.xdotool = shutil.which("xdotool")
        self.xrandr = shutil.which("xrandr")

    def list_windows(self, include_hidden: bool = False) -> List[Window]:
        windows: List[Window] = []
        if not self.wmctrl:
            return windows

        try:
            # wmctrl -lG -p lists: wid desktop pid x y w h host title
            res = subprocess.run([self.wmctrl, "-lG", "-p"], capture_output=True, text=True, timeout=3)
            if res.returncode == 0:
                for line in res.stdout.strip().splitlines():
                    parts = line.split(None, 8)
                    if len(parts) >= 9:
                        wid = parts[0]
                        pid = int(parts[2]) if parts[2].isdigit() else None
                        x = int(parts[3]) if parts[3].lstrip('-').isdigit() else 0
                        y = int(parts[4]) if parts[4].lstrip('-').isdigit() else 0
                        w = int(parts[5]) if parts[5].isdigit() else 0
                        h = int(parts[6]) if parts[6].isdigit() else 0
                        title = parts[8].strip()

                        if not include_hidden and (w <= 0 or h <= 0 or not title):
                            continue

                        windows.append(Window(
                            id=wid,
                            title=title,
                            app_name="",
                            is_active=False,
                            state=WindowState.NORMAL,
                            bounds={"x": x, "y": y, "width": w, "height": h},
                            process_id=pid
                        ))
        except Exception:
            pass
        return windows

    def get_active_window(self) -> Optional[Window]:
        if self.xdotool:
            try:
                res = subprocess.run([self.xdotool, "getactivewindow"], capture_output=True, text=True, timeout=2)
                if res.returncode == 0:
                    wid = hex(int(res.stdout.strip()))
                    for win in self.list_windows(include_hidden=True):
                        if win.id.lower() == wid.lower():
                            win.is_active = True
                            return win
            except Exception:
                pass
        return None

    def focus_window(self, window_id: str) -> bool:
        if self.wmctrl:
            try:
                res = subprocess.run([self.wmctrl, "-i", "-a", window_id], capture_output=True, timeout=2)
                return res.returncode == 0
            except Exception:
                pass

        if self.xdotool:
            try:
                res = subprocess.run([self.xdotool, "windowactivate", window_id], capture_output=True, timeout=2)
                return res.returncode == 0
            except Exception:
                pass
        return False

    def close_window(self, window_id: str) -> bool:
        if self.wmctrl:
            try:
                res = subprocess.run([self.wmctrl, "-i", "-c", window_id], capture_output=True, timeout=2)
                return res.returncode == 0
            except Exception:
                pass

        if self.xdotool:
            try:
                res = subprocess.run([self.xdotool, "windowclose", window_id], capture_output=True, timeout=2)
                return res.returncode == 0
            except Exception:
                pass
        return False

    def get_screens(self) -> List[Screen]:
        screens: List[Screen] = []
        if self.xrandr:
            try:
                res = subprocess.run([self.xrandr, "--current"], capture_output=True, text=True, timeout=2)
                if res.returncode == 0:
                    idx = 1
                    for line in res.stdout.splitlines():
                        if " connected " in line:
                            is_primary = "primary" in line
                            parts = line.split()
                            for part in parts:
                                if "x" in part and "+" in part:
                                    res_str = part.split("+")[0]
                                    w, h = map(int, res_str.split("x"))
                                    screens.append(Screen(
                                        id=f"Screen_{idx}",
                                        width=w,
                                        height=h,
                                        is_primary=is_primary,
                                        scale_factor=1.0
                                    ))
                                    idx += 1
                                    break
            except Exception:
                pass

        if not screens:
            screens.append(Screen(id="Primary", width=1920, height=1080, is_primary=True, scale_factor=1.0))
        return screens
