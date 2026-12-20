"""Reproducible synthetic test data for five sectors (seed = 42).

These datasets are GENERATED for testing only. They describe no real organisation and must not be
presented as field results. Row counts reproduce the thesis appendix (E): 55,878 records in total.

Injected defects (to exercise the quality engine):
  * missing values in selected columns: 2.0-2.5 % of their cells
  * exact duplicate rows: ~1 % of rows
  * numeric outliers: ~0.3 % of values in selected numeric columns (x8-x15)
"""
from __future__ import annotations

import numpy as np
import pandas as pd

SEED = 42

SECTORS: dict[str, dict] = {
    "government": {"rows": 13271, "name_ar": "طلبات الخدمات الحكومية (اصطناعي)", "name_en": "Government service requests (synthetic)"},
    "retail": {"rows": 22119, "name_ar": "مبيعات التجزئة (اصطناعي)", "name_en": "Retail sales (synthetic)"},
    "education": {"rows": 581, "name_ar": "سجلات الطلاب (اصطناعي)", "name_en": "Student records (synthetic)"},
    "health": {"rows": 5161, "name_ar": "زيارات المرضى (اصطناعي)", "name_en": "Patient visits (synthetic)"},
    "finance": {"rows": 14746, "name_ar": "معاملات البنوك اليومية (اصطناعي)", "name_en": "Daily bank transactions (synthetic)"},
}
TOTAL_ROWS = sum(s["rows"] for s in SECTORS.values())  # 55,878

START, END = pd.Timestamp("2024-01-01"), pd.Timestamp("2025-12-31")
DAYS = (END - START).days + 1


def _rng(sector: str) -> np.random.Generator:
    idx = list(SECTORS).index(sector)
    return np.random.default_rng([SEED, idx])


def _dates(rng, n, seasonal: bool = True):
    day = rng.integers(0, DAYS, n)
    if seasonal:  # mild seasonality: more activity in Q1 / Q4
        keep = rng.random(n) < (0.75 + 0.25 * np.cos(2 * np.pi * day / 365.0))
        day = np.where(keep, day, rng.integers(0, DAYS, n))
    return START + pd.to_timedelta(day, unit="D")


def _inject(df: pd.DataFrame, rng, missing_cols, outlier_cols, total_rows: int) -> pd.DataFrame:
    n = len(df)
    for col in set(missing_cols) | set(outlier_cols):
        if pd.api.types.is_integer_dtype(df[col]):
            df[col] = df[col].astype(float)
    for col in missing_cols:
        rate = rng.uniform(0.020, 0.025)
        idx = rng.choice(n, size=int(round(rate * n)), replace=False)
        df.loc[idx, col] = np.nan
    for col in outlier_cols:
        k = max(1, int(round(0.003 * n)))
        idx = rng.choice(n, size=k, replace=False)
        df.loc[idx, col] = (df.loc[idx, col].astype(float) * rng.uniform(8, 15, k)).round(2)
    dup_n = total_rows - n
    if dup_n > 0:
        dup_idx = rng.choice(n, size=dup_n, replace=False)
        df = pd.concat([df, df.iloc[dup_idx]], ignore_index=True)
        df = df.sample(frac=1.0, random_state=SEED).reset_index(drop=True)
    return df


def _base_n(total: int) -> int:
    return int(round(total / 1.01))


def government() -> pd.DataFrame:
    total = SECTORS["government"]["rows"]
    rng = _rng("government")
    n = _base_n(total)
    services = ["إصدار وثيقة", "تجديد ترخيص", "طلب شهادة", "تحديث بيانات", "خدمة إلكترونية", "اعتراض"]
    branches = ["الفرع الشمالي", "الفرع الجنوبي", "الفرع الشرقي", "الفرع الغربي", "الفرع المركزي"]
    channels = ["حضوري", "إلكتروني", "هاتفي"]
    svc = rng.choice(services, n, p=[0.25, 0.2, 0.2, 0.15, 0.12, 0.08])
    ch = rng.choice(channels, n, p=[0.45, 0.4, 0.15])
    wait = np.where(ch == "إلكتروني", rng.gamma(2, 3, n), rng.gamma(3, 7, n)).round(1)
    sat = np.clip(np.round(5 - wait / 18 + rng.normal(0, 0.7, n)), 1, 5).astype(int)
    status = rng.choice(["مكتمل", "قيد المعالجة", "مرفوض"], n, p=[0.82, 0.12, 0.06])
    df = pd.DataFrame({
        "رقم_الطلب": [f"GV-{i:06d}" for i in range(1, n + 1)],
        "تاريخ_الطلب": _dates(rng, n).strftime("%Y-%m-%d"),
        "نوع_الخدمة": svc,
        "الفرع": rng.choice(branches, n),
        "القناة": ch,
        "مدة_الانتظار_دقيقة": wait,
        "أيام_المعالجة": rng.poisson(4, n) + 1,
        "الرضا": sat,
        "الحالة": status,
        "الرسوم": rng.choice([0, 50, 100, 150, 300], n, p=[0.3, 0.25, 0.25, 0.1, 0.1]),
    })
    return _inject(df, rng, ["مدة_الانتظار_دقيقة", "الرضا", "الفرع"], ["مدة_الانتظار_دقيقة", "أيام_المعالجة"], total)


