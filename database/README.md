# Database

- `schema_postgresql.sql`, `schema_sqlite.sql` — DDL generated from `backend/app/models.py` by
  `python scripts/export_schema.py <postgresql|sqlite>` (regenerated in CI on every push).
- Tables are created automatically at backend start-up (`Base.metadata.create_all`), so no manual migration
  is needed for a fresh database. The same ORM code runs on SQLite (development) and PostgreSQL (production):
  only `DATABASE_URL` changes.
- `seed/` — optional CSV export of the synthetic test data: `python scripts/generate_synthetic_data.py database/seed`
  (5 files, 55,878 rows, seed=42; git-ignored). The backend seeds the same data itself when `AUTO_SEED_DEMO=true`.

| Sector | Rows | Organisation (demo) |
|-------|-----:|---------------------|
| Government services | 13,271 | مؤسسة النموذج التجريبي (Demo) |
| Retail | 22,119 | مؤسسة النموذج التجريبي (Demo) |
| Finance | 14,746 | مؤسسة النموذج التجريبي (Demo) |
| Education | 581 | مؤسسة تجريبية ثانية (Demo) |
| Health | 5,161 | مؤسسة تجريبية ثانية (Demo) |
| **Total** | **55,878** | |

Injected defects: 2.0–2.5 % missing values in selected columns, ~1 % exact duplicate rows, ~0.3 % numeric outliers (×8–15).
All rows are synthetic and describe no real organisation.
