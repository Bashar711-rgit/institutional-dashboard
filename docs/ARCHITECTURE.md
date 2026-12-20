# المعمارية — Architecture

## الطبقات الثلاث (كما في §3.4 من البحث)

```
┌────────────────────────── Presentation Layer ──────────────────────────┐
│ React 18 + TypeScript + Tailwind + ECharts  (frontend/src)             │
│ pages/* (13 screens) · components/* (Layout, Chart, DataTable, Filters)│
│ lib/api.ts (JWT + X-Org-Id) · lib/i18n.tsx (AR/RTL ⇄ EN/LTR) · theme   │
└──────────────────────────────┬──────────────────────────────────────────┘
                               │ HTTPS / JSON (REST)
┌──────────────────────────── Application / API Layer ────────────────────┐
│ FastAPI  (backend/app)                                                  │
│ routers/: auth · users · orgs · admin(roles, settings, audit) ·         │
│           datasets · kpis · analysis(query, export, dashboard) ·        │
│           reports · alerts                                              │
│ deps.py:  JWT validation → tenant resolution → RBAC permission check    │
│ services/: importer · quality · analytics (generic engine) · alerting · │
│            exporter · datastore (frame cache) · synthetic               │
└──────────────────────────────┬──────────────────────────────────────────┘
                               │ SQLAlchemy 2 ORM
┌──────────────────────────────── Data Layer ─────────────────────────────┐
│ SQLite (development)  ⇄  PostgreSQL 17 (production) — same models      │
└─────────────────────────────────────────────────────────────────────────┘
```

## مسار الطلب

1. الواجهة ترسل `Authorization: Bearer <JWT>` و`X-Org-Id`.
2. `get_current_user` يتحقق من التوقيع والانتهاء و`token_version` (لإبطال الجلسات عند الخروج أو تعطيل الحساب).
3. `get_ctx` يحدد المؤسسة ويتحقق من العضوية (أو superadmin)، ويحمّل صلاحيات الدور من جدول `role_permission` لتلك المؤسسة.
4. `require("perm")` يرفض الطلب بـ403 إن لم تكن الصلاحية ضمن الدور.
5. كل استعلام على بيانات المستأجر يرشّح بـ`org_id == ctx.org_id`؛ الموارد الأجنبية تعيد 404.
6. الخدمات تحمّل سجلات المصدر من `data_record.payload_json` إلى DataFrame (مع ذاكرة LRU لكل `(dataset_id, version)`) وتنفذ الحساب بـpandas.

## مخطط البيانات

```
organization 1─* membership *─1 user_account
organization 1─* role_permission
organization 1─* dataset 1─* dataset_column
                 dataset 1─* data_record (payload_json)
organization 1─* kpi_definition *─1 dataset
organization 1─* alert_rule *─1 kpi_definition
organization 1─* alert_event *─1 alert_rule
organization 1─* report_config *─1 dataset
organization 1─* dashboard_layout *─1 user_account
organization 1─* import_log
organization 1─* audit_log
system_state (key/value: one-time tasks)
```

الجداول الأحد عشر في البحث (الشكل 3-4) موجودة كلها، وأضيفت: `alert_event` (سجل حدوث التنبيهات بالقيمة والوقت)، `role_permission` (مصفوفة الصلاحيات القابلة للتعديل)، `import_log` (سجل الاستيراد)، `system_state`. DDL المولَّد في `database/`.

### لماذا JSON للسجلات؟

كل مؤسسة تأتي بأعمدة مختلفة. يُحفظ كل صف كوثيقة JSON، وتُحفظ أوصاف الأعمدة (الاسم، النوع المستنتج، عدد المفقود والفريد) في `dataset_column`. المحرك يعيد بناء DataFrame مطبوع الأنواع من هذه الأوصاف، فلا يحتاج النظام إلى إنشاء جداول لكل مؤسسة ولا إلى ترحيل مخطط عند تغير الأعمدة.

## المحرك العام للمؤشرات

```
definition = {agg ∈ SUM|AVG|COUNT|MIN|MAX, field, filters[], group_field, time_field, target, threshold, direction}
value      = aggregate(apply_date_range(apply_filters(df, filters), time_field, range), agg, field)
status     = critical (threshold breached) | on_target | below_target | normal | no_data
comparison = same computation on the previous period of equal length
```

الدالة نفسها تخدم: بطاقات اللوحة، صفحة المؤشرات، التقارير، تقييم التنبيهات، والتحليل التفاعلي.

## محرك الجودة

| البعد | القياس | الوزن |
|------|-------|------|
| Completeness | 1 − الخلايا المفقودة / كل الخلايا | 35% |
| Uniqueness | 1 − الصفوف المكررة / الصفوف | 25% |
| Validity | 1 − القيم الشاذة (3×IQR) / القيم الرقمية | 20% |
| Consistency | 1 − الخلايا غير المتسقة / كل الخلايا | 20% |

فحوص الاتساق: قيم لا تطابق نوع العمود، اختلاف كتابة القيم الفئوية (حالة الأحرف/المسافات)، تواريخ مستقبلية، قيم سالبة نادرة في عمود موجب، مسافات زائدة.

## النشر

```
Browser ──► Vercel (frontend, static)  ──VITE_API_URL──►  Vercel (backend, Python function: index.py → FastAPI)
                                                              │ DATABASE_URL (SSL)
                                                              ▼
                                                   Render PostgreSQL 17 (virginia)
```
