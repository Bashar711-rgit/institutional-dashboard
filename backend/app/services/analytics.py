"""Generic analytics engine: one code path computes every KPI, trend, breakdown and comparison
from a user-supplied definition (aggregation, field, filters, group field, time field).
No KPI is hard-coded.
"""
from __future__ import annotations

import math
import threading
from collections import OrderedDict
from datetime import date, datetime

import numpy as np
import pandas as pd

AGG_FUNCS = {"sum", "avg", "count", "min", "max"}
FILTER_OPS = {"eq", "ne", "gt", "gte", "lt", "lte", "between", "in", "not_in", "contains", "is_null", "not_null"}
GRANULARITIES = {"day": "D", "week": "W-MON", "month": "MS", "quarter": "QS", "year": "YS"}


class AnalyticsError(ValueError):
    def __init__(self, code: str, detail: str = ""):
        super().__init__(code)
        self.code = code
        self.detail = detail


# ---------------------------------------------------------------- frame cache
class FrameCache:
    """Small in-process LRU cache of loaded DataFrames keyed by (dataset_id, version)."""

    def __init__(self, max_items: int = 12):
        self._data: OrderedDict[tuple[int, int], pd.DataFrame] = OrderedDict()
        self._lock = threading.Lock()
        self.max_items = max_items

    def get(self, key):
        with self._lock:
            df = self._data.get(key)
            if df is not None:
                self._data.move_to_end(key)
            return df

    def put(self, key, df):
        with self._lock:
            self._data[key] = df
            self._data.move_to_end(key)
            while len(self._data) > self.max_items:
                self._data.popitem(last=False)

    def invalidate(self, dataset_id: int):
        with self._lock:
            for k in [k for k in self._data if k[0] == dataset_id]:
                del self._data[k]

    def clear(self):
        with self._lock:
            self._data.clear()


frame_cache = FrameCache()


# ---------------------------------------------------------------- helpers
def clean_number(v) -> float | None:
    if v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    if math.isnan(f) or math.isinf(f):
        return None
    return round(f, 4)


def _require_field(df: pd.DataFrame, field: str | None, what: str = "field") -> str:
    if not field or field not in df.columns:
        raise AnalyticsError("unknown_field", f"{what}:{field}")
    return field


def _coerce_value(series: pd.Series, value):
    if pd.api.types.is_datetime64_any_dtype(series):
        return pd.to_datetime(value, errors="coerce")
    if pd.api.types.is_numeric_dtype(series):
        try:
            return float(value)
        except (TypeError, ValueError):
            raise AnalyticsError("invalid_filter_value", str(value))
    return None if value is None else str(value)


def apply_filters(df: pd.DataFrame, filters: list[dict] | None) -> pd.DataFrame:
    if not filters:
        return df
    mask = pd.Series(True, index=df.index)
    for f in filters:
        field = f.get("field")
        op = f.get("op", "eq")
        value = f.get("value")
        if op not in FILTER_OPS:
            raise AnalyticsError("invalid_filter_op", str(op))
        _require_field(df, field, "filter")
        s = df[field]
        if op == "is_null":
            mask &= s.isna()
            continue
        if op == "not_null":
            mask &= s.notna()
            continue
        if op in ("in", "not_in"):
            vals = value if isinstance(value, list) else [value]
            cvals = [_coerce_value(s, v) for v in vals]
            cmp = s.isin(cvals) if not pd.api.types.is_object_dtype(s) else s.astype(str).isin([str(v) for v in cvals])
            mask &= cmp if op == "in" else ~cmp
            continue
        if op == "between":
            if not isinstance(value, (list, tuple)) or len(value) != 2:
                raise AnalyticsError("invalid_filter_value", "between needs [min, max]")
            lo, hi = _coerce_value(s, value[0]), _coerce_value(s, value[1])
            mask &= (s >= lo) & (s <= hi)
            continue
        if op == "contains":
            mask &= s.astype(str).str.contains(str(value), case=False, na=False, regex=False)
            continue
        v = _coerce_value(s, value)
        if pd.api.types.is_object_dtype(s):
            sv = s.astype(str)
            if op == "eq":
                mask &= sv == str(v)
            elif op == "ne":
                mask &= sv != str(v)
            else:
                raise AnalyticsError("invalid_filter_op", f"{op} on text")
            continue
        if op == "eq":
            mask &= s == v
        elif op == "ne":
            mask &= s != v
        elif op == "gt":
            mask &= s > v
        elif op == "gte":
            mask &= s >= v
        elif op == "lt":
            mask &= s < v
        elif op == "lte":
            mask &= s <= v
    return df[mask.fillna(False)]


