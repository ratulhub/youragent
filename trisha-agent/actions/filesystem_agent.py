import os
import glob
import sys
from typing import Dict, Any, List
from computer import get_computer_provider
from computer.core.filesystem import FileNode

def format_nodes(nodes: List[FileNode], max_results: int = 50) -> str:
    if not nodes:
        return "No files found."

    lines = [f"Found {len(nodes)} matches (showing up to {max_results}):"]
    for n in nodes[:max_results]:
        type_str = "DIR " if n.is_dir else "FILE"
        size_kb = n.size_bytes / 1024
        lines.append(f"- [{type_str}] `{n.path}` ({size_kb:.1f} KB)")

    if len(nodes) > max_results:
        lines.append(f"... and {len(nodes) - max_results} more.")
    return "\n".join(lines)

def search_everything_router(query: str, root_dir: str = None) -> str:
    """
    Section 56: SEARCH EVERYTHING - Multi-source global search engine router across
    Filesystem, Installed Apps, Running Processes, Clipboard, Downloads, and Documents.
    """
    provider = get_computer_provider()
    query_lower = query.lower().strip()
    results_blocks = [f"## Global Search Results for '{query}'\n"]

    # 1. Search Clipboard
    try:
        clip_text = provider.get_clipboard()
        if clip_text and query_lower in clip_text.lower():
            results_blocks.append(f"### Clipboard Match\n- Text: `{clip_text[:200]}`\n")
    except Exception:
        pass

    # 2. Search Installed Applications
    try:
        apps = provider.list_applications()
        matched_apps = [a for a in apps if query_lower in a.name.lower()]
        if matched_apps:
            lines = ["### Installed Applications Matches:"]
            for app in matched_apps[:10]:
                path_str = f" ({app.install_path})" if app.install_path else ""
                lines.append(f"- **{app.name}**{path_str}")
            results_blocks.append("\n".join(lines) + "\n")
    except Exception:
        pass

    # 3. Search Running Processes
    try:
        procs = provider.find_processes(query_lower)
        if procs:
            lines = ["### Running Processes Matches:"]
            for p in procs[:10]:
                lines.append(f"- **{p.name}** (PID {p.pid}, {p.memory_mb:.1f} MB RAM)")
            results_blocks.append("\n".join(lines) + "\n")
    except Exception:
        pass

    # 4. Search Filesystem across key directories (Downloads, Documents, Desktop, User Profile, Current Project)
    home_dir = os.path.expanduser("~")
    search_dirs = []
    if root_dir and os.path.isdir(root_dir):
        search_dirs.append(root_dir)

    for sub in ["Downloads", "Documents", "Desktop"]:
        p = os.path.join(home_dir, sub)
        if os.path.isdir(p) and p not in search_dirs:
            search_dirs.append(p)

    cwd = os.getcwd()
    if cwd not in search_dirs:
        search_dirs.append(cwd)

    fs_matches: List[FileNode] = []
    for sdir in search_dirs:
        try:
            matched_nodes = provider.filesystem.search_by_name(sdir, f"*{query}*", recursive=True)
            for node in matched_nodes:
                if node.path not in [m.path for m in fs_matches]:
                    fs_matches.append(node)
        except Exception:
            continue

    if fs_matches:
        results_blocks.append("### Filesystem Matches:")
        results_blocks.append(format_nodes(fs_matches, max_results=30) + "\n")

    if len(results_blocks) == 1:
        return f"No matches found across any system source for query '{query}'."

    return "\n".join(results_blocks)

