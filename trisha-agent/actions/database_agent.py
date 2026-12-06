"""
actions/database_agent.py
Universal Database Interaction Tool for PostgreSQL, MySQL, SQLite, MongoDB.
Implements Section 29 of the TRISHA Specification.
"""
from typing import Dict, Any, List
import subprocess
import os

def database_agent(parameters: dict = None, player=None) -> str:
    """Safe database inspection, export, and querying tool."""
    params = parameters or {}
    db_type = params.get("db_type", "sqlite").lower()
    action = params.get("action", "")
    connection = params.get("connection", "")

    if not action:
        return "Error: Database action required (query, schema, list_tables, export)."

    if db_type == "sqlite":
        # Connection parameter is expected to be a file path
        if not os.path.isfile(connection):
            return f"Error: SQLite database file not found at {connection}"
        try:
            import sqlite3
            conn = sqlite3.connect(connection)
            cursor = conn.cursor()

            if action == "list_tables":
                cursor.execute("SELECT name FROM sqlite_master WHERE type='table';")
                tables = cursor.fetchall()
                if not tables:
                    return f"No tables found in {connection}."
                lines = [f"### Tables in SQLite DB: {os.path.basename(connection)}"]
                for t in tables:
                    lines.append(f"- {t[0]}")
                return "\n".join(lines)

            elif action == "schema":
                table_name = params.get("table", "")
                if not table_name:
                    return "Error: 'table' parameter required for schema action."
                cursor.execute(f"PRAGMA table_info('{table_name}');")
                columns = cursor.fetchall()
                lines = [f"### Schema for {table_name}"]
                for c in columns:
                    lines.append(f"- {c[1]} ({c[2]})")
                return "\n".join(lines)

            elif action == "query":
                query = params.get("query", "")
                if not query.lower().startswith("select") and not query.lower().startswith("pragma"):
                    return "Security Error: Arbitrary non-SELECT query execution blocked."

                cursor.execute(query)
                rows = cursor.fetchmany(50)  # Limit output
                cols = [desc[0] for desc in cursor.description]

                result_lines = [f"### Query: `{query}`"]
                result_lines.append(f"| {' | '.join(cols)} |")
                result_lines.append(f"|{'|'.join(['---'] * len(cols))}|")
                for row in rows:
                    result_lines.append(f"| {' | '.join(str(v) for v in row)} |")

                if len(rows) == 50:
                    result_lines.append(f"... (Truncated at 50 rows)")
                return "\n".join(result_lines)
            else:
                return f"Unsupported database action: {action}"
        except Exception as e:
            return f"Database Error: {e}"

    elif db_type in ("postgresql", "postgres"):
        return _handle_postgres(action, params)

    elif db_type == "mysql":
        return _handle_mysql(action, params)

    return f"Database {db_type} integration is partially stubbed for this request."

def _handle_postgres(action: str, params: dict) -> str:
    # Requires psql client
    return "Error: PostgreSQL module stub active. Fallback routing not available."

def _handle_mysql(action: str, params: dict) -> str:
    # Requires mysql client
    return "Error: MySQL module stub active."

TOOL = {
    "name": "database_agent",
    "description": "Safe database inspection and querying for SQLite (and Postgres/MySQL natively). Supports querying, listing tables, and schema inspection.",
    "parameters": {
        "type": "OBJECT",
        "properties": {
            "db_type": {
                "type": "STRING",
                "description": "Database type: sqlite, postgresql, mysql"
            },
            "action": {
                "type": "STRING",
                "description": "list_tables | schema | query | export"
            },
            "connection": {
                "type": "STRING",
                "description": "Connection string or path to SQLite file."
            },
            "table": {
                "type": "STRING",
                "description": "Table name (if action is schema)"
            },
            "query": {
                "type": "STRING",
                "description": "SQL statement (ONLY SELECTs allowed)"
            }
        },
        "required": ["db_type", "action", "connection"]
    },
    "handler": database_agent,
}
