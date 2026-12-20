import { Download, FileBarChart, Pencil, Plus, Printer, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import Chart, { type ChartKind } from '@/components/Chart';
import DataTable from '@/components/DataTable';
import FilterBuilder, { prepareFilters } from '@/components/FilterBuilder';
import { Badge, Button, Card, ConfirmButton, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Textarea, useToast } from '@/components/ui';
import { api, download, type Agg, type BreakdownItem, type Filter, type KPI, type TrendResult } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate, fmtNumber, pct } from '@/lib/format';
import { useDataset, useDatasets, useKpis } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { statusTone } from './Dashboard';

interface ChartSpec { title: string; chart_type: 'line' | 'bar' | 'pie' | 'table'; mode: 'breakdown' | 'trend' | 'compare' | 'value'; agg: Agg; field: string | null; group_field: string | null; time_field: string | null; granularity: string; limit: number }
interface ReportConfig { kpi_ids: number[]; charts: ChartSpec[]; filters: Filter[]; date_from: string | null; date_to: string | null; time_field: string | null; include_records: boolean; columns: string[] | null }
interface Report { id: number; name: string; description: string; dataset_id: number; visibility: 'org' | 'private'; config: ReportConfig; created_by: number; created_at: string; updated_at: string }
interface RunResult {
  report: Report; kpis: KPI[];
  charts: { spec: ChartSpec; error?: string; result?: { mode: string; items?: (BreakdownItem & { current?: number | null; previous?: number | null })[]; value?: number | null; comparison?: KPI['comparison'] } & Partial<TrendResult> }[];
  records?: { total: number; rows: Record<string, unknown>[] };
}

const blankChart = (): ChartSpec => ({ title: '', chart_type: 'bar', mode: 'breakdown', agg: 'count', field: null, group_field: null, time_field: null, granularity: 'month', limit: 12 });

export default function Reports() {
  const { t, lang, errMsg } = useI18n();
  const { can, session } = useAuth();
  const toast = useToast();
  const { items: datasets } = useDatasets();
  const [reports, setReports] = useState<Report[] | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [editing, setEditing] = useState<Partial<Report> | null>(null);
  const load = useCallback(() => { api<Report[]>('/api/reports').then(setReports).catch(() => setReports([])); }, []);
  useEffect(load, [load, session?.current_org.id]);
  const dsName = (id: number) => datasets.find((d) => d.id === id)?.name || `#${id}`;

  return (
    <div className="space-y-5">
      <PageHeader title={t('nav_reports')} actions={can('reports.manage') && (
        <Button disabled={!datasets.length} onClick={() => setEditing({ name: '', description: '', dataset_id: datasets[0]?.id, visibility: 'org',
          config: { kpi_ids: [], charts: [blankChart()], filters: [], date_from: null, date_to: null, time_field: null, include_records: false, columns: null } })}>
          <Plus className="h-4 w-4" />{t('new_report')}
        </Button>)} />
      {openId ? <ReportView id={openId} onClose={() => setOpenId(null)} onEdit={(r) => setEditing(r)} /> : !reports ? <Spinner /> : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {reports.map((r) => (
            <Card key={r.id} title={<span className="flex items-center gap-2"><FileBarChart className="h-4 w-4 text-brand-600" />{r.name}</span>}
              actions={<Badge tone={r.visibility === 'org' ? 'blue' : 'slate'}>{t(`vis_${r.visibility}`)}</Badge>}>
              <p className="min-h-[2.5rem] text-sm text-slate-500">{r.description || '—'}</p>
              <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                <Badge>{dsName(r.dataset_id)}</Badge>
                <Badge tone="green">{r.config.kpi_ids.length} {t('kpi')}</Badge>
                <Badge tone="violet">{r.config.charts.length} {t('report_charts')}</Badge>
                {r.config.filters.length > 0 && <Badge tone="amber">{r.config.filters.length} {t('filters')}</Badge>}
              </div>
              <div className="mt-3 text-xs text-slate-400">{fmtDate(r.updated_at, lang, true)}</div>
              <div className="mt-4 flex justify-end gap-1 border-t border-slate-100 pt-3 dark:border-slate-800">
                <Button onClick={() => setOpenId(r.id)}>{t('open')}</Button>
                {can('reports.manage') && <Button variant="ghost" onClick={() => setEditing(r)}><Pencil className="h-4 w-4" /></Button>}
                {can('reports.manage') && <ConfirmButton onConfirm={async () => { try { await api(`/api/reports/${r.id}`, { method: 'DELETE' }); toast(t('deleted')); load(); } catch (e) { toast(errMsg(e), 'err'); } }}><Trash2 className="h-4 w-4 text-rose-500" /></ConfirmButton>}
              </div>
            </Card>
          ))}
          {reports.length === 0 && <p className="text-sm text-slate-400">{t('no_data')}</p>}
        </div>
      )}
      {editing && <ReportEditor initial={editing} datasets={datasets.map((d) => ({ id: d.id, name: d.name }))} onClose={() => setEditing(null)}
        onSaved={(r) => { setEditing(null); toast(t('saved')); load(); if (openId) { setOpenId(null); setTimeout(() => setOpenId(r.id), 0); } }} />}
    </div>
  );
}

