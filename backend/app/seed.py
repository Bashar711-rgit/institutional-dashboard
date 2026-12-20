"""Bootstrap: schema creation, demo organisations/users and the documented synthetic datasets.

Demo accounts are created only when DEMO_PASSWORD is provided (never hard-coded in the repo).
All seeded datasets are flagged ``is_synthetic`` and labelled "(اصطناعي)" in the UI.
"""
from __future__ import annotations

import logging

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from .config import settings
from .database import Base, SessionLocal, engine
from .models import AlertRule, Dataset, ImportLog, KPIDefinition, Membership, Organization, ReportConfig, SystemState, UserAccount
from .routers.orgs import DEFAULT_SETTINGS, seed_role_permissions
from .security import hash_password
from .services import importer, synthetic
from .services.alerting import evaluate_rules
from .services.datastore import save_dataset

log = logging.getLogger("idash.seed")

ORG_A = "مؤسسة النموذج التجريبي (Demo)"
ORG_B = "مؤسسة تجريبية ثانية (Demo)"

DEMO_USERS = [
    # username, full name, superadmin, {org: role}
    ("admin", "مدير النظام (Demo)", True, {ORG_A: "admin", ORG_B: "admin"}),
    ("analyst", "محلل البيانات (Demo)", False, {ORG_A: "analyst"}),
    ("viewer", "مستعرض (Demo)", False, {ORG_A: "viewer"}),
    ("admin2", "مدير المؤسسة الثانية (Demo)", False, {ORG_B: "admin"}),
    ("analyst2", "محلل المؤسسة الثانية (Demo)", False, {ORG_B: "analyst"}),
]

SECTOR_ORG = {"government": ORG_A, "retail": ORG_A, "finance": ORG_A, "education": ORG_B, "health": ORG_B}


def _lock(db: Session):
    if engine.dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(424242)"))


def init_db() -> None:
    Base.metadata.create_all(bind=engine)


def _state(db: Session, key: str) -> str | None:
    row = db.get(SystemState, key)
    return row.value if row else None


def seed_core(db: Session) -> None:
    orgs = {}
    for name, sector in ((ORG_A, "government"), (ORG_B, "health")):
        o = db.scalar(select(Organization).where(Organization.name == name))
        if not o:
            o = Organization(name=name, sector=sector, settings_json=dict(DEFAULT_SETTINGS))
            db.add(o)
            db.flush()
            seed_role_permissions(db, o.id)
        orgs[name] = o
    if not settings.demo_password:
        log.warning("DEMO_PASSWORD not set: demo users were not created")
        return
    for username, full_name, superadmin, roles in DEMO_USERS:
        u = db.scalar(select(UserAccount).where(UserAccount.username == username))
        if not u:
            u = UserAccount(username=username, full_name=full_name, is_superadmin=superadmin,
                            password_hash=hash_password(settings.demo_password))
            db.add(u)
            db.flush()
        for org_name, role in roles.items():
            oid = orgs[org_name].id
            if not db.scalar(select(Membership).where(Membership.user_id == u.id, Membership.org_id == oid)):
                db.add(Membership(user_id=u.id, org_id=oid, role=role))


def _kpi(db, org_id, ds, name, agg, field, *, group=None, time=None, target=None, threshold=None,
         direction="higher_better", unit="", kpi_type="operational", filters=None, description=""):
    k = KPIDefinition(org_id=org_id, dataset_id=ds.id, name=name, agg_func=agg, field=field, group_field=group,
                      time_field=time, target_value=target, threshold_value=threshold, direction=direction,
                      unit=unit, kpi_type=kpi_type, filters_json=filters or [], description=description)
    db.add(k)
    db.flush()
    return k