def apply_date_range(df: pd.DataFrame, time_field: str | None, date_from=None, date_to=None) -> pd.DataFrame:
    if not time_field or (date_from in (None, "") and date_to in (None, "")):
        return df
    _require_field(df, time_field, "time_field")
    s = df[time_field]
    if not pd.api.types.is_datetime64_any_dtype(s):
        raise AnalyticsError("time_field_not_datetime", time_field)
    mask = pd.Series(True, index=df.index)
    if date_from not in (None, ""):
        mask &= s >= pd.Timestamp(date_from)
    if date_to not in (None, ""):
        # inclusive end-of-day
        mask &= s < pd.Timestamp(date_to) + pd.Timedelta(days=1)
    return df[mask]


def aggregate(series_or_df, agg: str, field: str | None = None) -> float | None:
    if agg not in AGG_FUNCS:
        raise AnalyticsError("invalid_agg", agg)
    if isinstance(series_or_df, pd.DataFrame):
        df = series_or_df
        if agg == "count":
            if field and field in df.columns:
                return float(df[field].notna().sum())
            return float(len(df))
        _require_field(df, field)
        s = df[field]
    else:
        s = series_or_df
        if agg == "count":
            return float(s.notna().sum())
    if not pd.api.types.is_numeric_dtype(s):
        raise AnalyticsError("field_not_numeric", str(field))
    s = s.dropna()
    if s.empty:
        return None
    if agg == "sum":
        return float(s.sum())
    if agg == "avg":
        return float(s.mean())
    if agg == "min":
        return float(s.min())
    return float(s.max())


def compute_value(df, agg, field=None, filters=None, time_field=None, date_from=None, date_to=None):
    data = apply_filters(df, filters)
    data = apply_date_range(data, time_field, date_from, date_to)
    return clean_number(aggregate(data, agg, field))


def breakdown(df, agg, field, group_field, limit: int = 15, sort: str = "desc") -> list[dict]:
    _require_field(df, group_field, "group_field")
    if agg != "count":
        _require_field(df, field)
    g = df.groupby(df[group_field].astype(object).where(df[group_field].notna(), "—"), dropna=False)
    if agg == "count":
        res = g.size()
    else:
        if not pd.api.types.is_numeric_dtype(df[field]):
            raise AnalyticsError("field_not_numeric", field)
        fn = {"sum": "sum", "avg": "mean", "min": "min", "max": "max"}[agg]
        res = g[field].agg(fn)
    res = res.sort_values(ascending=(sort == "asc"))
    items = [{"key": _key(k), "value": clean_number(v)} for k, v in res.items()]
    if limit and len(items) > limit:
        head = items[:limit]
        if agg in ("sum", "count"):
            other = sum((i["value"] or 0) for i in items[limit:])
            head.append({"key": "__other__", "value": clean_number(other)})
        return head
    return items


def _key(k):
    if isinstance(k, (pd.Timestamp, datetime, date)):
        return pd.Timestamp(k).date().isoformat()
    if isinstance(k, (np.integer,)):
        return int(k)
    if isinstance(k, (np.floating, float)):
        return clean_number(k)
    return str(k)


def trend(df, agg, field, time_field, granularity: str = "month", group_field: str | None = None,
          max_series: int = 6) -> dict:
    _require_field(df, time_field, "time_field")
    if granularity not in GRANULARITIES:
        raise AnalyticsError("invalid_granularity", granularity)
    if not pd.api.types.is_datetime64_any_dtype(df[time_field]):
        raise AnalyticsError("time_field_not_datetime", time_field)
    data = df[df[time_field].notna()]
    if agg != "count":
        _require_field(df, field)
    freq = GRANULARITIES[granularity]
    period = data[time_field].dt.to_period({"D": "D", "W-MON": "W", "MS": "M", "QS": "Q", "YS": "Y"}[freq])
    period_start = period.dt.start_time

    def agg_series(frame, keys):
        if agg == "count":
            return frame.groupby(keys).size()
        fn = {"sum": "sum", "avg": "mean", "min": "min", "max": "max"}[agg]
        return frame.groupby(keys)[field].agg(fn)

    if group_field:
        _require_field(df, group_field, "group_field")
        top = (data[group_field].value_counts().head(max_series).index.tolist())
        sub = data[data[group_field].isin(top)]
        res = agg_series(sub.assign(_p=period_start.loc[sub.index]), ["_p", group_field])
        periods = sorted({p for p, _ in res.index})
        series = []
        for gkey in top:
            vals = []
            for p in periods:
                v = res.get((p, gkey), np.nan)
                vals.append(clean_number(v))
            series.append({"name": _key(gkey), "values": vals})
        return {"periods": [_key(p) for p in periods], "series": series}

    res = agg_series(data.assign(_p=period_start), "_p").sort_index()
    return {"periods": [_key(p) for p in res.index], "series": [{"name": "value", "values": [clean_number(v) for v in res.values]}]}


