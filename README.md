# لوحة تحكم تفاعلية عامة لتحليل بيانات المؤسسات ودعم اتخاذ القرار

**Interactive General-Purpose Dashboard for Institutional Data Analysis and Decision Support**

منصة ويب متعددة المؤسسات تحوّل ملفات CSV/Excel الخاصة بأي مؤسسة إلى مؤشرات أداء ورسوم تفاعلية وتقارير وتنبيهات، مع فحص آلي لجودة البيانات ومصادقة JWT وصلاحيات RBAC وعزل كامل بين المؤسسات. هذا المستودع هو التنفيذ البرمجي لبحث التخرج؛ المتطلبات مستخرجة منه في [REQUIREMENTS.md](REQUIREMENTS.md).

> ⚠️ البيانات التجريبية المرفقة **اصطناعية** (seed = 42، 55,878 سجلًا في خمسة قطاعات) ولا تمثل أي مؤسسة حقيقية. تظهر في الواجهة بشارة «بيانات تجريبية اصطناعية».

## الروابط

- الموقع: https://institutional-dashboard-web.vercel.app
- الخادم: https://institutional-dashboard-api.vercel.app/api/health
- توثيق API: https://institutional-dashboard-api.vercel.app/api/docs

## المزايا

- **13 صفحة** بمسارات مستقلة: الرئيسية، مصادر البيانات، الاستيراد، الجودة، المؤشرات، التحليل التفاعلي، التقارير، التنبيهات، المستخدمون، المؤسسات، الصلاحيات والأدوار، الإعدادات، سجل العمليات.
- **استيراد مرن**: CSV / XLSX / XLS، معاينة قبل الاعتماد، استنتاج أنواع الأعمدة (يدعم الأرقام العربية وترميز Windows-1256)، تخزين JSON مستقل عن مخطط الأعمدة.
- **محرك جودة** بأربعة أبعاد: القيم المفقودة، الصفوف المكررة، القيم الشاذة (IQR)، الاتساق — ودرجة من 100 لكل مصدر ولكل عمود.
- **محرك مؤشرات عام**: SUM/AVG/COUNT/MIN/MAX مع فلاتر وتجميع وحقل زمني ومستهدف وعتبة واتجاه مرغوب.
- **لوحة رئيسية تفاعلية**: فلاتر (الفترة، التاريخ، المؤسسة، المصدر، الفئة، نوع المؤشر، الدقة الزمنية) تعيد الحساب في الخادم، ومقارنة بالفترة السابقة، وتعمق إلى السجلات بالنقر على الرسم.
- **تقارير** قابلة للحفظ والتعديل والتصدير (CSV/Excel) والطباعة، و**تنبيهات** مبنية على عتبات المؤشرات بحالة ووقت وقيمة.
- **الأمان**: JWT (HS256)، PBKDF2-HMAC-SHA256، RBAC مطبق في الخادم، عزل المؤسسات، رؤوس أمان، سجل تدقيق.
- واجهة **عربية RTL أصلية** مع الإنجليزية LTR، الوضع الداكن، تصميم متجاوب.

## التقنيات

| الطبقة | التقنيات |
|-------|---------|
| Presentation | React 18 · Vite 5 · TypeScript · Tailwind CSS 3 · Apache ECharts 5 · React Router |
| Application / API | Python 3.12 · FastAPI · Pandas · OpenPyXL · PyJWT · PBKDF2 |
| Data | SQLAlchemy 2 ORM · SQLite (تطوير) · PostgreSQL 17 (إنتاج) |

## هيكل المستودع

```
backend/            FastAPI app (routers / services / models) + Vercel entry (index.py)
frontend/           React + Vite + Tailwind + ECharts (13 pages) + vercel.json
database/           schema (generated from the ORM) and data notes
tests/              backend (pytest), frontend (vitest), performance benchmark
docs/               architecture, API, deployment, test results, user guide
scripts/            synthetic data generator, schema export, dev launcher
.github/workflows/  CI (tests on SQLite and PostgreSQL, typecheck, build, benchmark)
```

