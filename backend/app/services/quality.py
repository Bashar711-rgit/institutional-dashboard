"""Four-dimension data-quality engine (missing values, duplicates, outliers, consistency).

The report is computed from the uploaded file itself — nothing is hard-coded.
Outliers use the Tukey "far out" fence (Q1-3·IQR, Q3+3·IQR) to avoid flagging natural skew.
Score (0-100) = 100 x (0.35 completeness + 0.25 uniqueness + 0.20 validity + 0.20 consistency).
"""
from __future__ import annotations

import math
from datetime import datetime, timezone

import numpy as np
import pandas as pd

WEIGHTS = {"completeness": 0.35, "uniqueness": 0.25, "validity": 0.20, "consistency": 0.20}


def _r(x: float, nd: int = 2) -> float:
    if x is None or (isinstance(x, float) and (math.isnan(x) or math.isinf(x))):
        return 0.0
    return round(float(x), nd)


def iqr_outlier_mask(s: pd.Series, k: float = 3.0) -> pd.Series:
    vals = s.dropna()
    if len(vals) < 8:
        return pd.Series(False, index=s.index)
    q1, q3 = vals.quantile(0.25), vals.quantile(0.75)
    iqr = q3 - q1
    if iqr == 0:
        # Degenerate distribution: flag values far from the median using MAD-like rule.
        med = vals.median()
        spread = (vals - med).abs().median()
        if spread == 0:
            return pd.Series(False, index=s.index)
        return ((s - med).abs() > 10 * spread).fillna(False)
    lo, hi = q1 - k * iqr, q3 + k * iqr
    return ((s < lo) | (s > hi)).fillna(False)


def _category_inconsistencies(s: pd.Series) -> tuple[int, list[list[str]]]:
    """Values that differ only by case / surrounding or repeated whitespace."""
    vals = s.dropna().astype(str)
    if vals.empty:
        return 0, []
    norm = vals.str.strip().str.lower().str.replace(r"\s+", " ", regex=True)
    groups = pd.DataFrame({"v": vals, "n": norm}).groupby("n")["v"].agg(lambda x: sorted(set(x)))
    variants = [g for g in groups if len(g) > 1]
    if not variants:
        return 0, []
    # Count cells not matching the most frequent spelling of their group.
    counts = vals.value_counts()
    bad = 0
    for g in variants:
        top = max(g, key=lambda v: counts.get(v, 0))
        bad += int(sum(counts.get(v, 0) for v in g if v != top))
    return bad, variants[:5]


