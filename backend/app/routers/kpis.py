from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import Ctx, audit, require
from ..models import KPIDefinition
from ..services import analytics
from ..services.alerting import evaluate_rules
from ..services.datastore import column_types, get_dataset, load_frame

router = APIRouter(prefix="/api/kpis", tags=["kpis"])


class FilterIn(BaseModel):
    field: str
    op: str = "eq"
    value: object = None


class KPIIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str = ""
    kpi_type: str = Field(default="operational", max_length=40)
    dataset_id: int
    agg_func: Literal["sum", "avg", "count", "min", "max"]
    field: str | None = None
    filters: list[FilterIn] = []
    group_field: str | None = None
    time_field: str | None = None
    target_value: float | None = None
    threshold_value: float | None = None
    direction: Literal["higher_better", "lower_better"] = "higher_better"
    unit: str = Field(default="", max_length=30)


class ValuesQuery(BaseModel):
    kpi_ids: list[int] | None = None
    date_from: str | None = None
    date_to: str | None = None
    period: str | None = None
    filters: list[FilterIn] = []
    kpi_type: str | None = None
    dataset_id: int | None = None


def validate_definition(db: Session, ctx: Ctx, body: KPIIn):
    ds = get_dataset(db, ctx.org_id, body.dataset_id)
    types = column_types(ds)
    if body.agg_func != "count":
        if not body.field:
            raise HTTPException(400, "field_required")
        if types.get(body.field) != "numeric":
            raise HTTPException(400, "field_not_numeric")
    elif body.field and body.field not in types:
        raise HTTPException(400, "unknown_field")
    if body.time_field and types.get(body.time_field) != "datetime":
        raise HTTPException(400, "time_field_not_datetime")
    if body.group_field and body.group_field not in types:
        raise HTTPException(400, "unknown_field")
    df = load_frame(db, ds)
    try:
        value = analytics.compute_value(df, body.agg_func, body.field, [f.model_dump() for f in body.filters])
    except analytics.AnalyticsError as exc:
        raise HTTPException(400, exc.code)
    return ds, df, value


def kpi_out(k: KPIDefinition) -> dict:
    return {"id": k.id, "name": k.name, "description": k.description, "kpi_type": k.kpi_type,
            "dataset_id": k.dataset_id, "agg_func": k.agg_func, "field": k.field, "filters": k.filters_json or [],
            "group_field": k.group_field, "time_field": k.time_field, "target_value": k.target_value,
            "threshold_value": k.threshold_value, "direction": k.direction, "unit": k.unit,
            "created_at": k.created_at.isoformat() if k.created_at else None}


def evaluate_kpi(db: Session, ctx: Ctx, k: KPIDefinition, date_from=None, date_to=None, period=None,
                 extra_filters: list[dict] | None = None) -> dict:
    ds = get_dataset(db, ctx.org_id, k.dataset_id)
    df = load_frame(db, ds)
    filters = list(k.filters_json or [])
    cols = set(df.columns)
    # Apply only the dashboard filters whose field exists in this KPI's data source.
    filters += [f for f in (extra_filters or []) if f.get("field") in cols]
    out = kpi_out(k)
    out["dataset_name"] = ds.name
    try:
        if period and period != "all" and k.time_field and not (date_from or date_to):
            bounds = analytics.period_bounds(df, k.time_field, period)
            if bounds:
                date_from, date_to = bounds[0].date().isoformat(), bounds[1].date().isoformat()
        value = analytics.compute_value(df, k.agg_func, k.field, filters, k.time_field, date_from, date_to)
        out["value"] = value
        out["status"] = analytics.kpi_status(value, k.target_value, k.threshold_value, k.direction)
        out["comparison"] = None
        if k.time_field and date_from and date_to:
            out["comparison"] = analytics.compare_periods(df, k.agg_func, k.field, k.time_field, date_from,
                                                          date_to, filters)
        out["range"] = {"from": date_from, "to": date_to}
        out["error"] = None
    except analytics.AnalyticsError as exc:
        out.update({"value": None, "status": "error", "comparison": None, "error": exc.code})
    return out


@router.get("")
def list_kpis(ctx: Ctx = Depends(require("kpis.view")), db: Session = Depends(get_db)):
    rows = db.scalars(select(KPIDefinition).where(KPIDefinition.org_id == ctx.org_id).order_by(KPIDefinition.id)).all()
    return [kpi_out(k) for k in rows]


