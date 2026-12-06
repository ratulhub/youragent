"""
premium_ui/main_window.py
Premium Trisha Desktop Interface.
Sidebar navigation, clean command composer, and high-end typography.
Implements Sections 6, 7, 8, 9, 22, 29, 39 of the TRISHA Specification.
"""
from PySide6.QtWidgets import (
    QMainWindow, QWidget, QHBoxLayout, QVBoxLayout,
    QLabel, QPushButton, QLineEdit, QScrollArea, QFrame,
    QSizePolicy, QStackedWidget
)
from PySide6.QtCore import Qt, QSize, QTimer
from PySide6.QtGui import QIcon, QFont, QColor, QDragEnterEvent, QDropEvent

from .brand_config import BRAND
from .audio_visualizer import FlowingVisualizer
from .task_visualizer import MissionCard


class Sidebar(QFrame):
    def __init__(self, parent=None):
        super().__init__(parent)
        self.setFixedWidth(200)
        self.setStyleSheet(f"""
            QFrame {{
                background-color: {BRAND['BRAND_LIGHT']};
                border-right: 1px solid #e2e8f0;
            }}
            QPushButton {{
                text-align: left;
                padding: 10px 16px;
                border: none;
                border-radius: 6px;
                color: #475569;
                font-size: 14px;
                font-weight: 500;
                background: transparent;
            }}
            QPushButton:hover {{
                background-color: #f1f5f9;
                color: #0f172a;
            }}
            QPushButton:checked {{
                background-color: #e0e7ff;
                color: {BRAND['BRAND_COLOR']};
                font-weight: 600;
            }}
        """)

        layout = QVBoxLayout(self)
        layout.setContentsMargins(12, 24, 12, 24)
        layout.setSpacing(4)

        # Brand header
        header = QLabel(BRAND["TRISHA_NAME"])
        header.setStyleSheet("color: #0f172a; font-size: 18px; font-weight: 800; letter-spacing: 2px; padding-left: 10px; margin-bottom: 20px;")
        layout.addWidget(header)

        # Navigation Links
        self.buttons = {}
        for text in ["Home", "Tasks", "Memory", "Computer", "Browser", "Activity", "Settings"]:
            btn = QPushButton(text)
            btn.setCheckable(True)
            self.buttons[text] = btn
            layout.addWidget(btn)

        layout.addStretch()

        # Owner footer
        footer = QLabel(f"Owner:\n{BRAND['OWNER_NAME']}")
        footer.setStyleSheet("color: #94a3b8; font-size: 11px; padding-left: 10px;")
        layout.addWidget(footer)


class ChatArea(QScrollArea):
    def __init__(self, parent=None):
        super().__init__(parent)
        self.setWidgetResizable(True)
        self.setStyleSheet("QScrollArea { border: none; background-color: #ffffff; }")

        self.content = QWidget()
        self.content.setStyleSheet("background-color: #ffffff;")
        self.layout = QVBoxLayout(self.content)
        self.layout.setAlignment(Qt.AlignmentFlag.AlignTop)
        self.layout.setContentsMargins(40, 40, 40, 40)
        self.layout.setSpacing(24)

        self.setWidget(self.content)

    def add_message(self, text: str, is_user: bool = False):
        lbl = QLabel(text)
        lbl.setWordWrap(True)
        if is_user:
            lbl.setStyleSheet("""
                background-color: #f1f5f9;
                color: #334155;
                padding: 16px 20px;
                border-radius: 12px;
                font-size: 15px;
            """)
            self.layout.addWidget(lbl, alignment=Qt.AlignmentFlag.AlignRight)
        else:
            lbl.setStyleSheet("""
                color: #0f172a;
                font-size: 15px;
                line-height: 1.6;
            """)
            self.layout.addWidget(lbl)

        # Auto scroll down
        QTimer.singleShot(50, lambda: self.verticalScrollBar().setValue(self.verticalScrollBar().maximum()))

    def add_widget(self, widget: QWidget):
        self.layout.addWidget(widget)
        QTimer.singleShot(50, lambda: self.verticalScrollBar().setValue(self.verticalScrollBar().maximum()))


