from enum import Enum, auto

class Capability(Enum):
    UI_AUTOMATION = auto()
    WINDOW_MANAGEMENT = auto()
    PROCESS_MANAGEMENT = auto()
    SYSTEM_INFO = auto()
    TERMINAL_CONTROL = auto()
    FILESYSTEM = auto()
    BROWSER_CONTROL = auto()
