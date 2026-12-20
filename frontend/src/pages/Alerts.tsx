import clsx from 'clsx';
import { CheckCheck, Eye, Pencil, Plus, Power, RefreshCw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import DataTable from '@/components/DataTable';
import { Badge, Button, Card, ConfirmButton, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Tabs, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtNumber } from '@/lib/format';
import { useKpis } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';

interface Rule { id: number; kpi_id: number; kpi_name: string; name: string; comparator: 'gt' | 'gte' | 'lt' | 'lte'; threshold: number; severity: 'info' | 'warning' | 'critical'; is_active: boolean; last_value: number | null; last_checked_at: string | null }
interface Event { id: number; rule_id: number; kpi_name: string; value: number; threshold: number; comparator: string; severity: string; status: string; message: string; triggered_at: string; resolved_at: string | null }

const SYM: Record<string, string> = { gt: '>', gte: '≥', lt: '<', lte: '≤' };
const sevTone = (s: string) => (s === 'critical' ? 'red' : s === 'warning' ? 'amber' : 'blue');
const stTone = (s: string) => (s === 'active' ? 'red' : s === 'acknowledged' ? 'amber' : 'green');

export default function Alerts() {
  const { t, lang, errMsg } = useI18n();
  const { can, session } = useAuth();
  const toast = useToast();
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [events, setEvents] = useState<{ counts: Record<string, number>; events: Event[] } | null>(null);
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState<Partial<Rule> | null>(null);
  const [busy, setBusy] = useState(false);
  const kpis = useKpis();
  const load = useCallback(() => {
    api<Rule[]>('/api/alerts/rules').then(setRules).catch(() => setRules([]));
    api<{ counts: Record<string, number>; events: Event[] }>(`/api/alerts/events${status ? `?status=${status}` : ''}`).then(setEvents).catch(() => {});
  }, [status]);
  useEffect(load, [load, session?.current_org.id]);
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); load(); } catch (e) { toast(errMsg(e), 'err'); } };

  return (
    <div className="space-y-5">
      <PageHeader title={t('nav_alerts')} actions={<>
        <Button variant="secondary" loading={busy} onClick={async () => { setBusy(true); await act(() => api('/api/alerts/evaluate', { body: {} })); setBusy(false); toast(t('saved')); }}><RefreshCw className="h-4 w-4" />{t('evaluate_now')}</Button>
        {can('alerts.manage') && <Button disabled={!kpis.length} onClick={() => setEditing({ kpi_id: kpis[0]?.id, comparator: 'gt', severity: 'warning', is_active: true, name: '' })}><Plus className="h-4 w-4" />{t('new_rule')}</Button>}
      </>} />
      <Card title={t('alert_rules')} bodyClass="p-0 sm:p-5">
        {!rules ? <Spinner /> : (
          <DataTable<Rule> rows={rules} rowKey={(r) => r.id} columns={[
            { key: 'name', label: t('name'), render: (r) => <div><div className="font-medium">{r.name}</div><div className="text-xs text-slate-500">{r.kpi_name}</div></div> },
            { key: 'cond', label: t('comparator'), render: (r) => <span className="tabular-nums">{t('kpi')} {SYM[r.comparator]} {fmtNumber(r.threshold, lang)}</span> },
            { key: 'severity', label: t('severity'), render: (r) => <Badge tone={sevTone(r.severity)}>{t(`sev_${r.severity}`)}</Badge> },
            { key: 'last_value', label: t('last_value'), render: (r) => <span className="tabular-nums">{fmtNumber(r.last_value, lang)}</span> },
            { key: 'last_checked_at', label: t('date'), render: (r) => fmtDate(r.last_checked_at, lang, true) },
            { key: 'is_active', label: t('status'), render: (r) => <Badge tone={r.is_active ? 'green' : 'slate'}>{r.is_active ? t('enabled') : t('disabled')}</Badge> },
            { key: 'actions', label: t('actions'), render: (r) => can('alerts.manage') ? (
              <div className="flex gap-1">
                <Button variant="ghost" title={t('toggle')} onClick={() => act(() => api(`/api/alerts/rules/${r.id}/toggle`, { body: {} }))}><Power className={clsx('h-4 w-4', r.is_active ? 'text-emerald-600' : 'text-slate-400')} /></Button>
                <Button variant="ghost" title={t('edit')} onClick={() => setEditing(r)}><Pencil className="h-4 w-4" /></Button>
                <ConfirmButton onConfirm={() => act(() => api(`/api/alerts/rules/${r.id}`, { method: 'DELETE' }))}><Trash2 className="h-4 w-4 text-rose-500" /></ConfirmButton>
              </div>) : null },
          ]} />
        )}
      </Card>
      <Card title={t('alert_events')} actions={
        <Tabs value={status} onChange={setStatus} items={[{ value: '', label: t('all') }, ...['active', 'acknowledged', 'resolved'].map((s) => ({ value: s, label: `${t(`st_${s}`)} (${events?.counts[s] ?? 0})` }))]} />} bodyClass="p-0 sm:p-5">
        {!events ? <Spinner /> : (
          <DataTable<Event> rows={events.events} rowKey={(e) => e.id} columns={[
            { key: 'triggered_at', label: t('triggered_at'), render: (e) => fmtDate(e.triggered_at, lang, true) },
            { key: 'kpi_name', label: t('kpi'), render: (e) => <span className="font-medium">{e.kpi_name}</span> },
            { key: 'value', label: t('value_at_trigger'), render: (e) => <span className="tabular-nums">{fmtNumber(e.value, lang)} {SYM[e.comparator]} {fmtNumber(e.threshold, lang)}</span> },
            { key: 'severity', label: t('severity'), render: (e) => <Badge tone={sevTone(e.severity)}>{t(`sev_${e.severity}`)}</Badge> },
            { key: 'status', label: t('status'), render: (e) => <Badge tone={stTone(e.status)}>{t(`st_${e.status}`)}</Badge> },
            { key: 'resolved_at', label: t('st_resolved'), render: (e) => fmtDate(e.resolved_at, lang, true) },
            { key: 'actions', label: t('actions'), render: (e) => can('alerts.manage') && e.status !== 'resolved' ? (
              <div className="flex gap-1">
                {e.status === 'active' && <Button variant="ghost" title={t('acknowledge')} onClick={() => act(() => api(`/api/alerts/events/${e.id}`, { method: 'PATCH', body: { status: 'acknowledged' } }))}><Eye className="h-4 w-4" /></Button>}
                <Button variant="ghost" title={t('resolve')} onClick={() => act(() => api(`/api/alerts/events/${e.id}`, { method: 'PATCH', body: { status: 'resolved' } }))}><CheckCheck className="h-4 w-4 text-emerald-600" /></Button>
              </div>) : null },
          ]} />
        )}
      </Card>
      {editing && <RuleEditor initial={editing} kpis={kpis.map((k) => ({ id: k.id, name: k.name }))} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); toast(t('saved')); load(); }} />}
    </div>
  );
}