def filesystem_agent(parameters: dict = None, player=None) -> str:
    """
    Autonomous tool to perform file searches, archive management,
    search everything router, and file read/write/delete operations across the computer.
    """
    params = parameters or {}
    action = params.get("action", "").lower().strip()

    if not action:
        return "Error: 'action' parameter is required."

    provider = get_computer_provider()

    if player:
        player.write_log(f"[Filesystem] {action}")

    # ── Section 56: Search Everything ──────────────────────────────────────────
    if action in ("search_everything", "global_search"):
        query = params.get("text_query") or params.get("pattern") or params.get("query") or ""
        if not query:
            return "Error: 'query' parameter is required for search_everything."
        return search_everything_router(query, root_dir=params.get("directory"))

    try:
        fs = provider.filesystem
    except (NotImplementedError, AttributeError):
        return "Error: Filesystem operations are not fully supported on this OS yet."

    # ── Search Actions ────────────────────────────────────────────────────────
    if action in ("find_file", "search_metadata", "search_content", "find_duplicates"):
        directory = params.get("directory", "")
        if not directory:
            return f"Error: 'directory' is required for '{action}' action."
        if not os.path.isdir(directory):
            return f"Error: Directory '{directory}' does not exist or is inaccessible."

        if action == "find_file":
            pattern = params.get("pattern", "*")
            recursive = params.get("recursive", True)
            results = fs.search_by_name(directory, pattern, recursive)
            return format_nodes(results)

        elif action == "search_metadata":
            results = fs.search_by_metadata(
                directory,
                min_size=params.get("min_size"),
                max_size=params.get("max_size"),
                modified_after=params.get("modified_after"),
                modified_before=params.get("modified_before")
            )
            return format_nodes(results)

        elif action == "search_content":
            text_query = params.get("text_query")
            if not text_query:
                return "Error: 'text_query' is required for search_content action."
            results = fs.search_content(directory, text_query, params.get("extensions"))
            return format_nodes(results)

        elif action == "find_duplicates":
            duplicates = fs.find_duplicates(directory, params.get("extensions"))
            if not duplicates:
                return "No duplicates found."

            lines = [f"Found {len(duplicates)} groups of duplicate files:"]
            for i, group in enumerate(duplicates[:20]):
                lines.append(f"\nGroup {i+1} ({group[0].size_bytes} bytes each):")
                for node in group:
                    lines.append(f"  - `{node.path}`")
            if len(duplicates) > 20:
                lines.append(f"\n... and {len(duplicates) - 20} more groups.")
            return "\n".join(lines)

    # ── Archive Operations ────────────────────────────────────────────────────
    elif action in ("compress_archive", "compress", "zip"):
        sources = params.get("sources") or params.get("source") or params.get("files") or []
        if isinstance(sources, str):
            sources = [s.strip() for s in sources.split(",") if s.strip()]
        dest = params.get("destination") or params.get("dest_archive") or params.get("archive_path") or ""
        fmt = params.get("format", "zip")

        if not sources or not dest:
            return "Error: 'sources' and 'destination' are required for compress_archive."

        try:
            created = fs.compress_archive(sources, dest, format=fmt)
            return f"Successfully created archive: {created}"
        except Exception as e:
            return f"Error compressing archive: {e}"

    elif action in ("extract_archive", "extract", "unzip"):
        arch_path = params.get("archive_path") or params.get("source") or ""
        dest_dir = params.get("destination") or params.get("dest_dir") or params.get("directory") or ""

        if not arch_path or not dest_dir:
            return "Error: 'archive_path' and 'destination' are required for extract_archive."

        try:
            extracted_to = fs.extract_archive(arch_path, dest_dir)
            return f"Successfully extracted archive to: {extracted_to}"
        except Exception as e:
            return f"Error extracting archive: {e}"

    elif action in ("inspect_archive", "view_archive", "list_archive"):
        arch_path = params.get("archive_path") or params.get("source") or ""
        if not arch_path:
            return "Error: 'archive_path' is required for inspect_archive."

        try:
            items = fs.inspect_archive(arch_path)
            if not items:
                return f"Archive is empty: {arch_path}"
            lines = [f"Archive Contents ({len(items)} items):"]
            for it in items[:50]:
                kind = "DIR " if it["is_dir"] else "FILE"
                lines.append(f"- [{kind}] {it['name']} ({it['size_bytes']} bytes)")
            if len(items) > 50:
                lines.append(f"... and {len(items) - 50} more items.")
            return "\n".join(lines)
        except Exception as e:
            return f"Error inspecting archive: {e}"

    # ── File Operations ───────────────────────────────────────────────────────
    elif action in ("read_file", "read"):
        file_path = params.get("file_path") or params.get("path") or ""
        max_chars = int(params.get("max_chars", 50000))
        if not file_path:
            return "Error: 'file_path' is required for read_file."
        try:
            content = fs.read_text_file(file_path, max_chars=max_chars)
            return f"=== File: {file_path} ===\n{content}"
        except Exception as e:
            return f"Error reading file '{file_path}': {e}"

    elif action in ("write_file", "write"):
        file_path = params.get("file_path") or params.get("path") or ""
        content = params.get("content", "")
        overwrite = bool(params.get("overwrite", True))
        if not file_path:
            return "Error: 'file_path' is required for write_file."
        try:
            success = fs.write_text_file(file_path, content, overwrite=overwrite)
            if success:
                return f"Successfully wrote to file: {file_path} ({len(content)} characters)"
            return f"File already exists and overwrite=False: {file_path}"
        except Exception as e:
            return f"Error writing file '{file_path}': {e}"

    elif action in ("delete_file", "delete", "remove"):
        target_path = params.get("file_path") or params.get("path") or params.get("target_path") or ""
        if not target_path:
            return "Error: 'file_path' is required for delete_file."
        try:
            success = fs.delete_path(target_path)
            if success:
                return f"Successfully deleted: {target_path}"
            return f"Path does not exist: {target_path}"
        except Exception as e:
            return f"Error deleting '{target_path}': {e}"

    return f"Error: Unknown action '{action}'"