def analyze(raw: pd.DataFrame, typed: pd.DataFrame, dtypes: dict[str, str],
            parse_failures: dict[str, int] | None = None) -> dict:
    parse_failures = parse_failures or {}
    n_rows, n_cols = typed.shape
    total_cells = max(n_rows * n_cols, 1)

    missing_per_col = raw.isna().sum()
    total_missing = int(missing_per_col.sum())

    # Duplicates on the raw string representation (exact duplicate rows).
    dup_mask = raw.astype(str).duplicated(keep="first")
    duplicate_rows = int(dup_mask.sum())

    columns: list[dict] = []
    total_outliers = 0
    numeric_cells = 0
    total_inconsistent = 0
    checks: list[dict] = []
    now = pd.Timestamp(datetime.now(timezone.utc).replace(tzinfo=None))

    for col in typed.columns:
        dtype = dtypes[col]
        s = typed[col]
        miss = int(missing_per_col[col])
        non_null = int(n_rows - miss)
        info: dict = {
            "name": col,
            "dtype": dtype,
            "missing": miss,
            "missing_pct": _r(100 * miss / n_rows if n_rows else 0),
            "unique": int(raw[col].dropna().astype(str).nunique()),
            "outliers": 0,
            "inconsistent": 0,
            "issues": [],
        }
        inconsistent = int(parse_failures.get(col, 0))
        if inconsistent:
            info["issues"].append({"type": "type_mismatch", "count": inconsistent})
            checks.append({"check": "type_mismatch", "column": col, "count": inconsistent, "passed": False})

        if dtype == "numeric":
            numeric_cells += non_null
            mask = iqr_outlier_mask(s)
            out = int(mask.sum())
            info["outliers"] = out
            total_outliers += out
            desc = s.describe()
            info["stats"] = {
                "min": _r(desc.get("min", np.nan), 4), "max": _r(desc.get("max", np.nan), 4),
                "mean": _r(desc.get("mean", np.nan), 4), "median": _r(s.median(), 4),
                "std": _r(desc.get("std", np.nan), 4),
            }
            neg = int((s < 0).sum())
            if 0 < neg <= 0.05 * max(non_null, 1):
                inconsistent += neg
                info["issues"].append({"type": "unexpected_negative", "count": neg})
                checks.append({"check": "unexpected_negative", "column": col, "count": neg, "passed": False})
        elif dtype == "datetime":
            if s.notna().any():
                info["stats"] = {"min": str(s.min().date()), "max": str(s.max().date())}
                future = int((s > now + pd.Timedelta(days=1)).sum())
                if future:
                    inconsistent += future
                    info["issues"].append({"type": "future_date", "count": future})
                    checks.append({"check": "future_date", "column": col, "count": future, "passed": False})
        elif dtype in ("category", "text"):
            bad, variants = _category_inconsistencies(raw[col])
            if bad:
                inconsistent += bad
                info["issues"].append({"type": "label_variants", "count": bad, "examples": variants})
                checks.append({"check": "label_variants", "column": col, "count": bad, "passed": False})
            ws = int(raw[col].dropna().astype(str).map(lambda v: v != v.strip()).sum())
            if ws:
                inconsistent += ws
                info["issues"].append({"type": "whitespace", "count": ws})
                checks.append({"check": "whitespace", "column": col, "count": ws, "passed": False})
            if dtype == "category":
                info["top_values"] = [
                    {"value": str(k), "count": int(v)}
                    for k, v in raw[col].dropna().astype(str).value_counts().head(5).items()
                ]

        info["inconsistent"] = inconsistent
        total_inconsistent += inconsistent
        col_completeness = 1 - (miss / n_rows if n_rows else 0)
        col_validity = 1 - (info["outliers"] / non_null if non_null else 0)
        col_consistency = 1 - (inconsistent / non_null if non_null else 0)
        info["score"] = _r(100 * (0.5 * col_completeness + 0.25 * col_validity + 0.25 * col_consistency), 1)
        columns.append(info)

    if not any(c["check"] == "type_mismatch" for c in checks):
        checks.append({"check": "type_mismatch", "column": None, "count": 0, "passed": True})
    for name in ("label_variants", "future_date", "unexpected_negative", "whitespace"):
        if not any(c["check"] == name for c in checks):
            checks.append({"check": name, "column": None, "count": 0, "passed": True})

    completeness = 1 - total_missing / total_cells
    uniqueness = 1 - duplicate_rows / n_rows if n_rows else 1
    validity = 1 - total_outliers / numeric_cells if numeric_cells else 1
    consistency = 1 - total_inconsistent / total_cells
    dims = {"completeness": completeness, "uniqueness": uniqueness, "validity": validity, "consistency": consistency}
    score = 100 * sum(WEIGHTS[k] * v for k, v in dims.items())

    return {
        "rows": int(n_rows),
        "columns_count": int(n_cols),
        "missing_cells": total_missing,
        "missing_pct": _r(100 * total_missing / total_cells, 3),
        "duplicate_rows": duplicate_rows,
        "duplicate_pct": _r(100 * duplicate_rows / n_rows if n_rows else 0, 3),
        "outliers": int(total_outliers),
        "outlier_pct": _r(100 * total_outliers / numeric_cells if numeric_cells else 0, 3),
        "inconsistent_cells": int(total_inconsistent),
        "consistency_checks": checks,
        "dimensions": {k: _r(100 * v, 2) for k, v in dims.items()},
        "score": _r(score, 1),
        "columns": columns,
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }
