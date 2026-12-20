import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export type Lang = 'ar' | 'en';

const ar = {
  app_name: 'لوحة التحكم المؤسسية',
  app_tagline: 'تحليل بيانات المؤسسات ودعم اتخاذ القرار',
  demo_badge: 'بيانات تجريبية اصطناعية',
  demo_notice: 'البيانات المعروضة اصطناعية (seed=42) لأغراض الاختبار ولا تمثل أي مؤسسة حقيقية.',
  // nav
  nav_dashboard: 'الرئيسية', nav_sources: 'مصادر البيانات', nav_import: 'استيراد البيانات', nav_quality: 'جودة البيانات',
  nav_kpis: 'مؤشرات الأداء', nav_analysis: 'التحليل التفاعلي', nav_reports: 'التقارير المحفوظة', nav_alerts: 'التنبيهات',
  nav_users: 'إدارة المستخدمين', nav_orgs: 'إدارة المؤسسات', nav_roles: 'الصلاحيات والأدوار', nav_settings: 'إعدادات النظام',
  nav_audit: 'سجل العمليات', nav_group_data: 'البيانات', nav_group_insight: 'التحليل', nav_group_admin: 'الإدارة',
  // auth
  login_title: 'تسجيل الدخول', username: 'اسم المستخدم', password: 'كلمة المرور', login: 'دخول', logout: 'تسجيل الخروج',
  organization: 'المؤسسة', switch_org: 'تبديل المؤسسة', profile: 'الحساب الشخصي', change_password: 'تغيير كلمة المرور',
  current_password: 'كلمة المرور الحالية', new_password: 'كلمة المرور الجديدة', language: 'اللغة', theme: 'المظهر',
  dark: 'داكن', light: 'فاتح', role: 'الدور', role_admin: 'مدير النظام', role_analyst: 'محلل', role_viewer: 'مستعرض',
  login_hint: 'حسابات العرض: admin / analyst / viewer — كلمة المرور يحددها مسؤول النشر.',
  // common
  save: 'حفظ', cancel: 'إلغاء', delete: 'حذف', edit: 'تعديل', create: 'إنشاء', add: 'إضافة', close: 'إغلاق', search: 'بحث',
  actions: 'إجراءات', name: 'الاسم', description: 'الوصف', type: 'النوع', status: 'الحالة', date: 'التاريخ', value: 'القيمة',
  loading: 'جارٍ التحميل…', no_data: 'لا توجد بيانات', confirm_delete: 'هل أنت متأكد من الحذف؟ لا يمكن التراجع.',
  yes: 'نعم', no: 'لا', all: 'الكل', apply: 'تطبيق', reset: 'إعادة تعيين', export_csv: 'تصدير CSV', export_xlsx: 'تصدير Excel',
  print: 'طباعة', refresh: 'تحديث', rows: 'سجل', columns: 'عمود', from: 'من', to: 'إلى', page: 'صفحة', of: 'من',
  previous: 'السابق', next: 'التالي', saved: 'تم الحفظ', deleted: 'تم الحذف', back: 'رجوع', details: 'التفاصيل',
  optional: 'اختياري', required: 'مطلوب', enabled: 'مفعل', disabled: 'معطل', created_at: 'تاريخ الإنشاء', none: '—',
  // dashboard
  total_records: 'إجمالي السجلات', data_sources: 'مصادر البيانات', kpi_count: 'مؤشرات الأداء', avg_quality: 'متوسط جودة البيانات',
  active_alerts: 'التنبيهات النشطة', vs_previous: 'مقارنة بالفترة السابقة', performance_summary: 'ملخص الأداء المؤسسي',
  on_target: 'محقق للمستهدف', below_target: 'دون المستهدف', critical: 'حرج', normal: 'طبيعي', no_data_status: 'لا بيانات',
  trend_chart: 'الاتجاه الزمني', category_chart: 'المقارنة بين الفئات', distribution_chart: 'توزيع البيانات',
  period_comparison: 'مقارنة الفترات', current_period: 'الفترة الحالية', previous_period: 'الفترة السابقة',
  filters: 'الفلاتر', period: 'الفترة الزمنية', p_all: 'كل الفترات', p_year: 'السنة الحالية', p_quarter: 'الربع الحالي',
  p_month: 'الشهر الحالي', p_last_30_days: 'آخر 30 يومًا', p_last_90_days: 'آخر 90 يومًا', p_custom: 'نطاق مخصص',
  data_source: 'مصدر البيانات', category: 'الفئة', kpi_type: 'نوع المؤشر', focus_kpi: 'المؤشر المعروض',
  drilldown: 'تفاصيل البيانات', drilldown_hint: 'انقر على أي عمود أو شريحة لعرض السجلات المرتبطة', target: 'المستهدف',
  threshold: 'العتبة', change: 'التغير', yoy: 'مقارنة سنوية حسب الشهر', granularity: 'الدقة الزمنية',
  g_day: 'يومي', g_week: 'أسبوعي', g_month: 'شهري', g_quarter: 'ربع سنوي', g_year: 'سنوي',
  // sources/import
  file_name: 'اسم الملف', file_size: 'حجم الملف', row_count: 'عدد السجلات', column_count: 'عدد الأعمدة', quality_score: 'درجة الجودة',
  synthetic: 'اصطناعي', view_records: 'عرض السجلات', columns_schema: 'الأعمدة وأنواعها', import_history: 'سجل عمليات الاستيراد',
  upload_title: 'رفع ملف بيانات', drop_hint: 'اسحب الملف هنا أو انقر للاختيار', supported_types: 'الأنواع المدعومة: CSV, XLSX, XLS — الحد الأقصى',
  preview: 'معاينة', preview_data: 'معاينة البيانات قبل الاعتماد', dataset_name: 'اسم مصدر البيانات', confirm_import: 'اعتماد وحفظ',
  import_success: 'تم استيراد البيانات بنجاح', inferred_types: 'الأنواع المستنتجة تلقائيًا', success: 'ناجح', failed: 'فشل',
  duration: 'المدة', message: 'الرسالة', dtype_numeric: 'رقمي', dtype_datetime: 'تاريخ', dtype_category: 'فئوي', dtype_text: 'نصي', dtype_boolean: 'منطقي',
  missing: 'مفقود', unique: 'قيم فريدة',
  // quality
  quality_report: 'تقرير جودة البيانات', missing_values: 'القيم المفقودة', missing_pct: 'نسبة القيم المفقودة', duplicates: 'الصفوف المكررة',
  outliers: 'القيم الشاذة', consistency: 'اتساق البيانات', consistency_checks: 'نتائج فحوص الاتساق', completeness: 'الاكتمال',
  uniqueness: 'التفرد', validity: 'الصلاحية', column_quality: 'جودة كل عمود', passed: 'ناجح', issues: 'ملاحظات',
  chk_type_mismatch: 'قيم لا تطابق نوع العمود', chk_label_variants: 'اختلاف كتابة القيم الفئوية', chk_future_date: 'تواريخ مستقبلية',
  chk_unexpected_negative: 'قيم سالبة غير متوقعة', chk_whitespace: 'مسافات زائدة', score_formula: 'الدرجة = 35% اكتمال + 25% تفرد + 20% صلاحية + 20% اتساق',
  inconsistent: 'غير متسق', stats: 'إحصاءات',
  // kpi
  new_kpi: 'مؤشر جديد', edit_kpi: 'تعديل المؤشر', agg_func: 'دالة التجميع', field: 'العمود', group_field: 'التجميع حسب', time_field: 'الحقل الزمني',
  direction: 'الاتجاه المرغوب', higher_better: 'الأعلى أفضل', lower_better: 'الأدنى أفضل', unit: 'الوحدة', calc_preview: 'معاينة الحساب',
  agg_sum: 'مجموع SUM', agg_avg: 'متوسط AVG', agg_count: 'عدد COUNT', agg_min: 'أدنى MIN', agg_max: 'أعلى MAX',
  kt_operational: 'تشغيلي', kt_service: 'خدمي', kt_quality: 'جودة', kt_financial: 'مالي', kt_volume: 'حجم',
  add_filter: 'إضافة فلتر', op_eq: 'يساوي', op_ne: 'لا يساوي', op_gt: 'أكبر من', op_gte: 'أكبر أو يساوي', op_lt: 'أصغر من', op_lte: 'أصغر أو يساوي',
  op_between: 'بين', op_in: 'ضمن', op_contains: 'يحتوي', op_is_null: 'فارغ', op_not_null: 'غير فارغ',
  // analysis
  analysis_mode: 'نوع التحليل', m_breakdown: 'تحليل الفئات', m_trend: 'الاتجاه الزمني', m_compare: 'مقارنة الفترات', m_records: 'تفاصيل السجلات', m_value: 'قيمة إجمالية',
  chart_type: 'نوع الرسم', c_bar: 'أعمدة', c_line: 'خطي', c_pie: 'دائري', c_table: 'جدول', series_field: 'تقسيم السلاسل حسب',
  run: 'تنفيذ', matched_rows: 'السجلات المطابقة', select_columns: 'الأعمدة المعروضة', save_as_report: 'حفظ كتقرير', limit: 'عدد الفئات',
  // reports
  new_report: 'تقرير جديد', edit_report: 'تعديل التقرير', report_kpis: 'المؤشرات المضمنة', report_charts: 'الرسوم المضمنة',
  add_chart: 'إضافة رسم', include_records: 'تضمين عينة من السجلات', visibility: 'الظهور', vis_org: 'كل المؤسسة', vis_private: 'خاص بي',
  open: 'فتح', chart_title: 'عنوان الرسم', generated_at: 'وقت الإنشاء',
  // alerts
  alert_rules: 'قواعد التنبيه', alert_events: 'سجل التنبيهات', new_rule: 'قاعدة جديدة', comparator: 'شرط المقارنة', severity: 'الأهمية',
  cmp_gt: 'أكبر من', cmp_gte: 'أكبر أو يساوي', cmp_lt: 'أقل من', cmp_lte: 'أقل أو يساوي', sev_info: 'معلومة', sev_warning: 'تحذير', sev_critical: 'حرج',
  st_active: 'نشط', st_acknowledged: 'تمت المراجعة', st_resolved: 'تمت المعالجة', evaluate_now: 'تقييم الآن', last_value: 'آخر قيمة',
  triggered_at: 'وقت الحدوث', value_at_trigger: 'قيمة المؤشر عند الحدوث', acknowledge: 'مراجعة', resolve: 'معالجة', kpi: 'المؤشر', toggle: 'تفعيل/تعطيل',
  // users/orgs/roles/settings/audit
  new_user: 'مستخدم جديد', full_name: 'الاسم الكامل', email: 'البريد الإلكتروني', active: 'نشط', last_login: 'آخر دخول',
  reset_password: 'إعادة تعيين كلمة المرور', new_org: 'مؤسسة جديدة', sector: 'القطاع', users_count: 'المستخدمون', members: 'الأعضاء',
  grant_access: 'منح صلاحية وصول', permission: 'الصلاحية', reset_defaults: 'استعادة الافتراضي', locked_perm: 'صلاحية مقفلة لدور المدير',
  general_settings: 'الإعدادات العامة', default_language: 'اللغة الافتراضية', date_format: 'تنسيق التاريخ', currency: 'العملة', timezone: 'المنطقة الزمنية',
  default_period: 'الفترة الافتراضية', alert_auto_evaluate: 'تقييم التنبيهات تلقائيًا', max_upload_mb: 'الحد الأقصى لحجم الرفع (MB)',
  system_info: 'معلومات النظام', version: 'الإصدار', environment: 'البيئة', database: 'قاعدة البيانات', hashing: 'تجزئة كلمات المرور',
  action: 'العملية', user: 'المستخدم', entity: 'الكيان', ip: 'العنوان', read_only: 'للعرض فقط — لا تملك صلاحية التعديل',
  sec_government: 'حكومي', sec_retail: 'تجزئة', sec_education: 'تعليم', sec_health: 'صحة', sec_finance: 'مالي', sec_general: 'عام',
  notifications: 'الإشعارات', no_notifications: 'لا توجد تنبيهات نشطة', view_all: 'عرض الكل', not_found: 'الصفحة غير موجودة',
  forbidden: 'لا تملك صلاحية الوصول إلى هذه الصفحة',
  // errors
  err_invalid_credentials: 'اسم المستخدم أو كلمة المرور غير صحيحة', err_unsupported_file_type: 'نوع الملف غير مدعوم',
  err_file_too_large: 'حجم الملف يتجاوز الحد المسموح', err_empty_file: 'الملف فارغ', err_no_rows: 'لا يحتوي الملف على صفوف',
  err_unreadable_file: 'تعذرت قراءة الملف', err_dataset_name_exists: 'يوجد مصدر بيانات بالاسم نفسه',
  err_field_not_numeric: 'العمود المختار ليس رقميًا', err_field_required: 'يجب اختيار عمود', err_password_too_short: 'كلمة المرور قصيرة (8 أحرف على الأقل)',
  err_password_needs_letters_and_digits: 'يجب أن تحتوي كلمة المرور على حروف وأرقام', err_username_taken: 'اسم المستخدم مستخدم',
  err_username_exists: 'المستخدم موجود', err_org_access_denied: 'لا تملك صلاحية الوصول لهذه المؤسسة', err_request_failed: 'تعذر تنفيذ الطلب',
  err_validation_error: 'بيانات غير صالحة', err_compare_requires_range: 'المقارنة تتطلب حقلًا زمنيًا ونطاق تاريخ',
  err_time_field_not_datetime: 'الحقل الزمني ليس تاريخًا', err_unknown_field: 'عمود غير معروف', err_network: 'تعذر الاتصال بالخادم',
  err_wrong_current_password: 'كلمة المرور الحالية غير صحيحة', err_cannot_remove_self: 'لا يمكنك حذف حسابك',
  err_cannot_demote_self: 'لا يمكنك تخفيض دورك', err_org_name_exists: 'اسم المؤسسة مستخدم', err_not_report_owner: 'التقرير ليس ملكك',
};

