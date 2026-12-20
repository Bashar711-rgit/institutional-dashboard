from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import Ctx, audit, get_ctx, require
from ..models import AlertRule, Dataset, KPIDefinition, Membership, Organization, ReportConfig, RolePermission
from ..permissions import DEFAULT_MATRIX
from ..services.analytics import frame_cache

router = APIRouter(prefix="/api/orgs", tags=["organizations"])

DEFAULT_SETTINGS = {
    "default_language": "ar",
    "theme": "light",
    "date_format": "YYYY-MM-DD",
    "currency": "SAR",
    "timezone": "Asia/Riyadh",
    "default_period": "year",
    "alert_auto_evaluate": True,
    "max_upload_mb": 60,
}


class OrgIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    sector: str = Field(default="general", max_length=80)


class OrgUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=200)
    sector: str | None = None
    is_active: bool | None = None


class MemberIn(BaseModel):
    user_id: int
    role: str


def seed_role_permissions(db: Session, org_id: int) -> None:
    for role, perms in DEFAULT_MATRIX.items():
        for p in perms:
            db.add(RolePermission(org_id=org_id, role=role, permission=p))


def org_out(db: Session, o: Organization) -> dict:
    def count(model):
        return db.scalar(select(func.count()).select_from(model).where(model.org_id == o.id)) or 0

    return {
        "id": o.id, "name": o.name, "sector": o.sector, "is_active": o.is_active,
        "settings": {**DEFAULT_SETTINGS, **(o.settings_json or {})},
        "created_at": o.created_at.isoformat() if o.created_at else None,
        "stats": {
            "users": count(Membership), "datasets": count(Dataset), "kpis": count(KPIDefinition),
            "reports": count(ReportConfig), "alert_rules": count(AlertRule),
            "records": int(db.scalar(select(func.coalesce(func.sum(Dataset.row_count), 0)).where(Dataset.org_id == o.id)) or 0),
        },
    }


@router.get("")
def list_orgs(ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    if ctx.user.is_superadmin:
        orgs = db.scalars(select(Organization).order_by(Organization.id)).all()
    else:
        orgs = db.scalars(
            select(Organization).join(Membership, Membership.org_id == Organization.id)
            .where(Membership.user_id == ctx.user.id).order_by(Organization.id)
        ).all()
    return [org_out(db, o) for o in orgs]


@router.get("/current")
def current_org(ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    return org_out(db, db.get(Organization, ctx.org_id))


@router.post("", status_code=201)
def create_org(body: OrgIn, ctx: Ctx = Depends(require("orgs.manage")), db: Session = Depends(get_db)):
    if db.scalar(select(Organization).where(Organization.name == body.name)):
        raise HTTPException(409, "org_name_exists")
    o = Organization(name=body.name, sector=body.sector, settings_json=dict(DEFAULT_SETTINGS))
    db.add(o)
    db.flush()
    seed_role_permissions(db, o.id)
    # The creator administers the new organisation (explicit membership = explicit access).
    db.add(Membership(user_id=ctx.user.id, org_id=o.id, role="admin"))
    audit(db, ctx, "org_create", "organization", o.id, {"name": o.name})
    db.commit()
    return org_out(db, o)


def _manageable(db: Session, ctx: Ctx, org_id: int) -> Organization:
    o = db.get(Organization, org_id)
    if not o:
        raise HTTPException(404, "org_not_found")
    if ctx.user.is_superadmin:
        return o
    m = db.scalar(select(Membership).where(Membership.user_id == ctx.user.id, Membership.org_id == org_id))
    if not m or m.role != "admin":
        raise HTTPException(404, "org_not_found")
    return o


@router.put("/{org_id}")
def update_org(org_id: int, body: OrgUpdate, ctx: Ctx = Depends(require("orgs.manage")),
               db: Session = Depends(get_db)):
    o = _manageable(db, ctx, org_id)
    changes = body.model_dump(exclude_none=True)
    if "name" in changes and db.scalar(select(Organization).where(Organization.name == changes["name"], Organization.id != o.id)):
        raise HTTPException(409, "org_name_exists")
    if changes.get("is_active") is False and o.id == ctx.org_id:
        raise HTTPException(400, "cannot_disable_current_org")
    for k, v in changes.items():
        setattr(o, k, v)
    audit(db, ctx, "org_update", "organization", o.id, changes)
    db.commit()
    return org_out(db, o)


@router.delete("/{org_id}")
def delete_org(org_id: int, ctx: Ctx = Depends(require("orgs.manage")), db: Session = Depends(get_db)):
    if not ctx.user.is_superadmin:
        raise HTTPException(403, "superadmin_required")
    o = _manageable(db, ctx, org_id)
    if o.id == ctx.org_id:
        raise HTTPException(400, "cannot_delete_current_org")
    for ds in db.scalars(select(Dataset).where(Dataset.org_id == o.id)):
        frame_cache.invalidate(ds.id)
    db.delete(o)
    audit(db, ctx, "org_delete", "organization", org_id, {"name": o.name})
    db.commit()
    return {"ok": True}


@router.get("/{org_id}/members")
def org_members(org_id: int, ctx: Ctx = Depends(require("orgs.manage")), db: Session = Depends(get_db)):
    _manageable(db, ctx, org_id)
    rows = db.scalars(select(Membership).where(Membership.org_id == org_id)).all()
    return [{"user_id": m.user_id, "username": m.user.username, "full_name": m.user.full_name, "role": m.role} for m in rows]


@router.post("/{org_id}/members")
def add_member(org_id: int, body: MemberIn, ctx: Ctx = Depends(require("orgs.manage")), db: Session = Depends(get_db)):
    """Grant an existing user explicit access to another organisation."""
    _manageable(db, ctx, org_id)
    if body.role not in DEFAULT_MATRIX:
        raise HTTPException(400, "invalid_role")
    # The granting admin may only add users they can see (members of the current org).
    if not ctx.user.is_superadmin and not db.scalar(
        select(Membership).where(Membership.user_id == body.user_id, Membership.org_id == ctx.org_id)
    ):
        raise HTTPException(404, "user_not_found")
    m = db.scalar(select(Membership).where(Membership.user_id == body.user_id, Membership.org_id == org_id))
    if m:
        m.role = body.role
    else:
        db.add(Membership(user_id=body.user_id, org_id=org_id, role=body.role))
    audit(db, ctx, "org_member_grant", "organization", org_id, {"user_id": body.user_id, "role": body.role})
    db.commit()
    return {"ok": True}
