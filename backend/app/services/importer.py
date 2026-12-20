"""File ingestion: validation, parsing (CSV / XLSX / XLS), column-type inference and
conversion of rows into JSON-serialisable documents for the schema-free record store.
No assumption is made about column names — every organisation can bring its own schema.
"""
from __future__ import annotations

import io
import math
import re
from dataclasses import dataclass

import numpy as np
import pandas as pd

ALLOWED_EXTENSIONS = {"csv", "xlsx", "xlsm", "xls"}
CSV_ENCODINGS = ("utf-8-sig", "utf-8", "cp1256", "latin-1")
BOOL_TOKENS = {"true", "false", "yes", "no", "نعم", "لا", "صح", "خطأ"}


class ImportError_(ValueError):
    """Raised with a machine-readable code (translated by the frontend)."""

    def __init__(self, code: str, detail: str = ""):
        super().__init__(code)
        self.code = code
        self.detail = detail


@dataclass
class ParsedFile:
    raw: pd.DataFrame          # original values as strings/objects
    typed: pd.DataFrame        # converted values (numeric -> float, datetime -> Timestamp)
    dtypes: dict[str, str]     # column -> numeric | datetime | category | boolean | text
    file_type: str
    parse_failures: dict[str, int]  # non-null raw values that could not be converted


def file_extension(filename: str) -> str:
    return filename.rsplit(".", 1)[-1].lower() if "." in filename else ""


def validate_file(filename: str, size: int, max_mb: float) -> str:
    ext = file_extension(filename)
    if ext not in ALLOWED_EXTENSIONS:
        raise ImportError_("unsupported_file_type", ext)
    if size == 0:
        raise ImportError_("empty_file")
    if size > max_mb * 1024 * 1024:
        raise ImportError_("file_too_large", f"{size}")
    return ext


def _read_csv(content: bytes) -> pd.DataFrame:
    last_err: Exception | None = None
    for enc in CSV_ENCODINGS:
        try:
            text = content.decode(enc)
        except UnicodeDecodeError as exc:
            last_err = exc
            continue
        sample = text[:5000]
        sep = max([",", ";", "\t", "|"], key=sample.count)
        try:
            return pd.read_csv(io.StringIO(text), sep=sep, dtype=str, keep_default_na=False, skipinitialspace=False)
        except Exception as exc:  # pandas parser error
            last_err = exc
    raise ImportError_("unreadable_file", str(last_err))


def _read_excel(content: bytes, ext: str) -> pd.DataFrame:
    engine = "xlrd" if ext == "xls" else "openpyxl"
    try:
        df = pd.read_excel(io.BytesIO(content), sheet_name=0, dtype=object, engine=engine)
    except ImportError as exc:
        raise ImportError_("excel_engine_missing", str(exc))
    except Exception as exc:
        raise ImportError_("unreadable_file", str(exc))
    return df


def _clean_columns(cols: list) -> list[str]:
    out: list[str] = []
    seen: dict[str, int] = {}
    for i, c in enumerate(cols):
        name = str(c).strip() if c is not None and not (isinstance(c, float) and math.isnan(c)) else ""
        if not name or name.lower().startswith("unnamed:"):
            name = f"column_{i + 1}"
        base = name
        if base in seen:
            seen[base] += 1
            name = f"{base}_{seen[base]}"
        else:
            seen[base] = 1
        out.append(name)
    return out


def _normalize_missing(series: pd.Series) -> pd.Series:
    def norm(v):
        if v is None:
            return None
        if isinstance(v, float) and math.isnan(v):
            return None
        if isinstance(v, str):
            s = v.strip()
            if s == "" or s.lower() in {"na", "n/a", "null", "none", "nan", "-"}:
                return None
            return v
        return v

    return series.map(norm).astype(object)


_NUM_CLEAN = re.compile(r"[,\s٬]")
_ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩٫", "0123456789.")


def _to_numeric(series: pd.Series) -> pd.Series:
    def conv(v):
        if v is None:
            return np.nan
        if isinstance(v, bool):
            return float(v)
        if isinstance(v, (int, float, np.integer, np.floating)):
            return float(v)
        s = _NUM_CLEAN.sub("", str(v).translate(_ARABIC_DIGITS))
        if s.endswith("%"):
            s = s[:-1]
        try:
            return float(s)
        except ValueError:
            return np.nan

    return series.map(conv).astype(float)


def _to_datetime(series: pd.Series) -> pd.Series:
    def conv(v):
        if v is None:
            return pd.NaT
        if isinstance(v, (pd.Timestamp,)) or hasattr(v, "year"):
            try:
                return pd.Timestamp(v)
            except Exception:
                return pd.NaT
        return v

    s = series.map(conv)
    return pd.to_datetime(s, errors="coerce", format="mixed")


