"""Persistence helpers that bridge the ORM and the pandas engines (tenant-scoped)."""
from __future__ import annotations

import time

import pandas as pd
from fastapi import HTTPException
from sqlalchemy import delete, insert, select
from sqlalchemy.orm import Session

from ..models import DataRecord, Dataset, DatasetColumn, KPIDefinition
from . import importer, quality
from .analytics import frame_cache

CHUNK = 4000


def get_dataset(db: Session, org_id: int, dataset_id: int) -> Dataset:
    ds = db.scalar(select(Dataset).where(Dataset.id == dataset_id, Dataset.org_id == org_id))
    if not ds:
        # 404 (not 403) so the existence of another tenant's resources is not revealed.
        raise HTTPException(404, "dataset_not_found")
    return ds


def load_frame(db: Session, ds: Dataset) -> pd.DataFrame:
    key = (ds.id, ds.version)
    df = frame_cache.get(key)
    if df is not None:
        return df
    cols = [(c.name, c.dtype) for c in ds.columns]
    payloads = db.scalars(
        select(DataRecord.payload_json).where(DataRecord.dataset_id == ds.id).order_by(DataRecord.row_index)
    ).all()
    df = importer.frame_from_records(list(payloads), cols)
    frame_cache.put(key, df)
    return df


def save_dataset(db: Session, *, org_id: int, user_id: int | None, name: str, description: str,
                 category: str, file_name: str, file_size: int, parsed: importer.ParsedFile,
                 is_synthetic: bool = False) -> tuple[Dataset, dict]:
    t0 = time.perf_counter()
    report = quality.analyze(parsed.raw, parsed.typed, parsed.dtypes, parsed.parse_failures)
    ds = Dataset(
        org_id=org_id, name=name, description=description, category=category, file_name=file_name,
        file_type=parsed.file_type, file_size=file_size, row_count=report["rows"],
        column_count=report["columns_count"], quality_score=report["score"], quality_json=report,
        is_synthetic=is_synthetic, uploaded_by=user_id,
    )
    by_name = {c["name"]: c for c in report["columns"]}
    for i, col in enumerate(parsed.typed.columns):
        ds.columns.append(DatasetColumn(
            position=i, name=col, dtype=parsed.dtypes[col],
            missing_count=by_name[col]["missing"], unique_count=by_name[col]["unique"],
        ))
    db.add(ds)
    db.flush()
    records = importer.to_records(parsed.typed, parsed.dtypes)
    for start in range(0, len(records), CHUNK):
        db.execute(insert(DataRecord), [
            {"dataset_id": ds.id, "row_index": start + i, "payload_json": rec}
            for i, rec in enumerate(records[start:start + CHUNK])
        ])
    report["import_ms"] = round(1000 * (time.perf_counter() - t0), 1)
    return ds, report


def delete_dataset(db: Session, ds: Dataset) -> None:
    frame_cache.invalidate(ds.id)
    db.execute(delete(DataRecord).where(DataRecord.dataset_id == ds.id))
    db.execute(delete(KPIDefinition).where(KPIDefinition.dataset_id == ds.id))
    db.delete(ds)


def column_types(ds: Dataset) -> dict[str, str]:
    return {c.name: c.dtype for c in ds.columns}


def dataset_out(ds: Dataset, include_columns: bool = True) -> dict:
    out = {
        "id": ds.id, "name": ds.name, "description": ds.description, "category": ds.category,
        "file_name": ds.file_name, "file_type": ds.file_type, "file_size": ds.file_size,
        "row_count": ds.row_count, "column_count": ds.column_count, "quality_score": ds.quality_score,
        "is_synthetic": ds.is_synthetic, "uploaded_by": ds.uploaded_by,
        "created_at": ds.created_at.isoformat() if ds.created_at else None,
    }
    if include_columns:
        out["columns"] = [
            {"name": c.name, "dtype": c.dtype, "missing_count": c.missing_count, "unique_count": c.unique_count}
            for c in ds.columns
        ]
    return out
