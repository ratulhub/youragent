import winreg
from typing import List
from ..core.models import Application

class WindowsAppDiscovery:
    def __init__(self):
        pass

    def list_applications(self) -> List[Application]:
        apps = {}
        
        # Keys to check for installed applications
        registry_keys = [
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
            (winreg.HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall")
        ]
        
        for root_key, sub_key in registry_keys:
            try:
                with winreg.OpenKey(root_key, sub_key) as key:
                    for i in range(winreg.QueryInfoKey(key)[0]):
                        try:
                            subkey_name = winreg.EnumKey(key, i)
                            with winreg.OpenKey(key, subkey_name) as subkey:
                                try:
                                    name = winreg.QueryValueEx(subkey, "DisplayName")[0]
                                except OSError:
                                    continue
                                
                                # Skip system components and updates
                                if not name or name.startswith("KB") or "Update" in name or "Redistributable" in name:
                                    continue
                                    
                                try:
                                    install_path = winreg.QueryValueEx(subkey, "InstallLocation")[0]
                                    if not install_path:
                                        install_path = None
                                except OSError:
                                    install_path = None
                                    
                                try:
                                    version = winreg.QueryValueEx(subkey, "DisplayVersion")[0]
                                except OSError:
                                    version = None
                                    
                                try:
                                    publisher = winreg.QueryValueEx(subkey, "Publisher")[0]
                                except OSError:
                                    publisher = None
                                    
                                if name not in apps:
                                    apps[name] = Application(
                                        name=name,
                                        install_path=install_path,
                                        version=version,
                                        publisher=publisher
                                    )
                        except OSError:
                            pass
            except OSError:
                pass
                
        # Sort apps alphabetically by name
        return sorted(list(apps.values()), key=lambda app: app.name.lower())
