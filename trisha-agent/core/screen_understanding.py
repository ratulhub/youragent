"""
core/screen_understanding.py
Universal Screen Perception with Accessibility Tree, UI Automation,
DOM Parsing, Visual Grounding, and Structured Representation.
Implements Sections 13 (Screen Understanding), 14 (Visual Recovery),
and 55 (Semantic Targeting).
"""
from __future__ import annotations
from typing import List, Dict, Optional, Any
from dataclasses import dataclass, field
import time


@dataclass
class UIElement:
    """Structured representation of a UI control or text region."""
    id: Optional[str] = None
    type: str = "unknown"  # button, text, link, input, checkbox, etc.
    text: Optional[str] = None
    role: Optional[str] = None
    bounds: Dict[str, int] = field(default_factory=lambda: {"x": 0, "y": 0, "w": 0, "h": 0})
    parent_id: Optional[str] = None
    is_visible: bool = True
    confidence: float = 0.8
    source: str = "accessibility"  # accessibility, dom, visual, ocr


@dataclass
class WindowState:
    """Per-window structural perception state."""
    window_id: str
    title: str
    app_name: str
    is_active: bool
    elements: List[UIElement] = field(default_factory=list)
    screenshot_path: Optional[str] = None
    access_tree_available: bool = False


@dataclass
class ScreenPerception:
    """Complete screen perception output."""
    timestamp: float
    windows: List[WindowState]
    active_window_id: Optional[str] = None
    screen_bounds: Dict[str, int] = field(default_factory=lambda: {"w": 1920, "h": 1080})
    source_priority: List[str] = field(default_factory=lambda: ["accessibility", "dom", "visual", "ocr"])


class ScreenPerceptionEngine:
    """Layered perception engine. Tries accessibility first, falls back
    through DOM, visual parsing, and coordinate-based interaction."""

    def __init__(self, provider=None):
        self.provider = provider
        self.accessibility_available = False
        self.dom_available = False
        self.visual_available = False

    def observe_screen(self, prefer_accessibility: bool = True) -> ScreenPerception:
        """Observes the current screen state using best available source."""
        windows = []
        active_id = None

        # Layer 1: Accessibility / UI Automation
        if prefer_accessibility:
            try:
                windows, active_id = self._observe_accessibility()
                if windows:
                    return ScreenPerception(
                        timestamp=time.time(),
                        windows=windows,
                        active_window_id=active_id,
                        source_priority=["accessibility", "dom", "visual", "ocr"]
                    )
            except Exception:
                pass

        # Layer 2: Window Manager (fallback)
        if self.provider:
            try:
                from computer.core.models import Window
                raw_windows = self.provider.list_windows()
                for w in raw_windows:
                    windows.append(WindowState(
                        window_id=w.id,
                        title=w.title or "Unknown",
                        app_name=w.app_name or "Unknown",
                        is_active=w.is_active,
                        elements=[],
                        access_tree_available=False
                    ))
                    if w.is_active:
                        active_id = w.id
            except Exception:
                pass

        # Layer 3: Visual / Screenshot analysis (stub for VLM integration)
        # In production, this would call an image model (e.g., Claude 3.5 Sonnet Vision)
        # to parse the screenshot and identify buttons, text fields, etc.
        return ScreenPerception(
            timestamp=time.time(),
            windows=windows,
            active_window_id=active_id,
            source_priority=["accessibility", "dom", "visual", "ocr"]
        )

    def _observe_accessibility(self) -> tuple[List[WindowState], Optional[str]]:
        """Parse accessibility tree using OS-native APIs."""
        windows = []
        active_id = None

        # Windows UI Automation via pywinauto / UIA
        try:
            import pywinauto.desktop
            desktop = pywinauto.desktop.Desktop(backend="uia")
            for window in desktop.windows():
                title = window.window_text() or "Unknown"
                app = window.process_name() or "Unknown"
                is_active = window.is_active() if hasattr(window, 'is_active') else False
                if is_active:
                    active_id = str(id(window))

                # Extract child elements (buttons, text boxes, etc.)
                elements = []
                try:
                    for child in window.children():
                        child_text = child.window_text() or ""
                        child_type = child.element_info.element_type or "unknown"
                        rect = child.rectangle()
                        elements.append(UIElement(
                            type=child_type.lower() if isinstance(child_type, str) else "unknown",
                            text=child_text if child_text else None,
                            role=child_type,
                            bounds={
                                "x": rect.left, "y": rect.top,
                                "w": rect.width(), "h": rect.height()
                            },
                            source="accessibility",
                            confidence=0.9
                        ))
                except Exception:
                    pass

                windows.append(WindowState(
                    window_id=str(id(window)),
                    title=title,
                    app_name=app,
                    is_active=is_active,
                    elements=elements,
                    access_tree_available=True
                ))
        except ImportError:
            pass

        # macOS accessibility via AppleScript / AX APIs
        try:
            import subprocess
            # Simple AppleScript to list windows
            script = 'tell application "System Events" to get name of every window of every process'
            res = subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=2)
            if res.returncode == 0:
                pass  # Would parse here; full parsing requires AX API
        except Exception:
            pass

        return windows, active_id

    def find_element(self, screen: ScreenPerception, target_description: str,
                     target_window_id: Optional[str] = None,
                     confidence_threshold: float = 0.7) -> Optional[UIElement]:
        """Semantic targeting — finds UI elements by text, role, or description."""
        target_lower = target_description.lower()

        # Search all windows or specific window
        windows_to_search = screen.windows
        if target_window_id:
            windows_to_search = [w for w in windows_to_search if w.window_id == target_window_id]

        best_match = None
        best_score = 0.0

        for window in windows_to_search:
            for element in window.elements:
                score = 0.0

                # Text match
                if element.text and target_lower in element.text.lower():
                    score += 1.0

                # Role match
                if element.role and target_lower in str(element.role).lower():
                    score += 0.8

                # Type match (button, checkbox, etc.)
                if element.type and target_lower in str(element.type).lower():
                    score += 0.6

                # Semantic keyword mapping
                semantic_map = {
                    "save": ["button", "save", "ok", "confirm"],
                    "close": ["button", "close", "x", "cancel"],
                    "submit": ["button", "submit", "go", "next"],
                    "login": ["button", "login", "sign in", "authenticate"],
                }
                for keyword, keywords in semantic_map.items():
                    if keyword in target_lower:
                        for kw in keywords:
                            if element.text and kw in element.text.lower():
                                score += 0.5
                            if element.role and kw in str(element.role).lower():
                                score += 0.5

                if score > best_score and score >= confidence_threshold:
                    best_score = score
                    best_match = element

        return best_match

    def recover_missing_element(self, screen_before: ScreenPerception,
                                expected_element: UIElement,
                                current_screen: ScreenPerception) -> Optional[UIElement]:
        """Dynamic visual recovery when expected UI is missing."""
        # Strategy 1: Check if window is still present
        if current_screen.active_window_id is None:
            # Window may have been minimized / hidden — try to restore
            return None

        # Strategy 2: Search for similar elements by text/role
        if expected_element.text:
            similar = self.find_element(current_screen, expected_element.text)
            if similar:
                return similar

        # Strategy 3: Search by role
        if expected_element.role:
            similar = self.find_element(current_screen, str(expected_element.role))
            if similar:
                return similar

        # Strategy 4: Try keyboard navigation (Tab, Shift+Tab, Arrow keys)
        # (Implemented via terminal_agent / computer_control interaction)
        return None
