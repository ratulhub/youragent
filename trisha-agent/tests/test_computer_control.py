import unittest
import platform
from computer.core.models import Window, Screen
from computer.windows.window_manager import WindowsWindowManager
from computer.windows.ui_automation import WindowsUIAutomation
from actions.computer_control import computer_control

class TestWindowsWindowManager(unittest.TestCase):
    def setUp(self):
        if platform.system() != "Windows":
            self.skipTest("Requires Windows")
        self.wm = WindowsWindowManager()

    def test_list_windows(self):
        windows = self.wm.list_windows()
        self.assertIsInstance(windows, list)
        if windows:
            first = windows[0]
            self.assertIsInstance(first, Window)
            self.assertTrue(bool(first.id))
            self.assertTrue(bool(first.title))
            self.assertIn("width", first.bounds)
            self.assertIn("height", first.bounds)

    def test_get_active_window(self):
        active = self.wm.get_active_window()
        if active is not None:
            self.assertIsInstance(active, Window)
            self.assertTrue(bool(active.id))
            self.assertTrue(active.is_active)

    def test_get_screens(self):
        screens = self.wm.get_screens()
        self.assertIsInstance(screens, list)
        self.assertGreater(len(screens), 0)
        first_screen = screens[0]
        self.assertIsInstance(first_screen, Screen)
        self.assertGreater(first_screen.width, 0)
        self.assertGreater(first_screen.height, 0)


class TestWindowsUIAutomation(unittest.TestCase):
    def setUp(self):
        if platform.system() != "Windows":
            self.skipTest("Requires Windows")
        self.ui = WindowsUIAutomation()

    def test_clipboard_roundtrip(self):
        original = self.ui.get_clipboard()
        test_payload = "Trisha Universal Agent - Automated Test Payload 🚀 12345"
        try:
            success = self.ui.set_clipboard(test_payload)
            self.assertTrue(success, "set_clipboard should return True on success")
            retrieved = self.ui.get_clipboard()
            self.assertEqual(retrieved, test_payload)
        finally:
            if original:
                self.ui.set_clipboard(original)


class TestComputerControlAction(unittest.TestCase):
    def setUp(self):
        if platform.system() != "Windows":
            self.skipTest("Requires Windows")

    def test_action_list_windows(self):
        result = computer_control({"action": "list_windows"})
        self.assertIsInstance(result, str)
        self.assertTrue("Open Windows" in result or "No open windows found" in result)

    def test_action_get_active_window(self):
        result = computer_control({"action": "get_active_window"})
        self.assertIsInstance(result, str)
        self.assertTrue("Active Window:" in result or "No active window detected" in result)

    def test_action_clipboard(self):
        test_text = "Trisha Action Control Clipboard Verification"
        set_res = computer_control({"action": "set_clipboard", "text": test_text})
        self.assertIn("Copied to clipboard", set_res)

        get_res = computer_control({"action": "copy"})
        self.assertEqual(get_res, test_text)

    def test_action_unknown(self):
        result = computer_control({"action": "invalid_unknown_action_xyz"})
        self.assertIn("Unknown action", result)


if __name__ == "__main__":
    unittest.main()
