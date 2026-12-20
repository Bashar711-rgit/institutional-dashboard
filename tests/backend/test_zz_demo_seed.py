"""Runs last: seeds the documented synthetic datasets into the test DB and checks the result end-to-end."""
from sqlalchemy import func, select

from conftest import headers, login


def test_demo_seed_loads_55878_records(client):
    from app.database import SessionLocal
    from app.models import DataRecord, Dataset
    from app.seed import seed_demo_data

    with SessionLocal() as db:
        seed_demo_data(db)
        db.commit()
        synthetic = db.scalars(select(Dataset).where(Dataset.is_synthetic.is_(True))).all()
        assert len(synthetic) == 5
        assert sum(d.row_count for d in synthetic) == 55878
        stored = db.scalar(select(func.count()).select_from(DataRecord).where(DataRecord.dataset_id.in_([d.id for d in synthetic])))
        assert stored == 55878
        assert all(90 <= d.quality_score <= 100 for d in synthetic)


def test_demo_kpis_and_alerts_computed_from_data(client):
    s = login(client, "viewer")
    h = headers(s)
    kpis = client.post("/api/kpis/values", headers=h, json={"period": "all"}).json()
    names = {k["name"]: k for k in kpis}
    assert names["عدد الطلبات"]["value"] == 13271
    assert 10 < names["متوسط مدة الانتظار"]["value"] < 30
    events = client.get("/api/alerts/events?status=active", headers=h).json()["events"]
    assert {e["kpi_name"] for e in events} >= {"متوسط مدة الانتظار", "متوسط رضا المستفيدين"}
    summary = client.post("/api/dashboard/summary", headers=h, json={"period": "year", "kpi_id": names["متوسط مدة الانتظار"]["id"]}).json()
    assert summary["stats"]["synthetic"] is True and summary["charts"]["trend"]["periods"]
    assert summary["charts"]["comparison"]["previous"]["from"].startswith("2024")
