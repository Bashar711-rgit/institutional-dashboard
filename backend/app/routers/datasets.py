from __future__ import annotations

import time

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..deps import Ctx, audit, require
from ..models import ImportLog, Organization
from ..services import analytics, importer, quality
from ..services.alerting import evaluate_rules
from ..services.datastore import dataset_out, delete_dataset, get_dataset, load_frame, save_dataset
from ..models import Dataset

router = APIRouter(prefix="/api/datasets", tags=["datasets"])


def _org_upload_limit(db: Session, org_id: int) -> float:
    o = db.get(Organization, org_id)
    limit = float((o.settings_json or {}).get("max_upload_mb", settings.max_upload_mb))
    return min(limit, settings.max_upload_mb)


async def _read_upload(file: UploadFile, limit_mb: float) -> bytes:
    content = await file.read()
    try:
        importer.validate_file(file.filename or "", len(content), limit_mb)
    except importer.ImportError_ as exc:
        raise HTTPException(400 if exc.code != "file_too_large" else 413, exc.code)
    return content


def _parse(content: bytes, filename: str, limit_mb: float) -> importer.ParsedFile:
    try:
        return importer.parse_file(content, filename, limit_mb)
    except importer.ImportError_ as exc:
        raise HTTPException(400, exc.code)


@router.get("")
def list_datasets(ctx: Ctx = Depends(require("datasets.view")), db: Session = Depends(get_db)):
    rows = db.scalars(select(Dataset).where(Dataset.org_id == ctx.org_id).order_by(Dataset.created_at.desc())).all()
    return [dataset_out(d) for d in rows]


@router.post("/preview")
async def preview_upload(file: UploadFile = File(...), ctx: Ctx = Depends(require("datasets.upload")),
                         db: Session = Depends(get_db)):
    limit = _org_upload_limit(db, ctx.org_id)
    content = await _read_upload(file, limit)
    parsed = _parse(content, file.filename or "", limit)
    report = quality.analyze(parsed.raw, parsed.typed, parsed.dtypes, parsed.parse_failures)
    return {"file_name": file.filename, "file_size": len(content), "file_type": parsed.file_type,
            "preview": importer.preview(parsed, 25), "quality": report}


@router.post("", status_code=201)
async def upload_dataset(
    file: UploadFile = File(...),
    name: str = Form(..., min_length=1, max_length=200),
    description: str = Form(""),
    category: str = Form(""),
    ctx: Ctx = Depends(require("datasets.upload")),
    db: Session = Depends(get_db),
):
    t0 = time.perf_counter()
    limit = _org_upload_limit(db, ctx.org_id)
    try:
        content = await _read_upload(file, limit)
        parsed = _parse(content, file.filename or "", limit)
    except HTTPException as exc:
        db.add(ImportLog(org_id=ctx.org_id, dataset_name=name, file_name=file.filename or "", status="failed",
                         message=str(exc.detail), user_id=ctx.user.id,
                         duration_ms=round(1000 * (time.perf_counter() - t0), 1)))
        audit(db, ctx, "dataset_upload_failed", "dataset", "", {"file": file.filename, "error": exc.detail})
        db.commit()
        raise
    if db.scalar(select(Dataset).where(Dataset.org_id == ctx.org_id, Dataset.name == name.strip())):
        raise HTTPException(409, "dataset_name_exists")
    try:
        ds, report = save_dataset(db, org_id=ctx.org_id, user_id=ctx.user.id, name=name.strip(),
                                  description=description, category=category, file_name=file.filename or "",
                                  file_size=len(content), parsed=parsed)
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "dataset_name_exists")
    duration = round(1000 * (time.perf_counter() - t0), 1)
    db.add(ImportLog(org_id=ctx.org_id, dataset_id=ds.id, dataset_name=ds.name, file_name=ds.file_name,
                     file_size=ds.file_size, status="success", rows=ds.row_count, user_id=ctx.user.id,
                     duration_ms=duration, message=f"quality={report['score']}"))
    audit(db, ctx, "dataset_upload", "dataset", ds.id, {"name": ds.name, "rows": ds.row_count, "file": ds.file_name})
    db.commit()
    return {**dataset_out(ds), "quality": report, "duration_ms": duration}


@router.get("/imports")
def import_log(ctx: Ctx = Depends(require("datasets.view")), db: Session = Depends(get_db),
               limit: int = Query(100, ge=1, le=500)):
    rows = db.scalars(select(ImportLog).where(ImportLog.org_id == ctx.org_id)
                      .order_by(ImportLog.created_at.desc(), ImportLog.id.desc()).limit(limit)).all()
    return [{"id": r.id, "dataset_id": r.dataset_id, "dataset_name": r.dataset_name, "file_name": r.file_name,
             "file_size": r.file_size, "status": r.status, "rows": r.rows, "message": r.message,
             "duration_ms": r.duration_ms, "created_at": r.created_at.isoformat() if r.created_at else None}
            for r in rows]


@router.get("/{dataset_id}")
def get_one(dataset_id: int, ctx: Ctx = Depends(require("datasets.view")), db: Session = Depends(get_db)):
    ds = get_dataset(db, ctx.org_id, dataset_id)
    out = dataset_out(ds)
    df = load_frame(db, ds)
    out["distinct_values"] = {
        c.name: sorted(map(str, df[c.name].dropna().astype(str).unique().tolist()))[:100]
        for c in ds.columns if c.dtype in ("category", "boolean")
    }
    out["date_bounds"] = {
        c.name: [str(df[c.name].min().date()), str(df[c.name].max().date())]
        for c in ds.columns if c.dtype == "datetime" and df[c.name].notna().any()
    }
    return out


@router.get("/{dataset_id}/quality")
def get_quality(dataset_id: int, ctx: Ctx = Depends(require("quality.view")), db: Session = Depends(get_db)):
    ds = get_dataset(db, ctx.org_id, dataset_id)
    return {"dataset": dataset_out(ds, include_columns=False), "report": ds.quality_json}


@router.get("/{dataset_id}/records")
def get_records(dataset_id: int, ctx: Ctx = Depends(require("datasets.view")), db: Session = Depends(get_db),
                page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=500),
                sort_by: str | None = None, sort_dir: str = "asc", search: str | None = None):
    ds = get_dataset(db, ctx.org_id, dataset_id)
    df = load_frame(db, ds)
    if search:
        mask = df.astype(str).apply(lambda col: col.str.contains(search, case=False, na=False, regex=False)).any(axis=1)
        df = df[mask]
    try:
        return analytics.records_page(df, page, page_size, sort_by, sort_dir)
    except analytics.AnalyticsError as exc:
        raise HTTPException(400, exc.code)


@router.delete("/{dataset_id}")
def remove_dataset(dataset_id: int, ctx: Ctx = Depends(require("datasets.delete")), db: Session = Depends(get_db)):
    ds = get_dataset(db, ctx.org_id, dataset_id)
    name, rows = ds.name, ds.row_count
    delete_dataset(db, ds)
    db.add(ImportLog(org_id=ctx.org_id, dataset_name=name, status="deleted", rows=rows, user_id=ctx.user.id,
                     message="deleted"))
    audit(db, ctx, "dataset_delete", "dataset", dataset_id, {"name": name})
    db.commit()
    evaluate_rules(db, ctx.org_id)
    db.commit()
    return {"ok": True}
