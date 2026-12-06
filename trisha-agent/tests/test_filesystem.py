import unittest
import os
import tempfile
import shutil
from computer.windows.filesystem import WindowsFileSystemProvider
from actions.filesystem_agent import filesystem_agent

class TestWindowsFileSystemProvider(unittest.TestCase):
    def setUp(self):
        # Create a temporary directory structure for testing
        self.test_dir = tempfile.mkdtemp()

        # File 1: txt file with specific content
        self.file1_path = os.path.join(self.test_dir, "test1.txt")
        with open(self.file1_path, "w", encoding="utf-8") as f:
            f.write("Hello World! This is a test file for search_content.")

        # File 2: python file
        self.file2_path = os.path.join(self.test_dir, "script.py")
        with open(self.file2_path, "w", encoding="utf-8") as f:
            f.write("print('Hello from python')")

        # File 3: duplicate of File 1
        self.file3_path = os.path.join(self.test_dir, "test1_copy.txt")
        shutil.copy2(self.file1_path, self.file3_path)

        # Subdir with a file
        self.subdir = os.path.join(self.test_dir, "sub")
        os.makedirs(self.subdir)
        self.file4_path = os.path.join(self.subdir, "data.json")
        with open(self.file4_path, "w", encoding="utf-8") as f:
            f.write('{"key": "value"}')

        self.provider = WindowsFileSystemProvider()

    def tearDown(self):
        shutil.rmtree(self.test_dir)

    def test_search_by_name(self):
        # Search for .txt files
        results = self.provider.search_by_name(self.test_dir, "*.txt")
        self.assertEqual(len(results), 2)
        names = [r.name for r in results]
        self.assertIn("test1.txt", names)
        self.assertIn("test1_copy.txt", names)

        # Search for .py file
        results = self.provider.search_by_name(self.test_dir, "*.py")
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0].name, "script.py")

    def test_search_content(self):
        # Search for "search_content"
        results = self.provider.search_content(self.test_dir, "search_content")
        self.assertEqual(len(results), 2)

        # Search with extension filter
        results = self.provider.search_content(self.test_dir, "Hello", extensions=[".py"])
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0].name, "script.py")

    def test_find_duplicates(self):
        duplicates = self.provider.find_duplicates(self.test_dir)
        self.assertEqual(len(duplicates), 1)

        group = duplicates[0]
        self.assertEqual(len(group), 2)
        names = [r.name for r in group]
        self.assertIn("test1.txt", names)
        self.assertIn("test1_copy.txt", names)

    def test_search_by_metadata(self):
        # All files should be small
        results = self.provider.search_by_metadata(self.test_dir, max_size=1024)
        self.assertEqual(len(results), 4)

    def test_search_everything(self):
        output = filesystem_agent({
            "action": "search_everything",
            "text_query": "script",
            "directory": self.test_dir
        })
        self.assertIn("Global Search Results", output)
        self.assertIn("script.py", output)

if __name__ == '__main__':
    unittest.main()
