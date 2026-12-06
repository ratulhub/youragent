"""
premium_ui/task_visualizer.py
Elegant Multi-step Task Timeline Visualization.
Replaces technical output with clean, user-friendly task graphs.
Implements Sections 10 and 11.
"""
from PySide6.QtWidgets import QWidget, QVBoxLayout, QLabel, QHBoxLayout, QFrame
from PySide6.QtCore import Qt, QSize
from PySide6.QtGui import QFont, QColor, QPainter, QPen

class TaskDot(QWidget):
    """Subtle marker for a step: Pending, Running, Success, Failed."""
    def __init__(self, state="P", parent=None):
        super().__init__(parent)
        self.setFixedSize(16, 16)
        self.state = state  # "P" (pending), "R" (running), "S" (success), "F" (failed), "X" (skipped)

    def set_state(self, state: str):
        self.state = state
        self.update()

    def paintEvent(self, event):
        p = QPainter(self)
        p.setRenderHint(QPainter.RenderHint.Antialiasing)

        color_map = {
            "P": QColor("#e2e8f0"),  # light gray
            "R": QColor("#3b82f6"),  # blue
            "S": QColor("#10b981"),  # green
            "F": QColor("#ef4444"),  # red
            "X": QColor("#cbd5e1")   # muted gray
        }
        c = color_map.get(self.state, QColor("#e2e8f0"))

        if self.state in ("P", "X"):
            p.setPen(QPen(c, 2))
            p.drawEllipse(2, 2, 12, 12)
        elif self.state == "R":
            p.setPen(Qt.PenStyle.NoPen)
            p.setBrush(c)
            p.drawEllipse(2, 2, 12, 12)
            # Inner white pulse
            p.setBrush(QColor("#ffffff"))
            p.drawEllipse(5, 5, 6, 6)
        else: # S or F
            p.setPen(Qt.PenStyle.NoPen)
            p.setBrush(c)
            p.drawEllipse(2, 2, 12, 12)


class TaskStepRow(QWidget):
    def __init__(self, title: str, state="P", parent=None):
        super().__init__(parent)
        layout = QHBoxLayout(self)
        layout.setContentsMargins(0, 4, 0, 4)

        self.dot = TaskDot(state)
        self.lbl_title = QLabel(title)
        self.lbl_title.setStyleSheet("color: #334155; font-size: 13px; font-weight: 500;")

        layout.addWidget(self.dot)
        layout.addWidget(self.lbl_title)
        layout.addStretch()

    def update_step(self, title: str, state: str):
        self.lbl_title.setText(title)
        self.dot.set_state(state)
        if state == "P":
            self.lbl_title.setStyleSheet("color: #94a3b8; font-size: 13px; font-weight: 400;")
        elif state == "R":
            self.lbl_title.setStyleSheet("color: #0f172a; font-size: 13px; font-weight: 600;")
        elif state == "S":
            self.lbl_title.setStyleSheet("color: #64748b; font-size: 13px; font-weight: 500;")
        elif state == "F":
            self.lbl_title.setStyleSheet("color: #b91c1c; font-size: 13px; font-weight: 600;")


class MissionCard(QFrame):
    """Card containing the live task execution graph."""
    def __init__(self, mission_goal: str, parent=None):
        super().__init__(parent)
        self.setStyleSheet("""
            MissionCard {
                background-color: #ffffff;
                border: 1px solid #e2e8f0;
                border-radius: 12px;
            }
        """)

        layout = QVBoxLayout(self)
        layout.setContentsMargins(16, 16, 16, 16)
        layout.setSpacing(8)

        # Header
        self.lbl_header = QLabel("MISSION")
        self.lbl_header.setStyleSheet("color: #94a3b8; font-size: 10px; font-weight: 700; letter-spacing: 1px;")

        self.lbl_goal = QLabel(mission_goal)
        self.lbl_goal.setWordWrap(True)
        self.lbl_goal.setStyleSheet("color: #0f172a; font-size: 15px; font-weight: 600;")

        layout.addWidget(self.lbl_header)
        layout.addWidget(self.lbl_goal)

        # Separator
        sep = QFrame()
        sep.setFrameShape(QFrame.Shape.HLine)
        sep.setStyleSheet("color: #f1f5f9;")
        layout.addWidget(sep)

        # Steps container
        self.steps_layout = QVBoxLayout()
        self.steps_layout.setSpacing(4)
        layout.addLayout(self.steps_layout)

        self.step_widgets = {}

    def set_steps(self, steps_data: list[dict]):
        """Accepts [{'id': 's1', 'title': 'Search files', 'state': 'P'}, ...]"""
        # Clear existing
        for i in reversed(range(self.steps_layout.count())):
            w = self.steps_layout.itemAt(i).widget()
            if w:
                w.deleteLater()
        self.step_widgets.clear()

        for s in steps_data:
            row = TaskStepRow(s['title'], s['state'])
            self.steps_layout.addWidget(row)
            self.step_widgets[s['id']] = row

    def update_step(self, step_id: str, new_title: str, new_state: str):
        if step_id in self.step_widgets:
            self.step_widgets[step_id].update_step(new_title, new_state)
