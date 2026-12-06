from abc import ABC, abstractmethod
from typing import List, Optional, Set
from .models import Window, Process, Screen, SystemInfo, Application
from .capabilities import Capability
from .exceptions import CapabilityNotSupportedError
from .filesystem import FileSystemProvider

class ComputerProvider(ABC):
    """Abstract base class for platform-specific computer implementations."""
    
    @property
    @abstractmethod
    def capabilities(self) -> Set[Capability]:
        """Returns the set of capabilities supported by this provider."""
        pass
        
    def check_capability(self, capability: Capability):
        if capability not in self.capabilities:
            raise CapabilityNotSupportedError(f"Capability {capability} is not supported by {self.__class__.__name__}")
            
    @property
    @abstractmethod
    def filesystem(self) -> FileSystemProvider:
        """Returns the filesystem provider."""
        pass

    # ==========================================
    # System Info
    # ==========================================
    @abstractmethod
    def get_system_info(self) -> SystemInfo:
        pass
        
    @abstractmethod
    def get_screens(self) -> List[Screen]:
        pass
        
    @abstractmethod
    def list_applications(self) -> List[Application]:
        """Returns a list of installed applications."""
        pass

    # ==========================================
    # Window Management
    # ==========================================
    @abstractmethod
    def list_windows(self) -> List[Window]:
        pass

    @abstractmethod
    def get_active_window(self) -> Optional[Window]:
        pass

    @abstractmethod
    def focus_window(self, window_id: str) -> bool:
        pass

    @abstractmethod
    def close_window(self, window_id: str) -> bool:
        pass

    # ==========================================
    # UI Automation
    # ==========================================
    @abstractmethod
    def click(self, x: Optional[int] = None, y: Optional[int] = None, button: str = "left", double: bool = False):
        pass
        
    @abstractmethod
    def type_text(self, text: str, delay: float = 0.0):
        pass
        
    @abstractmethod
    def press_key(self, key: str):
        pass

    @abstractmethod
    def hotkey(self, *keys: str):
        pass
        
    @abstractmethod
    def get_clipboard(self) -> str:
        pass

    @abstractmethod
    def set_clipboard(self, text: str):
        pass

    # ==========================================
    # Process Management
    # ==========================================
    @abstractmethod
    def list_processes(self) -> List[Process]:
        pass

    @abstractmethod
    def launch_app(self, app_path_or_name: str, *args) -> Process:
        pass

    @abstractmethod
    def kill_process(self, pid: int) -> bool:
        pass

    def find_processes(self, query: str) -> List[Process]:
        q = str(query).lower().strip()
        matched = []
        for p in self.list_processes():
            if str(p.pid) == q or q in p.name.lower():
                matched.append(p)
            elif p.executable and q in p.executable.lower():
                matched.append(p)
        return matched

    def get_network_info(self) -> dict:
        return {"interfaces": {}, "listening_ports": []}

