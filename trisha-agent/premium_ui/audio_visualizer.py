"""
premium_ui/audio_visualizer.py
Trisha Super Premium Audio Visualizer.
Uses extremely thin ribbons, bezier splines, and fluid micro-amplitude motion.
Replaces typical bars/waveforms with an organic, fast, GPU-friendly rendering.
"""
import math
import random
import time
from PySide6.QtWidgets import QWidget
from PySide6.QtCore import Qt, QTimer, QPointF
from PySide6.QtGui import QPainter, QPainterPath, QColor, QPen, QBrush

class FlowingVisualizer(QWidget):
    """
    Organic bezier-spline ribbon visualizer indicating Trisha's audio state.
    """
    def __init__(self, parent=None):
        super().__init__(parent)
        self.setAttribute(Qt.WidgetAttribute.WA_OpaquePaintEvent, False)

        # Audio / State
        self.mode = "IDLE"   # IDLE, LISTENING, THINKING, SPEAKING, ERROR
        self.amplitude = 0.0 # 0.0 to 1.0 incoming
        self._disp_amp = 0.0 # Smoothed amplitude

        # Ribbon dynamics
        self._num_ribbons = 6
        self._points_per_ribbon = 24
        self._phase = 0.0

        # Color palette (Light mode primary)
        self._base_color = QColor("#18181B")
        self._accent_color = QColor("#0284c7")

        # Start render pulse
        self._timer = QTimer(self)
        self._timer.timeout.connect(self.update_animation)
        self._timer.start(16)  # ~60 fps

    def set_state(self, mode: str, amplitude: float = 0.0):
        self.mode = mode
        self.amplitude = amplitude

    def set_colors(self, base_hex: str, accent_hex: str):
        self._base_color = QColor(base_hex)
        self._accent_color = QColor(accent_hex)

    def update_animation(self):
        # State-driven physics
        target_amp = 0.0
        speed = 1.0

        if self.mode == "IDLE":
            target_amp = 0.05
            speed = 0.5
        elif self.mode == "LISTENING":
            target_amp = 0.15 + (self.amplitude * 0.4)
            speed = 1.5 + (self.amplitude * 2.0)
        elif self.mode == "THINKING":
            target_amp = 0.25
            speed = 0.8
        elif self.mode == "SPEAKING":
            target_amp = 0.3 + (self.amplitude * 0.7)
            speed = 2.5 + (self.amplitude * 3.0)
        elif self.mode == "ERROR":
            target_amp = 0.02
            speed = 0.2

        # Smooth interpolation
        self._disp_amp += (target_amp - self._disp_amp) * 0.15
        self._phase += 0.03 * speed

        self.update() # trigger paint event

    def paintEvent(self, event):
        painter = QPainter(self)
        painter.setRenderHint(QPainter.RenderHint.Antialiasing)

        w = self.width()
        h = self.height()
        cy = h / 2.0

        if w <= 0 or h <= 0:
            return

        # Render background (transparent/canvas)
        painter.fillRect(event.rect(), Qt.GlobalColor.transparent)

        # Ribbon rendering
        # Draw multiple bezier curves overlaying each other
        for r_i in range(self._num_ribbons):
            path = QPainterPath()

            # Ribbon specific properties
            ribbon_offset = r_i * 0.5         # phase offset
            freq = 2.0 + (r_i * 0.5)          # spatial frequency
            amp_mod = 1.0 - (r_i * 0.1)       # amplitude decays for inner ribbons

            # Subtly shift color per ribbon to create depth
            alpha = int(255 * (0.8 - (r_i * 0.1)))
            if self.mode == "ERROR":
                c = QColor("#e11d48")
            elif self.mode in ["LISTENING", "SPEAKING"] and r_i % 2 == 1:
                c = QColor(self._accent_color)
            else:
                c = QColor(self._base_color)

            c.setAlpha(alpha)

            # Extremely thin stroke
            pen_width = 1.2 if r_i == 0 else 0.8
            pen = QPen(c, pen_width)
            pen.setCapStyle(Qt.PenCapStyle.RoundCap)
            painter.setPen(pen)

            # Generate spline points
            points = []
            segment_w = w / (self._points_per_ribbon - 1)

            for i in range(self._points_per_ribbon):
                x = i * segment_w
                # Sine wave mixed with noise/phase
                nx = x / w

                # Combine two sine waves for organic look
                wave1 = math.sin((nx * math.pi * freq) + self._phase + ribbon_offset)
                wave2 = math.cos((nx * math.pi * (freq * 0.5)) - (self._phase * 1.2) + ribbon_offset)

                # Envelope: maximum amplitude at center, fading out at edges
                envelope = math.sin(nx * math.pi)

                y_offset = (wave1 + (wave2 * 0.5)) * h * 0.4 * self._disp_amp * amp_mod * envelope
                y = cy + y_offset
                points.append(QPointF(x, y))

            # Bezier spline interpolation
            path.moveTo(points[0])
            for i in range(1, len(points) - 1):
                p_c = points[i]
                p_n = points[i+1]
                mid_x = (p_c.x() + p_n.x()) / 2.0
                mid_y = (p_c.y() + p_n.y()) / 2.0
                path.quadTo(p_c.x(), p_c.y(), mid_x, mid_y)

            path.lineTo(points[-1])
            painter.drawPath(path)
