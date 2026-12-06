"""
web_ui/ui_controller.py
The high-level UI controller bridging main.py's TrishaLive with TrishaWebWindow.
Implements the complete TrishaUI protocol as a drop-in replacement.
"""
from __future__ import annotations

import sys
import time
from typing import Callable, Optional

from PySide6.QtWidgets import QApplication

from .window import TrishaWebWindow


class _RootShim:
    """Shim allowing `ui.root.mainloop()` to run Qt's QApplication event loop."""

    def __init__(self, app: QApplication):
        self._app = app

    def mainloop(self):
        self._app.exec()

    def protocol(self, *_):
        pass


class TrishaHTMLUI:
    """
    Drop-in replacement for TrishaUI, rendering the exact custom HTML/CSS/JS interface
    with real-time system metrics, audio visualizer, and agent controls.
    """

    def __init__(self, face_path: str = "face.png", size=None):
        self._app = QApplication.instance() or QApplication(sys.argv)
        self._app.setStyle("Fusion")
        self._win = TrishaWebWindow(ui_controller=self, face_path=face_path)
        self.root = _RootShim(self._app)

        # State & callbacks
        self._muted: bool = False
        self._current_file: Optional[str] = None
        self._assistant_name: str = "Trisha"
        self._ready: bool = True

        # Callbacks assigned by main.py
        self.on_text_command: Optional[Callable[[str], None]] = None
        self.on_remote_clicked: Optional[Callable[[], Optional[str]]] = None
        self.on_interrupt: Optional[Callable[[], None]] = None
        self.on_voice_change: Optional[Callable[..., None]] = None
        self.on_audio_device_change: Optional[Callable[..., None]] = None
        self.get_plugins: Optional[Callable[[], list]] = None
        self.get_plugin_settings: Optional[Callable[[], dict]] = None
        self.request_say: Optional[Callable[[str], None]] = None

        # Wake word callbacks
        self.wake_is_ready: Optional[Callable[[], bool]] = None
        self.wake_get_state: Optional[Callable[[], dict]] = None
        self.on_wake_toggle: Optional[Callable[[bool], str]] = None
        self.on_wake_manual: Optional[Callable[[], None]] = None
        self.on_wake_install: Optional[Callable[[], tuple[bool, str]]] = None

        self._win.show()

    # ── Polyfill Properties used by main.py ───────────────────────────────────

    @property
    def muted(self) -> bool:
        return self._muted

    @muted.setter
    def muted(self, v: bool):
        self._muted = bool(v)
        self._win.mute_sig.emit(self._muted)
        self.write_log(f"SYS: Microphone {'muted' if self._muted else 'active'}.")

    @property
    def current_file(self) -> Optional[str]:
        return self._current_file

    @property
    def assistant_name(self) -> str:
        return self._assistant_name

    # ── Thread-Safe Action Methods ────────────────────────────────────────────

    def set_audio_level(self, level: float) -> None:
        """Feed a 0.0–1.0 live audio level to the HTML wave canvas visualizer."""
        try:
            self._win.audio_sig.emit(float(level))
        except Exception:
            pass

    def set_state(self, state: str, amp: float = 0.0) -> None:
        """Update the voice/assistant state: LISTENING, SPEAKING, THINKING, SLEEPING, IDLE."""
        try:
            self._win.state_sig.emit(str(state))
        except Exception:
            pass

    def write_log(self, text: str) -> None:
        """Append an entry into the Journal."""
        try:
            self._win.log_sig.emit(str(text))
        except Exception:
            pass

    def show_content(self, title: str, text: str) -> None:
        """Display an action/agent result or report in the on-screen panel/journal."""
        try:
            self._win.content_sig.emit(str(title), str(text))
        except Exception:
            pass

    def notify_phone_connected(self) -> None:
        self.write_log("SYS: Remote device connected.")

    def wait_for_api_key(self) -> None:
        """API key gate check."""
        while not self._ready:
            time.sleep(0.1)

    def prompt_reconfig(self) -> None:
        self.write_log("SYS: Authentication error — please verify API keys in config/api_keys.json.")

    def show_confirm(self, title: str, detail: str) -> None:
        self.write_log(f"SYS: [CONFIRM REQUIRED] {title} — {detail}")

    def hide_confirm(self) -> None:
        pass

    def show_camera_frame(self, img_bytes: bytes) -> None:
        pass

    def start_camera_stream(self) -> None:
        self.write_log("SYS: Camera stream started.")

    def stop_camera_stream(self) -> None:
        self.write_log("SYS: Camera stream stopped.")

    def start_speaking(self) -> None:
        self.set_state("SPEAKING")

    def stop_speaking(self) -> None:
        if not self.muted:
            self.set_state("LISTENING")
        else:
            self.set_state("IDLE")
