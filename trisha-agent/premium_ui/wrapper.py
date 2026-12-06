"""
premium_ui/wrapper.py
Shim interface mirroring the old `TrishaUI` API to allow drop-in
replacement of the massive `ui.py` with our new modular Premium Frontend.
"""
from typing import Callable, Optional
import sys
from PySide6.QtWidgets import QApplication
from .main_window import TrishaMainWindow

class _RootShim:
    def __init__(self, app: QApplication):
        self._app = app
    def mainloop(self):
        self._app.exec()
    def protocol(self, *_):
        pass

class PremiumTrishaUI:
    """Drop-in replacement for the original TrishaUI."""
    def __init__(self, face_path: str = None, size=None):
        self._app = QApplication.instance() or QApplication(sys.argv)
        self._app.setStyle("Fusion")
        self._win = TrishaMainWindow()
        self.root = _RootShim(self._app)

        # State vars replacing old properties
        self._muted = False
        self._current_file = None
        self._on_text_command = None

        # Bind events from the new composer
        self._win.composer.btn_send.clicked.connect(self._handle_send)
        self._win.composer.input_field.returnPressed.connect(self._handle_send)

        self._win.show()

    def _handle_send(self):
        text = self._win.composer.input_field.text().strip()
        if text and self._on_text_command:
            self._win.chat.add_message(text, is_user=True)
            self._win.composer.input_field.clear()
            self._on_text_command(text)

    # ── Polyfill Properties used by main.py ────────────────────────────────
    @property
    def muted(self) -> bool:
        return self._muted

    @muted.setter
    def muted(self, v: bool):
        self._muted = v

    @property
    def current_file(self) -> Optional[str]:
        return self._current_file

    @property
    def on_text_command(self):
        return self._on_text_command

    @on_text_command.setter
    def on_text_command(self, cb):
        self._on_text_command = cb

    # Stubs for other callbacks (Voice, Device change, etc.)
    @property
    def on_remote_clicked(self): return lambda *a: None
    @on_remote_clicked.setter
    def on_remote_clicked(self, cb): pass

    @property
    def on_interrupt(self): return lambda *a: None
    @on_interrupt.setter
    def on_interrupt(self, cb): pass

    @property
    def on_voice_change(self): return lambda *a: None
    @on_voice_change.setter
    def on_voice_change(self, cb): pass

    @property
    def on_audio_device_change(self): return lambda *a: None
    @on_audio_device_change.setter
    def on_audio_device_change(self, cb): pass

    # ── UI Command Methods ───────────────────────────────────────────────
    def wait_for_api_key(self):
        pass

    def apply_state(self, state: str, amp: float = 0.0):
        self.set_state(state, amp)

    def set_state(self, state: str, amp: float = 0.0):
        # Map main.py states to Visualizer states
        mode_map = {
            "IDLE": "IDLE",
            "SLEEPING": "PAUSED",
            "LISTENING": "LISTENING",
            "THINKING": "THINKING",
            "SPEAKING": "SPEAKING",
            "ERROR": "ERROR"
        }
        self._win.set_agent_status(mode_map.get(state, "IDLE"), state, amp)

    def write_log(self, msg: str):
        # We no longer display raw debug logs on the Premium UI.
        # However, we can push specific updates to chat.
        if msg.startswith("SYS:"):
            from PySide6.QtCore import QTimer
            QTimer.singleShot(0, lambda: self._win.lbl_status.setText(msg[5:]))

    def set_camera_frame(self, frame, detection_result=None):
        pass # Optional extension for vision panel

    def update_volume(self, value: float):
        self.set_state("LISTENING", value)

    def prompt_reconfig(self):
        self._win.chat.add_message("API Key invalid or missing. Please configure it in Settings.", is_user=False)

    def show_confirm(self, title: str, detail: str) -> None:
        self._win.chat.add_message(f"CONFIRMATION REQUIRED: {title} - {detail}\nPlease respond 'yes' to proceed.", is_user=False)

    def hide_confirm(self):
        pass  # We don't have a blocking overlay to hide in Premium mode