TOOL = {
    "name": "filesystem_agent",
    "description": (
        "Universal Filesystem Agent: search_everything across all system sources, "
        "find files by name/metadata/content/duplicates, compress/extract archives (zip/tar.gz), "
        "inspect archives, and read/write/delete files."
    ),
    "parameters": {
        "type": "OBJECT",
        "properties": {
            "action": {
                "type": "STRING",
                "description": "search_everything | find_file | search_metadata | search_content | find_duplicates | compress | extract | inspect_archive | read_file | write_file | delete_file"
            },
            "directory": {
                "type": "STRING",
                "description": "Directory to search within, or destination directory for extract."
            },
            "file_path": {
                "type": "STRING",
                "description": "Path to file for read_file, write_file, or delete_file."
            },
            "archive_path": {
                "type": "STRING",
                "description": "Archive path for extract_archive or inspect_archive."
            },
            "sources": {
                "type": "ARRAY",
                "items": {"type": "STRING"},
                "description": "List of source paths to compress into an archive."
            },
            "destination": {
                "type": "STRING",
                "description": "Destination archive path (for compress) or target directory (for extract)."
            },
            "content": {
                "type": "STRING",
                "description": "Content to write for write_file."
            },
            "pattern": {
                "type": "STRING",
                "description": "Glob pattern for find_file (e.g. '*.py')."
            },
            "recursive": {
                "type": "BOOLEAN",
                "description": "Whether to search subdirectories (default true)."
            },
            "text_query": {
                "type": "STRING",
                "description": "Text to search for inside files for search_content or query for search_everything."
            },
            "extensions": {
                "type": "ARRAY",
                "items": {"type": "STRING"},
                "description": "List of extensions to filter (e.g. ['py', 'txt'])."
            },
            "min_size": {
                "type": "INTEGER",
                "description": "Minimum file size in bytes for search_metadata."
            },
            "max_size": {
                "type": "INTEGER",
                "description": "Maximum file size in bytes for search_metadata."
            },
            "overwrite": {
                "type": "BOOLEAN",
                "description": "Whether to overwrite existing files in write_file (default true)."
            }
        },
        "required": ["action"]
    },
    "handler": filesystem_agent,
}