## التشغيل محليًا

المتطلبات: Python 3.11+ و Node.js 20+.

```bash
# 1) الخادم
cd backend
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
export DEMO_PASSWORD='اختر-كلمة-مرور-قوية1'           # تُنشئ حسابات العرض
export SECRET_KEY=$(python -c "import secrets;print(secrets.token_hex(32))")
uvicorn app.main:app --reload --port 8000             # أول تشغيل يبذر 55,878 سجلًا (عدة ثوانٍ)
# توثيق API التفاعلي: http://localhost:8000/api/docs

# 2) الواجهة (طرفية أخرى)
cd frontend
npm install
npm run dev                                           # http://localhost:5173 (يمرر /api إلى 8000)
```

أو: `DEMO_PASSWORD=... ./scripts/dev.sh`

### قاعدة البيانات

- التطوير: SQLite تلقائيًا (`backend/idash.db`) — تُنشأ الجداول عند الإقلاع.
- الإنتاج: عيّن `DATABASE_URL=postgresql://user:pass@host:5432/db` — الكود نفسه دون تعديل (ORM فقط).
- المخطط المولَّد من النماذج: [database/schema_postgresql.sql](database/schema_postgresql.sql) و[database/schema_sqlite.sql](database/schema_sqlite.sql).
- توليد ملفات CSV الاصطناعية: `python scripts/generate_synthetic_data.py database/seed`.

### متغيرات البيئة

انظر [.env.example](.env.example). أهمها: `DATABASE_URL`, `SECRET_KEY` (إلزامي في الإنتاج), `CORS_ORIGINS`, `DEMO_PASSWORD`, `AUTO_SEED_DEMO`, `MAX_UPLOAD_MB`, و`VITE_API_URL` للواجهة. لا تُحفظ أي كلمة مرور أو مفتاح في المستودع.

## حسابات العرض (Demo)

تُنشأ فقط إذا عُيّن `DEMO_PASSWORD`، وجميعها تستخدم كلمة المرور نفسها التي يحددها مسؤول النشر (غير موجودة في المستودع):

| المستخدم | الدور | المؤسسة |
|---------|------|---------|
| `admin` | مدير النظام (superadmin) | المؤسستان |
| `analyst` | محلل | مؤسسة النموذج التجريبي (Demo) — حكومي/تجزئة/مالي |
| `viewer` | مستعرض | مؤسسة النموذج التجريبي (Demo) |
| `admin2` | مدير | مؤسسة تجريبية ثانية (Demo) — صحة/تعليم |
| `analyst2` | محلل | مؤسسة تجريبية ثانية (Demo) |

غيّر كلمة المرور بعد الدخول من قائمة الحساب ← «تغيير كلمة المرور».

## الاختبارات

```bash
pip install -r backend/requirements-dev.txt && python -m pytest tests/backend -v     # الخادم + تكامل API
cd frontend && npm test                                                              # وحدات ومكونات الواجهة
cd frontend && npx tsc -b && npx vite build                                          # فحص الأنواع والبناء
python tests/performance/bench.py perf.json                                          # قياس الأداء
```

تعمل كلها تلقائيًا في GitHub Actions (بما فيها تشغيل اختبارات الخادم على PostgreSQL 17)، وتُنشر المخرجات الخام في فرع [`ci-results`](../../tree/ci-results). الملخص: [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md).

## واجهات API

توثيق OpenAPI تفاعلي على `/api/docs` (Swagger) و`/api/redoc`. ملخص المسارات: [docs/API.md](docs/API.md).

## النشر

Vercel (الواجهة + FastAPI كدوال Python) و PostgreSQL على Render. الخطوات الكاملة والقيود: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## الوثائق

- [REQUIREMENTS.md](REQUIREMENTS.md) — المتطلبات المستخرجة من البحث
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — المعمارية ومخطط البيانات
- [docs/API.md](docs/API.md) — مسارات API
- [docs/USER_GUIDE.md](docs/USER_GUIDE.md) — دليل المستخدم
- [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md) — نتائج الاختبارات الفعلية
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — النشر