def infer_dtype(series: pd.Series) -> tuple[str, pd.Series, int]:
    """Return (dtype, converted_series, parse_failures)."""
    non_null = series.dropna()
    n = len(non_null)
    if n == 0:
        return "text", series, 0
    lowered = non_null.map(lambda v: str(v).strip().lower())
    uniq = set(lowered.unique())
    if uniq and uniq <= BOOL_TOKENS and len(uniq) <= 2:
        mapping = {"true": True, "yes": True, "نعم": True, "صح": True,
                   "false": False, "no": False, "لا": False, "خطأ": False}
        conv = series.map(lambda v: None if v is None else mapping.get(str(v).strip().lower()))
        return "boolean", conv, 0

    numeric = _to_numeric(series)
    num_ok = int(numeric.notna().sum())
    if num_ok / n >= 0.95:
        return "numeric", numeric, n - num_ok

    # Dates: only try on string-like values that contain digits and a separator.
    sample = non_null.astype(str).head(200)
    looks_date = sample.str.contains(r"\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}", regex=True).mean() >= 0.8 or any(
        hasattr(v, "year") for v in non_null.head(50)
    )
    if looks_date:
        dates = _to_datetime(series)
        ok = int(dates.notna().sum())
        if ok / n >= 0.9:
            return "datetime", dates, n - ok

    nunique = non_null.astype(str).nunique()
    if nunique <= 50 or nunique / n <= 0.05:
        return "category", series.map(lambda v: None if v is None else str(v)), 0
    return "text", series.map(lambda v: None if v is None else str(v)), 0


def parse_file(content: bytes, filename: str, max_mb: float = 60) -> ParsedFile:
    ext = validate_file(filename, len(content), max_mb)
    df = _read_csv(content) if ext == "csv" else _read_excel(content, ext)
    df = df.dropna(how="all")
    if df.shape[1] == 0 or df.shape[0] == 0:
        raise ImportError_("no_rows")
    df.columns = _clean_columns(list(df.columns))
    raw = pd.DataFrame({c: _normalize_missing(df[c]) for c in df.columns})
    raw = raw.reset_index(drop=True)
    # Drop rows that are entirely empty after normalisation.
    raw = raw[~raw.isna().all(axis=1)].reset_index(drop=True)
    if raw.empty:
        raise ImportError_("no_rows")

    typed_cols: dict[str, pd.Series] = {}
    dtypes: dict[str, str] = {}
    failures: dict[str, int] = {}
    for col in raw.columns:
        dtype, conv, fails = infer_dtype(raw[col])
        dtypes[col] = dtype
        typed_cols[col] = conv
        failures[col] = fails
    typed = pd.DataFrame(typed_cols)
    return ParsedFile(raw=raw, typed=typed, dtypes=dtypes, file_type=ext, parse_failures=failures)


def _json_value(v, dtype: str):
    if v is None:
        return None
    if isinstance(v, float) and math.isnan(v):
        return None
    if v is pd.NaT:
        return None
    if dtype == "datetime":
        try:
            ts = pd.Timestamp(v)
        except Exception:
            return None
        if pd.isna(ts):
            return None
        return ts.date().isoformat() if ts == ts.normalize() else ts.isoformat()
    if dtype == "numeric":
        f = float(v)
        return int(f) if f.is_integer() and abs(f) < 2**53 else f
    if dtype == "boolean":
        return bool(v)
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (np.floating,)):
        return float(v)
    return str(v)


def to_records(typed: pd.DataFrame, dtypes: dict[str, str]) -> list[dict]:
    cols = list(typed.columns)
    values = typed.to_numpy(dtype=object)
    return [{c: _json_value(row[i], dtypes[c]) for i, c in enumerate(cols)} for row in values]


def frame_from_records(records: list[dict], columns: list[tuple[str, str]]) -> pd.DataFrame:
    """Rebuild a typed DataFrame from stored JSON records using column metadata."""
    names = [c for c, _ in columns]
    df = pd.DataFrame.from_records(records, columns=names) if records else pd.DataFrame(columns=names)
    for name, dtype in columns:
        if dtype == "numeric":
            df[name] = pd.to_numeric(df[name], errors="coerce")
        elif dtype == "datetime":
            df[name] = pd.to_datetime(df[name], errors="coerce", format="ISO8601", utc=False)
        elif dtype == "boolean":
            df[name] = df[name].astype(object)
    return df


def preview(parsed: ParsedFile, n: int = 20) -> dict:
    head = parsed.typed.head(n)
    return {
        "columns": [{"name": c, "dtype": parsed.dtypes[c]} for c in parsed.typed.columns],
        "rows": to_records(head, parsed.dtypes),
        "row_count": int(len(parsed.typed)),
    }