function RuleEditor({ initial, kpis, onClose, onSaved }: { initial: Partial<Rule>; kpis: { id: number; name: string }[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [r, setR] = useState<Partial<Rule>>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const save = async () => {
    setBusy(true); setErr(null);
    const body = { kpi_id: r.kpi_id, name: r.name || '', comparator: r.comparator, threshold: Number(r.threshold), severity: r.severity, is_active: r.is_active ?? true };
    try {
      if (r.id) await api(`/api/alerts/rules/${r.id}`, { method: 'PUT', body }); else await api('/api/alerts/rules', { body });
      onSaved();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={r.id ? t('edit') : t('new_rule')}
      footer={<><Button variant="secondary" onClick={onClose}>{t('cancel')}</Button><Button loading={busy} disabled={r.threshold === undefined || Number.isNaN(Number(r.threshold))} onClick={save}>{t('save')}</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('name')} className="sm:col-span-2"><Input value={r.name || ''} onChange={(e) => setR({ ...r, name: e.target.value })} /></Field>
        <Field label={t('kpi')} className="sm:col-span-2"><Select value={r.kpi_id} onChange={(e) => setR({ ...r, kpi_id: Number(e.target.value) })}>{kpis.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</Select></Field>
        <Field label={t('comparator')}><Select value={r.comparator} onChange={(e) => setR({ ...r, comparator: e.target.value as Rule['comparator'] })}>{['gt', 'gte', 'lt', 'lte'].map((c) => <option key={c} value={c}>{t(`cmp_${c}`)}</option>)}</Select></Field>
        <Field label={t('threshold')}><Input type="number" step="any" value={r.threshold ?? ''} onChange={(e) => setR({ ...r, threshold: e.target.value === '' ? undefined : Number(e.target.value) })} /></Field>
        <Field label={t('severity')}><Select value={r.severity} onChange={(e) => setR({ ...r, severity: e.target.value as Rule['severity'] })}>{['info', 'warning', 'critical'].map((s) => <option key={s} value={s}>{t(`sev_${s}`)}</option>)}</Select></Field>
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={r.is_active ?? true} onChange={(e) => setR({ ...r, is_active: e.target.checked })} />{t('enabled')}</label>
      </div>
      <div className="mt-3"><ErrorBox error={err} /></div>
    </Modal>
  );
}
