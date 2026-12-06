from dataclasses import dataclass
from typing import List, Optional, Dict, Any, Generator
from abc import ABC, abstractmethod
import os
import sys
import hashlib
import fnmatch
import time
import zipfile
import tarfile
import shutil
import xml.etree.ElementTree as ET


@dataclass
class FileNode:
    path: str
    name: str
    is_dir: bool
    size_bytes: int
    created_at: float
    modified_at: float
    extension: str


class FileSystemProvider(ABC):
    """Abstract Base Class for Filesystem Access."""

    @abstractmethod
    def search_by_name(self, directory: str, pattern: str, recursive: bool = True) -> List[FileNode]:
        pass

    @abstractmethod
    def search_by_metadata(
        self,
        directory: str,
        min_size: Optional[int] = None,
        max_size: Optional[int] = None,
        modified_after: Optional[float] = None,
        modified_before: Optional[float] = None
    ) -> List[FileNode]:
        pass

    @abstractmethod
    def search_content(self, directory: str, text_query: str, extensions: Optional[List[str]] = None) -> List[FileNode]:
        pass

    @abstractmethod
    def find_duplicates(self, directory: str, extensions: Optional[List[str]] = None) -> List[List[FileNode]]:
        pass

    @abstractmethod
    def compress_archive(self, sources: List[str], dest_archive: str, format: str = "zip") -> str:
        pass

    @abstractmethod
    def extract_archive(self, archive_path: str, dest_dir: str) -> str:
        pass

    @abstractmethod
    def inspect_archive(self, archive_path: str) -> List[dict]:
        pass

    @abstractmethod
    def read_text_file(self, file_path: str, max_chars: int = 50000) -> str:
        pass

    @abstractmethod
    def write_text_file(self, file_path: str, content: str, overwrite: bool = True) -> bool:
        pass

    @abstractmethod
    def delete_path(self, target_path: str) -> bool:
        pass