def seed_demo_data(db: Session) -> None:
    admin = db.scalar(select(UserAccount).where(UserAccount.username == "admin"))
    ds_by_sector: dict[str, Dataset] = {}
    for sector, meta in synthetic.SECTORS.items():
        org = db.scalar(select(Organization).where(Organization.name == SECTOR_ORG[sector]))
        existing = db.scalar(select(Dataset).where(Dataset.org_id == org.id, Dataset.name == meta["name_ar"]))
        if existing:
            ds_by_sector[sector] = existing
            continue
        df = synthetic.generate(sector)
        content = df.to_csv(index=False).encode("utf-8")
        parsed = importer.parse_file(content, f"synthetic_{sector}.csv", max_mb=200)
        ds, _ = save_dataset(db, org_id=org.id, user_id=admin.id if admin else None, name=meta["name_ar"],
                             description=f"{meta['name_en']} — generated with seed=42; NOT real data.",
                             category=sector, file_name=f"synthetic_{sector}.csv", file_size=len(content),
                             parsed=parsed, is_synthetic=True)
        db.add(ImportLog(org_id=org.id, dataset_id=ds.id, dataset_name=ds.name, file_name=ds.file_name,
                         file_size=ds.file_size, status="success", rows=ds.row_count,
                         user_id=admin.id if admin else None, message="synthetic demo seed (seed=42)"))
        ds_by_sector[sector] = ds

    a = db.scalar(select(Organization).where(Organization.name == ORG_A))
    b = db.scalar(select(Organization).where(Organization.name == ORG_B))
    if not db.scalar(select(KPIDefinition.id).where(KPIDefinition.org_id == a.id, KPIDefinition.name == "عدد الطلبات")):
        g, r, f = ds_by_sector["government"], ds_by_sector["retail"], ds_by_sector["finance"]
        wait = _kpi(db, a.id, g, "متوسط مدة الانتظار", "avg", "مدة_الانتظار_دقيقة", group="نوع_الخدمة",
                    time="تاريخ_الطلب", target=12, threshold=18, direction="lower_better", unit="دقيقة",
                    kpi_type="service")
        sat = _kpi(db, a.id, g, "متوسط رضا المستفيدين", "avg", "الرضا", group="الفرع", time="تاريخ_الطلب",
                   target=4.2, threshold=4.0, unit="من 5", kpi_type="quality")
        _kpi(db, a.id, g, "عدد الطلبات", "count", None, group="القناة", time="تاريخ_الطلب", kpi_type="volume")
        _kpi(db, a.id, g, "الطلبات المرفوضة", "count", None, group="نوع_الخدمة", time="تاريخ_الطلب",
             filters=[{"field": "الحالة", "op": "eq", "value": "مرفوض"}], direction="lower_better", kpi_type="quality")
        _kpi(db, a.id, r, "إجمالي الإيرادات", "sum", "revenue", group="category", time="sale_date", unit="SAR",
             kpi_type="financial")
        _kpi(db, a.id, r, "متوسط قيمة الفاتورة", "avg", "revenue", group="store", time="sale_date", unit="SAR",
             kpi_type="financial")
        _kpi(db, a.id, f, "إجمالي المعاملات", "sum", "transactions_count", group="product", time="date",
             kpi_type="volume")
        _kpi(db, a.id, f, "إجمالي قيمة المعاملات", "sum", "amount", group="branch", time="date", unit="SAR",
             kpi_type="financial")
        db.add(AlertRule(org_id=a.id, kpi_id=wait.id, name="متوسط الانتظار أعلى من الحد", comparator="gt",
                         threshold=12, severity="critical"))
        db.add(AlertRule(org_id=a.id, kpi_id=sat.id, name="الرضا أدنى من الحد", comparator="lt",
                         threshold=4.2, severity="warning"))
        db.add(ReportConfig(org_id=a.id, dataset_id=g.id, name="تقرير أداء الخدمات الحكومية (Demo)",
                            description="مؤشرات الانتظار والرضا وتوزيع الطلبات", created_by=admin.id if admin else None,
                            config_json={"kpi_ids": [wait.id, sat.id], "filters": [], "date_from": "2025-01-01",
                                         "date_to": "2025-12-31", "time_field": "تاريخ_الطلب", "include_records": False,
                                         "columns": None, "charts": [
                                             {"title": "الطلبات حسب الخدمة", "chart_type": "bar", "mode": "breakdown",
                                              "agg": "count", "field": None, "group_field": "نوع_الخدمة",
                                              "time_field": None, "granularity": "month", "limit": 12},
                                             {"title": "اتجاه الانتظار الشهري", "chart_type": "line", "mode": "trend",
                                              "agg": "avg", "field": "مدة_الانتظار_دقيقة", "group_field": None,
                                              "time_field": "تاريخ_الطلب", "granularity": "month", "limit": 12}]}))
    if not db.scalar(select(KPIDefinition.id).where(KPIDefinition.org_id == b.id, KPIDefinition.name == "عدد الزيارات")):
        h, e = ds_by_sector["health"], ds_by_sector["education"]
        er = _kpi(db, b.id, h, "متوسط انتظار الطوارئ", "avg", "wait_minutes", time="visit_date", group="visit_type",
                  filters=[{"field": "department", "op": "eq", "value": "الطوارئ"}], target=20, threshold=30,
                  direction="lower_better", unit="دقيقة", kpi_type="service")
        _kpi(db, b.id, h, "عدد الزيارات", "count", None, group="department", time="visit_date", kpi_type="volume")
        _kpi(db, b.id, h, "متوسط تكلفة الزيارة", "avg", "cost", group="department", time="visit_date",
             kpi_type="financial")
        _kpi(db, b.id, e, "متوسط المعدل التراكمي", "avg", "gpa", group="college", time="enrollment_date",
             target=3.0, threshold=2.75, unit="من 4", kpi_type="quality")
        _kpi(db, b.id, e, "متوسط نسبة الحضور", "avg", "attendance_rate", group="college", time="enrollment_date",
             target=90, unit="%", kpi_type="quality")
        db.add(AlertRule(org_id=b.id, kpi_id=er.id, name="انتظار الطوارئ مرتفع", comparator="gt", threshold=20,
                         severity="critical"))
    db.flush()
    evaluate_rules(db, a.id)
    evaluate_rules(db, b.id)


def bootstrap() -> None:
    init_db()
    with SessionLocal() as db:
        _lock(db)
        seed_core(db)
        db.commit()
    if settings.auto_seed_demo:
        with SessionLocal() as db:
            _lock(db)
            if _state(db, "demo_seeded") != "1":
                seed_demo_data(db)
                db.merge(SystemState(key="demo_seeded", value="1"))
            db.commit()
