import unittest
from unittest.mock import patch
from computer import get_computer_provider
from computer.windows.provider import WindowsProvider
from computer.macos.provider import MacOSProvider
from computer.linux.provider import LinuxProvider

class TestComputerProvider(unittest.TestCase):
    def setUp(self):
        # Reset the singleton for each test
        import computer
        computer._provider_instance = None

    @patch('platform.system')
    def test_get_computer_provider_windows(self, mock_system):
        mock_system.return_value = 'Windows'
        provider = get_computer_provider()
        self.assertIsInstance(provider, WindowsProvider)

    @patch('platform.system')
    def test_get_computer_provider_macos(self, mock_system):
        mock_system.return_value = 'Darwin'
        provider = get_computer_provider()
        self.assertIsInstance(provider, MacOSProvider)
        self.assertIsNotNone(provider.filesystem)
        self.assertIsNotNone(provider.capabilities)

    @patch('platform.system')
    def test_get_computer_provider_linux(self, mock_system):
        mock_system.return_value = 'Linux'
        provider = get_computer_provider()
        self.assertIsInstance(provider, LinuxProvider)
        self.assertIsNotNone(provider.filesystem)
        self.assertIsNotNone(provider.capabilities)

    @patch('platform.system')
    def test_get_computer_provider_unsupported(self, mock_system):
        mock_system.return_value = 'UnknownOS'
        with self.assertRaises(RuntimeError):
            get_computer_provider()

    def test_actual_system_provider(self):
        # This will test the provider on the actual system running the tests
        provider = get_computer_provider()
        self.assertIsNotNone(provider)

        # Test basic info
        sys_info = provider.get_system_info()
        self.assertTrue(sys_info.os_name)

        # Check basic capabilities
        self.assertIsNotNone(provider.capabilities)

if __name__ == '__main__':
    unittest.main()
