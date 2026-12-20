# API Reference

Base path: `/api`. Interactive docs: **`/api/docs`** (Swagger UI), `/api/redoc`, schema `/api/openapi.json`.

Authentication: `Authorization: Bearer <JWT>` (from `/api/auth/login`). Tenant: `X-Org-Id: <organization id>` (optional — defaults to the org in the token). The server checks membership on every request; a non-member receives `403 org_access_denied`, and resources of another tenant return `404`.

Errors are JSON `{"detail": "<code>"}` (e.g. `invalid_credentials`, `permission_denied:kpis.manage`, `unsupported_file_type`, `file_too_large`).

| Method | Path | Permission | Description |
|-------|------|-----------|-------------|
| GET | `/health` | — | Liveness + DB check |
| POST | `/auth/login` | — | `{username, password, org_id?}` → JWT, user, organizations, role, permissions |
| GET | `/auth/me` | auth | Current session |
| POST | `/auth/switch-org` | auth | `{org_id}` → new token for another org the user belongs to |
| POST | `/auth/logout` | auth | Revokes all tokens of the user |
| POST | `/auth/change-password` | auth | `{current_password, new_password}` |
| GET/POST | `/users` | users.manage | List / create members of the current org |
| PUT/DELETE | `/users/{id}` | users.manage | Update role/status/profile · remove from org |
| POST | `/users/{id}/reset-password` | users.manage | Set a new password |
| GET/POST | `/orgs` | auth / orgs.manage | List visible orgs (with stats) · create org (creator becomes admin) |
| GET | `/orgs/current` | auth | Current org + settings + stats |
| PUT/DELETE | `/orgs/{id}` | orgs.manage (delete: superadmin) | Update · delete |
| GET/POST | `/orgs/{id}/members` | orgs.manage | List members · grant explicit access to a user |
| GET | `/roles` | roles.manage | Permission catalogue + role matrix |
| PUT | `/roles/{role}` | roles.manage | `{permissions: [...]}` |
| POST | `/roles/{role}/reset` | roles.manage | Restore defaults |
| GET/PUT | `/settings` | dashboard.view / settings.manage | Org settings |
| GET | `/system/info` | dashboard.view | Version, DB engine, hashing |
| GET | `/audit` | audit.view | Filter by `action, username, date_from, date_to`, paginated |
| GET | `/datasets` | datasets.view | List data sources |
| POST | `/datasets/preview` | datasets.upload | multipart `file` → inferred columns, first 25 rows, quality report (not saved) |
| POST | `/datasets` | datasets.upload | multipart `file, name, description?, category?` → saved dataset + quality |
| GET | `/datasets/imports` | datasets.view | Import log |
| GET | `/datasets/{id}` | datasets.view | Metadata, columns, distinct category values, date bounds |
| GET | `/datasets/{id}/records` | datasets.view | `page, page_size, sort_by, sort_dir, search` |
| GET | `/datasets/{id}/quality` | quality.view | Stored quality report |
| DELETE | `/datasets/{id}` | datasets.delete | Delete source and its records |
| GET/POST | `/kpis` | kpis.view / kpis.manage | List · create KPI definition |
| POST | `/kpis/preview` | kpis.manage | Compute an unsaved definition (value, breakdown, trend) |
| POST | `/kpis/values` | kpis.view | Evaluate KPIs with `period`, `date_from/to`, extra `filters`, `kpi_type`, `dataset_id` |
| GET/PUT/DELETE | `/kpis/{id}` | kpis.view / kpis.manage | Evaluate · update · delete |
| POST | `/analytics/query` | dashboard.view | `mode`: `value · breakdown · trend · compare · records` with `agg, field, group_field, series_field, time_field, granularity, filters, date_from/to, prev_from/to, page…` |
| POST | `/analytics/export` | export.data | Same body + `format: csv|xlsx` → file |
| POST | `/dashboard/summary` | dashboard.view | Stats cards, KPI values (+change vs previous period), focus-KPI charts |
| GET/PUT | `/dashboard/layout` | dashboard.view | Per-user layout |
| GET/POST | `/reports` | reports.view / reports.manage | List · create (`config`: kpi_ids, charts, filters, date range, include_records) |
| PUT/DELETE | `/reports/{id}` | reports.manage (owner or admin) | Update · delete |
| GET | `/reports/{id}/run` | reports.view | Execute → KPI values, chart data, records |
| GET | `/reports/{id}/export?format=csv|xlsx` | reports.view | Download |
| GET/POST | `/alerts/rules` | alerts.view / alerts.manage | List · create (`kpi_id, comparator gt|gte|lt|lte, threshold, severity`) |
| PUT/DELETE | `/alerts/rules/{id}` | alerts.manage | Update · delete |
| POST | `/alerts/rules/{id}/toggle` | alerts.manage | Enable / disable |
| POST | `/alerts/evaluate` | alerts.view | Re-evaluate all active rules from current data |
| GET | `/alerts/events` | alerts.view | `status?` → events (value, threshold, time, status) + counts |
| PATCH | `/alerts/events/{id}` | alerts.manage | `{status: acknowledged|resolved}` |

## Filter object

```json
{"field": "الفرع", "op": "eq", "value": "الفرع الشمالي"}
```

`op`: `eq, ne, gt, gte, lt, lte, between ([min,max]), in ([...]), not_in, contains, is_null, not_null`. Values are coerced to the column type (number / date / text).

## Example

```bash
TOKEN=$(curl -s -X POST $API/api/auth/login -H 'Content-Type: application/json' \
  -d '{"username":"analyst","password":"'$PASS'"}' | jq -r .access_token)
curl -s -X POST $API/api/analytics/query -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"dataset_id":1,"mode":"breakdown","agg":"avg","field":"مدة_الانتظار_دقيقة","group_field":"نوع_الخدمة"}'
```
