"""Interactive analysis, dashboard summary and exports."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import Ctx, audit, require
from ..models import AlertEvent, DashboardLayout, Dataset, KPIDefinition
from ..services import analytics, exporter
from ..services.datastore import get_dataset, load_frame
from .kpis import FilterIn, evaluate_kpi

router = APIRouter(prefix="/api", tags=["analysis"])


class AnalysisQuery(BaseModel):
    dataset_id: int
    mode: Literal["value", "breakdown", "trend", "compare", "records"] = "breakdown"
    agg: Literal["sum", "avg", "count", "min", "max"] = "count"
    field: str | None = None
    group_field: str | None = None
    series_field: str | None = None
    time_field: str | None = None
    granularity: Literal["day", "week", "month", "quarter", "year"] = "month"
    filters: list[FilterIn] = []
    date_from: str | None = None
    date_to: str | None = None
    prev_from: str | None = None
    prev_to: str | None = None
    limit: int = Field(default=15, ge=1, le=100)
    sort: Literal["asc", "desc"] = "desc"
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=50, ge=1, le=500)
    columns: list[str] | None = None
    sort_by: str | None = None
    sort_dir: Literal["asc", "desc"] = "asc"


class ExportQuery(AnalysisQuery):
    format: Literal["csv", "xlsx"] = "csv"
    title: str = "analysis"


def run_query(db: Session, ctx: Ctx, q: AnalysisQuery) -> dict:
    ds = get_dataset(db, ctx.org_id, q.dataset_id)
    df = load_frame(db, ds)
    filters = [f.model_dump() for f in q.filters]
    try:
        data = analytics.apply_filters(df, filters)
        data = analytics.apply_date_range(data, q.time_field, q.date_from, q.date_to)
        result: dict = {"mode": q.mode, "dataset_id": ds.id, "matched_rows": int(len(data)), "total_rows": int(len(df))}
        if q.mode == "value":
            result["value"] = analytics.clean_number(analytics.aggregate(data, q.agg, q.field))
        elif q.mode == "breakdown":
            result["items"] = analytics.breakdown(data, q.agg, q.field, q.group_field, q.limit, q.sort)
        elif q.mode == "trend":
            base = analytics.apply_filters(df, filters)
            base = analytics.apply_date_range(base, q.time_field, q.date_from, q.date_to)
            result.update(analytics.trend(base, q.agg, q.field, q.time_field, q.granularity, q.series_field))
        elif q.mode == "compare":
            if not (q.time_field and q.date_from and q.date_to):
                raise analytics.AnalyticsError("compare_requires_range")
            cmp = analytics.compare_periods(df, q.agg, q.field, q.time_field, q.date_from, q.date_to, filters,
                                            q.prev_from, q.prev_to)
            result["comparison"] = cmp
            prev_df = analytics.apply_date_range(analytics.apply_filters(df, filters), q.time_field,
                                                 cmp["previous"]["from"], cmp["previous"]["to"])
            if q.group_field:
                cur_items = {i["key"]: i["value"] for i in analytics.breakdown(data, q.agg, q.field, q.group_field, 50)}
                prev_items = {i["key"]: i["value"] for i in analytics.breakdown(prev_df, q.agg, q.field, q.group_field, 50)}
                keys = list(dict.fromkeys(list(cur_items) + list(prev_items)))[: q.limit]
                result["items"] = [{"key": k, "current": cur_items.get(k), "previous": prev_items.get(k)} for k in keys]
        elif q.mode == "records":
            result.update(analytics.records_page(data, q.page, q.page_size, q.sort_by, q.sort_dir, q.columns))
        return result
    except analytics.AnalyticsError as exc:
        raise HTTPException(400, exc.code)


@router.post("/analytics/query")
def analytics_query(q: AnalysisQuery, ctx: Ctx = Depends(require("dashboard.view")), db: Session = Depends(get_db)):
    if q.mode == "records" and not (ctx.has("analysis.use") or ctx.has("datasets.view")):
        raise HTTPException(403, "permission_denied:analysis.use")
    return run_query(db, ctx, q)


def result_rows(result: dict) -> tuple[list[dict], list[str]]:
    mode = result["mode"]
    if mode == "breakdown":
        return [{"category": i["key"], "value": i["value"]} for i in result["items"]], ["category", "value"]
    if mode == "trend":
        rows = []
        for idx, p in enumerate(result["periods"]):
            row = {"period": p}
            for s in result["series"]:
                row[str(s["name"])] = s["values"][idx]
            rows.append(row)
        return rows, ["period"] + [str(s["name"]) for s in result["series"]]
    if mode == "compare":
        c = result["comparison"]
        rows = [{"period": "current", "from": c["current"]["from"], "to": c["current"]["to"], "value": c["current"]["value"]},
                {"period": "previous", "from": c["previous"]["from"], "to": c["previous"]["to"], "value": c["previous"]["value"]},
                {"period": "change_pct", "from": "", "to": "", "value": c["change_pct"]}]
        for i in result.get("items", []):
            rows.append({"period": f"group:{i['key']}", "from": i["current"], "to": i["previous"], "value": None})
        return rows, ["period", "from", "to", "value"]
    if mode == "records":
        rows = result["rows"]
        return rows, list(rows[0].keys()) if rows else []
    return [{"value": result.get("value")}], ["value"]


@router.post("/analytics/export")
def analytics_export(q: ExportQuery, ctx: Ctx = Depends(require("export.data")), db: Session = Depends(get_db)):
    if q.mode == "records":
        q.page, q.page_size = 1, 500
        ds = get_dataset(db, ctx.org_id, q.dataset_id)
        df = load_frame(db, ds)
        data = analytics.apply_date_range(analytics.apply_filters(df, [f.model_dump() for f in q.filters]),
                                          q.time_field, q.date_from, q.date_to)
        rows = analytics.frame_to_rows(data[q.columns] if q.columns else data)
        cols = list(data.columns) if not q.columns else q.columns
    else:
        result = run_query(db, ctx, q)
        rows, cols = result_rows(result)
    audit(db, ctx, "export", "analysis", q.dataset_id, {"format": q.format, "mode": q.mode, "rows": len(rows)})
    db.commit()
    return file_response(rows, cols, q.format, q.title, {"mode": q.mode, "dataset_id": q.dataset_id, "rows": len(rows)})


def file_response(rows, cols, fmt, title, meta=None) -> Response:
    safe = "".join(ch for ch in title if ch.isalnum() or ch in "-_") or "export"
    if fmt == "xlsx":
        data = exporter.build_workbook([("Data", rows, cols)], meta=meta)
        return Response(data, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        headers={"Content-Disposition": f'attachment; filename="{safe}.xlsx"'})
    return Response(exporter.rows_to_csv(rows, cols), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{safe}.csv"'})


# ------------------------------------------------------------------ dashboard
class DashboardQuery(BaseModel):
    dataset_id: int | None = None
    kpi_id: int | None = None
    kpi_type: str | None = None
    period: str | None = "all"
    date_from: str | None = None
    date_to: str | None = None
    category_field: str | None = None
    category_value: str | None = None
    granularity: Literal["day", "week", "month", "quarter", "year"] = "month"


@router.post("/dashboard/summary")
def dashboard_summary(q: DashboardQuery, ctx: Ctx = Depends(require("dashboard.view")), db: Session = Depends(get_db)):
    datasets = db.scalars(select(Dataset).where(Dataset.org_id == ctx.org_id).order_by(Dataset.id)).all()
    kpi_q = select(KPIDefinition).where(KPIDefinition.org_id == ctx.org_id)
    if q.kpi_type:
        kpi_q = kpi_q.where(KPIDefinition.kpi_type == q.kpi_type)
    if q.dataset_id:
        kpi_q = kpi_q.where(KPIDefinition.dataset_id == q.dataset_id)
    kpis = db.scalars(kpi_q.order_by(KPIDefinition.id)).all()
    active_alerts = db.scalar(select(func.count()).select_from(AlertEvent)
                              .where(AlertEvent.org_id == ctx.org_id, AlertEvent.status == "active")) or 0
    extra = []
    if q.category_field and q.category_value not in (None, ""):
        extra.append({"field": q.category_field, "op": "eq", "value": q.category_value})

    kpi_values = [evaluate_kpi(db, ctx, k, q.date_from, q.date_to, q.period, extra) for k in kpis]
    scores = [d.quality_score for d in datasets]
    stats = {
        "total_records": int(sum(d.row_count for d in datasets)),
        "datasets": len(datasets),
        "kpis": db.scalar(select(func.count()).select_from(KPIDefinition).where(KPIDefinition.org_id == ctx.org_id)) or 0,
        "avg_quality": round(sum(scores) / len(scores), 1) if scores else None,
        "active_alerts": active_alerts,
        "synthetic": any(d.is_synthetic for d in datasets),
    }
    on_target = sum(1 for k in kpi_values if k["status"] == "on_target")
    critical = sum(1 for k in kpi_values if k["status"] == "critical")
    stats["performance"] = {"on_target": on_target, "critical": critical,
                            "below_target": sum(1 for k in kpi_values if k["status"] == "below_target"),
                            "evaluated": len(kpi_values)}

    charts = None
    focus = next((k for k in kpis if k.id == q.kpi_id), None) or (kpis[0] if kpis else None)
    if focus:
        ds = get_dataset(db, ctx.org_id, focus.dataset_id)
        df = load_frame(db, ds)
        filters = list(focus.filters_json or []) + [f for f in extra if f["field"] in df.columns]
        date_from, date_to = q.date_from, q.date_to
        if focus.time_field and q.period and q.period != "all" and not (date_from or date_to):
            b = analytics.period_bounds(df, focus.time_field, q.period)
            if b:
                date_from, date_to = b[0].date().isoformat(), b[1].date().isoformat()
        try:
            data = analytics.apply_date_range(analytics.apply_filters(df, filters), focus.time_field, date_from, date_to)
            cat_fields = [c.name for c in ds.columns if c.dtype in ("category", "boolean")]
            group = focus.group_field or (cat_fields[0] if cat_fields else None)
            pie_field = next((c for c in cat_fields if c != group), group)
            charts = {"kpi_id": focus.id, "kpi_name": focus.name, "dataset_id": ds.id, "group_field": group,
                      "pie_field": pie_field, "time_field": focus.time_field, "range": {"from": date_from, "to": date_to}}
            if focus.time_field:
                charts["trend"] = analytics.trend(data, focus.agg_func, focus.field, focus.time_field, q.granularity)
                if date_from and date_to:
                    cmp = analytics.compare_periods(df, focus.agg_func, focus.field, focus.time_field, date_from, date_to, filters)
                    prev = analytics.apply_date_range(analytics.apply_filters(df, filters), focus.time_field,
                                                      cmp["previous"]["from"], cmp["previous"]["to"])
                    charts["comparison"] = cmp
                    charts["previous_trend"] = analytics.trend(prev, focus.agg_func, focus.field, focus.time_field, q.granularity)
                else:
                    # Year-over-year view by month when no explicit range is selected.
                    yoy = data.assign(_y=data[focus.time_field].dt.year, _m=data[focus.time_field].dt.month)
                    years = sorted(int(y) for y in yoy["_y"].dropna().unique())[-2:]
                    series = []
                    for y in years:
                        part = yoy[yoy["_y"] == y]
                        vals = []
                        for m in range(1, 13):
                            sub = part[part["_m"] == m]
                            vals.append(analytics.clean_number(analytics.aggregate(sub, focus.agg_func, focus.field)) if len(sub) else None)
                        series.append({"name": str(y), "values": vals})
                    charts["yoy"] = {"periods": list(range(1, 13)), "series": series}
            if group:
                charts["breakdown"] = analytics.breakdown(data, focus.agg_func, focus.field, group, 12)
            if pie_field:
                charts["distribution"] = analytics.breakdown(data, "count", None, pie_field, 8)
        except analytics.AnalyticsError as exc:
            charts = {"error": exc.code}

    return {"stats": stats, "kpis": kpi_values, "charts": charts,
            "datasets": [{"id": d.id, "name": d.name, "is_synthetic": d.is_synthetic} for d in datasets]}


class LayoutIn(BaseModel):
    layout: dict


@router.get("/dashboard/layout")
def get_layout(ctx: Ctx = Depends(require("dashboard.view")), db: Session = Depends(get_db)):
    row = db.scalar(select(DashboardLayout).where(DashboardLayout.org_id == ctx.org_id, DashboardLayout.user_id == ctx.user.id))
    return {"layout": row.layout_json if row else {}}


@router.put("/dashboard/layout")
def save_layout(body: LayoutIn, ctx: Ctx = Depends(require("dashboard.view")), db: Session = Depends(get_db)):
    row = db.scalar(select(DashboardLayout).where(DashboardLayout.org_id == ctx.org_id, DashboardLayout.user_id == ctx.user.id))
    if not row:
        row = DashboardLayout(org_id=ctx.org_id, user_id=ctx.user.id, role=ctx.role)
        db.add(row)
    row.layout_json = body.layout
    audit(db, ctx, "layout_save", "dashboard", ctx.user.id)
    db.commit()
    return {"layout": row.layout_json}
