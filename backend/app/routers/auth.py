from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import Ctx, audit, get_ctx, get_current_user, role_permissions
from ..models import Membership, Organization, UserAccount
from ..security import create_access_token, hash_password, validate_password_strength, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=200)
    org_id: int | None = None


class SwitchIn(BaseModel):
    org_id: int


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str


def user_orgs(db: Session, user: UserAccount) -> list[dict]:
    rows = db.execute(
        select(Organization, Membership.role).join(Membership, Membership.org_id == Organization.id)
        .where(Membership.user_id == user.id, Organization.is_active.is_(True)).order_by(Organization.id)
    ).all()
    orgs = [{"id": o.id, "name": o.name, "sector": o.sector, "role": r} for o, r in rows]
    if user.is_superadmin:
        member_ids = {o["id"] for o in orgs}
        for o in db.scalars(select(Organization).where(Organization.is_active.is_(True)).order_by(Organization.id)):
            if o.id not in member_ids:
                orgs.append({"id": o.id, "name": o.name, "sector": o.sector, "role": "admin"})
    return orgs


def session_payload(db: Session, user: UserAccount, org_id: int | None) -> dict:
    orgs = user_orgs(db, user)
    if not orgs:
        raise HTTPException(403, "no_organization")
    current = next((o for o in orgs if o["id"] == org_id), None) if org_id else None
    if org_id and not current:
        raise HTTPException(403, "org_access_denied")
    current = current or orgs[0]
    token = create_access_token(user.id, current["id"], current["role"], user.token_version)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": user_out(user),
        "organizations": orgs,
        "current_org": current,
        "role": current["role"],
        "permissions": sorted(role_permissions(db, current["id"], current["role"])),
    }


def user_out(u: UserAccount) -> dict:
    return {"id": u.id, "username": u.username, "full_name": u.full_name, "email": u.email,
            "is_active": u.is_active, "is_superadmin": u.is_superadmin, "preferred_lang": u.preferred_lang,
            "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None}


@router.post("/login")
def login(body: LoginIn, request: Request, db: Session = Depends(get_db)):
    ip = request.client.host if request.client else ""
    user = db.scalar(select(UserAccount).where(UserAccount.username == body.username.strip()))
    if not user or not verify_password(body.password, user.password_hash):
        audit(db, None, "login_failed", "user", body.username[:60], user=user, ip=ip)
        db.commit()
        raise HTTPException(401, "invalid_credentials")
    if not user.is_active:
        raise HTTPException(401, "account_disabled")
    payload = session_payload(db, user, body.org_id)
    user.last_login_at = datetime.now(timezone.utc)
    audit(db, None, "login", "user", user.id, user=user, org_id=payload["current_org"]["id"], ip=ip)
    db.commit()
    return payload


@router.get("/me")
def me(ctx: Ctx = Depends(get_ctx), db: Session = Depends(get_db)):
    orgs = user_orgs(db, ctx.user)
    current = next((o for o in orgs if o["id"] == ctx.org_id), None)
    return {"user": user_out(ctx.user), "organizations": orgs, "current_org": current, "role": ctx.role,
            "permissions": sorted(ctx.perms)}


@router.post("/switch-org")
def switch_org(body: SwitchIn, auth=Depends(get_current_user), db: Session = Depends(get_db)):
    user, _ = auth
    payload = session_payload(db, user, body.org_id)
    audit(db, None, "switch_org", "organization", body.org_id, user=user, org_id=body.org_id)
    db.commit()
    return payload


@router.post("/logout")
def logout(auth=Depends(get_current_user), db: Session = Depends(get_db)):
    user, payload = auth
    # Revokes every token issued to this user (stateless JWT + token version).
    user.token_version += 1
    audit(db, None, "logout", "user", user.id, user=user, org_id=payload.get("org"))
    db.commit()
    return {"ok": True}


@router.post("/change-password")
def change_password(body: ChangePasswordIn, auth=Depends(get_current_user), db: Session = Depends(get_db)):
    user, payload = auth
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(400, "wrong_current_password")
    err = validate_password_strength(body.new_password)
    if err:
        raise HTTPException(400, err)
    user.password_hash = hash_password(body.new_password)
    user.token_version += 1
    audit(db, None, "change_password", "user", user.id, user=user, org_id=payload.get("org"))
    db.commit()
    return session_payload(db, user, payload.get("org"))
