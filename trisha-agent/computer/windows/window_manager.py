import ctypes
from ctypes import wintypes
from typing import List, Optional
from ..core.models import Window, WindowState, Screen

user32 = ctypes.windll.user32
kernel32 = ctypes.windll.kernel32

WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_int, wintypes.HWND, wintypes.LPARAM)
MONITORENUMPROC = ctypes.WINFUNCTYPE(ctypes.c_int, wintypes.HMONITOR, wintypes.HDC, ctypes.POINTER(wintypes.RECT), wintypes.LPARAM)

# Configure API argtypes/restype
user32.EnumWindows.argtypes = [WNDENUMPROC, wintypes.LPARAM]
user32.EnumWindows.restype = wintypes.BOOL

user32.IsWindowVisible.argtypes = [wintypes.HWND]
user32.IsWindowVisible.restype = wintypes.BOOL

user32.IsIconic.argtypes = [wintypes.HWND]
user32.IsIconic.restype = wintypes.BOOL

user32.IsZoomed.argtypes = [wintypes.HWND]
user32.IsZoomed.restype = wintypes.BOOL

user32.GetWindowTextLengthW.argtypes = [wintypes.HWND]
user32.GetWindowTextLengthW.restype = ctypes.c_int

user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
user32.GetWindowTextW.restype = ctypes.c_int

user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
user32.GetWindowRect.restype = wintypes.BOOL

user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user32.GetWindowThreadProcessId.restype = wintypes.DWORD

user32.GetForegroundWindow.argtypes = []
user32.GetForegroundWindow.restype = wintypes.HWND

user32.SetForegroundWindow.argtypes = [wintypes.HWND]
user32.SetForegroundWindow.restype = wintypes.BOOL

user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
user32.ShowWindow.restype = wintypes.BOOL

user32.BringWindowToTop.argtypes = [wintypes.HWND]
user32.BringWindowToTop.restype = wintypes.BOOL

user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user32.PostMessageW.restype = wintypes.BOOL

user32.IsWindow.argtypes = [wintypes.HWND]
user32.IsWindow.restype = wintypes.BOOL

WM_CLOSE = 0x0010
SW_RESTORE = 9
SW_SHOW = 5
VK_MENU = 0x12
KEYEVENTF_KEYUP = 0x0002