type Dict = typeof ar;
export type TKey = keyof Dict;

const en: Dict = {
  app_name: 'Institutional Dashboard', app_tagline: 'Institutional data analysis & decision support',
  demo_badge: 'Synthetic demo data', demo_notice: 'Displayed data is synthetic (seed=42) for testing and represents no real organization.',
  nav_dashboard: 'Dashboard', nav_sources: 'Data sources', nav_import: 'Import data', nav_quality: 'Data quality', nav_kpis: 'KPIs',
  nav_analysis: 'Interactive analysis', nav_reports: 'Saved reports', nav_alerts: 'Alerts', nav_users: 'Users', nav_orgs: 'Organizations',
  nav_roles: 'Roles & permissions', nav_settings: 'System settings', nav_audit: 'Audit log', nav_group_data: 'Data',
  nav_group_insight: 'Insights', nav_group_admin: 'Administration',
  login_title: 'Sign in', username: 'Username', password: 'Password', login: 'Sign in', logout: 'Sign out', organization: 'Organization',
  switch_org: 'Switch organization', profile: 'My account', change_password: 'Change password', current_password: 'Current password',
  new_password: 'New password', language: 'Language', theme: 'Theme', dark: 'Dark', light: 'Light', role: 'Role',
  role_admin: 'Administrator', role_analyst: 'Analyst', role_viewer: 'Viewer',
  login_hint: 'Demo accounts: admin / analyst / viewer — password is set by the deployer.',
  save: 'Save', cancel: 'Cancel', delete: 'Delete', edit: 'Edit', create: 'Create', add: 'Add', close: 'Close', search: 'Search',
  actions: 'Actions', name: 'Name', description: 'Description', type: 'Type', status: 'Status', date: 'Date', value: 'Value',
  loading: 'Loading…', no_data: 'No data', confirm_delete: 'Are you sure? This cannot be undone.', yes: 'Yes', no: 'No', all: 'All',
  apply: 'Apply', reset: 'Reset', export_csv: 'Export CSV', export_xlsx: 'Export Excel', print: 'Print', refresh: 'Refresh',
  rows: 'rows', columns: 'columns', from: 'From', to: 'To', page: 'Page', of: 'of', previous: 'Previous', next: 'Next',
  saved: 'Saved', deleted: 'Deleted', back: 'Back', details: 'Details', optional: 'optional', required: 'required',
  enabled: 'Enabled', disabled: 'Disabled', created_at: 'Created', none: '—',
  total_records: 'Total records', data_sources: 'Data sources', kpi_count: 'KPIs', avg_quality: 'Avg. data quality',
  active_alerts: 'Active alerts', vs_previous: 'vs previous period', performance_summary: 'Institutional performance summary',
  on_target: 'On target', below_target: 'Below target', critical: 'Critical', normal: 'Normal', no_data_status: 'No data',
  trend_chart: 'Time trend', category_chart: 'Category comparison', distribution_chart: 'Distribution', period_comparison: 'Period comparison',
  current_period: 'Current period', previous_period: 'Previous period', filters: 'Filters', period: 'Period', p_all: 'All time',
  p_year: 'Current year', p_quarter: 'Current quarter', p_month: 'Current month', p_last_30_days: 'Last 30 days',
  p_last_90_days: 'Last 90 days', p_custom: 'Custom range', data_source: 'Data source', category: 'Category', kpi_type: 'KPI type',
  focus_kpi: 'Featured KPI', drilldown: 'Drill-down', drilldown_hint: 'Click any bar or slice to see the underlying records',
  target: 'Target', threshold: 'Threshold', change: 'Change', yoy: 'Year-over-year by month', granularity: 'Granularity',
  g_day: 'Daily', g_week: 'Weekly', g_month: 'Monthly', g_quarter: 'Quarterly', g_year: 'Yearly',
  file_name: 'File name', file_size: 'File size', row_count: 'Records', column_count: 'Columns', quality_score: 'Quality score',
  synthetic: 'Synthetic', view_records: 'View records', columns_schema: 'Columns & types', import_history: 'Import history',
  upload_title: 'Upload a data file', drop_hint: 'Drop a file here or click to choose', supported_types: 'Supported: CSV, XLSX, XLS — max',
  preview: 'Preview', preview_data: 'Preview before importing', dataset_name: 'Data source name', confirm_import: 'Confirm & save',
  import_success: 'Data imported successfully', inferred_types: 'Automatically inferred types', success: 'Success', failed: 'Failed',
  duration: 'Duration', message: 'Message', dtype_numeric: 'Numeric', dtype_datetime: 'Date', dtype_category: 'Category',
  dtype_text: 'Text', dtype_boolean: 'Boolean', missing: 'Missing', unique: 'Unique',
  quality_report: 'Data quality report', missing_values: 'Missing values', missing_pct: 'Missing %', duplicates: 'Duplicate rows',
  outliers: 'Outliers', consistency: 'Consistency', consistency_checks: 'Consistency checks', completeness: 'Completeness',
  uniqueness: 'Uniqueness', validity: 'Validity', column_quality: 'Per-column quality', passed: 'Passed', issues: 'Issues',
  chk_type_mismatch: 'Values not matching column type', chk_label_variants: 'Inconsistent category spellings',
  chk_future_date: 'Future dates', chk_unexpected_negative: 'Unexpected negative values', chk_whitespace: 'Extra whitespace',
  score_formula: 'Score = 35% completeness + 25% uniqueness + 20% validity + 20% consistency', inconsistent: 'Inconsistent', stats: 'Statistics',
  new_kpi: 'New KPI', edit_kpi: 'Edit KPI', agg_func: 'Aggregation', field: 'Column', group_field: 'Group by', time_field: 'Time field',
  direction: 'Desired direction', higher_better: 'Higher is better', lower_better: 'Lower is better', unit: 'Unit', calc_preview: 'Calculation preview',
  agg_sum: 'SUM', agg_avg: 'AVG', agg_count: 'COUNT', agg_min: 'MIN', agg_max: 'MAX',
  kt_operational: 'Operational', kt_service: 'Service', kt_quality: 'Quality', kt_financial: 'Financial', kt_volume: 'Volume',
  add_filter: 'Add filter', op_eq: 'equals', op_ne: 'not equal', op_gt: 'greater than', op_gte: '≥', op_lt: 'less than', op_lte: '≤',
  op_between: 'between', op_in: 'in', op_contains: 'contains', op_is_null: 'is empty', op_not_null: 'is not empty',
  analysis_mode: 'Analysis type', m_breakdown: 'Category analysis', m_trend: 'Time trend', m_compare: 'Period comparison',
  m_records: 'Record details', m_value: 'Total value', chart_type: 'Chart type', c_bar: 'Bar', c_line: 'Line', c_pie: 'Pie', c_table: 'Table',
  series_field: 'Split series by', run: 'Run', matched_rows: 'Matched rows', select_columns: 'Visible columns', save_as_report: 'Save as report', limit: 'Categories',
  new_report: 'New report', edit_report: 'Edit report', report_kpis: 'Included KPIs', report_charts: 'Included charts', add_chart: 'Add chart',
  include_records: 'Include record sample', visibility: 'Visibility', vis_org: 'Whole organization', vis_private: 'Only me',
  open: 'Open', chart_title: 'Chart title', generated_at: 'Generated at',
  alert_rules: 'Alert rules', alert_events: 'Alert history', new_rule: 'New rule', comparator: 'Condition', severity: 'Severity',
  cmp_gt: 'greater than', cmp_gte: '≥', cmp_lt: 'less than', cmp_lte: '≤', sev_info: 'Info', sev_warning: 'Warning', sev_critical: 'Critical',
  st_active: 'Active', st_acknowledged: 'Acknowledged', st_resolved: 'Resolved', evaluate_now: 'Evaluate now', last_value: 'Last value',
  triggered_at: 'Triggered at', value_at_trigger: 'KPI value at trigger', acknowledge: 'Acknowledge', resolve: 'Resolve', kpi: 'KPI', toggle: 'Enable/disable',
  new_user: 'New user', full_name: 'Full name', email: 'Email', active: 'Active', last_login: 'Last login', reset_password: 'Reset password',
  new_org: 'New organization', sector: 'Sector', users_count: 'Users', members: 'Members', grant_access: 'Grant access',
  permission: 'Permission', reset_defaults: 'Restore defaults', locked_perm: 'Locked for the admin role',
  general_settings: 'General settings', default_language: 'Default language', date_format: 'Date format', currency: 'Currency',
  timezone: 'Time zone', default_period: 'Default period', alert_auto_evaluate: 'Evaluate alerts automatically',
  max_upload_mb: 'Max upload size (MB)', system_info: 'System information', version: 'Version', environment: 'Environment',
  database: 'Database', hashing: 'Password hashing', action: 'Action', user: 'User', entity: 'Entity', ip: 'IP',
  read_only: 'Read-only — you do not have permission to edit',
  sec_government: 'Government', sec_retail: 'Retail', sec_education: 'Education', sec_health: 'Health', sec_finance: 'Finance', sec_general: 'General',
  notifications: 'Notifications', no_notifications: 'No active alerts', view_all: 'View all', not_found: 'Page not found',
  forbidden: 'You do not have access to this page',
  err_invalid_credentials: 'Invalid username or password', err_unsupported_file_type: 'Unsupported file type',
  err_file_too_large: 'File exceeds the size limit', err_empty_file: 'The file is empty', err_no_rows: 'The file has no rows',
  err_unreadable_file: 'The file could not be read', err_dataset_name_exists: 'A data source with this name already exists',
  err_field_not_numeric: 'Selected column is not numeric', err_field_required: 'Please choose a column',
  err_password_too_short: 'Password too short (min 8)', err_password_needs_letters_and_digits: 'Password needs letters and digits',
  err_username_taken: 'Username is taken', err_username_exists: 'User already exists', err_org_access_denied: 'No access to this organization',
  err_request_failed: 'Request failed', err_validation_error: 'Invalid input', err_compare_requires_range: 'Comparison needs a time field and a date range',
  err_time_field_not_datetime: 'Time field is not a date', err_unknown_field: 'Unknown column', err_network: 'Cannot reach the server',
  err_wrong_current_password: 'Current password is incorrect', err_cannot_remove_self: 'You cannot remove yourself',
  err_cannot_demote_self: 'You cannot demote yourself', err_org_name_exists: 'Organization name already used', err_not_report_owner: 'You do not own this report',
};

