import { Building2, Pencil, Plus, Trash2, UserPlus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Card, ConfirmButton, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, useToast } from '@/components/ui';
import { api, type User } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtNumber } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

interface OrgRow {
  id: number; name: string; sector: string; is_active: boolean; created_at: string;
  stats: { users: number; datasets: number; kpis: number; reports: number; alert_rules: number; records: number };
}
const SECTORS = ['government', 'retail', 'education', 'health', 'finance', 'general'];

export default function Organizations() {
  const { t, lang, errMsg } = useI18n();
  const { session, refresh, switchOrg } = useAuth();
  const toast = useToast();
  const [orgs, setOrgs] = useState<OrgRow[] | null>(null);
  const [editing, setEditing] = useState<Partial<OrgRow> | null>(null);
  const [grantFor, setGrantFor] = useState<OrgRow | null>(null);
  const load = useCallback(() => { api<OrgRow[]>('/api/orgs').then(setOrgs).catch(() => setOrgs([])); }, []);
  useEffect(load, [load]);
  return (
    <div className="space-y-5">
      <PageHeader title={t('nav_orgs')} actions={<Button onClick={() => setEditing({ name: '', sector: 'general' })}><Plus className="h-4 w-4" />{t('new_org')}</Button>} />
      {!orgs ? <Spinner /> : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {orgs.map((o) => (
            <Card key={o.id} title={<span className="flex items-center gap-2"><Building2 className="h-4 w-4 text-brand-600" />{o.name}</span>}
              actions={<>{o.id === session?.current_org.id && <Badge tone="blue">✓</Badge>}<Badge tone={o.is_active ? 'green' : 'slate'}>{o.is_active ? t('active') : t('disabled')}</Badge></>}>
              <div className="text-sm text-slate-500">{t('sector')}: {t(`sec_${o.sector}`)} · {fmtDate(o.created_at, lang)}</div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                {[[t('users_count'), o.stats.users], [t('data_sources'), o.stats.datasets], [t('total_records'), fmtNumber(o.stats.records, lang, 0)],
                  [t('kpi_count'), o.stats.kpis], [t('nav_reports'), o.stats.reports], [t('alert_rules'), o.stats.alert_rules]].map(([a, b]) => (
                  <div key={String(a)} className="rounded-xl bg-slate-50 p-2 dark:bg-slate-800"><div className="text-[11px] text-slate-500">{a}</div><div className="font-bold">{b}</div></div>
                ))}
              </div>
              <div className="mt-4 flex flex-wrap justify-end gap-1 border-t border-slate-100 pt-3 dark:border-slate-800">
                {o.id !== session?.current_org.id && session?.organizations.some((x) => x.id === o.id) && <Button variant="secondary" onClick={() => switchOrg(o.id)}>{t('switch_org')}</Button>}
                <Button variant="ghost" title={t('grant_access')} onClick={() => setGrantFor(o)}><UserPlus className="h-4 w-4" /></Button>
                <Button variant="ghost" title={t('edit')} onClick={() => setEditing(o)}><Pencil className="h-4 w-4" /></Button>
                {session?.user.is_superadmin && o.id !== session.current_org.id && (
                  <ConfirmButton onConfirm={async () => { try { await api(`/api/orgs/${o.id}`, { method: 'DELETE' }); toast(t('deleted')); load(); await refresh(); } catch (e) { toast(errMsg(e), 'err'); } }}><Trash2 className="h-4 w-4 text-rose-500" /></ConfirmButton>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
      {editing && <OrgEditor initial={editing} onClose={() => setEditing(null)} onSaved={async () => { setEditing(null); toast(t('saved')); load(); await refresh(); }} />}
      {grantFor && <GrantAccess org={grantFor} onClose={() => setGrantFor(null)} />}
    </div>
  );
}

function OrgEditor({ initial, onClose, onSaved }: { initial: Partial<OrgRow>; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [o, setO] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  return (
    <Modal open onClose={onClose} title={o.id ? t('edit') : t('new_org')}
      footer={<><Button variant="secondary" onClick={onClose}>{t('cancel')}</Button><Button loading={busy} onClick={async () => {
        setBusy(true); setErr(null);
        try {
          if (o.id) await api(`/api/orgs/${o.id}`, { method: 'PUT', body: { name: o.name, sector: o.sector, is_active: o.is_active } });
          else await api('/api/orgs', { body: { name: o.name, sector: o.sector } });
          onSaved();
        } catch (e) { setErr(e); } finally { setBusy(false); }
      }}>{t('save')}</Button></>}>
      <div className="grid gap-3">
        <Field label={t('name')}><Input value={o.name || ''} onChange={(e) => setO({ ...o, name: e.target.value })} /></Field>
        <Field label={t('sector')}><Select value={o.sector} onChange={(e) => setO({ ...o, sector: e.target.value })}>{SECTORS.map((s) => <option key={s} value={s}>{t(`sec_${s}`)}</option>)}</Select></Field>
        {o.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={o.is_active ?? true} onChange={(e) => setO({ ...o, is_active: e.target.checked })} />{t('active')}</label>}
      </div>
      <div className="mt-3"><ErrorBox error={err} /></div>
    </Modal>
  );
}

function GrantAccess({ org, onClose }: { org: OrgRow; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [users, setUsers] = useState<User[]>([]);
  const [members, setMembers] = useState<{ user_id: number; username: string; role: string }[]>([]);
  const [userId, setUserId] = useState<number | ''>('');
  const [role, setRole] = useState('viewer');
  const [err, setErr] = useState<unknown>(null);
  const loadMembers = useCallback(() => { api<{ user_id: number; username: string; role: string }[]>(`/api/orgs/${org.id}/members`).then(setMembers).catch(setErr); }, [org.id]);
  useEffect(() => { api<User[]>('/api/users').then((u) => { setUsers(u); setUserId(u[0]?.id ?? ''); }).catch(() => {}); loadMembers(); }, [loadMembers]);
  return (
    <Modal open onClose={onClose} title={`${t('grant_access')} — ${org.name}`}>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_140px_auto]">
        <Select value={userId} onChange={(e) => setUserId(Number(e.target.value))}>{users.map((u) => <option key={u.id} value={u.id}>{u.username}</option>)}</Select>
        <Select value={role} onChange={(e) => setRole(e.target.value)}>{['admin', 'analyst', 'viewer'].map((r) => <option key={r} value={r}>{t(`role_${r}`)}</option>)}</Select>
        <Button disabled={!userId} onClick={async () => { try { await api(`/api/orgs/${org.id}/members`, { body: { user_id: userId, role } }); toast(t('saved')); loadMembers(); } catch (e) { setErr(e); } }}>{t('add')}</Button>
      </div>
      <div className="mt-3"><ErrorBox error={err} /></div>
      <h4 className="mb-2 mt-4 text-sm font-semibold">{t('members')}</h4>
      <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
        {members.map((m) => <li key={m.user_id} className="flex justify-between py-2"><span>{m.username}</span><Badge>{t(`role_${m.role}`)}</Badge></li>)}
      </ul>
    </Modal>
  );
}
