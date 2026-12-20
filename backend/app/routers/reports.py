from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import Ctx, audit, require
from ..models import KPIDefinition, ReportConfig
from ..services import analytics, exporter
from ..services.datastore import get_dataset, load_frame
from .analysis import AnalysisQuery, file_response, result_rows, run_query
from .kpis import FilterIn, evaluate_kpi

router = APIRouter(prefix="/api/reports", tags=["reports"])


class ChartSpec(BaseModel):
    title: str = ""
    chart_type: Literal["line", "bar", "pie", "table"] = "bar"
    mode: Literal["breakdown", "trend", "compare", "value"] = "breakdown"
    agg: Literal["sum", "avg", "count", "min", "max"] = "count"
    field: str | None = None
    group_field: str | None = None
    time_field: str | None = None
    granularity: Literal["day", "week", "month", "quarter", "year"] = "month"
    limit: int = 12


class ReportConfigIn(BaseModel):
    kpi_ids: list[int] = []
    charts: list[ChartSpec] = []
    filters: list[FilterIn] = []
    date_from: str | None = None
    date_to: str | None = None
    time_field: str | None = None
    include_records: bool = False
    columns: list[str] | None = None


class ReportIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str = ""
    dataset_id: int
    visibility: Literal["org", "private"] = "org"
    config: ReportConfigIn


def report_out(r: ReportConfig) -> dict:
    return {"id": r.id, "name": r.name, "description": r.description, "dataset_id": r.dataset_id,
            "visibility": r.visibility, "config": r.config_json, "created_by": r.created_by,
            "created_at": r.created_at.isoformat() if r.created_at else None,
            "updated_at": r.updated_at.isoformat() if r.updated_at else None}


def _visible(ctx: Ctx):
    return or_(ReportConfig.visibility == "org", ReportConfig.created_by == ctx.user.id)


def _get(db: Session, ctx: Ctx, report_id: int, for_edit: bool = False) -> ReportConfig:
    r = db.scalar(select(ReportConfig).where(ReportConfig.id == report_id, ReportConfig.org_id == ctx.org_id, _visible(ctx)))
    if not r:
        raise HTTPException(404, "report_not_found")
    if for_edit and r.created_by != ctx.user.id and ctx.role != "admin":
        raise HTTPException(403, "not_report_owner")
    return r


def _validate(db: Session, ctx: Ctx, body: ReportIn):
    ds = get_dataset(db, ctx.org_id, body.dataset_id)
    for kid in body.config.kpi_ids:
        if not db.scalar(select(KPIDefinition.id).where(KPIDefinition.id == kid, KPIDefinition.org_id == ctx.org_id)):
            raise HTTPException(400, "unknown_kpi")
    cols = {c.name for c in ds.columns}
    for f in body.config.filters:
        if f.field not in cols:
            raise HTTPException(400, "unknown_field")
    return ds


@router.get("")
def list_reports(ctx: Ctx = Depends(require("reports.view")), db: Session = Depends(get_db)):
    rows = db.scalars(select(ReportConfig).where(ReportConfig.org_id == ctx.org_id, _visible(ctx))
                      .order_by(ReportConfig.updated_at.desc())).all()
    return [report_out(r) for r in rows]


@router.post("", status_code=201)
def create_report(body: ReportIn, ctx: Ctx = Depends(require("reports.manage")), db: Session = Depends(get_db)):
    _validate(db, ctx, body)
    r = ReportConfig(org_id=ctx.org_id, dataset_id=body.dataset_id, name=body.name, description=body.description,
                     visibility=body.visibility, config_json=body.config.model_dump(), created_by=ctx.user.id)
    db.add(r)
    db.flush()
    audit(db, ctx, "report_create", "report", r.id, {"name": r.name})
    db.commit()
    return report_out(r)


@router.put("/{report_id}")
def update_report(report_id: int, body: ReportIn, ctx: Ctx = Depends(require("reports.manage")),
                  db: Session = Depends(get_db)):
    r = _get(db, ctx, report_id, for_edit=True)
    _validate(db, ctx, body)
    r.name, r.description, r.dataset_id, r.visibility = body.name, body.description, body.dataset_id, body.visibility
    r.config_json = body.config.model_dump()
    audit(db, ctx, "report_update", "report", r.id, {"name": r.name})
    db.commit()
    return report_out(r)


@router.delete("/{report_id}")
def delete_report(report_id: int, ctx: Ctx = Depends(require("reports.manage")), db: Session = Depends(get_db)):
    r = _get(db, ctx, report_id, for_edit=True)
    db.delete(r)
    audit(db, ctx, "report_delete", "report", report_id, {"name": r.name})
    db.commit()
    return {"ok": True}