class WindowsWindowManager:
    def __init__(self):
        self._ensure_desktop_access()

    def _ensure_desktop_access(self):
        """Ensure thread is attached to the interactive window station and desktop."""
        try:
            hwinsta = user32.OpenWindowStationW("WinSta0", False, 0x37F)
            if hwinsta:
                user32.SetProcessWindowStation(hwinsta)
                hdesk = user32.OpenDesktopW("default", 0, False, 0x1FF)
                if hdesk:
                    user32.SetThreadDesktop(hdesk)
        except Exception:
            pass

    def _get_window_info(self, hwnd: int) -> Optional[Window]:
        if not user32.IsWindow(hwnd):
            return None

        # Title
        length = user32.GetWindowTextLengthW(hwnd)
        title = ""
        if length > 0:
            buff = ctypes.create_unicode_buffer(length + 1)
            user32.GetWindowTextW(hwnd, buff, length + 1)
            title = buff.value.strip()

        # Bounds
        rect = wintypes.RECT()
        user32.GetWindowRect(hwnd, ctypes.byref(rect))
        bounds = {
            "x": rect.left,
            "y": rect.top,
            "width": max(0, rect.right - rect.left),
            "height": max(0, rect.bottom - rect.top)
        }

        # PID & app_name
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        process_id = pid.value if pid.value != 0 else None
        app_name = ""
        if process_id:
            try:
                import psutil
                app_name = psutil.Process(process_id).name()
            except Exception:
                pass

        # State
        if not user32.IsWindowVisible(hwnd):
            state = WindowState.HIDDEN
        elif user32.IsIconic(hwnd):
            state = WindowState.MINIMIZED
        elif user32.IsZoomed(hwnd):
            state = WindowState.MAXIMIZED
        else:
            state = WindowState.NORMAL

        active_hwnd = user32.GetForegroundWindow()
        is_active = (hwnd == active_hwnd)

        return Window(
            id=str(hwnd),
            title=title,
            app_name=app_name,
            is_active=is_active,
            state=state,
            bounds=bounds,
            process_id=process_id
        )

    def list_windows(self, include_hidden: bool = False) -> List[Window]:
        self._ensure_desktop_access()
        windows: List[Window] = []

        def enum_proc(hwnd, lparam):
            is_vis = user32.IsWindowVisible(hwnd)
            if not include_hidden and not is_vis:
                return 1

            length = user32.GetWindowTextLengthW(hwnd)
            if not include_hidden and length == 0:
                return 1

            win = self._get_window_info(hwnd)
            if win:
                if not include_hidden:
                    # Filter out zero-size windows or Windows internal overlays
                    if win.bounds["width"] > 0 and win.bounds["height"] > 0 and win.title:
                        windows.append(win)
                else:
                    windows.append(win)
            return 1

        cb = WNDENUMPROC(enum_proc)
        user32.EnumWindows(cb, 0)
        return windows

    def get_active_window(self) -> Optional[Window]:
        self._ensure_desktop_access()
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return None
        return self._get_window_info(hwnd)

    def _resolve_hwnd(self, window_id_or_title: str) -> Optional[int]:
        if not window_id_or_title:
            return None
            
        # Try parsing as integer HWND
        try:
            hwnd = int(str(window_id_or_title), 0)
            if user32.IsWindow(hwnd):
                return hwnd
        except (ValueError, TypeError):
            pass

        # Match against list of windows by title or app_name
        query = str(window_id_or_title).lower().strip()
        all_windows = self.list_windows(include_hidden=True)
        
        # 1. Exact title match
        for win in all_windows:
            if win.title.lower() == query:
                return int(win.id)
                
        # 2. Substring in title
        for win in all_windows:
            if query in win.title.lower():
                return int(win.id)

        # 3. Substring in app_name
        for win in all_windows:
            if win.app_name and query in win.app_name.lower():
                return int(win.id)

        return None

    def focus_window(self, window_id: str) -> bool:
        self._ensure_desktop_access()
        hwnd = self._resolve_hwnd(window_id)
        if not hwnd:
            return False

        try:
            # If minimized, restore it
            if user32.IsIconic(hwnd):
                user32.ShowWindow(hwnd, SW_RESTORE)
            else:
                user32.ShowWindow(hwnd, SW_SHOW)

            # Bring to foreground (using Alt key trick to bypass Windows focus lock)
            user32.keybd_event(VK_MENU, 0, 0, 0)
            user32.SetForegroundWindow(hwnd)
            user32.keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, 0)
            user32.BringWindowToTop(hwnd)
            return True
        except Exception:
            return False

    def close_window(self, window_id: str) -> bool:
        self._ensure_desktop_access()
        hwnd = self._resolve_hwnd(window_id)
        if not hwnd:
            return False

        try:
            res = user32.PostMessageW(hwnd, WM_CLOSE, 0, 0)
            return bool(res)
        except Exception:
            return False

    def get_screens(self) -> List[Screen]:
        self._ensure_desktop_access()
        screens: List[Screen] = []

        def enum_monitors(hmon, hdc, rect_ptr, lparam):
            r = rect_ptr.contents
            w = r.right - r.left
            h = r.bottom - r.top
            is_primary = (r.left == 0 and r.top == 0)
            screen_id = f"Screen_{len(screens) + 1}"
            screens.append(Screen(
                id=screen_id,
                width=w,
                height=h,
                is_primary=is_primary,
                scale_factor=1.0
            ))
            return 1

        cb = MONITORENUMPROC(enum_monitors)
        user32.EnumDisplayMonitors(None, None, cb, 0)
        
        if not screens:
            # Fallback to primary screen metrics
            w = user32.GetSystemMetrics(0)
            h = user32.GetSystemMetrics(1)
            screens.append(Screen(
                id="Primary",
                width=w if w > 0 else 1920,
                height=h if h > 0 else 1080,
                is_primary=True,
                scale_factor=1.0
            ))
        return screens