class BaseFileSystemProvider(FileSystemProvider):
    """Universal Base Implementation of FileSystemProvider with rich content extraction & fallbacks."""

    def _create_node(self, entry: os.DirEntry) -> FileNode:
        try:
            stat = entry.stat()
            size = stat.st_size
            ctime = getattr(stat, 'st_ctime', stat.st_mtime)
            mtime = stat.st_mtime
        except Exception:
            size, ctime, mtime = 0, 0.0, 0.0

        return FileNode(
            path=os.path.abspath(entry.path),
            name=entry.name,
            is_dir=entry.is_dir(),
            size_bytes=size,
            created_at=ctime,
            modified_at=mtime,
            extension=os.path.splitext(entry.name)[1].lower() if not entry.is_dir() else ""
        )

    def _fast_walk(self, directory: str, recursive: bool = True) -> Generator[os.DirEntry, None, None]:
        if not os.path.exists(directory):
            return
        try:
            with os.scandir(directory) as it:
                for entry in it:
                    yield entry
                    if recursive and entry.is_dir(follow_symlinks=False):
                        yield from self._fast_walk(entry.path, recursive)
        except (PermissionError, FileNotFoundError, OSError):
            pass

    def search_by_name(self, directory: str, pattern: str, recursive: bool = True) -> List[FileNode]:
        # Check native fast search hook first
        native_res = self._native_search_by_name(directory, pattern, recursive)
        if native_res is not None:
            return native_res

        results = []
        pat_lower = pattern.lower()
        for entry in self._fast_walk(directory, recursive):
            if fnmatch.fnmatch(entry.name.lower(), pat_lower):
                results.append(self._create_node(entry))
        return results

    def _native_search_by_name(self, directory: str, pattern: str, recursive: bool = True) -> Optional[List[FileNode]]:
        """Hook for platform-specific native indexes (e.g., Everything, Spotlight, plocate)."""
        return None

    def search_by_metadata(
        self,
        directory: str,
        min_size: Optional[int] = None,
        max_size: Optional[int] = None,
        modified_after: Optional[float] = None,
        modified_before: Optional[float] = None
    ) -> List[FileNode]:
        results = []
        for entry in self._fast_walk(directory, True):
            if entry.is_dir():
                continue
            try:
                stat = entry.stat()
                size = stat.st_size
                mtime = stat.st_mtime

                if min_size is not None and size < min_size:
                    continue
                if max_size is not None and size > max_size:
                    continue
                if modified_after is not None and mtime < modified_after:
                    continue
                if modified_before is not None and mtime > modified_before:
                    continue

                results.append(self._create_node(entry))
            except (OSError, ValueError):
                continue
        return results

    def _extract_document_text(self, file_path: str, ext: str) -> str:
        """Extract text from structured document formats (DOCX, PPTX, XLSX, PDF, etc.)."""
        try:
            if ext in ('.docx', '.docm'):
                # Extract text from docx via zipfile xml parsing if docx not installed
                try:
                    with zipfile.ZipFile(file_path, 'r') as z:
                        xml_content = z.read('word/document.xml')
                        tree = ET.fromstring(xml_content)
                        texts = [node.text for node in tree.iter() if node.text]
                        return " ".join(texts)
                except Exception:
                    pass

            elif ext in ('.pptx', '.pptm'):
                try:
                    import pptx
                    prs = pptx.Presentation(file_path)
                    text_runs = []
                    for slide in prs.slides:
                        for shape in slide.shapes:
                            if hasattr(shape, "text"):
                                text_runs.append(shape.text)
                    return " ".join(text_runs)
                except Exception:
                    pass

            elif ext in ('.xlsx', '.xlsm'):
                try:
                    import openpyxl
                    wb = openpyxl.load_workbook(file_path, read_only=True, data_only=True)
                    text_runs = []
                    for sheet in wb.worksheets:
                        for row in sheet.iter_rows(values_only=True):
                            for val in row:
                                if val is not None:
                                    text_runs.append(str(val))
                    return " ".join(text_runs)
                except Exception:
                    pass
        except Exception:
            pass
        return ""

    def search_content(self, directory: str, text_query: str, extensions: Optional[List[str]] = None) -> List[FileNode]:
        native_res = self._native_search_content(directory, text_query, extensions)
        if native_res is not None:
            return native_res

        results = []
        if extensions:
            extensions = [ext.lower() if ext.startswith('.') else f".{ext.lower()}" for ext in extensions]

        text_query_lower = text_query.lower()
        MAX_READ_SIZE = 10 * 1024 * 1024  # 10MB limit

        for entry in self._fast_walk(directory, True):
            if entry.is_dir():
                continue

            ext = os.path.splitext(entry.name)[1].lower()
            if extensions and ext not in extensions:
                continue

            try:
                if entry.stat().st_size > MAX_READ_SIZE:
                    continue

                content = ""
                # Structured document handling
                if ext in ('.docx', '.docm', '.pptx', '.pptm', '.xlsx', '.xlsm'):
                    content = self._extract_document_text(entry.path, ext)
                else:
                    # Text / Code search
                    with open(entry.path, 'r', encoding='utf-8', errors='ignore') as f:
                        content = f.read()

                if text_query_lower in content.lower():
                    results.append(self._create_node(entry))
            except (OSError, MemoryError):
                continue

        return results

    def _native_search_content(self, directory: str, text_query: str, extensions: Optional[List[str]] = None) -> Optional[List[FileNode]]:
        """Hook for fast native content search tools (e.g. ripgrep)."""
        return None

    def find_duplicates(self, directory: str, extensions: Optional[List[str]] = None) -> List[List[FileNode]]:
        if extensions:
            extensions = [ext.lower() if ext.startswith('.') else f".{ext.lower()}" for ext in extensions]

        size_map: Dict[int, List[os.DirEntry]] = {}

        # Pass 1: Group by file size
        for entry in self._fast_walk(directory, True):
            if entry.is_dir():
                continue

            ext = os.path.splitext(entry.name)[1].lower()
            if extensions and ext not in extensions:
                continue

            try:
                size = entry.stat().st_size
                if size == 0:
                    continue
                size_map.setdefault(size, []).append(entry)
            except OSError:
                continue

        # Pass 2: Hash files with same size
        duplicates = []
        for size, entries in size_map.items():
            if len(entries) < 2:
                continue

            hash_map: Dict[str, List[FileNode]] = {}
            for entry in entries:
                try:
                    h = hashlib.md5()
                    with open(entry.path, 'rb') as f:
                        h.update(f.read(65536))
                    file_hash = h.hexdigest()
                    hash_map.setdefault(file_hash, []).append(self._create_node(entry))
                except OSError:
                    continue

            for _, nodes in hash_map.items():
                if len(nodes) > 1:
                    duplicates.append(nodes)

        return duplicates

    def compress_archive(self, sources: List[str], dest_archive: str, format: str = "zip") -> str:
        dest_path = os.path.abspath(dest_archive)
        os.makedirs(os.path.dirname(dest_path), exist_ok=True)

        fmt = format.lower()
        if fmt == "zip" or dest_path.endswith(".zip"):
            with zipfile.ZipFile(dest_path, "w", zipfile.ZIP_DEFLATED) as zf:
                for src in sources:
                    src_path = os.path.abspath(src)
                    if os.path.isdir(src_path):
                        for root, _, files in os.walk(src_path):
                            for file in files:
                                full_file = os.path.join(root, file)
                                rel = os.path.relpath(full_file, os.path.dirname(src_path))
                                zf.write(full_file, rel)
                    elif os.path.isfile(src_path):
                        zf.write(src_path, os.path.basename(src_path))
            return dest_path

        elif fmt in ("tar", "tar.gz", "tgz") or dest_path.endswith((".tar", ".tar.gz", ".tgz")):
            mode = "w:gz" if (fmt in ("tar.gz", "tgz") or dest_path.endswith((".tar.gz", ".tgz"))) else "w"
            with tarfile.open(dest_path, mode) as tf:
                for src in sources:
                    src_path = os.path.abspath(src)
                    arcname = os.path.basename(src_path)
                    tf.add(src_path, arcname=arcname)
            return dest_path

        raise ValueError(f"Unsupported archive format: {format}")

    def extract_archive(self, archive_path: str, dest_dir: str) -> str:
        arch_abs = os.path.abspath(archive_path)
        dest_abs = os.path.abspath(dest_dir)
        os.makedirs(dest_abs, exist_ok=True)

        if zipfile.is_zipfile(arch_abs):
            with zipfile.ZipFile(arch_abs, "r") as zf:
                for member in zf.infolist():
                    target = os.path.abspath(os.path.join(dest_abs, member.filename))
                    if not target.startswith(dest_abs):
                        raise PermissionError(f"Path traversal detected in archive: {member.filename}")
                zf.extractall(dest_abs)
            return dest_abs

        elif tarfile.is_tarfile(arch_abs):
            with tarfile.open(arch_abs, "r:*") as tf:
                for member in tf.getmembers():
                    target = os.path.abspath(os.path.join(dest_abs, member.name))
                    if not target.startswith(dest_abs):
                        raise PermissionError(f"Path traversal detected in tar: {member.name}")
                tf.extractall(dest_abs)
            return dest_abs

        raise ValueError(f"File is not a valid zip or tar archive: {archive_path}")

    def inspect_archive(self, archive_path: str) -> List[dict]:
        arch_abs = os.path.abspath(archive_path)
        items = []

        if zipfile.is_zipfile(arch_abs):
            with zipfile.ZipFile(arch_abs, "r") as zf:
                for info in zf.infolist():
                    items.append({
                        "name": info.filename,
                        "size_bytes": info.file_size,
                        "compressed_bytes": info.compress_size,
                        "is_dir": info.is_dir(),
                    })
            return items

        elif tarfile.is_tarfile(arch_abs):
            with tarfile.open(arch_abs, "r:*") as tf:
                for member in tf.getmembers():
                    items.append({
                        "name": member.name,
                        "size_bytes": member.size,
                        "is_dir": member.isdir(),
                    })
            return items

        raise ValueError(f"File is not a valid zip or tar archive: {archive_path}")

    def read_text_file(self, file_path: str, max_chars: int = 50000) -> str:
        path_abs = os.path.abspath(file_path)
        if not os.path.isfile(path_abs):
            raise FileNotFoundError(f"File not found: {file_path}")
        with open(path_abs, "r", encoding="utf-8", errors="replace") as f:
            content = f.read(max_chars + 1)
        if len(content) > max_chars:
            return content[:max_chars] + f"\n\n... [Truncated after {max_chars} chars] ..."
        return content

    def write_text_file(self, file_path: str, content: str, overwrite: bool = True) -> bool:
        path_abs = os.path.abspath(file_path)
        if os.path.exists(path_abs) and not overwrite:
            return False
        os.makedirs(os.path.dirname(path_abs), exist_ok=True)
        with open(path_abs, "w", encoding="utf-8", errors="replace") as f:
            f.write(content)
        return True

    def delete_path(self, target_path: str) -> bool:
        path_abs = os.path.abspath(target_path)
        if not os.path.exists(path_abs):
            return False
        if os.path.isdir(path_abs):
            shutil.rmtree(path_abs)
        else:
            os.remove(path_abs)
        return True
