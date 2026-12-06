import unittest
import os
import tempfile
import shutil
from actions.filesystem_agent import filesystem_agent
from computer.windows.filesystem import WindowsFileSystemProvider

class TestArchiveAndFiles(unittest.TestCase):
    def setUp(self):
        self.test_dir = tempfile.mkdtemp()
        self.provider = WindowsFileSystemProvider()

        # Create sample files
        self.doc1 = os.path.join(self.test_dir, "doc1.txt")
        with open(self.doc1, "w", encoding="utf-8") as f:
            f.write("Content of document 1 - Trisha Archive Test")

        self.doc2 = os.path.join(self.test_dir, "doc2.txt")
        with open(self.doc2, "w", encoding="utf-8") as f:
            f.write("Content of document 2 - Trisha Archive Test")

        self.sub_dir = os.path.join(self.test_dir, "sub")
        os.makedirs(self.sub_dir, exist_ok=True)
        self.doc3 = os.path.join(self.sub_dir, "doc3.txt")
        with open(self.doc3, "w", encoding="utf-8") as f:
            f.write("Content of document 3 in subfolder")

    def tearDown(self):
        if os.path.exists(self.test_dir):
            shutil.rmtree(self.test_dir)

    def test_provider_archive_roundtrip(self):
        zip_path = os.path.join(self.test_dir, "bundle.zip")
        created = self.provider.compress_archive([self.doc1, self.sub_dir], zip_path)
        self.assertTrue(os.path.isfile(created))

        # Inspect
        items = self.provider.inspect_archive(zip_path)
        self.assertGreater(len(items), 0)
        names = [it["name"] for it in items]
        self.assertTrue(any("doc1.txt" in n for n in names))

        # Extract
        extract_dir = os.path.join(self.test_dir, "extracted")
        res_dir = self.provider.extract_archive(zip_path, extract_dir)
        self.assertTrue(os.path.isdir(res_dir))
        self.assertTrue(os.path.isfile(os.path.join(res_dir, "doc1.txt")))

    def test_provider_file_crud(self):
        target_file = os.path.join(self.test_dir, "new_file.txt")
        content = "Hello Trisha File CRUD 🚀"
        written = self.provider.write_text_file(target_file, content)
        self.assertTrue(written)

        read_content = self.provider.read_text_file(target_file)
        self.assertEqual(read_content, content)

        deleted = self.provider.delete_path(target_file)
        self.assertTrue(deleted)
        self.assertFalse(os.path.exists(target_file))

    def test_filesystem_agent_tool_actions(self):
        # 1. Write file via agent
        file_path = os.path.join(self.test_dir, "agent_test.txt")
        write_res = filesystem_agent({
            "action": "write_file",
            "file_path": file_path,
            "content": "Agent created content"
        })
        self.assertIn("Successfully wrote", write_res)

        # 2. Read file via agent
        read_res = filesystem_agent({
            "action": "read_file",
            "file_path": file_path
        })
        self.assertIn("Agent created content", read_res)

        # 3. Compress via agent
        dest_zip = os.path.join(self.test_dir, "agent_archive.zip")
        comp_res = filesystem_agent({
            "action": "compress",
            "sources": [file_path],
            "destination": dest_zip
        })
        self.assertIn("Successfully created archive", comp_res)

        # 4. Inspect via agent
        inspect_res = filesystem_agent({
            "action": "inspect_archive",
            "archive_path": dest_zip
        })
        self.assertIn("agent_test.txt", inspect_res)

        # 5. Extract via agent
        out_dir = os.path.join(self.test_dir, "agent_extracted")
        ext_res = filesystem_agent({
            "action": "extract",
            "archive_path": dest_zip,
            "destination": out_dir
        })
        self.assertIn("Successfully extracted", ext_res)

        # 6. Delete via agent
        del_res = filesystem_agent({
            "action": "delete_file",
            "file_path": file_path
        })
        self.assertIn("Successfully deleted", del_res)


if __name__ == "__main__":
    unittest.main()
