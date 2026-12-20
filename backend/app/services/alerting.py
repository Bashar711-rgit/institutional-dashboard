"""Threshold alert evaluation: each active rule recomputes its KPI from the real data through the
generic engine, records the value and opens / resolves an AlertEvent accordingly."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import AlertEvent, AlertRule, Dataset, KPIDefinition
from . import analytics
from .datastore import load_frame

COMPARATORS = {
    "gt": lambda v, t: v > t,
    "gte": lambda v, t: v >= t,
    "lt": lambda v, t: v < t,
    "lte": lambda v, t: v <= t,
}
SYMBOL = {"gt": ">", "gte": "≥", "lt": "<", "lte": "≤"}


def kpi_current_value(db: Session, kpi: KPIDefinition) -> float | None:
    ds = db.get(Dataset, kpi.dataset_id)
    if not ds or ds.org_id != kpi.org_id:
        return None
    df = load_frame(db, ds)
    return analytics.compute_value(df, kpi.agg_func, kpi.field, kpi.filters_json or [])


def evaluate_rules(db: Session, org_id: int, rule_ids: list[int] | None = None) -> list[dict]:
    q = select(AlertRule).where(AlertRule.org_id == org_id, AlertRule.is_active.is_(True))
    if rule_ids:
        q = q.where(AlertRule.id.in_(rule_ids))
    results = []
    now = datetime.now(timezone.utc)
    cache: dict[int, float | None] = {}
    for rule in db.scalars(q).all():
        kpi = db.get(KPIDefinition, rule.kpi_id)
        if not kpi or kpi.org_id != org_id:
            continue
        if kpi.id not in cache:
            try:
                cache[kpi.id] = kpi_current_value(db, kpi)
            except analytics.AnalyticsError:
                cache[kpi.id] = None
        value = cache[kpi.id]
        rule.last_value = value
        rule.last_checked_at = now
        triggered = value is not None and COMPARATORS[rule.comparator](value, rule.threshold)
        open_event = db.scalar(select(AlertEvent).where(
            AlertEvent.rule_id == rule.id, AlertEvent.status.in_(["active", "acknowledged"])))
        created = False
        if triggered and not open_event:
            db.add(AlertEvent(
                org_id=org_id, rule_id=rule.id, kpi_id=kpi.id, value=value, threshold=rule.threshold,
                comparator=rule.comparator, severity=rule.severity, status="active",
                message=f"{kpi.name}: {round(value, 2)} {SYMBOL[rule.comparator]} {rule.threshold}",
                triggered_at=now,
            ))
            created = True
        elif not triggered and open_event:
            open_event.status = "resolved"
            open_event.resolved_at = now
        results.append({"rule_id": rule.id, "kpi_id": kpi.id, "value": value, "triggered": triggered,
                        "new_event": created})
    db.flush()
    return results
