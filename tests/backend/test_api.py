"""API integration tests (FastAPI TestClient + SQLite). Run: pytest tests/backend"""
import io

import pytest
from openpyxl import Workbook

from conftest import PASSWORD, SAMPLE_CSV, headers, login, upload


# ------------------------------------------------------------------ auth
def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json()["status"] == "ok"


def test_login_success_returns_jwt_and_permissions(admin):
    assert admin["access_token"].count(".") == 2
    assert admin["user"]["username"] == "admin"
    assert "users.manage" in admin["permissions"]


def test_login_wrong_password(client):
    r = client.post("/api/auth/login", json={"username": "admin", "password": "wrong-password"})
    assert r.status_code == 401 and r.json()["detail"] == "invalid_credentials"


def test_login_unknown_user(client):
    r = client.post("/api/auth/login", json={"username": "nobody", "password": "x"})
    assert r.status_code == 401


def test_protected_route_requires_token(client):
    assert client.get("/api/datasets").status_code == 401


def test_invalid_token_rejected(client, org_a):
    r = client.get("/api/datasets", headers={"Authorization": "Bearer abc.def.ghi", "X-Org-Id": str(org_a)})
    assert r.status_code == 401


def test_tampered_token_rejected(client, admin):
    token = admin["access_token"]
    bad = token[:-3] + ("aaa" if token[-3:] != "aaa" else "bbb")
    r = client.get("/api/auth/me", headers={"Authorization": f"Bearer {bad}"})
    assert r.status_code == 401


def test_password_hash_is_pbkdf2():
    from app.security import hash_password, verify_password
    h = hash_password("Secret123")
    assert h.startswith("pbkdf2_sha256$") and "Secret123" not in h
    assert verify_password("Secret123", h) and not verify_password("secret123", h)


def test_logout_revokes_token(client):
    s = login(client, "analyst2")
    h = headers(s)
    assert client.get("/api/auth/me", headers=h).status_code == 200
    assert client.post("/api/auth/logout", headers=h).status_code == 200
    r = client.get("/api/auth/me", headers=h)
    assert r.status_code == 401 and r.json()["detail"] == "session_revoked"


# ------------------------------------------------------------------ upload / import
def test_upload_csv_and_quality(client, admin):
    r = upload(client, admin, "Sample A")
    assert r.status_code == 201, r.text
    body = r.json()
    q = body["quality"]
    assert body["row_count"] == 12 and body["column_count"] == 5
    types = {c["name"]: c["dtype"] for c in body["columns"]}
    assert types["date"] == "datetime" and types["wait"] == "numeric" and types["branch"] == "category"
    assert q["missing_cells"] == 1
    assert q["duplicate_rows"] == 1
    wait_col = next(c for c in q["columns"] if c["name"] == "wait")
    assert wait_col["outliers"] >= 1
    cat = next(c for c in q["columns"] if c["name"] == "category")
    assert cat["inconsistent"] >= 1  # "a " vs "A"
    assert 0 < q["score"] <= 100