function ReportView({ id, onClose, onEdit }: { id: number; onClose: () => void; onEdit: (r: Report) => void }) {
  const { t, lang } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const [res, setRes] = useState<RunResult | null>(null);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => { api<RunResult>(`/api/reports/${id}/run`).then(setRes).catch(setErr); }, [id]);
  if (err) return <ErrorBox error={err} />;
  if (!res) return <Spinner />;
  const cfg = res.report.config;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">{res.report.name}</h2>
          <p className="text-sm text-slate-500">{res.report.description}</p>
          <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
            {(cfg.date_from || cfg.date_to) && <Badge tone="blue">{cfg.date_from || '…'} → {cfg.date_to || '…'}</Badge>}
            {cfg.filters.map((f, i) => <Badge key={i} tone="amber">{f.field} {t(`op_${f.op}`)} {Array.isArray(f.value) ? f.value.join('–') : String(f.value ?? '')}</Badge>)}
            <Badge>{t('generated_at')}: {fmtDate(new Date().toISOString(), lang, true)}</Badge>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button variant="secondary" onClick={() => download(`/api/reports/${id}/export?format=csv`, `report-${id}.csv`).catch((e) => toast(String(e.code), 'err'))}><Download className="h-4 w-4" />{t('export_csv')}</Button>
          <Button variant="secondary" onClick={() => download(`/api/reports/${id}/export?format=xlsx`, `report-${id}.xlsx`).catch((e) => toast(String(e.code), 'err'))}><Download className="h-4 w-4" />{t('export_xlsx')}</Button>
          <Button variant="secondary" onClick={() => window.print()}><Printer className="h-4 w-4" />{t('print')}</Button>
          {can('reports.manage') && <Button variant="secondary" onClick={() => onEdit(res.report)}><Pencil className="h-4 w-4" />{t('edit')}</Button>}
          <Button variant="ghost" onClick={onClose}><X className="h-4 w-4" />{t('close')}</Button>
        </div>
      </div>
      {res.kpis.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {res.kpis.map((k) => (
            <div key={k.id} className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex justify-between gap-2 text-sm text-slate-500"><span>{k.name}</span><Badge tone={statusTone(k.status)}>{t(k.status === 'no_data' ? 'no_data_status' : k.status || 'normal')}</Badge></div>
              <div className="mt-1 text-2xl font-bold">{fmtNumber(k.value, lang)} <span className="text-sm font-normal text-slate-400">{k.unit}</span></div>
              {k.comparison && <div className="text-xs text-slate-500">{pct(k.comparison.change_pct)} {t('vs_previous')}</div>}
            </div>
          ))}
        </div>
      )}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {res.charts.map((c, i) => (
          <Card key={i} title={c.spec.title || t(`m_${c.spec.mode}`)}>
            {c.error ? <ErrorBox error={{ code: c.error }} /> : <ReportChart spec={c.spec} result={c.result!} />}
          </Card>
        ))}
      </div>
      {res.records && (
        <Card title={`${t('view_records')} (${fmtNumber(res.records.total, lang, 0)})`} bodyClass="p-0 sm:p-5">
          <DataTable dense rows={res.records.rows} columns={Object.keys(res.records.rows[0] || {}).map((k) => ({ key: k, label: k }))} />
        </Card>
      )}
    </div>
  );
}

