import { Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, ErrorBox, Field, Input, PageHeader, Select, Spinner, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n, type Lang } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';

interface S { default_language: string; theme: string; date_format: string; currency: string; timezone: string; default_period: string; alert_auto_evaluate: boolean; max_upload_mb: number }
interface Info { version: string; environment: string; database: string; max_upload_mb_server: number; jwt_ttl_minutes: number; password_hashing: string }

export default function SettingsPage() {
  const { t, lang, setLang } = useI18n();
  const { theme, setTheme } = useTheme();
  const { session } = useAuth();
  const toast = useToast();
  const [s, setS] = useState<S | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [info, setInfo] = useState<Info | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ settings: S; can_edit: boolean }>('/api/settings').then((r) => { setS(r.settings); setCanEdit(r.can_edit); }).catch(setErr);
    api<Info>('/api/system/info').then(setInfo).catch(() => {});
  }, [session?.current_org.id]);
  if (err) return <ErrorBox error={err} />;
  if (!s) return <Spinner />;
  const set = (patch: Partial<S>) => setS({ ...s, ...patch });
  return (
    <div className="space-y-5">
      <PageHeader title={t('nav_settings')} subtitle={session?.current_org.name} />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Card title={t('general_settings')} className="xl:col-span-2" actions={!canEdit && <Badge tone="amber">{t('read_only')}</Badge>}>
          <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2">
            <Field label={t('default_language')}><Select value={s.default_language} onChange={(e) => set({ default_language: e.target.value })}><option value="ar">العربية</option><option value="en">English</option></Select></Field>
            <Field label={t('theme')}><Select value={s.theme} onChange={(e) => set({ theme: e.target.value })}><option value="light">{t('light')}</option><option value="dark">{t('dark')}</option></Select></Field>
            <Field label={t('date_format')}><Select value={s.date_format} onChange={(e) => set({ date_format: e.target.value })}>{['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY'].map((f) => <option key={f}>{f}</option>)}</Select></Field>
            <Field label={t('default_period')}><Select value={s.default_period} onChange={(e) => set({ default_period: e.target.value })}>{['all', 'year', 'quarter', 'month', 'last_90_days', 'last_30_days'].map((p) => <option key={p} value={p}>{t(`p_${p}`)}</option>)}</Select></Field>
            <Field label={t('currency')}><Input value={s.currency} onChange={(e) => set({ currency: e.target.value })} /></Field>
            <Field label={t('timezone')}><Input value={s.timezone} onChange={(e) => set({ timezone: e.target.value })} /></Field>
            <Field label={t('max_upload_mb')} hint={info ? `≤ ${info.max_upload_mb_server}` : undefined}><Input type="number" min={1} max={info?.max_upload_mb_server} value={s.max_upload_mb} onChange={(e) => set({ max_upload_mb: Number(e.target.value) })} /></Field>
            <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" checked={s.alert_auto_evaluate} onChange={(e) => set({ alert_auto_evaluate: e.target.checked })} />{t('alert_auto_evaluate')}</label>
          </fieldset>
          {canEdit && (
            <div className="mt-5 flex justify-end">
              <Button loading={busy} onClick={async () => {
                setBusy(true);
                try {
                  const r = await api<{ settings: S }>('/api/settings', { method: 'PUT', body: { settings: s } });
                  setS(r.settings);
                  setLang(r.settings.default_language as Lang);
                  setTheme(r.settings.theme as 'light' | 'dark');
                  toast(t('saved'));
                } catch (e) { setErr(e); } finally { setBusy(false); }
              }}><Save className="h-4 w-4" />{t('save')}</Button>
            </div>
          )}
        </Card>
        <div className="space-y-5">
          <Card title={t('profile')}>
            <div className="grid gap-3">
              <Field label={t('language')}><Select value={lang} onChange={(e) => setLang(e.target.value as Lang)}><option value="ar">العربية</option><option value="en">English</option></Select></Field>
              <Field label={t('theme')}><Select value={theme} onChange={(e) => setTheme(e.target.value as 'light' | 'dark')}><option value="light">{t('light')}</option><option value="dark">{t('dark')}</option></Select></Field>
            </div>
          </Card>
          {info && (
            <Card title={t('system_info')}>
              <dl className="grid grid-cols-2 gap-y-2 text-sm">
                <dt className="text-slate-500">{t('version')}</dt><dd>{info.version}</dd>
                <dt className="text-slate-500">{t('environment')}</dt><dd>{info.environment}</dd>
                <dt className="text-slate-500">{t('database')}</dt><dd>{info.database}</dd>
                <dt className="text-slate-500">JWT TTL</dt><dd>{info.jwt_ttl_minutes} min</dd>
                <dt className="text-slate-500">{t('hashing')}</dt><dd className="text-xs">{info.password_hashing}</dd>
              </dl>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