def retail() -> pd.DataFrame:
    total = SECTORS["retail"]["rows"]
    rng = _rng("retail")
    n = _base_n(total)
    cats = {"Electronics": 420.0, "Grocery": 18.0, "Apparel": 65.0, "Home": 110.0, "Beauty": 35.0, "Sports": 80.0}
    cat = rng.choice(list(cats), n, p=[0.12, 0.35, 0.18, 0.13, 0.12, 0.10])
    price = np.array([cats[c] for c in cat]) * rng.lognormal(0, 0.35, n)
    qty = rng.integers(1, 8, n)
    disc = rng.choice([0, 5, 10, 15, 20], n, p=[0.5, 0.2, 0.15, 0.1, 0.05])
    revenue = (price * qty * (1 - disc / 100)).round(2)
    df = pd.DataFrame({
        "invoice_no": [f"INV-{i:07d}" for i in range(1, n + 1)],
        "sale_date": _dates(rng, n).strftime("%Y-%m-%d"),
        "store": rng.choice(["Store A", "Store B", "Store C", "Store D", "Online"], n, p=[0.22, 0.2, 0.18, 0.15, 0.25]),
        "category": cat,
        "quantity": qty,
        "unit_price": price.round(2),
        "discount_pct": disc,
        "revenue": revenue,
        "payment_method": rng.choice(["Card", "Cash", "Wallet"], n, p=[0.55, 0.25, 0.2]),
        "customer_type": rng.choice(["New", "Returning", "Member"], n, p=[0.3, 0.45, 0.25]),
    })
    return _inject(df, rng, ["unit_price", "store", "customer_type"], ["revenue", "quantity"], total)


def education() -> pd.DataFrame:
    total = SECTORS["education"]["rows"]
    rng = _rng("education")
    n = _base_n(total)
    colleges = ["الحاسب", "الهندسة", "إدارة الأعمال", "العلوم", "الآداب"]
    gpa = np.clip(rng.normal(3.1, 0.55, n), 0.5, 4.0).round(2)
    df = pd.DataFrame({
        "student_id": [f"ST{i:05d}" for i in range(1, n + 1)],
        "enrollment_date": _dates(rng, n, seasonal=False).strftime("%Y-%m-%d"),
        "college": rng.choice(colleges, n),
        "level": rng.integers(1, 9, n),
        "gender": rng.choice(["ذكر", "أنثى"], n),
        "gpa": gpa,
        "attendance_rate": np.clip(rng.normal(88, 8, n), 40, 100).round(1),
        "credits": rng.integers(12, 19, n),
        "status": rng.choice(["منتظم", "منذر", "منسحب"], n, p=[0.85, 0.11, 0.04]),
    })
    return _inject(df, rng, ["gpa", "attendance_rate"], ["credits"], total)


def health() -> pd.DataFrame:
    total = SECTORS["health"]["rows"]
    rng = _rng("health")
    n = _base_n(total)
    depts = ["الطوارئ", "الباطنة", "الأطفال", "العظام", "العيادات الخارجية"]
    dept = rng.choice(depts, n, p=[0.3, 0.2, 0.15, 0.1, 0.25])
    wait = np.where(dept == "الطوارئ", rng.gamma(2, 12, n), rng.gamma(2, 9, n)).round(0)
    df = pd.DataFrame({
        "visit_id": [f"V{i:06d}" for i in range(1, n + 1)],
        "visit_date": _dates(rng, n).strftime("%Y-%m-%d"),
        "department": dept,
        "visit_type": rng.choice(["أولى", "متابعة", "طارئة"], n, p=[0.4, 0.45, 0.15]),
        "age_group": rng.choice(["0-17", "18-39", "40-64", "65+"], n, p=[0.2, 0.35, 0.3, 0.15]),
        "wait_minutes": wait,
        "length_of_stay_days": rng.poisson(1.2, n),
        "cost": (rng.lognormal(5.5, 0.6, n)).round(2),
        "readmitted": rng.choice(["نعم", "لا"], n, p=[0.08, 0.92]),
        "satisfaction": np.clip(np.round(rng.normal(4.0, 0.8, n)), 1, 5).astype(int),
    })
    return _inject(df, rng, ["wait_minutes", "cost", "satisfaction"], ["cost", "wait_minutes"], total)


def finance() -> pd.DataFrame:
    total = SECTORS["finance"]["rows"]
    rng = _rng("finance")
    n = _base_n(total)
    product = rng.choice(["حسابات جارية", "تحويلات", "بطاقات", "قروض", "ودائع"], n, p=[0.3, 0.28, 0.22, 0.1, 0.1])
    count = rng.poisson(180, n)
    amount = (count * rng.lognormal(5.2, 0.5, n)).round(2)
    df = pd.DataFrame({
        "transaction_ref": [f"TX{i:07d}" for i in range(1, n + 1)],
        "date": _dates(rng, n).strftime("%Y-%m-%d"),
        "branch": rng.choice(["فرع 01", "فرع 02", "فرع 03", "فرع 04", "فرع 05", "فرع 06"], n),
        "product": product,
        "channel": rng.choice(["فرع", "تطبيق", "صراف آلي", "إنترنت"], n, p=[0.3, 0.35, 0.2, 0.15]),
        "transactions_count": count,
        "amount": amount,
        "fees": (amount * rng.uniform(0.001, 0.004, n)).round(2),
        "customer_segment": rng.choice(["أفراد", "شركات صغيرة", "شركات"], n, p=[0.7, 0.2, 0.1]),
    })
    return _inject(df, rng, ["amount", "channel", "fees"], ["amount", "transactions_count"], total)


GENERATORS = {"government": government, "retail": retail, "education": education, "health": health, "finance": finance}


def generate(sector: str) -> pd.DataFrame:
    df = GENERATORS[sector]()
    assert len(df) == SECTORS[sector]["rows"], (sector, len(df))
    return df


def generate_all() -> dict[str, pd.DataFrame]:
    return {s: generate(s) for s in SECTORS}
