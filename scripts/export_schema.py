"""Print the CREATE TABLE statements generated from the ORM for PostgreSQL and SQLite.

Usage:  python scripts/export_schema.py postgresql > database/schema_postgresql.sql
"""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
os.environ.setdefault("SECRET_KEY", "schema-export")
from sqlalchemy.dialects import postgresql, sqlite  # noqa: E402
from sqlalchemy.schema import CreateIndex, CreateTable  # noqa: E402

from app.database import Base  # noqa: E402
import app.models  # noqa: E402,F401

dialect = {"postgresql": postgresql.dialect(), "sqlite": sqlite.dialect()}[sys.argv[1] if len(sys.argv) > 1 else "postgresql"]
print(f"-- Generated from backend/app/models.py for {dialect.name}\n")
for table in Base.metadata.sorted_tables:
    print(str(CreateTable(table).compile(dialect=dialect)).strip() + ";\n")
    for idx in table.indexes:
        print(str(CreateIndex(idx).compile(dialect=dialect)).strip() + ";")
    print()
