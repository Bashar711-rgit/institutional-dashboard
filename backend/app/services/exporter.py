"""CSV and Excel export helpers (CSV is written with a UTF-8 BOM so Arabic opens correctly in Excel)."""
from __future__ import annotations

import csv
import io
from datetime import datetime, timezone

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter


def rows_to_csv(rows: list[dict], columns: list[str] | None = None) -> bytes:
    columns = columns or (list(rows[0].keys()) if rows else [])
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(columns)
    for r in rows:
        writer.writerow(["" if r.get(c) is None else r.get(c) for c in columns])
    return ("\ufeff" + buf.getvalue()).encode("utf-8")


def _write_sheet(ws, rows: list[dict], columns: list[str], rtl: bool):
    ws.sheet_view.rightToLeft = rtl
    header_fill = PatternFill("solid", fgColor="1E3A5F")
    ws.append(columns)
    for cell in ws[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center")
    for r in rows:
        ws.append([r.get(c) for c in columns])
    for i, c in enumerate(columns, start=1):
        width = max([len(str(c))] + [len(str(r.get(c) or "")) for r in rows[:200]]) + 2
        ws.column_dimensions[get_column_letter(i)].width = min(max(width, 10), 45)
    ws.freeze_panes = "A2"


def build_workbook(sheets: list[tuple[str, list[dict], list[str] | None]], meta: dict | None = None,
                   rtl: bool = True) -> bytes:
    wb = Workbook()
    first = True
    if meta:
        ws = wb.active
        ws.title = "Summary"
        ws.sheet_view.rightToLeft = rtl
        ws.append(["البند / Item", "القيمة / Value"])
        for cell in ws[1]:
            cell.font = Font(bold=True)
        for k, v in meta.items():
            ws.append([k, v if isinstance(v, (int, float)) or v is None else str(v)])
        ws.append(["exported_at", datetime.now(timezone.utc).isoformat()])
        ws.column_dimensions["A"].width = 36
        ws.column_dimensions["B"].width = 60
        first = False
    for title, rows, columns in sheets:
        columns = columns or (list(rows[0].keys()) if rows else [])
        ws = wb.active if first else wb.create_sheet()
        first = False
        ws.title = title[:31]
        _write_sheet(ws, rows, columns, rtl)
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()
