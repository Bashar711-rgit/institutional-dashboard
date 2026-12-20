import { Lock, RotateCcw, Save } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button, Card, ErrorBox, PageHeader, Spinner, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';

interface RolesResp { roles: string[]; permissions: { key: string; label: string }[]; matrix: Record<string, string[]>; locked: Record<string, string[]> }

export default function Roles() {
  const { t, lang } = useI18n();
  const { session, refresh } = useAuth();
  const toast = useToast();
  const [data, setData] = useState<RolesResp | null>(null);
  const [matrix, setMatrix] = useState<Record<string, Set<string>>>({});
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState('');
  const load = useCallback(() => {
    api<RolesResp>('/api/roles').then((d) => {
      setData(d);
      setMatrix(Object.fromEntries(Object.entries(d.matrix).map(([r, p]) => [r, new Set(p)])));
    }).catch(setErr);
  }, []);
  useEffect(load, [load, session?.current_org.id]);
  if (err) return <ErrorBox error={err} />;
  if (!data) return <Spinner />;
  const toggle = (role: string, perm: string) => {
    if (data.locked[role]?.includes(perm)) return;
    const next = new Set(matrix[role]);
    if (next.has(perm)) next.delete(perm); else next.add(perm);
    setMatrix({ ...matrix, [role]: next });
  };
  const save = async (role: string, reset = false) => {
    setBusy(role);
    try {
      if (reset) await api(`/api/roles/${role}/reset`, { body: {} });
      else await api(`/api/roles/${role}`, { method: 'PUT', body: { permissions: Array.from(matrix[role]) } });
      toast(t('saved'));
      load();
      await refresh();
    } catch (e) { setErr(e); } finally { setBusy(''); }
  };
  return (
    <div className="space-y-5">
      <PageHeader title={t('nav_roles')} subtitle={session?.current_org.name} />
      <Card bodyClass="p-0 sm:p-5">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800">
                <th className="px-3 py-3 text-start font-semibold text-slate-600 dark:text-slate-300">{t('permission')}</th>
                {data.roles.map((r) => <th key={r} className="px-3 py-3 text-center font-semibold">{t(`role_${r}`)}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.permissions.map((p) => (
                <tr key={p.key} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                  <td className="px-3 py-2"><div className="font-medium">{lang === 'ar' ? p.label : p.key}</div><div className="font-mono text-[11px] text-slate-400">{p.key}</div></td>
                  {data.roles.map((r) => {
                    const locked = data.locked[r]?.includes(p.key);
                    return (
                      <td key={r} className="px-3 py-2 text-center">
                        <label className="inline-flex items-center gap-1" title={locked ? t('locked_perm') : undefined}>
                          <input type="checkbox" className="h-4 w-4 accent-brand-700" checked={matrix[r]?.has(p.key) || false} disabled={locked} onChange={() => toggle(r, p.key)} aria-label={`${r} ${p.key}`} />
                          {locked && <Lock className="h-3 w-3 text-slate-400" />}
                        </label>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td />
                {data.roles.map((r) => (
                  <td key={r} className="px-2 py-3 text-center">
                    <div className="flex flex-col items-center gap-1">
                      <Button loading={busy === r} onClick={() => save(r)}><Save className="h-4 w-4" />{t('save')}</Button>
                      <Button variant="ghost" onClick={() => save(r, true)}><RotateCcw className="h-3.5 w-3.5" />{t('reset_defaults')}</Button>
                    </div>
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      </Card>
    </div>
  );
}
