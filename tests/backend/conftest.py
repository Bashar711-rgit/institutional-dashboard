import os
import sys
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))

_tmp = tempfile.mkdtemp(prefix="idash-test-")
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_tmp}/test.db")
os.environ.setdefault("SECRET_KEY", "test-secret-key-not-for-production")
os.environ.setdefault("DEMO_PASSWORD", "TestPass123")
os.environ.setdefault("AUTO_SEED_DEMO", "false")
os.environ.setdefault("PBKDF2_ITERATIONS", "1000")
os.environ.setdefault("MAX_UPLOAD_MB", "5")

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

PASSWORD = os.environ["DEMO_PASSWORD"]


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c


def login(client, username, org_id=None):
    r = client.post("/api/auth/login", json={"username": username, "password": PASSWORD, "org_id": org_id})
    assert r.status_code == 200, r.text
    return r.json()


def headers(session):
    return {"Authorization": f"Bearer {session['access_token']}", "X-Org-Id": str(session["current_org"]["id"])}


@pytest.fixture(scope="session")
def admin(client):
    return login(client, "admin")


@pytest.fixture(scope="session")
def org_ids(admin):
    return {o["name"]: o["id"] for o in admin["organizations"]}


@pytest.fixture(scope="session")
def org_a(org_ids):
    return next(v for k, v in org_ids.items() if "النموذج" in k)


@pytest.fixture(scope="session")
def org_b(org_ids):
    return next(v for k, v in org_ids.items() if "الثانية" in k)


SAMPLE_CSV = (
    "date,branch,category,wait,satisfaction\n"
    "2025-01-05,North,A,10,4\n"
    "2025-01-06,North,A,12,5\n"
    "2025-01-20,South,B,30,3\n"
    "2025-02-02,South,B,,4\n"
    "2025-02-10,North,A,11,4\n"
    "2025-02-11,North,A,11,4\n"
    "2025-02-11,North,A,11,4\n"
    "2025-03-01,East,C,9,5\n"
    "2025-03-04,East,C,10,5\n"
    "2025-03-09,East,C,500,1\n"
    "2025-03-15,North,a ,12,4\n"
    "2025-03-20,South,B,13,4\n"
)


def upload(client, sess, name, content=SAMPLE_CSV, filename="sample.csv"):
    data = content.encode("utf-8") if isinstance(content, str) else content
    return client.post("/api/datasets", headers=headers(sess),
                       files={"file": (filename, data, "text/csv")}, data={"name": name, "category": "test"})