def execute(db: Session, ctx: Ctx, r: ReportConfig) -> dict:
    cfg = r.config_json or {}
    filters = cfg.get("filters", [])
    kpis = []
    for kid in cfg.get("kpi_ids", []):
        k = db.scalar(select(KPIDefinition).where(KPIDefinition.id == kid, KPIDefinition.org_id == ctx.org_id))
        if k:
            kpis.append(evaluate_kpi(db, ctx, k, cfg.get("date_from"), cfg.get("date_to"), None, filters))
    charts = []
    for spec in cfg.get("charts", []):
        q = AnalysisQuery(dataset_id=r.dataset_id, mode=spec.get("mode", "breakdown"), agg=spec.get("agg", "count"),
                          field=spec.get("field"), group_field=spec.get("group_field"),
                          time_field=spec.get("time_field") or cfg.get("time_field"),
                          granularity=spec.get("granularity", "month"), filters=filters,
                          date_from=cfg.get("date_from"), date_to=cfg.get("date_to"), limit=spec.get("limit", 12))
        try:
            charts.append({"spec": spec, "result": run_query(db, ctx, q)})
        except HTTPException as exc:
            charts.append({"spec": spec, "error": exc.detail})
    out = {"report": report_out(r), "kpis": kpis, "charts": charts}
    if cfg.get("include_records"):
        ds = get_dataset(db, ctx.org_id, r.dataset_id)
        df = load_frame(db, ds)
        data = analytics.apply_date_range(analytics.apply_filters(df, filters), cfg.get("time_field"),
                                          cfg.get("date_from"), cfg.get("date_to"))
        out["records"] = analytics.records_page(data, 1, 100, None, "asc", cfg.get("columns") or None)
    return out


@router.get("/{report_id}/run")
def run_report(report_id: int, ctx: Ctx = Depends(require("reports.view")), db: Session = Depends(get_db)):
    try:
        return execute(db, ctx, _get(db, ctx, report_id))
    except analytics.AnalyticsError as exc:
        raise HTTPException(400, exc.code)


@router.get("/{report_id}/export")
def export_report(report_id: int, format: Literal["csv", "xlsx"] = "xlsx",
                  ctx: Ctx = Depends(require("reports.view")), db: Session = Depends(get_db)):
    if not ctx.has("export.data") and not ctx.has("reports.view"):
        raise HTTPException(403, "permission_denied:export.data")
    r = _get(db, ctx, report_id)
    res = execute(db, ctx, r)
    kpi_rows = [{"kpi": k["name"], "value": k["value"], "status": k["status"], "target": k["target_value"],
                 "change_pct": (k.get("comparison") or {}).get("change_pct")} for k in res["kpis"]]
    cfg = r.config_json or {}
    meta = {"report": r.name, "description": r.description, "dataset_id": r.dataset_id,
            "filters": str(cfg.get("filters", [])), "date_from": cfg.get("date_from"), "date_to": cfg.get("date_to")}
    audit(db, ctx, "report_export", "report", r.id, {"format": format})
    db.commit()
    if format == "xlsx":
        sheets = [("KPIs", kpi_rows, ["kpi", "value", "status", "target", "change_pct"])]
        for i, ch in enumerate(res["charts"], start=1):
            if "result" in ch:
                rows, cols = result_rows(ch["result"])
                sheets.append((f"{i}-{(ch['spec'].get('title') or 'chart')}"[:31], rows, cols))
        if "records" in res:
            rows = res["records"]["rows"]
            sheets.append(("Records", rows, list(rows[0].keys()) if rows else []))
        data = exporter.build_workbook(sheets, meta=meta)
        return file_response_bytes(data, f"report-{r.id}", "xlsx")
    rows: list[dict] = [{"section": "kpi", "name": k["kpi"], "key": k["status"], "value": k["value"]} for k in kpi_rows]
    for ch in res["charts"]:
        if "result" in ch:
            crow, _ = result_rows(ch["result"])
            for row in crow:
                vals = list(row.values())
                rows.append({"section": ch["spec"].get("title") or ch["spec"].get("mode"), "name": "",
                             "key": vals[0], "value": vals[-1]})
    return file_response(rows, ["section", "name", "key", "value"], "csv", f"report-{r.id}")


def file_response_bytes(data: bytes, name: str, fmt: str):
    from fastapi.responses import Response

    return Response(data, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="{name}.{fmt}"'})
