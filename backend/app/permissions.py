"""RBAC permission catalogue and default role matrix."""
from __future__ import annotations

ROLES = ("admin", "analyst", "viewer")

PERMISSIONS: dict[str, str] = {
    "dashboard.view": "عرض لوحة التحكم",
    "datasets.view": "عرض مصادر البيانات",
    "datasets.upload": "رفع البيانات",
    "datasets.delete": "حذف مصادر البيانات",
    "quality.view": "عرض تقارير الجودة",
    "kpis.view": "عرض المؤشرات",
    "kpis.manage": "إدارة المؤشرات",
    "analysis.use": "التحليل التفاعلي",
    "export.data": "تصدير البيانات",
    "reports.view": "عرض التقارير",
    "reports.manage": "إدارة التقارير",
    "alerts.view": "عرض التنبيهات",
    "alerts.manage": "إدارة قواعد التنبيه",
    "users.manage": "إدارة المستخدمين",
    "orgs.manage": "إدارة المؤسسات",
    "roles.manage": "إدارة الصلاحيات والأدوار",
    "settings.manage": "إعدادات النظام",
    "audit.view": "سجل العمليات",
}

DEFAULT_MATRIX: dict[str, set[str]] = {
    "admin": set(PERMISSIONS),
    "analyst": {
        "dashboard.view", "datasets.view", "datasets.upload", "quality.view", "kpis.view", "kpis.manage",
        "analysis.use", "export.data", "reports.view", "reports.manage", "alerts.view", "alerts.manage",
    },
    "viewer": {"dashboard.view", "datasets.view", "quality.view", "kpis.view", "reports.view", "alerts.view"},
}

# Permissions the admin role can never lose (prevents an org from locking itself out).
LOCKED_ADMIN = {"roles.manage", "users.manage"}
