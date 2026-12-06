from typing import List, Optional
from ..core.models import Process, SystemInfo
import platform

class WindowsProcessManager:
    def __init__(self):
        try:
            import psutil
            self.psutil = psutil
        except ImportError:
            self.psutil = None

    def list_processes(self) -> List[Process]:
        if not self.psutil:
            # Fallback or stub if psutil is not available
            return []
            
        processes = []
        for p in self.psutil.process_iter(['pid', 'name', 'exe', 'cpu_percent', 'memory_info']):
            try:
                info = p.info
                mem_mb = info['memory_info'].rss / (1024 * 1024) if info.get('memory_info') else 0.0
                processes.append(Process(
                    pid=info['pid'],
                    name=info['name'],
                    executable=info['exe'],
                    cpu_percent=info['cpu_percent'] or 0.0,
                    memory_mb=mem_mb
                ))
            except (self.psutil.NoSuchProcess, self.psutil.AccessDenied, self.psutil.ZombieProcess):
                pass
        return processes

    def get_system_info(self) -> SystemInfo:
        os_name = platform.system()
        os_version = platform.version()
        architecture = platform.machine()
        hostname = platform.node()
        
        cpu_cores = 0
        total_memory_mb = 0.0
        
        if self.psutil:
            cpu_cores = self.psutil.cpu_count(logical=True) or 0
            mem = self.psutil.virtual_memory()
            total_memory_mb = mem.total / (1024 * 1024)
            
        return SystemInfo(
            os_name=os_name,
            os_version=os_version,
            architecture=architecture,
            cpu_cores=cpu_cores,
            total_memory_mb=total_memory_mb,
            hostname=hostname
        )

    def find_processes(self, query: str) -> List[Process]:
        if not self.psutil or not query:
            return []
            
        q = str(query).lower().strip()
        matched = []
        for p in self.list_processes():
            if str(p.pid) == q:
                matched.append(p)
            elif q in p.name.lower():
                matched.append(p)
            elif p.executable and q in p.executable.lower():
                matched.append(p)
        return matched

    def kill_process(self, pid_or_name, force: bool = False) -> bool:
        if not self.psutil:
            return False

        # If numeric PID
        try:
            pid = int(pid_or_name)
            try:
                p = self.psutil.Process(pid)
                if force:
                    p.kill()
                else:
                    p.terminate()
                return True
            except (self.psutil.NoSuchProcess, self.psutil.AccessDenied):
                return False
        except (ValueError, TypeError):
            pass

        # If process name
        name_query = str(pid_or_name).lower().strip()
        killed_any = False
        for proc in self.psutil.process_iter(['pid', 'name']):
            try:
                if proc.info['name'] and proc.info['name'].lower() == name_query:
                    if force:
                        proc.kill()
                    else:
                        proc.terminate()
                    killed_any = True
            except (self.psutil.NoSuchProcess, self.psutil.AccessDenied):
                continue
        return killed_any

    def get_network_info(self) -> dict:
        if not self.psutil:
            return {"interfaces": {}, "listening_ports": []}

        # Interfaces & IPs
        interfaces = {}
        try:
            addrs = self.psutil.net_if_addrs()
            for iface_name, addr_list in addrs.items():
                ips = []
                for a in addr_list:
                    # Filter AF_INET (IPv4)
                    if getattr(a, 'family', None) == 2:  # AF_INET
                        ips.append(a.address)
                if ips:
                    interfaces[iface_name] = ips
        except Exception:
            pass

        # Listening ports
        listening_ports = []
        try:
            conns = self.psutil.net_connections(kind='inet')
            for c in conns:
                if c.status == 'LISTEN':
                    proc_name = ""
                    if c.pid:
                        try:
                            proc_name = self.psutil.Process(c.pid).name()
                        except Exception:
                            pass
                    listening_ports.append({
                        "ip": c.laddr.ip if c.laddr else "",
                        "port": c.laddr.port if c.laddr else 0,
                        "pid": c.pid,
                        "process": proc_name,
                    })
        except Exception:
            pass

        return {
            "interfaces": interfaces,
            "listening_ports": listening_ports
        }