@router.post("/preview")
def preview_kpi(body: KPIIn, ctx: Ctx = Depends(require("kpis.manage")), db: Session = Depends(get_db)):
    ds, df, value = validate_definition(db, ctx, body)
    out = {"value": value, "status": analytics.kpi_status(value, body.target_value, body.threshold_value, body.direction)}
    filters = [f.model_dump() for f in body.filters]
    data = analytics.apply_filters(df, filters)
    try:
        if body.group_field:
            out["breakdown"] = analytics.breakdown(data, body.agg_func, body.field, body.group_field, 10)
        if body.time_field:
            out["trend"] = analytics.trend(data, body.agg_func, body.field, body.time_field, "month")
    except analytics.AnalyticsError as exc:
        raise HTTPException(400, exc.code)
    return out


@router.post("", status_code=201)
def create_kpi(body: KPIIn, ctx: Ctx = Depends(require("kpis.manage")), db: Session = Depends(get_db)):
    validate_definition(db, ctx, body)
    k = KPIDefinition(org_id=ctx.org_id, dataset_id=body.dataset_id, name=body.name, description=body.description,
                      kpi_type=body.kpi_type, agg_func=body.agg_func, field=body.field,
                      filters_json=[f.model_dump() for f in body.filters], group_field=body.group_field,
                      time_field=body.time_field, target_value=body.target_value,
                      threshold_value=body.threshold_value, direction=body.direction, unit=body.unit,
                      created_by=ctx.user.id)
    db.add(k)
    db.flush()
    audit(db, ctx, "kpi_create", "kpi", k.id, {"name": k.name})
    db.commit()
    return kpi_out(k)


def _get(db: Session, ctx: Ctx, kpi_id: int) -> KPIDefinition:
    k = db.scalar(select(KPIDefinition).where(KPIDefinition.id == kpi_id, KPIDefinition.org_id == ctx.org_id))
    if not k:
        raise HTTPException(404, "kpi_not_found")
    return k


@router.get("/{kpi_id}")
def get_kpi(kpi_id: int, ctx: Ctx = Depends(require("kpis.view")), db: Session = Depends(get_db)):
    return evaluate_kpi(db, ctx, _get(db, ctx, kpi_id))


@router.put("/{kpi_id}")
def update_kpi(kpi_id: int, body: KPIIn, ctx: Ctx = Depends(require("kpis.manage")), db: Session = Depends(get_db)):
    k = _get(db, ctx, kpi_id)
    validate_definition(db, ctx, body)
    k.name, k.description, k.kpi_type = body.name, body.description, body.kpi_type
    k.dataset_id, k.agg_func, k.field = body.dataset_id, body.agg_func, body.field
    k.filters_json = [f.model_dump() for f in body.filters]
    k.group_field, k.time_field = body.group_field, body.time_field
    k.target_value, k.threshold_value, k.direction, k.unit = body.target_value, body.threshold_value, body.direction, body.unit
    audit(db, ctx, "kpi_update", "kpi", k.id, {"name": k.name})
    db.commit()
    evaluate_rules(db, ctx.org_id)
    db.commit()
    return kpi_out(k)


@router.delete("/{kpi_id}")
def delete_kpi(kpi_id: int, ctx: Ctx = Depends(require("kpis.manage")), db: Session = Depends(get_db)):
    k = _get(db, ctx, kpi_id)
    db.delete(k)
    audit(db, ctx, "kpi_delete", "kpi", kpi_id, {"name": k.name})
    db.commit()
    return {"ok": True}


@router.post("/values")
def kpi_values(body: ValuesQuery, ctx: Ctx = Depends(require("kpis.view")), db: Session = Depends(get_db)):
    q = select(KPIDefinition).where(KPIDefinition.org_id == ctx.org_id)
    if body.kpi_ids:
        q = q.where(KPIDefinition.id.in_(body.kpi_ids))
    if body.kpi_type:
        q = q.where(KPIDefinition.kpi_type == body.kpi_type)
    if body.dataset_id:
        q = q.where(KPIDefinition.dataset_id == body.dataset_id)
    extra = [f.model_dump() for f in body.filters]
    return [evaluate_kpi(db, ctx, k, body.date_from, body.date_to, body.period, extra)
            for k in db.scalars(q.order_by(KPIDefinition.id)).all()]
