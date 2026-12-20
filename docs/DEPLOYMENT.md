# النشر — Deployment

المعمارية الإنتاجية:

| المكوّن | الخدمة | الجذر في المستودع |
|--------|-------|------------------|
| الواجهة (React/Vite) | Vercel — مشروع `institutional-dashboard` | `frontend/` |
| الخادم (FastAPI) | Vercel Python Functions — مشروع `institutional-dashboard-api` | `backend/` (`index.py` + `vercel.json`) |
| قاعدة البيانات | Render PostgreSQL 17 — `idash-postgres` (Virginia، خطة مجانية) | — |

> نشر الواجهة على Vercel **لا** ينشر الخادم ولا قاعدة البيانات تلقائيًا؛ هي ثلاثة مكونات منفصلة تُربط بمتغيرات البيئة.

## 1) قاعدة البيانات (Render)

قاعدة `idash-postgres` منشأة مسبقًا (المعرف `dpg-dcji3s5bedkc73fncsv0-a`).

1. لوحة Render ← `idash-postgres` ← **Networking / Access Control**: أضف `0.0.0.0/0` (Vercel لا يملك عناوين IP ثابتة في الخطة المجانية). الاتصال يبقى مشفرًا بـSSL ومحميًا بكلمة المرور.
2. انسخ **External Database URL** (يبدأ بـ`postgresql://…render.com/idash_postgres`). لا تضعه في المستودع.

تنبيه: قواعد Render المجانية تنتهي بعد 30 يومًا من الإنشاء (2027-01-19) ما لم تُرقَّ إلى خطة مدفوعة.

## 2) الخادم على Vercel

1. Vercel ← **Add New → Project** ← استورد `Bashar711-rgit/institutional-dashboard`.
2. **Root Directory**: `backend` — الإطار: FastAPI (يُكتشف تلقائيًا).
3. **Environment Variables** (Production):

| المتغير | القيمة |
|--------|-------|
| `APP_ENV` | `production` |
| `DATABASE_URL` | External Database URL من Render |
| `SECRET_KEY` | سلسلة عشوائية طويلة: `python -c "import secrets;print(secrets.token_hex(32))"` |
| `DEMO_PASSWORD` | كلمة مرور حسابات العرض (8+ حروف وأرقام) |
| `CORS_ORIGINS` | عنوان الواجهة، مثل `https://institutional-dashboard.vercel.app` |
| `CORS_ORIGIN_REGEX` | (اختياري لنسخ المعاينة) `https://institutional-dashboard-.*\.vercel\.app` |
| `AUTO_SEED_DEMO` | `true` |
| `MAX_UPLOAD_MB` | `4` (حد Vercel لجسم الطلب ≈ 4.5MB) |

4. Deploy، ثم تحقق: `https://<backend>.vercel.app/api/health` ← `{"status":"ok","database":"postgresql"}` وتوثيق API على `/api/docs`.

**الإقلاع الأول**: أول طلب ينشئ الجداول ويبذر 55,878 سجلًا اصطناعيًا (قفل `pg_advisory_xact_lock` يمنع البذر المزدوج). قد يستغرق هذا الطلب عشرات الثواني؛ `maxDuration` مضبوط على 60 ثانية في `backend/vercel.json`. الطلبات اللاحقة لا تعيد البذر (`system_state.demo_seeded`).

## 3) الواجهة على Vercel

1. **Add New → Project** ← المستودع نفسه ← **Root Directory**: `frontend` (Vite يُكتشف تلقائيًا؛ Build `npm run build`، Output `dist`).
2. متغير البيئة: `VITE_API_URL=https://<backend>.vercel.app` (دون `/` في النهاية).
3. Deploy. ملف `frontend/vercel.json` يعيد توجيه كل المسارات إلى `index.html` (SPA) ويضيف رؤوس أمان.
4. حدّث `CORS_ORIGINS` في مشروع الخادم بعنوان الواجهة النهائي ثم Redeploy للخادم.

كل دفع إلى `main` يعيد نشر المشروعين تلقائيًا عبر تكامل Git.

## 4) قائمة التحقق بعد النشر

- [ ] فتح رابط الواجهة وظهور صفحة الدخول بالعربية RTL.
- [ ] الدخول بـ`admin` وكلمة `DEMO_PASSWORD`.
- [ ] `/api/health` يعيد `postgresql`.
- [ ] اللوحة الرئيسية تعرض 55,878 سجلًا موزعة على المؤسستين (Demo).
- [ ] رفع ملف CSV صغير (< 4MB) ← معاينة ← اعتماد ← تقرير جودة.
- [ ] إنشاء مؤشر وتنبيه وتقرير وتصديره.
- [ ] الدخول بـ`admin2` والتأكد من عدم رؤية بيانات المؤسسة الأولى.
- [ ] إعادة النشر (Redeploy) والتأكد من بقاء البيانات (محفوظة في PostgreSQL لا في الدالة).
- [ ] لا أخطاء في Console المتصفح أو استجابات 5xx.

## القيود المعروفة

- **حجم الرفع**: Vercel Functions ≈ 4.5MB لجسم الطلب. لملفات أكبر (حتى 60MB كما في البحث) شغّل الخادم على استضافة دائمة: Render Web Service (`pip install -r requirements.txt`، `uvicorn app.main:app --host 0.0.0.0 --port $PORT`، Root `backend`) مع المتغيرات نفسها.
- **البرودة (Cold start)**: الدالة تعيد تحميل بيانات المصدر من PostgreSQL عند أول استعلام بعد الخمول (ذاكرة LRU داخل العملية).
- **الخطة المجانية لـRender**: انتهاء القاعدة بعد 30 يومًا، ومساحة 1GB.

## تشغيل بديل محلي بـPostgreSQL

```bash
docker run -d --name pg -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:17
export DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres
cd backend && DEMO_PASSWORD=Demo12345 SECRET_KEY=dev uvicorn app.main:app --port 8000
```