function ReportChart({ spec, result }: { spec: ChartSpec; result: NonNullable<RunResult['charts'][number]['result']> }) {
  const { t, lang } = useI18n();
  if (result.mode === 'value') return <div className="py-6 text-center text-4xl font-bold">{fmtNumber(result.value, lang)}</div>;
  if (result.mode === 'trend' && result.periods && result.series) {
    const kind: ChartKind = spec.chart_type === 'bar' ? 'bar' : 'line';
    return <Chart kind={kind} categories={result.periods} series={result.series.map((s) => ({ name: String(s.name === 'value' ? spec.title || 'value' : s.name), data: s.values }))} />;
  }
  if (result.mode === 'compare' && result.comparison) {
    return (
      <div className="grid grid-cols-3 gap-2 text-center text-sm">
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800"><div className="text-xs text-slate-500">{t('current_period')}</div><div className="text-xl font-bold">{fmtNumber(result.comparison.current.value, lang)}</div></div>
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800"><div className="text-xs text-slate-500">{t('previous_period')}</div><div className="text-xl font-bold">{fmtNumber(result.comparison.previous.value, lang)}</div></div>
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800"><div className="text-xs text-slate-500">{t('change')}</div><div className="text-xl font-bold">{pct(result.comparison.change_pct)}</div></div>
      </div>
    );
  }
  const items = result.items || [];
  if (spec.chart_type === 'table') return <DataTable dense rows={items.map((i) => ({ key: i.key, value: i.value }))} columns={[{ key: 'key', label: spec.group_field || '' }, { key: 'value', label: t('value') }]} />;
  return <Chart kind={spec.chart_type === 'pie' ? 'pie' : spec.chart_type === 'line' ? 'line' : 'bar'} categories={items.map((i) => (i.key === '__other__' ? '…' : i.key))} series={[{ name: spec.title || spec.agg, data: items.map((i) => i.value) }]} />;
}

