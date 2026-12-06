from typing import List, Optional, Set
import subprocess

from ..core.provider import ComputerProvider
from ..core.models import Window, Process, Screen, SystemInfo, Application
from ..core.capabilities import Capability
from ..core.exceptions import ProcessLaunchError

from .window_manager import MacOSWindowManager
from .process_manager import MacOSProcessManager
from .ui_automation import MacOSUIAutomation
from .app_discovery import MacOSAppDiscovery
from .filesystem import MacOSFileSystemProvider

class MacOSProvider(ComputerProvider):
    def __init__(self):
        self._window_manager = MacOSWindowManager()
        self._process_manager = MacOSProcessManager()
        self._ui = MacOSUIAutomation()
        self._app_discovery = MacOSAppDiscovery()
        self._filesystem = MacOSFileSystemProvider()

        self._capabilities = {
            Capability.SYSTEM_INFO,
            Capability.PROCESS_MANAGEMENT,
            Capability.WINDOW_MANAGEMENT,
            Capability.UI_AUTOMATION,
            Capability.FILESYSTEM,
            Capability.TERMINAL_CONTROL,
        }

    @property
    def capabilities(self) -> Set[Capability]:
        return self._capabilities

    @property
    def filesystem(self) -> MacOSFileSystemProvider:
        return self._filesystem

    def get_system_info(self) -> SystemInfo:
        return self._process_manager.get_system_info()

    def get_screens(self) -> List[Screen]:
        return self._window_manager.get_screens()

    def list_applications(self) -> List[Application]:
        return self._app_discovery.list_applications()

    def list_windows(self) -> List[Window]:
        return self._window_manager.list_windows()

    def get_active_window(self) -> Optional[Window]:
        return self._window_manager.get_active_window()

    def focus_window(self, window_id: str) -> bool:
        return self._window_manager.focus_window(window_id)

    def close_window(self, window_id: str) -> bool:
        return self._window_manager.close_window(window_id)

    def click(self, x: Optional[int] = None, y: Optional[int] = None, button: str = "left", double: bool = False):
        self._ui.click(x, y, button, double)

    def move(self, x: int, y: int, duration: float = 0.2):
        self._ui.move(x, y, duration)

    def drag(self, x1: int, y1: int, x2: int, y2: int, duration: float = 0.5):
        self._ui.drag(x1, y1, x2, y2, duration)

    def scroll(self, direction: str = "down", amount: int = 3):
        self._ui.scroll(direction, amount)

    def type_text(self, text: str, delay: float = 0.0):
        self._ui.type_text(text, delay)

    def press_key(self, key: str):
        self._ui.press_key(key)

    def hotkey(self, *keys: str):
        self._ui.hotkey(*keys)

    def get_clipboard(self) -> str:
        return self._ui.get_clipboard()

    def set_clipboard(self, text: str) -> bool:
        return self._ui.set_clipboard(text)

    def list_processes(self) -> List[Process]:
        return self._process_manager.list_processes()

    def launch_app(self, app_path_or_name: str, *args) -> Process:
        try:
            # Check if open -a can launch app name on macOS
            if app_path_or_name.endswith(".app") or "/" not in app_path_or_name:
                cmd = ["open", "-a", app_path_or_name] + list(args)
            else:
                cmd = [app_path_or_name] + list(args)
            proc = subprocess.Popen(cmd)
            return Process(pid=proc.pid, name=app_path_or_name)
        except Exception as e:
            raise ProcessLaunchError(f"Failed to launch {app_path_or_name}: {e}")

    def kill_process(self, pid_or_name, force: bool = False) -> bool:
        return self._process_manager.kill_process(pid_or_name, force)

    def find_processes(self, query: str) -> List[Process]:
        return self._process_manager.find_processes(query)

    def get_network_info(self) -> dict:
        return self._process_manager.get_network_info()
