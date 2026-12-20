import clsx from 'clsx';
import {
  Bell, Building2, ChevronDown, ChevronsLeft, ChevronsRight, Database, FileBarChart, Gauge, KeyRound, LayoutDashboard,
  LineChart, LogOut, Menu, Moon, ScrollText, Settings, ShieldCheck, Sun, Upload, UserCircle, Users, X, BellRing, Languages,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { api, type Session } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n, type TKey } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';
import { fmtDate, fmtNumber } from '@/lib/format';
import { Button, Field, Input, Modal, useToast } from './ui';

interface NavItem { to: string; label: TKey; icon: ReactNode; perm: string }
interface NavGroup { label?: TKey; items: NavItem[] }

const ic = 'h-[18px] w-[18px] shrink-0';
export const NAV: NavGroup[] = [
  { items: [{ to: '/', label: 'nav_dashboard', icon: <LayoutDashboard className={ic} />, perm: 'dashboard.view' }] },
  {
    label: 'nav_group_data', items: [
      { to: '/sources', label: 'nav_sources', icon: <Database className={ic} />, perm: 'datasets.view' },
      { to: '/import', label: 'nav_import', icon: <Upload className={ic} />, perm: 'datasets.upload' },
      { to: '/quality', label: 'nav_quality', icon: <ShieldCheck className={ic} />, perm: 'quality.view' },
    ],
  },
  {
    label: 'nav_group_insight', items: [
      { to: '/kpis', label: 'nav_kpis', icon: <Gauge className={ic} />, perm: 'kpis.view' },
      { to: '/analysis', label: 'nav_analysis', icon: <LineChart className={ic} />, perm: 'analysis.use' },
      { to: '/reports', label: 'nav_reports', icon: <FileBarChart className={ic} />, perm: 'reports.view' },
      { to: '/alerts', label: 'nav_alerts', icon: <BellRing className={ic} />, perm: 'alerts.view' },
    ],
  },
  {
    label: 'nav_group_admin', items: [
      { to: '/users', label: 'nav_users', icon: <Users className={ic} />, perm: 'users.manage' },
      { to: '/organizations', label: 'nav_orgs', icon: <Building2 className={ic} />, perm: 'orgs.manage' },
      { to: '/roles', label: 'nav_roles', icon: <KeyRound className={ic} />, perm: 'roles.manage' },
      { to: '/settings', label: 'nav_settings', icon: <Settings className={ic} />, perm: 'dashboard.view' },
      { to: '/audit', label: 'nav_audit', icon: <ScrollText className={ic} />, perm: 'audit.view' },
    ],
  },
];

interface AlertEvent { id: number; kpi_name: string; message: string; severity: string; triggered_at: string; value: number }

function useOutside(ref: RefObject<HTMLElement>, onOut: () => void) {
  useEffect(() => {
    const fn = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onOut(); };
    document.addEventListener('mousedown', fn);
    return () => document.removeEventListener('mousedown', fn);
  }, [ref, onOut]);
}