class CommandComposer(QFrame):
    def __init__(self, parent=None):
        super().__init__(parent)
        self.setStyleSheet("""
            QFrame {
                background-color: #ffffff;
                border: 1px solid #cbd5e1;
                border-radius: 24px;
            }
        """)
        layout = QHBoxLayout(self)
        layout.setContentsMargins(16, 8, 8, 8)

        self.input_field = QLineEdit()
        self.input_field.setPlaceholderText("What should I do for you?")
        self.input_field.setStyleSheet("""
            QLineEdit {
                border: none;
                background: transparent;
                font-size: 15px;
                color: #0f172a;
            }
        """)
        layout.addWidget(self.input_field)

        self.btn_send = QPushButton("Send")
        self.btn_send.setStyleSheet(f"""
            QPushButton {{
                background-color: {BRAND['BRAND_COLOR']};
                color: white;
                border-radius: 16px;
                padding: 8px 16px;
                font-weight: 600;
            }}
            QPushButton:hover {{
                background-color: {BRAND['BRAND_ACCENT']};
            }}
        """)
        layout.addWidget(self.btn_send)


class TrishaMainWindow(QMainWindow):
    def __init__(self):
        super().__init__()
        self.setWindowTitle(BRAND["TRISHA_NAME"])
        self.setMinimumSize(1000, 700)
        self.setStyleSheet("QMainWindow { background-color: #ffffff; }")

        # Main layout
        central_widget = QWidget()
        self.setCentralWidget(central_widget)
        main_layout = QHBoxLayout(central_widget)
        main_layout.setContentsMargins(0, 0, 0, 0)
        main_layout.setSpacing(0)

        # 1. Sidebar
        self.sidebar = Sidebar()
        main_layout.addWidget(self.sidebar)

        # 2. Main content area
        content_container = QWidget()
        content_container.setStyleSheet("background-color: #ffffff;")
        content_layout = QVBoxLayout(content_container)
        content_layout.setContentsMargins(0, 0, 0, 0)
        content_layout.setSpacing(0)

        # 2a. Upper section (Chat + Visualizer)
        upper_widget = QWidget()
        upper_layout = QHBoxLayout(upper_widget)
        upper_layout.setContentsMargins(0, 0, 0, 0)

        # Chat area
        self.chat = ChatArea()
        upper_layout.addWidget(self.chat, stretch=3)

        # Visualizer area
        vis_container = QWidget()
        vis_container.setFixedWidth(300)
        vis_layout = QVBoxLayout(vis_container)
        vis_layout.setContentsMargins(20, 40, 20, 40)

        self.lbl_status = QLabel("Ready")
        self.lbl_status.setAlignment(Qt.AlignmentFlag.AlignCenter)
        self.lbl_status.setStyleSheet("color: #64748b; font-size: 13px; font-weight: 600; letter-spacing: 1px; text-transform: uppercase;")

        self.visualizer = FlowingVisualizer()
        self.visualizer.setFixedSize(260, 260)

        vis_layout.addWidget(self.lbl_status)
        vis_layout.addWidget(self.visualizer, alignment=Qt.AlignmentFlag.AlignCenter)
        vis_layout.addStretch()

        upper_layout.addWidget(vis_container)
        content_layout.addWidget(upper_widget, stretch=1)

        # 2b. Lower section (Composer)
        composer_container = QWidget()
        composer_container.setFixedHeight(100)
        composer_layout = QVBoxLayout(composer_container)
        composer_layout.setContentsMargins(40, 10, 40, 30)

        self.composer = CommandComposer()
        composer_layout.addWidget(self.composer)

        content_layout.addWidget(composer_container)
        main_layout.addWidget(content_container, stretch=1)

        # Initial state setup
        self._add_greeting()

    def _add_greeting(self):
        self.chat.add_message(f"Good day, {BRAND['OWNER_NAME']}.\nI am {BRAND['TRISHA_NAME']}. How can I assist you today?")

    def set_agent_status(self, mode: str, text: str, amplitude: float = 0.0):
        self.lbl_status.setText(text)
        self.visualizer.set_state(mode, amplitude)

    def display_mission(self, goal: str, steps: list):
        card = MissionCard(goal)
        card.set_steps(steps)
        self.chat.add_widget(card)
        return card
