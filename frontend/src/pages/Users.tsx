import { KeyRound, Pencil, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import DataTable from '@/components/DataTable';
import { Badge, Button, Card, ConfirmButton, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, useToast } from '@/components/ui';
import { api, type User } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

const ROLES = ['admin', 'analyst', 'viewer'];
const roleTone = (r?: string) => (r === 'admin' ? 'violet' : r === 'analyst' ? 'blue' : 'slate');

export default function UsersPage() {
  const { t, lang, errMsg } = useI18n();
  const { session } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState<User[] | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [editing, setEditing] = useState<Partial<User> & { password?: string } | null>(null);
  const [resetFor, setResetFor] = useState<User | null>(null);
  const load = useCallback(() => { api<User[]>('/api/users').then(setUsers).catch(setErr); }, []);
  useEffect(load, [load, session?.current_org.id]);

  return (
    <div className="space-y-5">
      <PageHeader title={t('nav_users')} subtitle={session?.current_org.name}
        actions={<Button onClick={() => setEditing({ username: '', full_name: '', email: '', role: 'viewer', password: '' })}><Plus className="h-4 w-4" />{t('new_user')}</Button>} />
      <ErrorBox error={err} />
      <Card bodyClass="p-0 sm:p-5">
        {!users ? <Spinner /> : (
          <DataTable<User> rows={users} rowKey={(u) => u.id} columns={[
            { key: 'username', label: t('username'), render: (u) => <div><div className="font-medium">{u.username}{u.is_superadmin && <span className="ms-2"><Badge tone="violet">superadmin</Badge></span>}</div><div className="text-xs text-slate-500">{u.full_name}</div></div> },
            { key: 'email', label: t('email') },
            { key: 'role', label: t('role'), render: (u) => <Badge tone={roleTone(u.role)}>{t(`role_${u.role}`)}</Badge> },
            { key: 'is_active', label: t('status'), render: (u) => <Badge tone={u.is_active ? 'green' : 'red'}>{u.is_active ? t('active') : t('disabled')}</Badge> },
            { key: 'last_login_at', label: t('last_login'), render: (u) => fmtDate(u.last_login_at, lang, true) },
            { key: 'actions', label: t('actions'), render: (u) => (
              <div className="flex gap-1">
                <Button variant="ghost" title={t('edit')} onClick={() => setEditing(u)}><Pencil className="h-4 w-4" /></Button>
                <Button variant="ghost" title={t('reset_password')} onClick={() => setResetFor(u)}><KeyRound className="h-4 w-4" /></Button>
                {u.id !== session?.user.id && <ConfirmButton onConfirm={async () => { try { await api(`/api/users/${u.id}`, { method: 'DELETE' }); toast(t('deleted')); load(); } catch (e) { toast(errMsg(e), 'err'); } }}><Trash2 className="h-4 w-4 text-rose-500" /></ConfirmButton>}
              </div>) },
          ]} />
        )}
      </Card>
      {editing && <UserEditor initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); toast(t('saved')); load(); }} />}
      {resetFor && <ResetPassword user={resetFor} onClose={() => setResetFor(null)} />}
    </div>
  );
}

function UserEditor({ initial, onClose, onSaved }: { initial: Partial<User> & { password?: string }; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [u, setU] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      if (u.id) await api(`/api/users/${u.id}`, { method: 'PUT', body: { full_name: u.full_name, email: u.email, role: u.role, is_active: u.is_active } });
      else await api('/api/users', { body: { username: u.username, full_name: u.full_name, email: u.email, role: u.role, password: u.password } });
      onSaved();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={u.id ? t('edit') : t('new_user')}
      footer={<><Button variant="secondary" onClick={onClose}>{t('cancel')}</Button><Button loading={busy} onClick={save}>{t('save')}</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('username')}><Input value={u.username || ''} disabled={!!u.id} onChange={(e) => setU({ ...u, username: e.target.value })} /></Field>
        <Field label={t('role')}><Select value={u.role} onChange={(e) => setU({ ...u, role: e.target.value })}>{ROLES.map((r) => <option key={r} value={r}>{t(`role_${r}`)}</option>)}</Select></Field>
        <Field label={t('full_name')}><Input value={u.full_name || ''} onChange={(e) => setU({ ...u, full_name: e.target.value })} /></Field>
        <Field label={t('email')}><Input type="email" value={u.email || ''} onChange={(e) => setU({ ...u, email: e.target.value })} /></Field>
        {!u.id && <Field label={t('password')} hint="≥ 8, letters + digits" className="sm:col-span-2"><Input type="password" autoComplete="new-password" value={u.password || ''} onChange={(e) => setU({ ...u, password: e.target.value })} /></Field>}
        {u.id && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={u.is_active ?? true} onChange={(e) => setU({ ...u, is_active: e.target.checked })} />{t('active')}</label>}
      </div>
      <div className="mt-3"><ErrorBox error={err} /></div>
    </Modal>
  );
}

function ResetPassword({ user, onClose }: { user: User; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  return (
    <Modal open onClose={onClose} title={`${t('reset_password')} — ${user.username}`}
      footer={<><Button variant="secondary" onClick={onClose}>{t('cancel')}</Button><Button loading={busy} onClick={async () => {
        setBusy(true);
        try { await api(`/api/users/${user.id}/reset-password`, { body: { new_password: pw } }); toast(t('saved')); onClose(); } catch (e) { setErr(e); } finally { setBusy(false); }
      }}>{t('save')}</Button></>}>
      <Field label={t('new_password')} hint="≥ 8, letters + digits"><Input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
      <div className="mt-3"><ErrorBox error={err} /></div>
    </Modal>
  );
}
