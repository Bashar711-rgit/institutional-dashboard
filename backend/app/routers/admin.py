"""Roles & permissions, organisation settings, system info and audit log."""
from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..deps import Ctx, audit, require
from ..models import AuditLog, Organization, RolePermission
from ..permissions import DEFAULT_MATRIX, LOCKED_ADMIN, PERMISSIONS, ROLES
from .orgs import DEFAULT_SETTINGS

router = APIRouter(prefix="/api", tags=["administration"])
VERSION = "1.0.0"


class RoleUpdate(BaseModel):
    permissions: list[str]


class SettingsUpdate(BaseModel):
    settings: dict


@router.get("/roles")
def get_roles(ctx: Ctx = Depends(require("roles.manage")), db: Session = Depends(get_db)):
    rows = db.scalars(select(RolePermission).where(RolePermission.org_id == ctx.org_id)).all()
    matrix: dict[str, list[str]] = {r: [] for r in ROLES}
    for r in rows:
        matrix.setdefault(r.role, []).append(r.permission)
    for role in ROLES:
        if not matrix[role]:
            matrix[role] = sorted(DEFAULT_MATRIX[role])
    return {"roles": list(ROLES), "permissions": [{"key": k, "label": v} for k, v in PERMISSIONS.items()],
            "matrix": {k: sorted(v) for k, v in matrix.items()}, "locked": {"admin": sorted(LOCKED_ADMIN)}}


@router.put("/roles/{role}")
def update_role(role: str, body: RoleUpdate, ctx: Ctx = Depends(require("roles.manage")),
                db: Session = Depends(get_db)):
    if role not in ROLES:
        raise HTTPException(404, "role_not_found")
    perms = set(body.permissions)
    unknown = perms - set(PERMISSIONS)
    if unknown:
        raise HTTPException(400, f"unknown_permissions:{','.join(sorted(unknown))}")
    if role == "admin":
        perms |= LOCKED_ADMIN
    db.execute(delete(RolePermission).where(RolePermission.org_id == ctx.org_id, RolePermission.role == role))
    for p in sorted(perms):
        db.add(RolePermission(org_id=ctx.org_id, role=role, permission=p))
    audit(db, ctx, "role_update", "role", role, {"permissions": sorted(perms)})
    db.commit()
    return {"role": role, "permissions": sorted(perms)}


@router.post("/roles/{role}/reset")
def reset_role(role: str, ctx: Ctx = Depends(require("roles.manage")), db: Session = Depends(get_db)):
    if role not in ROLES:
        raise HTTPException(404, "role_not_found")
    return update_role(role, RoleUpdate(permissions=sorted(DEFAULT_MATRIX[role])), ctx, db)


@router.get("/settings")
def get_settings(ctx: Ctx = Depends(require("dashboard.view")), db: Session = Depends(get_db)):
    o = db.get(Organization, ctx.org_id)
    return {"settings": {**DEFAULT_SETTINGS, **(o.settings_json or {})}, "can_edit": ctx.has("settings.manage")}


ALLOWED_SETTINGS = {
    "default_language": {"ar", "en"},
    "theme": {"light", "dark"},
    "date_format": {"YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY"},
    "default_period": {"month", "quarter", "year", "last_30_days", "last_90_days", "all"},
}


@router.put("/settings")
def update_settings(body: SettingsUpdate, ctx: Ctx = Depends(require("settings.manage")),
                    db: Session = Depends(get_db)):
    o = db.get(Organization, ctx.org_id)
    current = {**DEFAULT_SETTINGS, **(o.settings_json or {})}
    for k, v in body.settings.items():
        if k not in DEFAULT_SETTINGS:
            raise HTTPException(400, f"unknown_setting:{k}")
        if k in ALLOWED_SETTINGS and v not in ALLOWED_SETTINGS[k]:
            raise HTTPException(400, f"invalid_value:{k}")
        if k == "max_upload_mb":
            v = float(v)
            if not (1 <= v <= settings.max_upload_mb):
                raise HTTPException(400, "invalid_value:max_upload_mb")
        if k == "alert_auto_evaluate":
            v = bool(v)
        if k in ("currency", "timezone"):
            v = str(v)[:40]
        current[k] = v
    o.settings_json = current
    audit(db, ctx, "settings_update", "organization", o.id, body.settings)
    db.commit()
    return {"settings": current, "can_edit": True}


@router.get("/system/info")
def system_info(ctx: Ctx = Depends(require("dashboard.view"))):
    return {"version": VERSION, "environment": settings.app_env,
            "database": "sqlite" if settings.is_sqlite else "postgresql",
            "max_upload_mb_server": settings.max_upload_mb, "jwt_ttl_minutes": settings.access_token_minutes,
            "password_hashing": f"PBKDF2-HMAC-SHA256 ({settings.pbkdf2_iterations} iterations)"}


@router.get("/audit")
def audit_log(
    ctx: Ctx = Depends(require("audit.view")),
    db: Session = Depends(get_db),
    action: str | None = None,
    username: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
):
    q = select(AuditLog).where(AuditLog.org_id == ctx.org_id)
    if action:
        q = q.where(AuditLog.action == action)
    if username:
        q = q.where(AuditLog.username.ilike(f"%{username}%"))
    if date_from:
        q = q.where(AuditLog.created_at >= datetime.fromisoformat(date_from))
    if date_to:
        q = q.where(AuditLog.created_at < datetime.fromisoformat(date_to + "T23:59:59"))
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = db.scalars(q.order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
                      .offset((page - 1) * page_size).limit(page_size)).all()
    actions = db.scalars(select(AuditLog.action).where(AuditLog.org_id == ctx.org_id).distinct()).all()
    return {
        "total": total, "page": page, "page_size": page_size, "actions": sorted(actions),
        "rows": [{"id": r.id, "username": r.username, "action": r.action, "entity": r.entity,
                  "entity_id": r.entity_id, "detail": r.detail_json, "ip": r.ip,
                  "created_at": r.created_at.isoformat() if r.created_at else None} for r in rows],
    }
