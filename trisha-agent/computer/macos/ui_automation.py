import subprocess
from ..core.exceptions import UIAutomationError

class MacOSUIAutomation:
    """macOS UI Automation using pyautogui, pyperclip, and AppleScript (osascript)."""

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
        if self.pyautogui:
            try:
                clicks = 2 if double else 1
                if x is not None and y is not None:
                    self.pyautogui.click(x=x, y=y, button=button, clicks=clicks)
                else:
                    self.pyautogui.click(button=button, clicks=clicks)
                return
            except Exception as e:
                raise UIAutomationError(f"Click failed: {e}")

        # AppleScript fallback for clicking
        if x is not None and y is not None:
            script = f'tell application "System Events" to click at {{{x}, {y}}}'
            try:
                subprocess.run(["osascript", "-e", script], check=True)
                return
            except Exception as e:
                raise UIAutomationError(f"osascript click failed: {e}")

        raise UIAutomationError("Click unavailable")

    def move(self, x: int, y: int, duration: float = 0.2):
        if self.pyautogui:
            try:
                self.pyautogui.moveTo(x=x, y=y, duration=duration)
                return
            except Exception as e:
                raise UIAutomationError(f"Mouse move failed: {e}")

    def drag(self, x1: int, y1: int, x2: int, y2: int, duration: float = 0.5):
        if self.pyautogui:
            try:
                self.pyautogui.moveTo(x1, y1, duration=0.2)
                self.pyautogui.dragTo(x2, y2, duration=duration, button="left")
                return
            except Exception as e:
                raise UIAutomationError(f"Mouse drag failed: {e}")

    def scroll(self, direction: str = "down", amount: int = 3):
        if self.pyautogui:
            try:
                clicks = amount if direction in ("up", "right") else -amount
                if direction in ("up", "down"):
                    self.pyautogui.scroll(clicks)
                else:
                    self.pyautogui.hscroll(clicks)
                return
            except Exception as e:
                raise UIAutomationError(f"Scroll failed: {e}")

    def type_text(self, text: str, delay: float = 0.0):
        if self.pyautogui:
            try:
                self.pyautogui.write(text, interval=delay)
                return
            except Exception:
                pass

        # osascript fallback
        script = f'tell application "System Events" to keystroke "{text}"'
        try:
            subprocess.run(["osascript", "-e", script], check=True)
            return
        except Exception as e:
            raise UIAutomationError(f"Type text failed: {e}")

    def press_key(self, key: str):
        if self.pyautogui:
            try:
                self.pyautogui.press(key)
                return
            except Exception:
                pass

        script = f'tell application "System Events" to key code {key}'
        try:
            subprocess.run(["osascript", "-e", script], check=True)
        except Exception as e:
            raise UIAutomationError(f"Press key failed: {e}")

    def hotkey(self, *keys: str):
        if self.pyautogui:
            try:
                self.pyautogui.hotkey(*keys)
                return
            except Exception:
                pass
        raise UIAutomationError("Hotkey failed")

    def get_clipboard(self) -> str:
        if self.pyperclip:
            try:
                return self.pyperclip.paste()
            except Exception:
                pass

        # pbpaste fallback
        try:
            res = subprocess.run(["pbpaste"], capture_output=True, text=True, timeout=2)
            if res.returncode == 0:
                return res.stdout
        except Exception:
            pass
        return ""

    def set_clipboard(self, text: str) -> bool:
        if self.pyperclip:
            try:
                self.pyperclip.copy(text)
                return True
            except Exception:
                pass

        # pbcopy fallback
        try:
            p = subprocess.Popen(["pbcopy"], stdin=subprocess.PIPE, text=True)
            p.communicate(input=text, timeout=2)
            return True
        except Exception:
            pass
        return False