function ReportEditor({ initial, datasets, onClose, onSaved }: { initial: Partial<Report>; datasets: { id: number; name: string }[]; onClose: () => void; onSaved: (r: Report) => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(initial.name || '');
  const [description, setDescription] = useState(initial.description || '');
  const [datasetId, setDatasetId] = useState<number>(initial.dataset_id ?? datasets[0]?.id ?? 0);
  const [visibility, setVisibility] = useState<'org' | 'private'>(initial.visibility || 'org');
  const cfg0 = initial.config!;
  const [kpiIds, setKpiIds] = useState<number[]>(cfg0.kpi_ids);
  const [charts, setCharts] = useState<ChartSpec[]>(cfg0.charts);
  const [filters, setFilters] = useState<Filter[]>(cfg0.filters);
  const [dateFrom, setDateFrom] = useState(cfg0.date_from || '');
  const [dateTo, setDateTo] = useState(cfg0.date_to || '');
  const [timeField, setTimeField] = useState(cfg0.time_field || '');
  const [includeRecords, setIncludeRecords] = useState(cfg0.include_records);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const ds = useDataset(datasetId);
  const kpis = useKpis();
  const cols = ds?.columns || [];
  const numeric = cols.filter((c) => c.dtype === 'numeric');
  const dates = cols.filter((c) => c.dtype === 'datetime');
  const groups = cols.filter((c) => c.dtype !== 'numeric' && c.dtype !== 'datetime');
  const upd = (i: number, patch: Partial<ChartSpec>) => setCharts(charts.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  const save = async () => {
    setBusy(true); setErr(null);
    const body = { name, description, dataset_id: datasetId, visibility, config: {
      kpi_ids: kpiIds, charts: charts.map((c) => ({ ...c, group_field: c.group_field || null, field: c.agg === 'count' ? null : c.field, time_field: c.time_field || timeField || null })),
      filters: prepareFilters(filters, cols), date_from: dateFrom || null, date_to: dateTo || null, time_field: timeField || null, include_records: includeRecords, columns: null } };
    try {
      const r = initial.id ? await api<Report>(`/api/reports/${initial.id}`, { method: 'PUT', body }) : await api<Report>('/api/reports', { body });
      onSaved(r);
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };

  return (
    <Modal open wide onClose={onClose} title={initial.id ? t('edit_report') : t('new_report')}
      footer={<><Button variant="secondary" onClick={onClose}>{t('cancel')}</Button><Button loading={busy} disabled={!name.trim()} onClick={save}>{t('save')}</Button></>}>
      <div className="grid gap-4 md:grid-cols-3">
        <Field label={t('name')} className="md:col-span-2"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label={t('visibility')}><Select value={visibility} onChange={(e) => setVisibility(e.target.value as 'org' | 'private')}><option value="org">{t('vis_org')}</option><option value="private">{t('vis_private')}</option></Select></Field>
        <Field label={t('description')} className="md:col-span-3"><Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        <Field label={t('data_source')}><Select value={datasetId} onChange={(e) => { setDatasetId(Number(e.target.value)); setFilters([]); setCharts([blankChart()]); setTimeField(''); }}>{datasets.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
        <Field label={t('time_field')}><Select value={timeField} onChange={(e) => setTimeField(e.target.value)}><option value="">—</option>{dates.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}</Select></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('from')}><Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} disabled={!timeField} /></Field>
          <Field label={t('to')}><Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} disabled={!timeField} /></Field>
        </div>
      </div>
      <h4 className="mb-2 mt-5 text-sm font-semibold">{t('report_kpis')}</h4>
      <div className="flex flex-wrap gap-2">
        {kpis.map((k) => (
          <label key={k.id} className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-sm dark:border-slate-700">
            <input type="checkbox" checked={kpiIds.includes(k.id)} onChange={(e) => setKpiIds(e.target.checked ? [...kpiIds, k.id] : kpiIds.filter((x) => x !== k.id))} />{k.name}
          </label>
        ))}
      </div>
      <h4 className="mb-2 mt-5 text-sm font-semibold">{t('filters')}</h4>
      <FilterBuilder columns={cols} value={filters} onChange={setFilters} distinct={ds?.distinct_values} />
      <h4 className="mb-2 mt-5 text-sm font-semibold">{t('report_charts')}</h4>
      <div className="space-y-3">
        {charts.map((c, i) => (
          <div key={i} className="grid grid-cols-2 gap-2 rounded-xl border border-slate-100 p-3 md:grid-cols-6 dark:border-slate-800">
            <Field label={t('chart_title')} className="col-span-2"><Input value={c.title} onChange={(e) => upd(i, { title: e.target.value })} /></Field>
            <Field label={t('analysis_mode')}><Select value={c.mode} onChange={(e) => upd(i, { mode: e.target.value as ChartSpec['mode'] })}>{['breakdown', 'trend', 'compare', 'value'].map((m) => <option key={m} value={m}>{t(`m_${m}`)}</option>)}</Select></Field>
            <Field label={t('chart_type')}><Select value={c.chart_type} onChange={(e) => upd(i, { chart_type: e.target.value as ChartSpec['chart_type'] })}>{['bar', 'line', 'pie', 'table'].map((m) => <option key={m} value={m}>{t(`c_${m}`)}</option>)}</Select></Field>
            <Field label={t('agg_func')}><Select value={c.agg} onChange={(e) => upd(i, { agg: e.target.value as Agg, field: e.target.value === 'count' ? null : c.field || numeric[0]?.name || null })}>{['count', 'sum', 'avg', 'min', 'max'].map((a) => <option key={a} value={a}>{t(`agg_${a}`)}</option>)}</Select></Field>
            <Field label={t('field')}><Select value={c.field || ''} disabled={c.agg === 'count'} onChange={(e) => upd(i, { field: e.target.value || null })}><option value="">*</option>{numeric.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}</Select></Field>
            {c.mode === 'breakdown' || c.mode === 'compare' ? (
              <Field label={t('group_field')} className="col-span-2"><Select value={c.group_field || ''} onChange={(e) => upd(i, { group_field: e.target.value || null })}><option value="">—</option>{groups.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}</Select></Field>
            ) : c.mode === 'trend' ? (
              <Field label={t('granularity')} className="col-span-2"><Select value={c.granularity} onChange={(e) => upd(i, { granularity: e.target.value })}>{['day', 'week', 'month', 'quarter', 'year'].map((g) => <option key={g} value={g}>{t(`g_${g}`)}</option>)}</Select></Field>
            ) : <div className="col-span-2" />}
            <div className="col-span-2 flex items-end justify-end md:col-span-4">
              <Button variant="ghost" onClick={() => setCharts(charts.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4 text-rose-500" /></Button>
            </div>
          </div>
        ))}
        <Button variant="secondary" onClick={() => setCharts([...charts, blankChart()])}><Plus className="h-4 w-4" />{t('add_chart')}</Button>
      </div>
      <label className="mt-4 flex items-center gap-2 text-sm"><input type="checkbox" checked={includeRecords} onChange={(e) => setIncludeRecords(e.target.checked)} />{t('include_records')}</label>
      <div className="mt-3"><ErrorBox error={err} /></div>
    </Modal>
  );
}
