# نتائج الاختبارات الفعلية — Test Results

كل الأرقام أدناه منقولة من تشغيل فعلي في GitHub Actions، لا تقديرات:

- **التشغيل:** https://github.com/Bashar711-rgit/institutional-dashboard/actions/runs/50571855183
- **الالتزام:** `fd44fa0` — التاريخ 2026-12-20 (UTC)
- **المخرجات الخام:** فرع [`ci-results`](https://github.com/Bashar711-rgit/institutional-dashboard/tree/ci-results) (سجلات pytest وvitest والبناء وJSON الأداء وصور E2E). يُحدَّث مع كل دفع إلى `main`.

## الملخص

| المجموعة | البيئة | النتيجة |
|---------|-------|---------|
| اختبارات الخادم (وحدات + تكامل API) | Python 3.12، SQLite | **52 / 52 ناجح** |
| الاختبارات نفسها على PostgreSQL | حاوية `postgres:17` | **52 / 52 ناجح** |
| اختبارات الواجهة (وحدات + مكونات) | Vitest + jsdom | **14 / 14 ناجح** (ملفان) |
| فحص الأنواع TypeScript | `tsc -b` | بلا أخطاء |
| بناء الإنتاج | `vite build` | ناجح |
| اختبار متصفح طرفي E2E (Chromium) | build حقيقي + FastAPI + SQLite مبذورة | **23 / 23 فحصًا ناجحًا**، 0 استجابات 5xx |

خطأ Console الوحيد المسجل في E2E هو استجابة 401 المقصودة في فحص «كلمة مرور خاطئة».

## تغطية المتطلبات بالاختبارات

| المجال المطلوب | الاختبارات |
|---------------|-----------|
| تسجيل الدخول والمصادقة | `test_login_*`, `test_protected_route_requires_token`, `test_invalid_token_rejected`, `test_tampered_token_rejected`, `test_logout_revokes_token`, `test_password_hash_is_pbkdf2` |
| الصلاحيات (RBAC في الخادم) | `test_viewer_cannot_modify`, `test_analyst_permissions`, `test_role_matrix_edit_applies_immediately` |
| عزل المؤسسات | `test_org_isolation`, `test_org_header_spoofing_denied`, `test_login_to_foreign_org_denied`, `test_superadmin_switch_org` |
| رفع CSV / Excel / رفض غير المدعوم | `test_upload_csv_and_quality`, `test_upload_excel`, `test_reject_unsupported_file`, `test_reject_empty_and_oversized`, `test_preview_does_not_save` |
| القيم المفقودة / التكرارات / الشاذة / الاتساق | `test_upload_csv_and_quality`, `test_quality_detects_injected_defects[*]`, `test_type_mismatch_counted_as_inconsistency` |
| حساب المؤشرات | `test_kpi_crud_and_aggregations` (SUM/AVG/COUNT/MIN/MAX بقيم متوقعة محسوبة يدويًا), `test_kpi_rejects_non_numeric_field`, `test_kpi_status_directions` |
| الفلاتر | `test_filters_change_results`, `test_invalid_filter_field`, + اختبارات الواجهة للفلاتر |
| الرسوم | `test_charts_breakdown_trend_compare`, `test_records_drilldown`, + خيارات ECharts وRTL في الواجهة |
| التقارير والتصدير | `test_report_lifecycle`, `test_export_csv_and_excel` |
| التنبيهات | `test_alert_rules_trigger_and_resolve`, `test_demo_kpis_and_alerts_computed_from_data` |
| إدارة المستخدمين والمؤسسات والإعدادات والتدقيق | `test_user_management`, `test_org_management_and_settings`, `test_audit_log_records_actions` |
| البيانات الاصطناعية 55,878 | `test_synthetic_counts_match_thesis`, `test_synthetic_is_deterministic`, `test_demo_seed_loads_55878_records` |
| أمني | `test_sql_injection_style_input_is_inert`, رفض الرموز المعدلة، انتحال `X-Org-Id` |

## اختبار المتصفح الطرفي (E2E)

| الفحص | النتيجة | تفاصيل |
|------|--------|--------|
| login page RTL | ✅ |  |
| invalid login shows error | ✅ |  |
| login succeeds | ✅ |  |
| page / | ✅ | "الرئيسية" 1632ms |
| page /sources | ✅ | "مصادر البيانات" 1186ms |
| page /import | ✅ | "استيراد البيانات" 1180ms |
| page /quality | ✅ | "تقرير جودة البيانات" 1157ms |
| page /kpis | ✅ | "مؤشرات الأداء" 1164ms |
| page /analysis | ✅ | "التحليل التفاعلي" 1193ms |
| page /reports | ✅ | "التقارير المحفوظة" 1157ms |
| page /alerts | ✅ | "التنبيهات" 1160ms |
| page /users | ✅ | "إدارة المستخدمين" 1153ms |
| page /organizations | ✅ | "إدارة المؤسسات" 1157ms |
| page /roles | ✅ | "الصلاحيات والأدوار" 1160ms |
| page /settings | ✅ | "إعدادات النظام" 1156ms |
| page /audit | ✅ | "سجل العمليات" 1151ms |
| dashboard shows synthetic badge | ✅ |  |
| dashboard shows charts (canvas) | ✅ | 4 canvases |
| filter change re-queries API | ✅ |  |
| upload → quality report | ✅ |  |
| switch to English LTR | ✅ |  |
| viewer blocked from users page | ✅ |  |
| viewer sidebar limited | ✅ | 7 items |

صور الشاشات من هذا التشغيل: `docs/screenshots/` (والكاملة في فرع `ci-results`).

## الأداء (قياس فعلي)

`tests/performance/bench.py` عبر API الحقيقية (TestClient + SQLite ملف) على مشغّل GitHub (4 أنوية، Python 3.12.16). الاستيراد = تحقق + قراءة + استنتاج أنواع + تقرير جودة + تخزين JSON. الاستعلامات: أفضل 3 محاولات.

| السجلات | حجم الملف KB | الاستيراد (ms) | أول استعلام بعد تحميل من القاعدة (ms) | مؤشر بفلتر (ms) | تجميع حسب فئة (ms) | اتجاه شهري (ms) |
|--------:|------:|------:|------:|------:|------:|------:|
| 10,000 | 314.9 | 539.0 | 72.2 | 7.2 | 7.5 | 9.1 |
| 30,000 | 944.5 | 1,496.5 | 274.8 | 8.7 | 10.0 | 13.3 |
| 50,000 | 1574.1 | 2,392.1 | 542.2 | 11.8 | 11.0 | 18.2 |

ملاحظة: هذه أزمنة الخادم محليًا على SQLite؛ في الإنتاج يضاف زمن الشبكة إلى PostgreSQL على Render وبرودة دوال Vercel، ولم تُقَس بعد لأن النشر الإنتاجي لم يكتمل.

## قائمة اختبارات الخادم الناجحة (52)

- `test_api.py::test_health`
- `test_api.py::test_login_success_returns_jwt_and_permissions`
- `test_api.py::test_login_wrong_password`
- `test_api.py::test_login_unknown_user`
- `test_api.py::test_protected_route_requires_token`
- `test_api.py::test_invalid_token_rejected`
- `test_api.py::test_tampered_token_rejected`
- `test_api.py::test_password_hash_is_pbkdf2`
- `test_api.py::test_logout_revokes_token`
- `test_api.py::test_upload_csv_and_quality`
- `test_api.py::test_upload_excel`
- `test_api.py::test_reject_unsupported_file`
- `test_api.py::test_reject_empty_and_oversized`
- `test_api.py::test_preview_does_not_save`
- `test_api.py::test_duplicate_dataset_name`
- `test_api.py::test_import_log`
- `test_api.py::test_kpi_crud_and_aggregations`
- `test_api.py::test_kpi_rejects_non_numeric_field`
- `test_api.py::test_filters_change_results`
- `test_api.py::test_charts_breakdown_trend_compare`
- `test_api.py::test_records_drilldown`
- `test_api.py::test_invalid_filter_field`
- `test_api.py::test_export_csv_and_excel`
- `test_api.py::test_report_lifecycle`
- `test_api.py::test_alert_rules_trigger_and_resolve`
- `test_api.py::test_viewer_cannot_modify`
- `test_api.py::test_analyst_permissions`
- `test_api.py::test_role_matrix_edit_applies_immediately`
- `test_api.py::test_org_isolation`
- `test_api.py::test_org_header_spoofing_denied`
- `test_api.py::test_login_to_foreign_org_denied`
- `test_api.py::test_superadmin_switch_org`
- `test_api.py::test_user_management`
- `test_api.py::test_org_management_and_settings`
- `test_api.py::test_dashboard_summary`
- `test_api.py::test_audit_log_records_actions`
- `test_api.py::test_delete_dataset`
- `test_api.py::test_sql_injection_style_input_is_inert`
- `test_engines.py::test_synthetic_counts_match_thesis`
- `test_engines.py::test_synthetic_is_deterministic`
- `test_engines.py::test_quality_detects_injected_defects[government]`
- `test_engines.py::test_quality_detects_injected_defects[retail]`
- `test_engines.py::test_quality_detects_injected_defects[education]`
- `test_engines.py::test_quality_detects_injected_defects[health]`
- `test_engines.py::test_quality_detects_injected_defects[finance]`
- `test_engines.py::test_type_inference_variants`
- `test_engines.py::test_arabic_numbers_and_cp1256`
- `test_engines.py::test_type_mismatch_counted_as_inconsistency`
- `test_engines.py::test_period_helpers`
- `test_engines.py::test_kpi_status_directions`
- `test_zz_demo_seed.py::test_demo_seed_loads_55878_records`
- `test_zz_demo_seed.py::test_demo_kpis_and_alerts_computed_from_data`
