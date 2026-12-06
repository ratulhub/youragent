from dataclasses import dataclass, field
from typing import Optional, List, Dict, Any
from enum import Enum

class WindowState(str, Enum):
    MINIMIZED = "minimized"
    MAXIMIZED = "maximized"
    NORMAL = "normal"
    HIDDEN = "hidden"

@dataclass
class Window:
    id: str
    title: str
    app_name: str
    is_active: bool
    state: WindowState
    bounds: Dict[str, int] = field(default_factory=lambda: {"x": 0, "y": 0, "width": 0, "height": 0})
    process_id: Optional[int] = None

@dataclass
class Process:
    pid: int
    name: str
    executable: Optional[str] = None
    cpu_percent: float = 0.0
    memory_mb: float = 0.0

@dataclass
class Screen:
    id: str
    width: int
    height: int
    is_primary: bool
    scale_factor: float = 1.0

@dataclass
class SystemInfo:
    os_name: str
    os_version: str
    architecture: str
    cpu_cores: int
    total_memory_mb: float
    hostname: str

@dataclass
class Application:
    name: str
    install_path: Optional[str] = None
    version: Optional[str] = None
    publisher: Optional[str] = None
