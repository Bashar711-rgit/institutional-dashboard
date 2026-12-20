import { Download, Play, Save } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import Chart, { type ChartKind } from '@/components/Chart';
import DataTable from '@/components/DataTable';
import FilterBuilder, { prepareFilters } from '@/components/FilterBuilder';
import { Badge, Button, Card, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Tabs, useToast } from '@/components/ui';
import { api, download, type Agg, type BreakdownItem, type Filter, type TrendResult } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtNumber, pct } from '@/lib/format';
import { useDataset, useDatasets } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { DrillModal } from './Dashboard';

type Mode = 'breakdown' | 'trend' | 'compare' | 'records' | 'value';

interface Result extends Partial<TrendResult> {
  mode: Mode; matched_rows: number; total_rows: number; value?: number | null; items?: (BreakdownItem & { current?: number | null; previous?: number | null })[];
  comparison?: { current: { from: string; to: string; value: number | null }; previous: { from: string; to: string; value: number | null }; change_pct: number | null };
  rows?: Record<string, unknown>[]; total?: number; page?: number;
}

export default function Analysis() {
  const { t, lang } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const { items: datasets } = useDatasets();
  const [datasetId, setDatasetId] = useState<number | null>(null);
  const ds = useDataset(datasetId);
  const cols = ds?.columns || [];
  const [mode, setMode] = useState<Mode>('breakdown');
  const [agg, setAgg] = useState<Agg>('count');
  const [field, setField] = useState('');
  const [groupField, setGroupField] = useState('');
  const [seriesField, setSeriesField] = useState('');
  const [timeField, setTimeField] = useState('');
  const [granularity, setGranularity] = useState('month');
  const [chartKind, setChartKind] = useState<ChartKind>('bar');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [prevFrom, setPrevFrom] = useState('');
  const [prevTo, setPrevTo] = useState('');
  const [filters, setFilters] = useState<Filter[]>([]);
  const [columns, setColumns] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(15);
  const [result, setResult] = useState<Result | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [drill, setDrill] = useState<{ field: string; value: string; filters: Filter[] } | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [initFor, setInitFor] = useState<number | null>(null); // dataset whose column defaults are applied

  useEffect(() => { if (!datasetId && datasets.length) setDatasetId(datasets[0].id); }, [datasets, datasetId]);
  useEffect(() => {
    if (!ds) return;
    const cat = ds.columns.find((c) => c.dtype === 'category');
    const date = ds.columns.find((c) => c.dtype === 'datetime');
    setGroupField(cat?.name || ds.columns[0]?.name || '');
    setTimeField(date?.name || '');
    setField(''); setAgg('count'); setFilters([]); setSeriesField(''); setColumns(ds.columns.slice(0, 8).map((c) => c.name));
    if (date && ds.date_bounds?.[date.name]) {
      const [, max] = ds.date_bounds[date.name];
      const end = new Date(max);
      const start = new Date(end.getFullYear(), end.getMonth(), 1);
      const pEnd = new Date(start.getTime() - 86400000);
      const pStart = new Date(pEnd.getFullYear(), pEnd.getMonth(), 1);
      const iso = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
      setDateFrom(''); setDateTo('');
      setPrevFrom(iso(pStart)); setPrevTo(iso(pEnd));
      setCmpDefault([iso(start), max]);
    }
    setResult(null);
    setInitFor(ds.id);
  }, [ds]);
  const [cmpDefault, setCmpDefault] = useState<[string, string] | null>(null);
  useEffect(() => {
    if (mode === 'compare' && cmpDefault && !dateFrom && !dateTo) { setDateFrom(cmpDefault[0]); setDateTo(cmpDefault[1]); }
    if (mode === 'trend') setChartKind((k) => (k === 'pie' || k === 'hbar' ? 'line' : k));
    if (mode === 'breakdown') setChartKind((k) => (k === 'line' ? 'bar' : k));
  }, [mode, cmpDefault, dateFrom, dateTo]);

  const query = useMemo(() => ({
    dataset_id: datasetId, mode, agg, field: field || null, group_field: groupField || null, series_field: seriesField || null,
    time_field: timeField || null, granularity, filters: prepareFilters(filters, cols), date_from: dateFrom || null, date_to: dateTo || null,
    prev_from: prevFrom || null, prev_to: prevTo || null, page, page_size: 50, columns: mode === 'records' ? columns : null, limit,
  }), [datasetId, mode, agg, field, groupField, seriesField, timeField, granularity, filters, cols, dateFrom, dateTo, prevFrom, prevTo, page, columns, limit]);

  const seq = useRef(0);
  const run = async (q = query) => {
    if (!q.dataset_id) return;
    const id = ++seq.current; // ignore responses of superseded queries
    setBusy(true);
    setErr(null);
    try {
      const r = await api<Result>('/api/analytics/query', { body: q });
      if (id === seq.current) setResult(r);
    } catch (e) {
      if (id === seq.current) { setErr(e); setResult(null); }
    } finally {
      if (id === seq.current) setBusy(false);
    }
  };
  // Auto-run when the structure of the query changes (filters are applied with the Run button too).
  useEffect(() => { if (ds && initFor === ds.id) void run(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [initFor, mode, agg, field, groupField, seriesField, timeField, granularity, page, limit]);

  const numeric = cols.filter((c) => c.dtype === 'numeric');
  const groups = cols.filter((c) => c.dtype !== 'numeric' || c.unique_count! <= 50);
  const dates = cols.filter((c) => c.dtype === 'datetime');

  const exportAs = (format: 'csv' | 'xlsx') =>
    download('/api/analytics/export', `analysis.${format}`, { ...query, format, title: ds?.name || 'analysis' }).catch((e) => toast(String(e.code || e), 'err'));

  return (
    <div className="space-y-5">
      <PageHeader title={t('nav_analysis')} actions={result && (
        <>
          {can('export.data') && <><Button variant="secondary" onClick={() => exportAs('csv')}><Download className="h-4 w-4" />{t('export_csv')}</Button>
            <Button variant="secondary" onClick={() => exportAs('xlsx')}><Download className="h-4 w-4" />{t('export_xlsx')}</Button></>}
          {can('reports.manage') && mode !== 'records' && <Button variant="secondary" onClick={() => setSaveOpen(true)}><Save className="h-4 w-4" />{t('save_as_report')}</Button>}
        </>)} />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[360px_1fr]">
        <Card title={t('filters')} className="h-fit">
          <div className="space-y-3">
            <Field label={t('data_source')}>
              <Select value={datasetId ?? ''} onChange={(e) => { setDatasetId(Number(e.target.value)); setPage(1); }}>
                {datasets.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
            </Field>
            <Field label={t('analysis_mode')}>
              <Select value={mode} onChange={(e) => { setMode(e.target.value as Mode); setPage(1); }}>
                {(['breakdown', 'trend', 'compare', 'records', 'value'] as Mode[]).map((m) => <option key={m} value={m}>{t(`m_${m}`)}</option>)}
              </Select>
            </Field>
            {mode !== 'records' && (
              <div className="grid grid-cols-2 gap-2">
                <Field label={t('agg_func')}>
                  <Select value={agg} onChange={(e) => { const a = e.target.value as Agg; setAgg(a); if (a !== 'count' && !field) setField(numeric[0]?.name || ''); }}>
                    {(['count', 'sum', 'avg', 'min', 'max'] as Agg[]).map((a) => <option key={a} value={a}>{t(`agg_${a}`)}</option>)}
                  </Select>
                </Field>
                <Field label={t('field')}>
                  <Select value={field} onChange={(e) => setField(e.target.value)} disabled={agg === 'count'}>
                    <option value="">*</option>{numeric.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                  </Select>
                </Field>
              </div>
            )}
            {(mode === 'breakdown' || mode === 'compare') && (
              <div className="grid grid-cols-2 gap-2">
                <Field label={t('group_field')}>
                  <Select value={groupField} onChange={(e) => setGroupField(e.target.value)}>
                    {mode === 'compare' && <option value="">—</option>}
                    {groups.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                  </Select>
                </Field>
                <Field label={t('limit')}><Input type="number" min={1} max={100} value={limit} onChange={(e) => setLimit(Math.max(1, Number(e.target.value) || 15))} /></Field>
              </div>
            )}
            {(mode === 'trend' || mode === 'compare' || dates.length > 0) && (
              <Field label={t('time_field')}>
                <Select value={timeField} onChange={(e) => setTimeField(e.target.value)}>
                  <option value="">—</option>{dates.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                </Select>
              </Field>
            )}
            {mode === 'trend' && (
              <div className="grid grid-cols-2 gap-2">
                <Field label={t('granularity')}>
                  <Select value={granularity} onChange={(e) => setGranularity(e.target.value)}>
                    {['day', 'week', 'month', 'quarter', 'year'].map((g) => <option key={g} value={g}>{t(`g_${g}`)}</option>)}
                  </Select>
                </Field>
                <Field label={t('series_field')}>
                  <Select value={seriesField} onChange={(e) => setSeriesField(e.target.value)}>
                    <option value="">—</option>{cols.filter((c) => c.dtype === 'category').map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                  </Select>
                </Field>
              </div>
            )}
            {timeField && (
              <div className="grid grid-cols-2 gap-2">
                <Field label={mode === 'compare' ? `${t('current_period')} — ${t('from')}` : t('from')}><Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} /></Field>
                <Field label={t('to')}><Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} /></Field>
              </div>
            )}
            {mode === 'compare' && (
              <div className="grid grid-cols-2 gap-2">
                <Field label={`${t('previous_period')} — ${t('from')}`}><Input type="date" value={prevFrom} onChange={(e) => setPrevFrom(e.target.value)} /></Field>
                <Field label={t('to')}><Input type="date" value={prevTo} onChange={(e) => setPrevTo(e.target.value)} /></Field>
              </div>
            )}
            {(mode === 'breakdown' || mode === 'trend') && (
              <Field label={t('chart_type')}>
                <Tabs value={chartKind} onChange={setChartKind} items={(mode === 'trend' ? ['line', 'area', 'bar'] : ['bar', 'hbar', 'pie', 'line']).map((k) => ({ value: k as ChartKind, label: t(`c_${k === 'hbar' ? 'bar' : k === 'area' ? 'line' : k}`) + (k === 'hbar' ? ' ↔' : k === 'area' ? ' ▨' : '') }))} />
              </Field>
            )}
            {mode === 'records' && (
              <Field label={t('select_columns')}>
                <div className="flex max-h-40 flex-wrap gap-1 overflow-y-auto">
                  {cols.map((c) => (
                    <label key={c.name} className="flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs dark:border-slate-700">
                      <input type="checkbox" checked={columns.includes(c.name)} onChange={(e) => setColumns(e.target.checked ? [...columns, c.name] : columns.filter((x) => x !== c.name))} />{c.name}
                    </label>
                  ))}
                </div>
              </Field>
            )}
            <div>
              <div className="mb-1 text-sm font-medium text-slate-600 dark:text-slate-300">{t('filters')}</div>
              <FilterBuilder columns={cols} value={filters} onChange={setFilters} distinct={ds?.distinct_values} />
            </div>
            <Button className="w-full" onClick={() => { setPage(1); void run({ ...query, page: 1 }); }} loading={busy}><Play className="h-4 w-4" />{t('run')}</Button>
          </div>
        </Card>

        <div className="space-y-5">
          <ErrorBox error={err} />
          {!result && busy && <Spinner />}
          {result && (
            <Card title={t(`m_${result.mode}`)} actions={<Badge tone="blue">{t('matched_rows')}: {fmtNumber(result.matched_rows, lang, 0)} / {fmtNumber(result.total_rows, lang, 0)}</Badge>}>
              {result.mode === 'value' && <div className="py-8 text-center text-5xl font-bold tabular-nums">{fmtNumber(result.value, lang)}</div>}
              {result.mode === 'breakdown' && result.items && (
                <>
                  <Chart kind={chartKind} height={chartKind === 'hbar' ? Math.max(300, result.items.length * 28) : 360}
                    categories={result.items.map((i) => (i.key === '__other__' ? '…' : i.key))}
                    series={[{ name: `${agg.toUpperCase()}(${field || '*'})`, data: result.items.map((i) => i.value) }]}
                    onSelect={(c) => c !== '…' && setDrill({ field: groupField, value: c, filters: [...prepareFilters(filters, cols), { field: groupField, op: 'eq', value: c }] })} />
                  <p className="mt-2 text-xs text-slate-400">{t('drilldown_hint')}</p>
                  <div className="mt-4"><DataTable dense rows={result.items.map((i) => ({ category: i.key, value: i.value }))} columns={[{ key: 'category', label: groupField }, { key: 'value', label: t('value') }]} /></div>
                </>
              )}
              {result.mode === 'trend' && result.periods && result.series && (
                <Chart kind={chartKind} height={380} categories={result.periods} series={result.series.map((s) => ({ name: String(s.name === 'value' ? `${agg.toUpperCase()}(${field || '*'})` : s.name), data: s.values }))} />
              )}
              {result.mode === 'compare' && result.comparison && (
                <>
                  <div className="grid grid-cols-3 gap-3 text-center">
                    {[[t('current_period'), result.comparison.current], [t('previous_period'), result.comparison.previous]].map(([label, p]) => {
                      const per = p as { from: string; to: string; value: number | null };
                      return <div key={String(label)} className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800"><div className="text-xs text-slate-500">{String(label)}</div><div className="mt-1 text-2xl font-bold">{fmtNumber(per.value, lang)}</div><div className="text-xs text-slate-400">{per.from} → {per.to}</div></div>;
                    })}
                    <div className="rounded-2xl bg-slate-50 p-4 dark:bg-slate-800"><div className="text-xs text-slate-500">{t('change')}</div><div className={`mt-1 text-2xl font-bold ${(result.comparison.change_pct ?? 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{pct(result.comparison.change_pct)}</div></div>
                  </div>
                  {result.items && result.items.length > 0 && (
                    <div className="mt-5"><Chart kind="bar" height={340} categories={result.items.map((i) => i.key)}
                      series={[{ name: t('current_period'), data: result.items.map((i) => i.current ?? null) }, { name: t('previous_period'), data: result.items.map((i) => i.previous ?? null) }]} /></div>
                  )}
                </>
              )}
              {result.mode === 'records' && result.rows && (
                <DataTable dense rows={result.rows} page={page} pageSize={50} total={result.total} onPage={setPage}
                  columns={(columns.length ? columns : Object.keys(result.rows[0] || {})).map((c) => ({ key: c, label: c }))} />
              )}
            </Card>
          )}
        </div>
      </div>
      {drill && datasetId && <DrillModal datasetId={datasetId} drill={drill} timeField={timeField || null} range={{ from: dateFrom || null, to: dateTo || null }} onClose={() => setDrill(null)} />}
      {saveOpen && datasetId && (
        <SaveReport onClose={() => setSaveOpen(false)} datasetId={datasetId} filters={prepareFilters(filters, cols)} dateFrom={dateFrom} dateTo={dateTo} timeField={timeField}
          chart={{ title: t(`m_${mode}`), chart_type: chartKind === 'hbar' ? 'bar' : chartKind === 'area' ? 'line' : chartKind, mode: mode === 'records' ? 'breakdown' : mode, agg, field: field || null, group_field: groupField || null, time_field: timeField || null, granularity, limit }} />
      )}
    </div>
  );
}

function SaveReport({ onClose, datasetId, filters, dateFrom, dateTo, timeField, chart }: {
  onClose: () => void; datasetId: number; filters: Filter[]; dateFrom: string; dateTo: string; timeField: string; chart: Record<string, unknown>;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  return (
    <Modal open onClose={onClose} title={t('save_as_report')}
      footer={<><Button variant="secondary" onClick={onClose}>{t('cancel')}</Button><Button loading={busy} disabled={!name.trim()} onClick={async () => {
        setBusy(true);
        try {
          await api('/api/reports', { body: { name, dataset_id: datasetId, config: { kpi_ids: [], charts: [chart], filters, date_from: dateFrom || null, date_to: dateTo || null, time_field: timeField || null } } });
          toast(t('saved')); onClose();
        } catch (e) { setErr(e); } finally { setBusy(false); }
      }}>{t('save')}</Button></>}>
      <Field label={t('name')}><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <div className="mt-3"><ErrorBox error={err} /></div>
    </Modal>
  );
}
