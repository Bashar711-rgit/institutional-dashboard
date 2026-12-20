from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import Ctx, audit, require
from ..models import Membership, UserAccount
from ..permissions import ROLES
from ..security import hash_password, validate_password_strength
from .auth import user_out

router = APIRouter(prefix="/api/users", tags=["users"])


class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=80, pattern=r"^[A-Za-z0-9_.\-]+$")
    full_name: str = Field(default="", max_length=200)
    email: str = Field(default="", max_length=200)
    password: str
    role: str


class UserUpdate(BaseModel):
    full_name: str | None = None
    email: str | None = None
    role: str | None = None
    is_active: bool | None = None


class PasswordReset(BaseModel):
    new_password: str


def _member(db: Session, ctx: Ctx, user_id: int) -> tuple[UserAccount, Membership]:
    m = db.scalar(select(Membership).where(Membership.user_id == user_id, Membership.org_id == ctx.org_id))
    if not m:
        raise HTTPException(404, "user_not_found")
    return m.user, m


def _check_role(role: str):
    if role not in ROLES:
        raise HTTPException(400, "invalid_role")


@router.get("")
def list_users(ctx: Ctx = Depends(require("users.manage")), db: Session = Depends(get_db)):
    rows = db.execute(
        select(UserAccount, Membership.role).join(Membership, Membership.user_id == UserAccount.id)
        .where(Membership.org_id == ctx.org_id).order_by(UserAccount.id)
    ).all()
    return [{**user_out(u), "role": r} for u, r in rows]


@router.post("", status_code=201)
def create_user(body: UserCreate, ctx: Ctx = Depends(require("users.manage")), db: Session = Depends(get_db)):
    _check_role(body.role)
    err = validate_password_strength(body.password)
    if err:
        raise HTTPException(400, err)
    existing = db.scalar(select(UserAccount).where(UserAccount.username == body.username))
    if existing:
        # Same login may belong to several organisations; attach membership only if absent.
        if db.scalar(select(Membership).where(Membership.user_id == existing.id, Membership.org_id == ctx.org_id)):
            raise HTTPException(409, "username_exists")
        raise HTTPException(409, "username_taken")
    u = UserAccount(username=body.username, full_name=body.full_name, email=body.email,
                    password_hash=hash_password(body.password))
    db.add(u)
    db.flush()
    db.add(Membership(user_id=u.id, org_id=ctx.org_id, role=body.role))
    audit(db, ctx, "user_create", "user", u.id, {"username": u.username, "role": body.role})
    db.commit()
    return {**user_out(u), "role": body.role}


@router.put("/{user_id}")
def update_user(user_id: int, body: UserUpdate, ctx: Ctx = Depends(require("users.manage")),
                db: Session = Depends(get_db)):
    u, m = _member(db, ctx, user_id)
    changes = body.model_dump(exclude_none=True)
    if "role" in changes:
        _check_role(changes["role"])
        if u.id == ctx.user.id and changes["role"] != "admin":
            raise HTTPException(400, "cannot_demote_self")
        m.role = changes.pop("role")
    if changes.get("is_active") is False and u.id == ctx.user.id:
        raise HTTPException(400, "cannot_disable_self")
    for k, v in changes.items():
        setattr(u, k, v)
    if body.is_active is False:
        u.token_version += 1
    audit(db, ctx, "user_update", "user", u.id, body.model_dump(exclude_none=True))
    db.commit()
    return {**user_out(u), "role": m.role}


@router.post("/{user_id}/reset-password")
def reset_password(user_id: int, body: PasswordReset, ctx: Ctx = Depends(require("users.manage")),
                   db: Session = Depends(get_db)):
    u, _ = _member(db, ctx, user_id)
    err = validate_password_strength(body.new_password)
    if err:
        raise HTTPException(400, err)
    u.password_hash = hash_password(body.new_password)
    u.token_version += 1
    audit(db, ctx, "user_reset_password", "user", u.id)
    db.commit()
    return {"ok": True}


@router.delete("/{user_id}")
def remove_user(user_id: int, ctx: Ctx = Depends(require("users.manage")), db: Session = Depends(get_db)):
    u, m = _member(db, ctx, user_id)
    if u.id == ctx.user.id:
        raise HTTPException(400, "cannot_remove_self")
    db.delete(m)
    db.flush()
    remaining = db.scalar(select(Membership).where(Membership.user_id == u.id))
    if not remaining and not u.is_superadmin:
        db.delete(u)
    audit(db, ctx, "user_remove", "user", user_id, {"username": u.username})
    db.commit()
    return {"ok": True}