def test_upload_excel(client, admin):
    wb = Workbook()
    ws = wb.active
    ws.append(["التاريخ", "المنطقة", "المبيعات"])
    for i in range(1, 21):
        ws.append([f"2025-01-{i:02d}", "الوسطى" if i % 2 else "الشرقية", i * 10])
    buf = io.BytesIO()
    wb.save(buf)
    r = client.post("/api/datasets", headers=headers(admin),
                    files={"file": ("sales.xlsx", buf.getvalue(),
                                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
                    data={"name": "Excel Sales"})
    assert r.status_code == 201, r.text
    cols = {c["name"]: c["dtype"] for c in r.json()["columns"]}
    assert cols["المبيعات"] == "numeric" and cols["التاريخ"] == "datetime"


def test_reject_unsupported_file(client, admin):
    r = upload(client, admin, "Bad", b"hello", filename="notes.txt")
    assert r.status_code == 400 and r.json()["detail"] == "unsupported_file_type"


def test_reject_empty_and_oversized(client, admin):
    assert upload(client, admin, "Empty", b"", filename="e.csv").json()["detail"] == "empty_file"
    big = b"a,b\n" + b"1,2\n" * (6 * 1024 * 1024 // 4)
    assert upload(client, admin, "Big", big, filename="big.csv").status_code == 413


def test_preview_does_not_save(client, admin):
    r = client.post("/api/datasets/preview", headers=headers(admin),
                    files={"file": ("p.csv", SAMPLE_CSV.encode(), "text/csv")})
    assert r.status_code == 200
    assert r.json()["preview"]["row_count"] == 12
    names = [d["name"] for d in client.get("/api/datasets", headers=headers(admin)).json()]
    assert "p.csv" not in names


def test_duplicate_dataset_name(client, admin):
    assert upload(client, admin, "Sample A").status_code == 409


def test_import_log(client, admin):
    rows = client.get("/api/datasets/imports", headers=headers(admin)).json()
    statuses = {r["status"] for r in rows}
    assert "success" in statuses and "failed" in statuses


def _dataset_id(client, sess, name):
    return next(d["id"] for d in client.get("/api/datasets", headers=headers(sess)).json() if d["name"] == name)


# ------------------------------------------------------------------ KPI engine / filters / charts
@pytest.fixture(scope="module")
def ds_id(client, admin):
    return _dataset_id(client, admin, "Sample A")


def test_kpi_crud_and_aggregations(client, admin, ds_id):
    h = headers(admin)
    expected = {"count": 12, "sum": 629, "min": 9, "max": 500}
    for agg, val in expected.items():
        body = {"name": f"k-{agg}", "dataset_id": ds_id, "agg_func": agg, "field": None if agg == "count" else "wait"}
        r = client.post("/api/kpis/preview", headers=h, json=body)
        assert r.status_code == 200, r.text
        assert r.json()["value"] == val
    r = client.post("/api/kpis", headers=h, json={"name": "Avg wait", "dataset_id": ds_id, "agg_func": "avg",
                                                   "field": "wait", "time_field": "date", "group_field": "branch",
                                                   "target_value": 15, "threshold_value": 40,
                                                   "direction": "lower_better"})
    assert r.status_code == 201
    kid = r.json()["id"]
    assert round(client.get(f"/api/kpis/{kid}", headers=h).json()["value"], 2) == round(629 / 11, 2)
    upd = client.put(f"/api/kpis/{kid}", headers=h, json={**r.json(), "filters": [{"field": "branch", "op": "eq", "value": "North"}]})
    assert upd.status_code == 200
    assert client.get(f"/api/kpis/{kid}", headers=h).json()["value"] == pytest.approx((10 + 12 + 11 + 11 + 11 + 12) / 6, 0.001)
    assert client.delete(f"/api/kpis/{kid}", headers=h).status_code == 200
    assert client.get(f"/api/kpis/{kid}", headers=h).status_code == 404


def test_kpi_rejects_non_numeric_field(client, admin, ds_id):
    r = client.post("/api/kpis", headers=headers(admin),
                    json={"name": "bad", "dataset_id": ds_id, "agg_func": "sum", "field": "branch"})
    assert r.status_code == 400 and r.json()["detail"] == "field_not_numeric"


def test_filters_change_results(client, admin, ds_id):
    h = headers(admin)
    base = {"dataset_id": ds_id, "mode": "value", "agg": "count"}
    all_rows = client.post("/api/analytics/query", headers=h, json=base).json()["value"]
    north = client.post("/api/analytics/query", headers=h,
                        json={**base, "filters": [{"field": "branch", "op": "eq", "value": "North"}]}).json()["value"]
    ranged = client.post("/api/analytics/query", headers=h,
                         json={**base, "time_field": "date", "date_from": "2025-03-01", "date_to": "2025-03-31"}).json()["value"]
    gt = client.post("/api/analytics/query", headers=h,
                     json={**base, "filters": [{"field": "wait", "op": "gt", "value": 12}]}).json()["value"]
    assert (all_rows, north, ranged, gt) == (12, 6, 5, 3)


def test_charts_breakdown_trend_compare(client, admin, ds_id):
    h = headers(admin)
    bd = client.post("/api/analytics/query", headers=h,
                     json={"dataset_id": ds_id, "mode": "breakdown", "agg": "count", "group_field": "branch"}).json()
    assert {i["key"]: i["value"] for i in bd["items"]} == {"North": 6, "South": 3, "East": 3}
    tr = client.post("/api/analytics/query", headers=h,
                     json={"dataset_id": ds_id, "mode": "trend", "agg": "count", "time_field": "date",
                           "granularity": "month"}).json()
    assert tr["periods"] == ["2025-01-01", "2025-02-01", "2025-03-01"]
    assert tr["series"][0]["values"] == [3, 4, 5]
    cmp = client.post("/api/analytics/query", headers=h,
                      json={"dataset_id": ds_id, "mode": "compare", "agg": "count", "time_field": "date",
                            "date_from": "2025-03-01", "date_to": "2025-03-31",
                            "prev_from": "2025-02-01", "prev_to": "2025-02-28"}).json()
    assert cmp["comparison"]["current"]["value"] == 5 and cmp["comparison"]["previous"]["value"] == 4
    assert cmp["comparison"]["change_pct"] == 25.0


def test_records_drilldown(client, admin, ds_id):
    r = client.post("/api/analytics/query", headers=headers(admin),
                    json={"dataset_id": ds_id, "mode": "records", "page": 1, "page_size": 5,
                          "filters": [{"field": "branch", "op": "eq", "value": "East"}], "sort_by": "wait",
                          "sort_dir": "desc"}).json()
    assert r["total"] == 3 and r["rows"][0]["wait"] == 500


def test_invalid_filter_field(client, admin, ds_id):
    r = client.post("/api/analytics/query", headers=headers(admin),
                    json={"dataset_id": ds_id, "mode": "value", "agg": "count",
                          "filters": [{"field": "nope", "op": "eq", "value": 1}]})
    assert r.status_code == 400


# ------------------------------------------------------------------ export / reports
def test_export_csv_and_excel(client, admin, ds_id):
    h = headers(admin)
    q = {"dataset_id": ds_id, "mode": "breakdown", "agg": "count", "group_field": "branch"}
    csv_r = client.post("/api/analytics/export", headers=h, json={**q, "format": "csv"})
    assert csv_r.status_code == 200 and "North" in csv_r.content.decode("utf-8-sig")
    x = client.post("/api/analytics/export", headers=h, json={**q, "format": "xlsx"})
    assert x.status_code == 200 and x.content[:2] == b"PK"


def test_report_lifecycle(client, admin, ds_id):
    h = headers(admin)
    kid = client.post("/api/kpis", headers=h, json={"name": "Count rows", "dataset_id": ds_id, "agg_func": "count"}).json()["id"]
    body = {"name": "Monthly", "dataset_id": ds_id, "config": {
        "kpi_ids": [kid], "filters": [{"field": "branch", "op": "ne", "value": "East"}], "time_field": "date",
        "include_records": True,
        "charts": [{"title": "By branch", "mode": "breakdown", "agg": "count", "group_field": "branch"}]}}
    r = client.post("/api/reports", headers=h, json=body)
    assert r.status_code == 201
    rid = r.json()["id"]
    run = client.get(f"/api/reports/{rid}/run", headers=h).json()
    assert run["kpis"][0]["value"] == 9
    assert {i["key"] for i in run["charts"][0]["result"]["items"]} == {"North", "South"}
    assert run["records"]["total"] == 9
    body["name"] = "Monthly v2"
    assert client.put(f"/api/reports/{rid}", headers=h, json=body).json()["name"] == "Monthly v2"
    assert client.get(f"/api/reports/{rid}/export?format=xlsx", headers=h).content[:2] == b"PK"
    assert "Count rows" in client.get(f"/api/reports/{rid}/export?format=csv", headers=h).content.decode("utf-8-sig")
    assert client.delete(f"/api/reports/{rid}", headers=h).status_code == 200


# ------------------------------------------------------------------ alerts
def test_alert_rules_trigger_and_resolve(client, admin, ds_id):
    h = headers(admin)
    kid = client.post("/api/kpis", headers=h, json={"name": "Avg satisfaction", "dataset_id": ds_id,
                                                     "agg_func": "avg", "field": "satisfaction"}).json()["id"]
    rule = client.post("/api/alerts/rules", headers=h,
                       json={"kpi_id": kid, "comparator": "lt", "threshold": 5, "severity": "warning"}).json()
    events = client.get("/api/alerts/events", headers=h).json()["events"]
    ev = next(e for e in events if e["rule_id"] == rule["id"])
    assert ev["status"] == "active" and ev["value"] == pytest.approx(47 / 12, 0.001) and ev["triggered_at"]
    # Raise nothing / lower threshold -> resolved after evaluation
    upd = client.put(f"/api/alerts/rules/{rule['id']}", headers=h,
                     json={"kpi_id": kid, "comparator": "lt", "threshold": 1, "severity": "warning"})
    assert upd.status_code == 200
    events = client.get("/api/alerts/events", headers=h).json()["events"]
    assert next(e for e in events if e["rule_id"] == rule["id"])["status"] == "resolved"
    toggled = client.post(f"/api/alerts/rules/{rule['id']}/toggle", headers=h).json()
    assert toggled["is_active"] is False


# ------------------------------------------------------------------ RBAC (enforced server-side)
def test_viewer_cannot_modify(client, ds_id):
    v = login(client, "viewer")
    h = headers(v)
    assert client.get("/api/datasets", headers=h).status_code == 200
    assert upload(client, v, "viewer upload").status_code == 403
    assert client.post("/api/kpis", headers=h, json={"name": "x", "dataset_id": ds_id, "agg_func": "count"}).status_code == 403
    assert client.delete(f"/api/datasets/{ds_id}", headers=h).status_code == 403
    assert client.get("/api/users", headers=h).status_code == 403
    assert client.get("/api/audit", headers=h).status_code == 403
    assert client.post("/api/analytics/export", headers=h,
                       json={"dataset_id": ds_id, "mode": "value", "agg": "count", "format": "csv"}).status_code == 403


def test_analyst_permissions(client, ds_id):
    a = login(client, "analyst")
    h = headers(a)
    assert upload(client, a, "analyst upload").status_code == 201
    assert client.delete(f"/api/datasets/{ds_id}", headers=h).status_code == 403
    assert client.get("/api/users", headers=h).status_code == 403
    assert client.get("/api/roles", headers=h).status_code == 403


def test_role_matrix_edit_applies_immediately(client, admin, org_a):
    h = headers(admin)
    roles = client.get("/api/roles", headers=h).json()
    viewer_perms = set(roles["matrix"]["viewer"])
    client.put("/api/roles/viewer", headers=h, json={"permissions": sorted(viewer_perms | {"export.data"})})
    v = login(client, "viewer")
    assert "export.data" in v["permissions"]
    client.post("/api/roles/viewer/reset", headers=h)
    assert "export.data" not in login(client, "viewer")["permissions"]


# ------------------------------------------------------------------ multi-tenancy isolation
def test_org_isolation(client, admin, org_b, ds_id):
    b = login(client, "admin2")
    hb = headers(b)
    assert b["current_org"]["id"] == org_b
    names = [d["name"] for d in client.get("/api/datasets", headers=hb).json()]
    assert "Sample A" not in names
    # Direct access by id to another tenant's dataset -> 404 (existence not revealed)
    assert client.get(f"/api/datasets/{ds_id}", headers=hb).status_code == 404
    assert client.post("/api/analytics/query", headers=hb,
                       json={"dataset_id": ds_id, "mode": "value", "agg": "count"}).status_code == 404


def test_org_header_spoofing_denied(client, org_a):
    b = login(client, "admin2")
    h = {"Authorization": f"Bearer {b['access_token']}", "X-Org-Id": str(org_a)}
    r = client.get("/api/datasets", headers=h)
    assert r.status_code == 403 and r.json()["detail"] == "org_access_denied"


def test_login_to_foreign_org_denied(client, org_a):
    r = client.post("/api/auth/login", json={"username": "admin2", "password": PASSWORD, "org_id": org_a})
    assert r.status_code == 403


def test_superadmin_switch_org(client, admin, org_b):
    r = client.post("/api/auth/switch-org", headers={"Authorization": f"Bearer {admin['access_token']}"},
                    json={"org_id": org_b})
    assert r.status_code == 200 and r.json()["current_org"]["id"] == org_b


# ------------------------------------------------------------------ user / org management / audit
def test_user_management(client, admin):
    h = headers(admin)
    r = client.post("/api/users", headers=h, json={"username": "newuser", "full_name": "N", "password": "short", "role": "viewer"})
    assert r.status_code == 400
    r = client.post("/api/users", headers=h, json={"username": "newuser", "full_name": "N", "password": "GoodPass1", "role": "viewer"})
    assert r.status_code == 201
    uid = r.json()["id"]
    assert client.put(f"/api/users/{uid}", headers=h, json={"role": "analyst"}).json()["role"] == "analyst"
    s = client.post("/api/auth/login", json={"username": "newuser", "password": "GoodPass1"}).json()
    assert s["role"] == "analyst"
    client.put(f"/api/users/{uid}", headers=h, json={"is_active": False})
    assert client.post("/api/auth/login", json={"username": "newuser", "password": "GoodPass1"}).status_code == 401
    assert client.delete(f"/api/users/{uid}", headers=h).status_code == 200
    assert client.post(f"/api/users/{admin['user']['id']}/reset-password", headers=h, json={"new_password": "x"}).status_code == 400


def test_org_management_and_settings(client, admin):
    h = headers(admin)
    r = client.post("/api/orgs", headers=h, json={"name": "Org Test", "sector": "retail"})
    assert r.status_code == 201
    oid = r.json()["id"]
    assert client.put(f"/api/orgs/{oid}", headers=h, json={"sector": "education"}).json()["sector"] == "education"
    s = client.put("/api/settings", headers=h, json={"settings": {"default_language": "en", "theme": "dark"}})
    assert s.status_code == 200 and s.json()["settings"]["theme"] == "dark"
    assert client.put("/api/settings", headers=h, json={"settings": {"theme": "neon"}}).status_code == 400
    assert client.delete(f"/api/orgs/{oid}", headers=h).status_code == 200


def test_dashboard_summary(client, admin):
    r = client.post("/api/dashboard/summary", headers=headers(admin), json={"period": "all"})
    assert r.status_code == 200
    stats = r.json()["stats"]
    assert stats["datasets"] >= 2 and stats["total_records"] >= 32 and stats["kpis"] >= 1


def test_audit_log_records_actions(client, admin):
    r = client.get("/api/audit?page_size=200", headers=headers(admin)).json()
    actions = set(r["actions"])
    assert {"login", "dataset_upload", "kpi_create", "user_create"} <= actions


def test_delete_dataset(client, admin):
    h = headers(admin)
    did = _dataset_id(client, admin, "Excel Sales")
    assert client.delete(f"/api/datasets/{did}", headers=h).status_code == 200
    assert client.get(f"/api/datasets/{did}", headers=h).status_code == 404


def test_sql_injection_style_input_is_inert(client):
    r = client.post("/api/auth/login", json={"username": "admin' OR '1'='1", "password": "' OR 1=1 --"})
    assert r.status_code == 401