export const dictionaries: Record<Lang, Dict> = { ar, en };

interface I18nCtx {
  lang: Lang;
  dir: 'rtl' | 'ltr';
  setLang: (l: Lang) => void;
  t: (k: TKey | string) => string;
  errMsg: (e: unknown) => string;
}

const Ctx = createContext<I18nCtx | null>(null);

export function translate(lang: Lang, key: string): string {
  const d = dictionaries[lang] as Record<string, string>;
  return d[key] ?? key;
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (localStorage.getItem('idash.lang') as Lang) || 'ar');
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
    document.title = translate(lang, 'app_name');
  }, [lang, dir]);
  const setLang = useCallback((l: Lang) => {
    localStorage.setItem('idash.lang', l);
    setLangState(l);
  }, []);
  const t = useCallback((k: string) => translate(lang, k), [lang]);
  const errMsg = useCallback(
    (e: unknown) => {
      const code = (e as { code?: string })?.code;
      if (!code) return translate(lang, 'err_network');
      const base = code.split(':')[0];
      const key = `err_${base}`;
      const msg = translate(lang, key);
      return msg === key ? `${translate(lang, 'err_request_failed')} (${code})` : msg;
    },
    [lang],
  );
  const value = useMemo(() => ({ lang, dir, setLang, t, errMsg }), [lang, dir, setLang, t, errMsg]) as I18nCtx;
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n() {
  const c = useContext(Ctx);
  if (!c) throw new Error('I18nProvider missing');
  return c;
}
