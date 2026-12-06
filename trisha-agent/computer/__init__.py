import platform
from .core.provider import ComputerProvider

# Maintain a singleton instance of the provider
_provider_instance: ComputerProvider = None

def get_computer_provider() -> ComputerProvider:
    """
    Detects the current operating system and returns the appropriate 
    ComputerProvider instance.
    """
    global _provider_instance
    if _provider_instance is not None:
        return _provider_instance

    system = platform.system().lower()
    
    if system == 'windows':
        from .windows.provider import WindowsProvider
        _provider_instance = WindowsProvider()
    elif system == 'darwin':
        from .macos.provider import MacOSProvider
        _provider_instance = MacOSProvider()
    elif system == 'linux':
        from .linux.provider import LinuxProvider
        _provider_instance = LinuxProvider()
    else:
        raise RuntimeError(f"Unsupported operating system: {system}")
        
    return _provider_instance
