import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Layout from './components/Layout';
import { useAuth } from './lib/auth';
import { useI18n } from './lib/i18n';
import Alerts from './pages/Alerts';
import Analysis from './pages/Analysis';
import AuditLog from './pages/AuditLog';
import Dashboard from './pages/Dashboard';
import DataSources from './pages/DataSources';
import ImportData from './pages/ImportData';
import Kpis from './pages/Kpis';
import Login from './pages/Login';
import Organizations from './pages/Organizations';
import Quality from './pages/Quality';
import Reports from './pages/Reports';
import Roles from './pages/Roles';
import SettingsPage from './pages/Settings';
import UsersPage from './pages/Users';

function Protected({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const loc = useLocation();
  if (!session) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return <>{children}</>;
}

function Guard({ perm, children }: { perm: string; children: ReactNode }) {
  const { can } = useAuth();
  const { t } = useI18n();
  if (!can(perm)) {
    return <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">{t('forbidden')}</div>;
  }
  return <>{children}</>;
}

function NotFound() {
  const { t } = useI18n();
  return <div className="py-20 text-center text-slate-500">{t('not_found')}</div>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<Protected><Layout /></Protected>}>
        <Route index element={<Guard perm="dashboard.view"><Dashboard /></Guard>} />
        <Route path="sources" element={<Guard perm="datasets.view"><DataSources /></Guard>} />
        <Route path="sources/:id" element={<Guard perm="datasets.view"><DataSources /></Guard>} />
        <Route path="import" element={<Guard perm="datasets.upload"><ImportData /></Guard>} />
        <Route path="quality" element={<Guard perm="quality.view"><Quality /></Guard>} />
        <Route path="kpis" element={<Guard perm="kpis.view"><Kpis /></Guard>} />
        <Route path="analysis" element={<Guard perm="analysis.use"><Analysis /></Guard>} />
        <Route path="reports" element={<Guard perm="reports.view"><Reports /></Guard>} />
        <Route path="alerts" element={<Guard perm="alerts.view"><Alerts /></Guard>} />
        <Route path="users" element={<Guard perm="users.manage"><UsersPage /></Guard>} />
        <Route path="organizations" element={<Guard perm="orgs.manage"><Organizations /></Guard>} />
        <Route path="roles" element={<Guard perm="roles.manage"><Roles /></Guard>} />
        <Route path="settings" element={<Guard perm="dashboard.view"><SettingsPage /></Guard>} />
        <Route path="audit" element={<Guard perm="audit.view"><AuditLog /></Guard>} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
