"""Performance benchmark: import + quality + KPI + chart queries at 10k / 30k / 50k rows.

Runs the real API (TestClient, SQLite) and writes measured timings to the path given as argv[1]
(JSON) — nothing is estimated. Usage:  python tests/performance/bench.py results.json
"""
import json
import os
import platform
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
tmp = tempfile.mkdtemp()
os.environ.update({"DATABASE_URL": f"sqlite:///{tmp}/bench.db", "SECRET_KEY": "bench", "DEMO_PASSWORD": "BenchPass1",
                   "AUTO_SEED_DEMO": "false", "PBKDF2_ITERATIONS": "1000", "MAX_UPLOAD_MB": "100"})

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.services.analytics import frame_cache  # noqa: E402


def make(n: int) -> bytes:
    rng = np.random.default_rng(42)
    df = pd.DataFrame({
        "date": (pd.Timestamp("2024-01-01") + pd.to_timedelta(rng.integers(0, 730, n), unit="D")).strftime("%Y-%m-%d"),
        "region": rng.choice(["North", "South", "East", "West", "Center"], n),
        "category": rng.choice(list("ABCDEFGH"), n),
        "amount": rng.lognormal(4, 0.5, n).round(2),
        "qty": rng.integers(1, 20, n),
        "score": rng.normal(4, 0.6, n).round(2),
    })
    return df.to_csv(index=False).encode()


def timed(fn, repeat=3):
    best = None
    out = None
    for _ in range(repeat):
        t = time.perf_counter()
        out = fn()
        d = (time.perf_counter() - t) * 1000
        best = d if best is None else min(best, d)
    return round(best, 1), out


def main(path: str):
    results = []
    with TestClient(app) as c:
        s = c.post("/api/auth/login", json={"username": "admin", "password": "BenchPass1"}).json()
        h = {"Authorization": f"Bearer {s['access_token']}", "X-Org-Id": str(s["current_org"]["id"])}
        for n in (10_000, 30_000, 50_000):
            content = make(n)
            t = time.perf_counter()
            r = c.post("/api/datasets", headers=h, files={"file": (f"b{n}.csv", content, "text/csv")},
                       data={"name": f"bench-{n}"})
            import_ms = round((time.perf_counter() - t) * 1000, 1)
            assert r.status_code == 201, r.text
            ds = r.json()
            frame_cache.clear()
            cold_ms, _ = timed(lambda: c.post("/api/analytics/query", headers=h,
                                              json={"dataset_id": ds["id"], "mode": "value", "agg": "sum", "field": "amount"}), 1)
            kpi_ms, _ = timed(lambda: c.post("/api/analytics/query", headers=h,
                                             json={"dataset_id": ds["id"], "mode": "value", "agg": "avg", "field": "amount",
                                                   "filters": [{"field": "region", "op": "eq", "value": "North"}]}))
            bd_ms, _ = timed(lambda: c.post("/api/analytics/query", headers=h,
                                            json={"dataset_id": ds["id"], "mode": "breakdown", "agg": "sum",
                                                  "field": "amount", "group_field": "category"}))
            tr_ms, _ = timed(lambda: c.post("/api/analytics/query", headers=h,
                                            json={"dataset_id": ds["id"], "mode": "trend", "agg": "sum", "field": "amount",
                                                  "time_field": "date", "granularity": "month"}))
            results.append({"rows": n, "file_kb": round(len(content) / 1024, 1),
                            "import_parse_quality_store_ms": import_ms, "quality_score": ds["quality"]["score"],
                            "first_query_load_from_db_ms": cold_ms, "kpi_filtered_avg_ms": kpi_ms,
                            "breakdown_ms": bd_ms, "monthly_trend_ms": tr_ms})
            print(results[-1], flush=True)
    out = {"environment": {"python": platform.python_version(), "machine": platform.machine(),
                           "system": platform.system(), "cpu_count": os.cpu_count(), "database": "sqlite (file)"},
           "note": "Measured by tests/performance/bench.py (best of 3 for queries, single run for import).",
           "results": results}
    Path(path).write_text(json.dumps(out, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "performance.json")