def previous_range(date_from, date_to) -> tuple[pd.Timestamp, pd.Timestamp]:
    start, end = pd.Timestamp(date_from), pd.Timestamp(date_to)
    length = end - start + pd.Timedelta(days=1)
    return start - length, start - pd.Timedelta(days=1)


def period_bounds(df: pd.DataFrame, time_field: str, period: str) -> tuple[pd.Timestamp, pd.Timestamp] | None:
    """Resolve a named period relative to the latest date present in the data."""
    if not time_field or time_field not in df.columns:
        return None
    s = df[time_field].dropna()
    if s.empty:
        return None
    last = s.max().normalize()
    if period == "last_30_days":
        return last - pd.Timedelta(days=29), last
    if period == "last_90_days":
        return last - pd.Timedelta(days=89), last
    if period == "month":
        start = last.replace(day=1)
        return start, last
    if period == "quarter":
        q_start_month = 3 * ((last.month - 1) // 3) + 1
        return last.replace(month=q_start_month, day=1), last
    if period == "year":
        return last.replace(month=1, day=1), last
    return None


def compare_periods(df, agg, field, time_field, date_from, date_to, filters=None,
                    prev_from=None, prev_to=None) -> dict:
    _require_field(df, time_field, "time_field")
    if prev_from in (None, "") or prev_to in (None, ""):
        pf, pt = previous_range(date_from, date_to)
    else:
        pf, pt = pd.Timestamp(prev_from), pd.Timestamp(prev_to)
    cur = compute_value(df, agg, field, filters, time_field, date_from, date_to)
    prev = compute_value(df, agg, field, filters, time_field, pf.date().isoformat(), pt.date().isoformat())
    change = None
    if cur is not None and prev not in (None, 0):
        change = clean_number(100 * (cur - prev) / abs(prev))
    return {
        "current": {"from": str(pd.Timestamp(date_from).date()), "to": str(pd.Timestamp(date_to).date()), "value": cur},
        "previous": {"from": str(pf.date()), "to": str(pt.date()), "value": prev},
        "change_pct": change,
    }


def kpi_status(value: float | None, target: float | None, threshold: float | None, direction: str) -> str:
    if value is None:
        return "no_data"
    higher = direction != "lower_better"
    if threshold is not None:
        breached = value < threshold if higher else value > threshold
        if breached:
            return "critical"
    if target is not None:
        met = value >= target if higher else value <= target
        return "on_target" if met else "below_target"
    return "normal"


def records_page(df: pd.DataFrame, page: int = 1, page_size: int = 50, sort_by: str | None = None,
                 sort_dir: str = "asc", columns: list[str] | None = None) -> dict:
    page = max(1, int(page))
    page_size = max(1, min(int(page_size), 500))
    data = df
    if sort_by:
        _require_field(df, sort_by, "sort_by")
        data = data.sort_values(sort_by, ascending=(sort_dir != "desc"), na_position="last")
    if columns:
        for c in columns:
            _require_field(df, c, "column")
        data = data[columns]
    total = int(len(data))
    chunk = data.iloc[(page - 1) * page_size: page * page_size]
    return {"total": total, "page": page, "page_size": page_size, "rows": frame_to_rows(chunk)}


def frame_to_rows(df: pd.DataFrame) -> list[dict]:
    out = []
    cols = list(df.columns)
    for row in df.itertuples(index=False, name=None):
        item = {}
        for c, v in zip(cols, row):
            item[c] = _cell(v)
        out.append(item)
    return out


def _cell(v):
    if v is None:
        return None
    if isinstance(v, float):
        return None if math.isnan(v) or math.isinf(v) else round(v, 6)
    if isinstance(v, (np.floating,)):
        f = float(v)
        return None if math.isnan(f) else round(f, 6)
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (pd.Timestamp, datetime)):
        if pd.isna(v):
            return None
        ts = pd.Timestamp(v)
        return ts.date().isoformat() if ts == ts.normalize() else ts.isoformat()
    if v is pd.NaT:
        return None
    if isinstance(v, (np.bool_,)):
        return bool(v)
    return v
