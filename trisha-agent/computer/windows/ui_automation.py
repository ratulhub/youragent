import ctypes
from ctypes import wintypes
import time
from ..core.exceptions import UIAutomationError

user32 = ctypes.windll.user32
kernel32 = ctypes.windll.kernel32

CF_UNICODETEXT = 13
GHND = 0x0042

kernel32.GlobalAlloc.argtypes = [wintypes.UINT, ctypes.c_size_t]
kernel32.GlobalAlloc.restype = wintypes.HGLOBAL

kernel32.GlobalLock.argtypes = [wintypes.HGLOBAL]
kernel32.GlobalLock.restype = ctypes.c_void_p

kernel32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
kernel32.GlobalUnlock.restype = wintypes.BOOL

user32.OpenClipboard.argtypes = [wintypes.HWND]
user32.OpenClipboard.restype = wintypes.BOOL

user32.CloseClipboard.argtypes = []
user32.CloseClipboard.restype = wintypes.BOOL

user32.EmptyClipboard.argtypes = []
user32.EmptyClipboard.restype = wintypes.BOOL

user32.GetClipboardData.argtypes = [wintypes.UINT]
user32.GetClipboardData.restype = wintypes.HANDLE

user32.SetClipboardData.argtypes = [wintypes.UINT, wintypes.HANDLE]
user32.SetClipboardData.restype = wintypes.HANDLE

class WindowsUIAutomation:
    def __init__(self):
        try:
            import pyautogui
            self.pyautogui = pyautogui
            self.pyautogui.FAILSAFE = True
            self.pyautogui.PAUSE = 0.05
        except ImportError:
            self.pyautogui = None

        try:
            import pyperclip
            self.pyperclip = pyperclip
        except ImportError:
            self.pyperclip = None

    def click(self, x: int = None, y: int = None, button: str = "left", double: bool = False):
        if not self.pyautogui:
            raise UIAutomationError("pyautogui is not installed")
        try:
            clicks = 2 if double else 1
            if x is not None and y is not None:
                self.pyautogui.click(x=x, y=y, button=button, clicks=clicks)
            else:
                self.pyautogui.click(button=button, clicks=clicks)
        except Exception as e:
            raise UIAutomationError(f"Click failed: {e}")

    def move(self, x: int, y: int, duration: float = 0.2):
        if not self.pyautogui:
            raise UIAutomationError("pyautogui is not installed")
        try:
            self.pyautogui.moveTo(x=x, y=y, duration=duration)
        except Exception as e:
            raise UIAutomationError(f"Mouse move failed: {e}")

    def drag(self, x1: int, y1: int, x2: int, y2: int, duration: float = 0.5):
        if not self.pyautogui:
            raise UIAutomationError("pyautogui is not installed")
        try:
            self.pyautogui.moveTo(x1, y1, duration=0.2)
            self.pyautogui.dragTo(x2, y2, duration=duration, button="left")
        except Exception as e:
            raise UIAutomationError(f"Mouse drag failed: {e}")

    def scroll(self, direction: str = "down", amount: int = 3):
        if not self.pyautogui:
            raise UIAutomationError("pyautogui is not installed")
        try:
            vertical = direction in ("up", "down")
            clicks = amount if direction in ("up", "right") else -amount
            if vertical:
                self.pyautogui.scroll(clicks)
            else:
                self.pyautogui.hscroll(clicks)
        except Exception as e:
            raise UIAutomationError(f"Scroll failed: {e}")

    def type_text(self, text: str, delay: float = 0.0):
        if not self.pyautogui:
            raise UIAutomationError("pyautogui is not installed")
        try:
            self.pyautogui.write(text, interval=delay)
        except Exception as e:
            raise UIAutomationError(f"Type text failed: {e}")

    def press_key(self, key: str):
        if not self.pyautogui:
            raise UIAutomationError("pyautogui is not installed")
        try:
            self.pyautogui.press(key)
        except Exception as e:
            raise UIAutomationError(f"Press key failed: {e}")

    def hotkey(self, *keys: str):
        if not self.pyautogui:
            raise UIAutomationError("pyautogui is not installed")
        try:
            self.pyautogui.hotkey(*keys)
        except Exception as e:
            raise UIAutomationError(f"Hotkey failed: {e}")

    def get_clipboard(self) -> str:
        """Read text from clipboard using native Win32 API with fallback."""
        for _ in range(3):
            if user32.OpenClipboard(None):
                try:
                    hMem = user32.GetClipboardData(CF_UNICODETEXT)
                    if not hMem:
                        return ""
                    pMem = kernel32.GlobalLock(hMem)
                    if not pMem:
                        return ""
                    try:
                        return ctypes.c_wchar_p(pMem).value or ""
                    finally:
                        kernel32.GlobalUnlock(hMem)
                finally:
                    user32.CloseClipboard()
            time.sleep(0.05)

        if self.pyperclip:
            try:
                return self.pyperclip.paste()
            except Exception:
                pass
        return ""

    def set_clipboard(self, text: str) -> bool:
        """Write text to clipboard using native Win32 API with fallback."""
        for _ in range(3):
            if user32.OpenClipboard(None):
                try:
                    if not user32.EmptyClipboard():
                        continue
                    encoded = (text + "\0").encode("utf-16le")
                    size = len(encoded)
                    hMem = kernel32.GlobalAlloc(GHND, size)
                    if not hMem:
                        return False
                    pMem = kernel32.GlobalLock(hMem)
                    if not pMem:
                        return False
                    ctypes.memmove(pMem, encoded, size)
                    kernel32.GlobalUnlock(hMem)
                    if not user32.SetClipboardData(CF_UNICODETEXT, hMem):
                        return False
                    return True
                finally:
                    user32.CloseClipboard()
            time.sleep(0.05)

        if self.pyperclip:
            try:
                self.pyperclip.copy(text)
                return True
            except Exception:
                pass
        return False

