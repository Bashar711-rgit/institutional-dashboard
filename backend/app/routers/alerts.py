from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import Ctx, audit, require
from ..models import AlertEvent, AlertRule, KPIDefinition, utcnow
from ..services.alerting import evaluate_rules

router = APIRouter(prefix="/api/alerts", tags=["alerts"])


class RuleIn(BaseModel):
    kpi_id: int
    name: str = Field(default="", max_length=200)
    comparator: Literal["gt", "gte", "lt", "lte"]
    threshold: float
    severity: Literal["info", "warning", "critical"] = "warning"
    is_active: bool = True


class EventUpdate(BaseModel):
    status: Literal["acknowledged", "resolved"]


def rule_out(db: Session, r: AlertRule) -> dict:
    kpi = db.get(KPIDefinition, r.kpi_id)
    return {"id": r.id, "kpi_id": r.kpi_id, "kpi_name": kpi.name if kpi else None, "name": r.name,
            "comparator": r.comparator, "threshold": r.threshold, "severity": r.severity, "is_active": r.is_active,
            "last_value": r.last_value, "last_checked_at": r.last_checked_at.isoformat() if r.last_checked_at else None,
            "created_at": r.created_at.isoformat() if r.created_at else None}


def _kpi(db: Session, ctx: Ctx, kpi_id: int) -> KPIDefinition:
    k = db.scalar(select(KPIDefinition).where(KPIDefinition.id == kpi_id, KPIDefinition.org_id == ctx.org_id))
    if not k:
        raise HTTPException(404, "kpi_not_found")
    return k


def _rule(db: Session, ctx: Ctx, rule_id: int) -> AlertRule:
    r = db.scalar(select(AlertRule).where(AlertRule.id == rule_id, AlertRule.org_id == ctx.org_id))
    if not r:
        raise HTTPException(404, "rule_not_found")
    return r


@router.get("/rules")
def list_rules(ctx: Ctx = Depends(require("alerts.view")), db: Session = Depends(get_db)):
    return [rule_out(db, r) for r in db.scalars(select(AlertRule).where(AlertRule.org_id == ctx.org_id).order_by(AlertRule.id))]


@router.post("/rules", status_code=201)
def create_rule(body: RuleIn, ctx: Ctx = Depends(require("alerts.manage")), db: Session = Depends(get_db)):
    k = _kpi(db, ctx, body.kpi_id)
    r = AlertRule(org_id=ctx.org_id, kpi_id=k.id, name=body.name or k.name, comparator=body.comparator,
                  threshold=body.threshold, severity=body.severity, is_active=body.is_active, created_by=ctx.user.id)
    db.add(r)
    db.flush()
    audit(db, ctx, "alert_rule_create", "alert_rule", r.id, body.model_dump())
    evaluate_rules(db, ctx.org_id, [r.id])
    db.commit()
    return rule_out(db, r)


@router.put("/rules/{rule_id}")
def update_rule(rule_id: int, body: RuleIn, ctx: Ctx = Depends(require("alerts.manage")), db: Session = Depends(get_db)):
    r = _rule(db, ctx, rule_id)
    k = _kpi(db, ctx, body.kpi_id)
    r.kpi_id, r.name, r.comparator, r.threshold = k.id, body.name or k.name, body.comparator, body.threshold
    r.severity, r.is_active = body.severity, body.is_active
    audit(db, ctx, "alert_rule_update", "alert_rule", r.id, body.model_dump())
    db.flush()
    _close_if_inactive(db, r)
    evaluate_rules(db, ctx.org_id, [r.id])
    db.commit()
    return rule_out(db, r)


def _close_if_inactive(db: Session, r: AlertRule):
    if not r.is_active:
        for ev in db.scalars(select(AlertEvent).where(AlertEvent.rule_id == r.id, AlertEvent.status != "resolved")):
            ev.status, ev.resolved_at = "resolved", utcnow()


@router.post("/rules/{rule_id}/toggle")
def toggle_rule(rule_id: int, ctx: Ctx = Depends(require("alerts.manage")), db: Session = Depends(get_db)):
    r = _rule(db, ctx, rule_id)
    r.is_active = not r.is_active
    _close_if_inactive(db, r)
    audit(db, ctx, "alert_rule_toggle", "alert_rule", r.id, {"is_active": r.is_active})
    db.flush()
    if r.is_active:
        evaluate_rules(db, ctx.org_id, [r.id])
    db.commit()
    return rule_out(db, r)


@router.delete("/rules/{rule_id}")
def delete_rule(rule_id: int, ctx: Ctx = Depends(require("alerts.manage")), db: Session = Depends(get_db)):
    r = _rule(db, ctx, rule_id)
    db.delete(r)
    audit(db, ctx, "alert_rule_delete", "alert_rule", rule_id)
    db.commit()
    return {"ok": True}


@router.post("/evaluate")
def evaluate(ctx: Ctx = Depends(require("alerts.view")), db: Session = Depends(get_db)):
    res = evaluate_rules(db, ctx.org_id)
    audit(db, ctx, "alerts_evaluate", "alert_rule", "", {"rules": len(res)})
    db.commit()
    return {"results": res}


@router.get("/events")
def list_events(ctx: Ctx = Depends(require("alerts.view")), db: Session = Depends(get_db),
                status: str | None = None, limit: int = Query(200, ge=1, le=1000)):
    q = select(AlertEvent).where(AlertEvent.org_id == ctx.org_id)
    if status:
        q = q.where(AlertEvent.status == status)
    rows = db.scalars(q.order_by(AlertEvent.triggered_at.desc(), AlertEvent.id.desc()).limit(limit)).all()
    names = {k.id: k.name for k in db.scalars(select(KPIDefinition).where(KPIDefinition.org_id == ctx.org_id))}
    counts = dict(db.execute(select(AlertEvent.status, func.count()).where(AlertEvent.org_id == ctx.org_id)
                             .group_by(AlertEvent.status)).all())
    return {"counts": counts, "events": [
        {"id": e.id, "rule_id": e.rule_id, "kpi_id": e.kpi_id, "kpi_name": names.get(e.kpi_id), "value": e.value,
         "threshold": e.threshold, "comparator": e.comparator, "severity": e.severity, "status": e.status,
         "message": e.message, "triggered_at": e.triggered_at.isoformat() if e.triggered_at else None,
         "resolved_at": e.resolved_at.isoformat() if e.resolved_at else None} for e in rows]}


@router.patch("/events/{event_id}")
def update_event(event_id: int, body: EventUpdate, ctx: Ctx = Depends(require("alerts.manage")),
                 db: Session = Depends(get_db)):
    e = db.scalar(select(AlertEvent).where(AlertEvent.id == event_id, AlertEvent.org_id == ctx.org_id))
    if not e:
        raise HTTPException(404, "event_not_found")
    e.status = body.status
    if body.status == "resolved":
        e.resolved_at = utcnow()
    audit(db, ctx, "alert_event_update", "alert_event", e.id, {"status": body.status})
    db.commit()
    return {"ok": True, "status": e.status}
