import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import DataTable from '@/components/DataTable';
import { Badge, Button, Card, ErrorBox, Field, Input, PageHeader, Select, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

interface Row { id: number; username: string; action: string; entity: string; entity_id: string; detail: Record<string, unknown>; ip: string; created_at: string }
interface Resp { total: number; page: number; page_size: number; actions: string[]; rows: Row[] }

const tone = (a: string) => (a.includes('delete') || a.includes('denied') || a.includes('failed') ? 'red' : a.includes('create') || a.includes('upload') ? 'green' : a.includes('login') || a.includes('logout') ? 'blue' : 'slate');

export default function AuditLog() {
  const { t, lang } = useI18n();
  const { session } = useAuth();
  const [action, setAction] = useState('');
  const [username, setUsername] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [applied, setApplied] = useState({ username: '', dateFrom: '', dateTo: '' });
  const [data, setData] = useState<Resp | null>(null);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    const p = new URLSearchParams({ page: String(page), page_size: '50' });
    if (action) p.set('action', action);
    if (applied.username) p.set('username', applied.username);
    if (applied.dateFrom) p.set('date_from', applied.dateFrom);
    if (applied.dateTo) p.set('date_to', applied.dateTo);
    api<Resp>(`/api/audit?${p}`).then(setData).catch(setErr);
  }, [page, action, applied, session?.current_org.id]);
  return (
    <div className="space-y-5">
      <PageHeader title={t('nav_audit')} subtitle={data ? `${data.total.toLocaleString()} ${t('rows')}` : undefined} />
      <Card bodyClass="p-4">
        <form className="grid grid-cols-2 gap-3 md:grid-cols-5" onSubmit={(e) => { e.preventDefault(); setPage(1); setApplied({ username, dateFrom, dateTo }); }}>
          <Field label={t('action')}><Select value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }}><option value="">{t('all')}</option>{data?.actions.map((a) => <option key={a} value={a}>{a}</option>)}</Select></Field>
          <Field label={t('user')}><Input value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
          <Field label={t('from')}><Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} /></Field>
          <Field label={t('to')}><Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} /></Field>
          <div className="flex items-end"><Button type="submit" className="w-full"><Search className="h-4 w-4" />{t('search')}</Button></div>
        </form>
      </Card>
      <ErrorBox error={err} />
      <Card bodyClass="p-0 sm:p-5">
        {!data ? <Spinner /> : (
          <DataTable<Row> rows={data.rows} rowKey={(r) => r.id} dense page={page} pageSize={50} total={data.total} onPage={setPage} columns={[
            { key: 'created_at', label: t('date'), render: (r) => fmtDate(r.created_at, lang, true) },
            { key: 'username', label: t('user'), render: (r) => r.username || '—' },
            { key: 'action', label: t('action'), render: (r) => <Badge tone={tone(r.action)}>{r.action}</Badge> },
            { key: 'entity', label: t('entity'), render: (r) => `${r.entity}${r.entity_id ? ` #${r.entity_id}` : ''}` },
            { key: 'detail', label: t('details'), render: (r) => <span className="block max-w-md truncate font-mono text-[11px] text-slate-500" title={JSON.stringify(r.detail)}>{Object.keys(r.detail || {}).length ? JSON.stringify(r.detail) : '—'}</span> },
            { key: 'ip', label: t('ip') },
          ]} />
        )}
      </Card>
    </div>
  );
}