export default function Layout() {
  const { session, can, logout, switchOrg, setSession } = useAuth();
  const { t, lang, setLang, errMsg } = useI18n();
  const { theme, toggle } = useTheme();
  const toast = useToast();
  const nav = useNavigate();
  const loc = useLocation();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('idash.sidebar') === '1');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menu, setMenu] = useState<'none' | 'org' | 'bell' | 'account'>('none');
  const [events, setEvents] = useState<AlertEvent[]>([]);
  const [pwOpen, setPwOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useOutside(menuRef, () => setMenu('none'));

  useEffect(() => { localStorage.setItem('idash.sidebar', collapsed ? '1' : '0'); }, [collapsed]);
  useEffect(() => { setMobileOpen(false); setMenu('none'); }, [loc.pathname]);

  const orgId = session?.current_org.id;
  useEffect(() => {
    if (!can('alerts.view')) { setEvents([]); return; }
    let alive = true;
    const load = () => api<{ events: AlertEvent[] }>('/api/alerts/events?status=active&limit=20')
      .then((r) => alive && setEvents(r.events)).catch(() => {});
    load();
    const id = setInterval(load, 60000);
    return () => { alive = false; clearInterval(id); };
  }, [orgId, can, loc.pathname]);

  if (!session) return null;
  const roleLabel = t(`role_${session.role}`);

  const sidebar = (
    <nav className="flex h-full flex-col">
      <div className={clsx('flex h-16 items-center gap-2.5 border-b border-white/10 px-4', collapsed && 'lg:justify-center lg:px-2')}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10">
          <svg viewBox="0 0 32 32" className="h-6 w-6"><rect x="7" y="17" width="4" height="8" rx="1" fill="#fff" /><rect x="14" y="11" width="4" height="14" rx="1" fill="#86acda" /><rect x="21" y="7" width="4" height="18" rx="1" fill="#fff" /></svg>
        </span>
        <div className={clsx('min-w-0', collapsed && 'lg:hidden')}>
          <div className="truncate text-sm font-bold text-white">{t('app_name')}</div>
          <div className="truncate text-[11px] text-brand-200">{t('app_tagline')}</div>
        </div>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto px-3 py-4">
        {NAV.map((g, gi) => {
          const items = g.items.filter((i) => can(i.perm));
          if (!items.length) return null;
          return (
            <div key={gi}>
              {g.label && <div className={clsx('mb-1 px-3 text-[11px] font-semibold uppercase tracking-wide text-brand-300/80', collapsed && 'lg:hidden')}>{t(g.label)}</div>}
              <ul className="space-y-0.5">
                {items.map((i) => (
                  <li key={i.to}>
                    <NavLink to={i.to} end={i.to === '/'} title={t(i.label)}
                      className={({ isActive }) => clsx('flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition',
                        collapsed && 'lg:justify-center lg:px-2',
                        isActive ? 'bg-white text-brand-800 shadow-sm' : 'text-brand-100 hover:bg-white/10 hover:text-white')}>
                      {i.icon}<span className={clsx('truncate', collapsed && 'lg:hidden')}>{t(i.label)}</span>
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      <button type="button" onClick={() => setCollapsed(!collapsed)}
        className="hidden items-center justify-center gap-2 border-t border-white/10 py-3 text-xs text-brand-200 hover:text-white lg:flex">
        {(collapsed ? lang === 'ar' : lang !== 'ar') ? <ChevronsLeft className="h-4 w-4" /> : <ChevronsRight className="h-4 w-4" />}
      </button>
    </nav>
  );

  return (
    <div className="min-h-screen">
      {/* desktop sidebar */}
      <aside className={clsx('fixed inset-y-0 start-0 z-30 hidden bg-gradient-to-b from-brand-900 to-brand-950 transition-all lg:block print:hidden', collapsed ? 'w-[76px]' : 'w-64')}>
        {sidebar}
      </aside>
      {/* mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 start-0 w-72 bg-gradient-to-b from-brand-900 to-brand-950">
            <button className="absolute end-2 top-4 text-white" onClick={() => setMobileOpen(false)} aria-label={t('close')}><X className="h-5 w-5" /></button>
            {sidebar}
          </aside>
        </div>
      )}

      <div className={clsx('transition-all', collapsed ? 'lg:ps-[76px]' : 'lg:ps-64')}>
        <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-slate-200/80 bg-white/85 px-3 backdrop-blur sm:px-5 dark:border-slate-800 dark:bg-slate-900/85 print:hidden">
          <button className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden dark:hover:bg-slate-800" onClick={() => setMobileOpen(true)} aria-label="menu"><Menu className="h-5 w-5" /></button>
          <div ref={menuRef} className="flex flex-1 items-center justify-between gap-2">
            {/* organization */}
            <div className="relative min-w-0">
              <button type="button" onClick={() => setMenu(menu === 'org' ? 'none' : 'org')}
                className="flex min-w-0 items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800">
                <Building2 className="h-5 w-5 shrink-0 text-brand-600" />
                <span className="min-w-0 text-start">
                  <span className="block text-[11px] text-slate-400">{t('organization')}</span>
                  <span className="block max-w-[46vw] truncate text-sm font-semibold sm:max-w-xs">{session.current_org.name}</span>
                </span>
                {session.organizations.length > 1 && <ChevronDown className="h-4 w-4 text-slate-400" />}
              </button>
              {menu === 'org' && session.organizations.length > 1 && (
                <div className="absolute start-0 mt-2 w-72 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                  <div className="px-2 py-1 text-xs text-slate-400">{t('switch_org')}</div>
                  {session.organizations.map((o) => (
                    <button key={o.id} type="button"
                      onClick={async () => { try { await switchOrg(o.id); setMenu('none'); nav('/'); } catch (e) { toast(errMsg(e), 'err'); } }}
                      className={clsx('flex w-full items-center justify-between rounded-xl px-3 py-2 text-start text-sm hover:bg-slate-50 dark:hover:bg-slate-800', o.id === session.current_org.id && 'bg-brand-50 font-semibold text-brand-800 dark:bg-brand-950 dark:text-brand-100')}>
                      <span className="truncate">{o.name}</span><span className="text-xs text-slate-400">{t(`role_${o.role}`)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1">
              <button type="button" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} title={t('language')}
                className="flex items-center gap-1 rounded-lg px-2 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
                <Languages className="h-4 w-4" /><span className="hidden sm:inline">{lang === 'ar' ? 'EN' : 'ع'}</span>
              </button>
              <button type="button" onClick={toggle} title={t('theme')} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
              {/* notifications */}
              <div className="relative">
                <button type="button" onClick={() => setMenu(menu === 'bell' ? 'none' : 'bell')} aria-label={t('notifications')}
                  className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
                  <Bell className="h-4 w-4" />
                  {events.length > 0 && <span className="absolute -top-0.5 end-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">{events.length}</span>}
                </button>
                {menu === 'bell' && (
                  <div className="absolute end-0 mt-2 w-80 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                    <div className="px-2 py-1 text-xs font-semibold text-slate-500">{t('notifications')}</div>
                    {events.length === 0 && <div className="px-2 py-4 text-center text-sm text-slate-400">{t('no_notifications')}</div>}
                    {events.slice(0, 6).map((e) => (
                      <div key={e.id} className="rounded-xl px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                        <div className="flex items-center gap-2">
                          <span className={clsx('h-2 w-2 rounded-full', e.severity === 'critical' ? 'bg-rose-500' : e.severity === 'warning' ? 'bg-amber-500' : 'bg-sky-500')} />
                          <span className="font-medium">{e.kpi_name}</span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">{t('value')}: {fmtNumber(e.value, lang)} · {fmtDate(e.triggered_at, lang, true)}</div>
                      </div>
                    ))}
                    <button type="button" className="mt-1 w-full rounded-xl py-2 text-center text-sm text-brand-700 hover:bg-brand-50 dark:text-brand-200 dark:hover:bg-slate-800" onClick={() => nav('/alerts')}>{t('view_all')}</button>
                  </div>
                )}
              </div>
              {/* account */}
              <div className="relative">
                <button type="button" onClick={() => setMenu(menu === 'account' ? 'none' : 'account')}
                  className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-800">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-sm font-bold text-brand-800 dark:bg-brand-900 dark:text-brand-100">
                    {(session.user.full_name || session.user.username).slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hidden text-start md:block">
                    <span className="block max-w-[10rem] truncate text-sm font-medium">{session.user.full_name || session.user.username}</span>
                    <span className="block text-[11px] text-slate-400">{roleLabel}</span>
                  </span>
                  <ChevronDown className="hidden h-4 w-4 text-slate-400 md:block" />
                </button>
                {menu === 'account' && (
                  <div className="absolute end-0 mt-2 w-64 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                    <div className="border-b border-slate-100 px-3 pb-2 pt-1 dark:border-slate-800">
                      <div className="flex items-center gap-2 text-sm font-semibold"><UserCircle className="h-4 w-4" />{session.user.username}</div>
                      <div className="text-xs text-slate-400">{roleLabel} · {session.current_org.name}</div>
                    </div>
                    <button type="button" onClick={() => { setPwOpen(true); setMenu('none'); }} className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800"><KeyRound className="h-4 w-4" />{t('change_password')}</button>
                    <button type="button" onClick={async () => { await logout(); nav('/login'); }} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-rose-600 hover:bg-rose-50 dark:hover:bg-slate-800"><LogOut className="h-4 w-4" />{t('logout')}</button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-[1600px] p-3 sm:p-5 lg:p-6">
          <Outlet />
        </main>
      </div>
      <ChangePassword open={pwOpen} onClose={() => setPwOpen(false)} onDone={(s) => { setSession(s); toast(t('saved')); }} />
    </div>
  );
}

function ChangePassword({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (s: Session) => void }) {
  const { t, errMsg } = useI18n();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title={t('change_password')}
      footer={<><Button variant="secondary" onClick={onClose}>{t('cancel')}</Button>
        <Button loading={busy} onClick={async () => {
          setBusy(true); setErr('');
          try { const s = await api<Session>('/api/auth/change-password', { body: { current_password: cur, new_password: next } }); onDone(s); onClose(); setCur(''); setNext(''); }
          catch (e) { setErr(errMsg(e)); } finally { setBusy(false); }
        }}>{t('save')}</Button></>}>
      <div className="space-y-3">
        <Field label={t('current_password')}><Input type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
        <Field label={t('new_password')} hint="≥ 8, letters + digits"><Input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
        {err && <p className="text-sm text-rose-600">{err}</p>}
      </div>
    </Modal>
  );
}
