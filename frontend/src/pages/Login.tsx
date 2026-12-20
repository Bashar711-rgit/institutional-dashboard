import { Languages, LogIn, Moon, Sun } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Button, Field, Input } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';

export default function Login() {
  const { session, login } = useAuth();
  const { t, lang, setLang, errMsg } = useI18n();
  const { theme, toggle } = useTheme();
  const nav = useNavigate();
  const loc = useLocation() as { state?: { from?: string } };
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (session) return <Navigate to={loc.state?.from || '/'} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(username.trim(), password);
      nav(loc.state?.from || '/', { replace: true });
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-brand-800 via-brand-900 to-brand-950 p-12 text-white lg:flex">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10">
            <svg viewBox="0 0 32 32" className="h-7 w-7"><rect x="7" y="17" width="4" height="8" rx="1" fill="#fff" /><rect x="14" y="11" width="4" height="14" rx="1" fill="#86acda" /><rect x="21" y="7" width="4" height="18" rx="1" fill="#fff" /></svg>
          </span>
          <span className="text-lg font-bold">{t('app_name')}</span>
        </div>
        <div className="max-w-md">
          <h1 className="text-3xl font-bold leading-snug">{t('app_tagline')}</h1>
          <p className="mt-4 text-brand-100/90">
            {lang === 'ar'
              ? 'منصة عامة متعددة المؤسسات لاستيراد البيانات وفحص جودتها وتعريف مؤشرات الأداء وتحليلها تفاعليًا وإصدار التقارير والتنبيهات.'
              : 'A general-purpose multi-tenant platform to import data, check its quality, define KPIs, analyse interactively and issue reports and alerts.'}
          </p>
          <div className="mt-8 grid grid-cols-3 gap-3 text-center text-sm">
            {[['CSV · Excel', lang === 'ar' ? 'استيراد مرن' : 'Flexible import'], ['4D', lang === 'ar' ? 'فحص الجودة' : 'Quality checks'], ['RBAC', lang === 'ar' ? 'عزل المؤسسات' : 'Tenant isolation']].map(([a, b]) => (
              <div key={a} className="rounded-2xl bg-white/5 p-3 ring-1 ring-white/10"><div className="font-bold">{a}</div><div className="text-xs text-brand-200">{b}</div></div>
            ))}
          </div>
        </div>
        <p className="text-xs text-brand-300">© {new Date().getFullYear()} — Graduation project</p>
        <div className="pointer-events-none absolute -bottom-24 -end-24 h-80 w-80 rounded-full bg-brand-500/20 blur-3xl" />
      </div>

      <div className="flex flex-col">
        <div className="flex justify-end gap-1 p-4">
          <button type="button" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} className="flex items-center gap-1 rounded-lg px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
            <Languages className="h-4 w-4" />{lang === 'ar' ? 'English' : 'العربية'}
          </button>
          <button type="button" onClick={toggle} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800" aria-label={t('theme')}>
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
        <div className="flex flex-1 items-center justify-center p-6">
          <form onSubmit={submit} className="w-full max-w-sm space-y-5" aria-label={t('login_title')}>
            <div>
              <h2 className="text-2xl font-bold">{t('login_title')}</h2>
              <p className="mt-1 text-sm text-slate-500">{t('app_name')}</p>
            </div>
            <Field label={t('username')}>
              <Input name="username" autoComplete="username" required value={username} onChange={(e) => setUsername(e.target.value)} />
            </Field>
            <Field label={t('password')}>
              <Input name="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            {error && <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:bg-rose-950 dark:text-rose-300">{error}</p>}
            <Button type="submit" loading={busy} className="w-full py-2.5"><LogIn className="h-4 w-4" />{t('login')}</Button>
            <p className="text-center text-xs text-slate-400">{t('login_hint')}</p>
          </form>
        </div>
      </div>
    </div>
  );
}
