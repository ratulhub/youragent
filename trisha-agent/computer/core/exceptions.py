class ComputerError(Exception):
    """Base class for all computer-related errors."""
    pass

class CapabilityNotSupportedError(ComputerError):
    """Raised when a requested capability is not supported by the current provider."""
    pass

class WindowNotFoundError(ComputerError):
    """Raised when a specific window cannot be found."""
    pass

class ProcessLaunchError(ComputerError):
    """Raised when an application or process fails to launch."""
    pass

class UIAutomationError(ComputerError):
    """Raised when a UI automation action (click, type, etc.) fails."""
    pass
