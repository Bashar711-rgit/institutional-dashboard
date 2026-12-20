"""Request dependencies: authentication, tenant resolution and permission checks.

Tenant isolation rule: every request resolves exactly one organization (``X-Org-Id`` header or
the org embedded in the token) and the user must be a member of it (or a platform superadmin).
All tenant queries then filter on ``ctx.org_id``.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import jwt
from fastapi import Depends, Header, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .database import get_db
from .models import AuditLog, Membership, RolePermission, UserAccount
from .permissions import DEFAULT_MATRIX
from .security import decode_token


@dataclass
class Ctx:
    user: UserAccount
    org_id: int
    role: str
    perms: set[str] = field(default_factory=set)
    ip: str = ""

    def has(self, perm: str) -> bool:
        return perm in self.perms


def _unauthorized(detail: str = "not_authenticated") -> HTTPException:
    return HTTPException(status.HTTP_401_UNAUTHORIZED, detail=detail, headers={"WWW-Authenticate": "Bearer"})


def get_current_user(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> tuple[UserAccount, dict]:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise _unauthorized()
    token = authorization.split(" ", 1)[1].strip()
    try:
        payload = decode_token(token)
    except jwt.ExpiredSignatureError:
        raise _unauthorized("token_expired")
    except jwt.PyJWTError:
        raise _unauthorized("invalid_token")
    user = db.get(UserAccount, int(payload.get("sub", 0) or 0))
    if not user:
        raise _unauthorized("invalid_token")
    if not user.is_active:
        raise _unauthorized("account_disabled")
    if payload.get("tv") != user.token_version:
        raise _unauthorized("session_revoked")
    return user, payload


def role_permissions(db: Session, org_id: int, role: str) -> set[str]:
    rows = db.scalars(
        select(RolePermission.permission).where(RolePermission.org_id == org_id, RolePermission.role == role)
    ).all()
    if rows:
        return set(rows)
    return set(DEFAULT_MATRIX.get(role, set()))


def get_ctx(
    request: Request,
    auth: tuple[UserAccount, dict] = Depends(get_current_user),
    x_org_id: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> Ctx:
    user, payload = auth
    org_id = payload.get("org")
    if x_org_id:
        try:
            org_id = int(x_org_id)
        except ValueError:
            raise HTTPException(400, "invalid_org_header")
    if not org_id:
        raise HTTPException(403, "no_organization")
    membership = db.scalar(select(Membership).where(Membership.user_id == user.id, Membership.org_id == org_id))
    if membership:
        role = membership.role
    elif user.is_superadmin:
        role = "admin"
    else:
        # Attempt to access another tenant without membership.
        db.add(AuditLog(user_id=user.id, username=user.username, org_id=None, action="access_denied",
                        entity="organization", entity_id=str(org_id),
                        ip=request.client.host if request.client else ""))
        db.commit()
        raise HTTPException(403, "org_access_denied")
    ip = request.client.host if request.client else ""
    return Ctx(user=user, org_id=int(org_id), role=role, perms=role_permissions(db, int(org_id), role), ip=ip)


def require(perm: str):
    def checker(ctx: Ctx = Depends(get_ctx)) -> Ctx:
        if not ctx.has(perm):
            raise HTTPException(403, f"permission_denied:{perm}")
        return ctx

    return checker


def audit(db: Session, ctx: Ctx | None, action: str, entity: str = "", entity_id: object = "",
          detail: dict | None = None, *, user: UserAccount | None = None, org_id: int | None = None,
          ip: str = "") -> None:
    u = ctx.user if ctx else user
    db.add(AuditLog(
        user_id=u.id if u else None,
        username=u.username if u else "",
        org_id=ctx.org_id if ctx else org_id,
        action=action,
        entity=entity,
        entity_id=str(entity_id or ""),
        detail_json=detail or {},
        ip=(ctx.ip if ctx else ip),
    ))
