import clsx from 'clsx';
import { AlertTriangle, Database, Gauge, Layers, ShieldCheck, TrendingDown, TrendingUp, Minus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Chart from '@/components/Chart';
import DataTable from '@/components/DataTable';
import { Badge, Card, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, StatCard } from '@/components/ui';
import { api, type BreakdownItem, type Filter, type KPI, type TrendResult } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtCompact, fmtNumber, pct } from '@/lib/format';
import { useDataset } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';

interface Summary {
  stats: {
    total_records: number; datasets: number; kpis: number; avg_quality: number | null; active_alerts: number; synthetic: boolean;
    performance: { on_target: number; critical: number; below_target: number; evaluated: number };
  };
  kpis: KPI[];
  charts: null | {
    error?: string; kpi_id: number; kpi_name: string; dataset_id: number; group_field: string | null; pie_field: string | null;
    time_field: string | null; range: { from: string | null; to: string | null };
    trend?: TrendResult; previous_trend?: TrendResult; yoy?: TrendResult; breakdown?: BreakdownItem[]; distribution?: BreakdownItem[];
    comparison?: KPI['comparison'];
  };
  datasets: { id: number; name: string; is_synthetic: boolean }[];
}

const PERIODS = ['all', 'year', 'quarter', 'month', 'last_90_days', 'last_30_days', 'custom'] as const;

export function statusTone(s?: string) {
  return s === 'on_target' ? 'green' : s === 'critical' ? 'red' : s === 'below_target' ? 'amber' : 'slate';
}

export default function Dashboard() {
  const { t, lang } = useI18n();
  const { session, switchOrg } = useAuth();
  const nav = useNavigate();
  const [period, setPeriod] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [datasetId, setDatasetId] = useState<number | ''>('');
  const [kpiType, setKpiType] = useState('');
  const [kpiId, setKpiId] = useState<number | ''>('');
  const [catField, setCatField] = useState('');
  const [catValue, setCatValue] = useState('');
  const [granularity, setGranularity] = useState('month');
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [drill, setDrill] = useState<{ field: string; value: string; filters: Filter[] } | null>(null);
  const orgId = session?.current_org.id;

  useEffect(() => { setDatasetId(''); setKpiId(''); setCatField(''); setCatValue(''); }, [orgId]);

  useEffect(() => {
    if (period === 'custom' && !(dateFrom && dateTo)) return;
    let alive = true;
    setLoading(true);
    setError(null);
    api<Summary>('/api/dashboard/summary', {
      body: {
        dataset_id: datasetId || null, kpi_id: kpiId || null, kpi_type: kpiType || null,
        period: period === 'custom' ? null : period,
        date_from: period === 'custom' ? dateFrom : null, date_to: period === 'custom' ? dateTo : null,
        category_field: catField || null, category_value: catValue || null, granularity,
      },
    }).then((d) => alive && setData(d)).catch((e) => alive && setError(e)).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [orgId, period, dateFrom, dateTo, datasetId, kpiType, kpiId, catField, catValue, granularity]);

  const charts = data?.charts;
  const focusDs = useDataset(charts?.dataset_id);
  const catColumns = useMemo(() => (focusDs?.columns || []).filter((c) => c.dtype === 'category' || c.dtype === 'boolean'), [focusDs]);
  const focusKpi = data?.kpis.find((k) => k.id === charts?.kpi_id);
  const kpiTypes = useMemo(() => Array.from(new Set((data?.kpis || []).map((k) => k.kpi_type))), [data]);

  const openDrill = (field: string | null, value: string) => {
    if (!field || !focusKpi || value === '__other__') return;
    const filters: Filter[] = [...(focusKpi.filters || []), { field, op: 'eq', value }];
    if (catField && catValue && catField !== field) filters.push({ field: catField, op: 'eq', value: catValue });
    setDrill({ field, value, filters });
  };

  const s = data?.stats;
  const cmp = charts?.comparison;
  return (
    <div className="space-y-5">
      <PageHeader title={t('nav_dashboard')} subtitle={session?.current_org.name}
        actions={s?.synthetic ? <Badge tone="violet">{t('demo_badge')}</Badge> : undefined} />
      {s?.synthetic && <p className="-mt-3 text-xs text-slate-500">{t('demo_notice')}</p>}

      {/* Filters */}
      <Card bodyClass="p-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
          {session && session.organizations.length > 1 && (
            <Field label={t('organization')}>
              <Select value={orgId} onChange={(e) => switchOrg(Number(e.target.value))}>
                {session.organizations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </Select>
            </Field>
          )}
          <Field label={t('period')}>
            <Select value={period} onChange={(e) => setPeriod(e.target.value)}>
              {PERIODS.map((p) => <option key={p} value={p}>{t(`p_${p}`)}</option>)}
            </Select>
          </Field>
          {period === 'custom' && (
            <>
              <Field label={t('from')}><Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} /></Field>
              <Field label={t('to')}><Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} /></Field>
            </>
          )}
          <Field label={t('data_source')}>
            <Select value={datasetId} onChange={(e) => { setDatasetId(e.target.value ? Number(e.target.value) : ''); setKpiId(''); setCatField(''); setCatValue(''); }}>
              <option value="">{t('all')}</option>
              {data?.datasets.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </Field>
          <Field label={t('kpi_type')}>
            <Select value={kpiType} onChange={(e) => { setKpiType(e.target.value); setKpiId(''); }}>
              <option value="">{t('all')}</option>
              {kpiTypes.map((k) => <option key={k} value={k}>{t(`kt_${k}`)}</option>)}
            </Select>
          </Field>
          <Field label={t('focus_kpi')}>
            <Select value={kpiId || charts?.kpi_id || ''} onChange={(e) => { setKpiId(Number(e.target.value)); setCatField(''); setCatValue(''); }}>
              {data?.kpis.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
            </Select>
          </Field>
          <Field label={t('category')}>
            <Select value={catField} onChange={(e) => { setCatField(e.target.value); setCatValue(''); }}>
              <option value="">{t('all')}</option>
              {catColumns.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </Select>
          </Field>
          {catField && (
            <Field label={catField}>
              <Select value={catValue} onChange={(e) => setCatValue(e.target.value)}>
                <option value="">{t('all')}</option>
                {(focusDs?.distinct_values?.[catField] || []).map((v) => <option key={v} value={v}>{v}</option>)}
              </Select>
            </Field>
          )}
          <Field label={t('granularity')}>
            <Select value={granularity} onChange={(e) => setGranularity(e.target.value)}>
              {['day', 'week', 'month', 'quarter', 'year'].map((g) => <option key={g} value={g}>{t(`g_${g}`)}</option>)}
            </Select>
          </Field>
        </div>
      </Card>

      <ErrorBox error={error} />
      {loading && !data ? <Spinner /> : data && (
        <div className={clsx('space-y-5 transition-opacity', loading && 'opacity-60')}>
          {/* Stat cards */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <StatCard label={t('total_records')} value={fmtCompact(s!.total_records, lang)} sub={fmtNumber(s!.total_records, lang, 0)} icon={<Layers className="h-5 w-5" />} onClick={() => nav('/sources')} />
            <StatCard label={t('data_sources')} value={s!.datasets} icon={<Database className="h-5 w-5" />} tone="violet" onClick={() => nav('/sources')} />
            <StatCard label={t('kpi_count')} value={s!.kpis} icon={<Gauge className="h-5 w-5" />} tone="green" onClick={() => nav('/kpis')} />
            <StatCard label={t('avg_quality')} value={s!.avg_quality === null ? '—' : `${s!.avg_quality}/100`} icon={<ShieldCheck className="h-5 w-5" />} tone="amber" onClick={() => nav('/quality')} />
            <StatCard label={t('active_alerts')} value={s!.active_alerts} icon={<AlertTriangle className="h-5 w-5" />} tone={s!.active_alerts ? 'red' : 'green'} onClick={() => nav('/alerts')} />
          </div>

          {/* KPI cards with change vs previous period */}
          <Card title={t('performance_summary')} actions={
            <div className="flex flex-wrap gap-1.5 text-xs">
              <Badge tone="green">{t('on_target')}: {s!.performance.on_target}</Badge>
              <Badge tone="amber">{t('below_target')}: {s!.performance.below_target}</Badge>
              <Badge tone="red">{t('critical')}: {s!.performance.critical}</Badge>
            </div>}>
            {data.kpis.length === 0 ? <p className="text-sm text-slate-400">{t('no_data')}</p> : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {data.kpis.map((k) => {
                  const ch = k.comparison?.change_pct;
                  const good = ch == null ? null : (k.direction === 'lower_better' ? ch < 0 : ch > 0);
                  return (
                    <button type="button" key={k.id} onClick={() => setKpiId(k.id)}
                      className={clsx('rounded-xl border p-4 text-start transition hover:border-brand-300', k.id === charts?.kpi_id ? 'border-brand-400 bg-brand-50/50 dark:bg-brand-950/40' : 'border-slate-100 dark:border-slate-800')}>
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-medium text-slate-600 dark:text-slate-300">{k.name}</span>
                        <Badge tone={statusTone(k.status)}>{t(k.status === 'no_data' ? 'no_data_status' : k.status || 'normal')}</Badge>
                      </div>
                      <div className="mt-2 text-2xl font-bold tabular-nums">{fmtNumber(k.value, lang)} <span className="text-sm font-normal text-slate-400">{k.unit}</span></div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                        {k.target_value != null && <span>{t('target')}: {fmtNumber(k.target_value, lang)}</span>}
                        {k.comparison ? (
                          <span className={clsx('inline-flex items-center gap-0.5 font-medium', good == null ? 'text-slate-400' : good ? 'text-emerald-600' : 'text-rose-600')}>
                            {ch == null ? <Minus className="h-3 w-3" /> : ch >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                            {pct(ch)} {t('vs_previous')}
                          </span>
                        ) : <span className="text-slate-400">{k.dataset_name}</span>}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>

          {charts?.error && <ErrorBox error={{ code: charts.error }} />}
          {charts && !charts.error && (
            <>
              <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
                <Card title={`${t('trend_chart')} — ${charts.kpi_name}`} className="xl:col-span-2">
                  {charts.trend ? (
                    <Chart kind="area" categories={charts.trend.periods}
                      series={charts.trend.series.map((x) => ({ name: charts.kpi_name, data: x.values }))} height={300} />
                  ) : <p className="text-sm text-slate-400">{t('no_data')}</p>}
                </Card>
                <Card title={`${t('distribution_chart')}${charts.pie_field ? ` — ${charts.pie_field}` : ''}`}>
                  {charts.distribution?.length ? (
                    <Chart kind="pie" categories={charts.distribution.map((i) => (i.key === '__other__' ? '…' : i.key))}
                      series={[{ name: t('rows'), data: charts.distribution.map((i) => i.value) }]} height={300}
                      onSelect={(c) => openDrill(charts.pie_field, c)} />
                  ) : <p className="text-sm text-slate-400">{t('no_data')}</p>}
                </Card>
              </div>
              <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
                <Card title={`${t('category_chart')}${charts.group_field ? ` — ${charts.group_field}` : ''}`} actions={<span className="text-xs text-slate-400">{t('drilldown_hint')}</span>}>
                  {charts.breakdown?.length ? (
                    <Chart kind="hbar" categories={charts.breakdown.map((i) => (i.key === '__other__' ? '…' : i.key))}
                      series={[{ name: charts.kpi_name, data: charts.breakdown.map((i) => i.value) }]} height={Math.max(260, charts.breakdown.length * 30)}
                      onSelect={(c) => openDrill(charts.group_field, c)} />
                  ) : <p className="text-sm text-slate-400">{t('no_data')}</p>}
                </Card>
                <Card title={charts.yoy ? t('yoy') : t('period_comparison')}>
                  {charts.yoy && charts.yoy.series.length > 0 ? (
                    <Chart kind="bar" categories={charts.yoy.periods.map((m) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en', { month: 'short' }).format(new Date(2024, Number(m) - 1, 1)))}
                      series={charts.yoy.series.map((x) => ({ name: String(x.name), data: x.values }))} height={300} />
                  ) : cmp && charts.trend && charts.previous_trend ? (
                    <>
                      <div className="mb-3 grid grid-cols-3 gap-2 text-center text-sm">
                        <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-800"><div className="text-xs text-slate-500">{t('current_period')}</div><div className="font-bold">{fmtNumber(cmp.current.value, lang)}</div><div className="text-[11px] text-slate-400">{cmp.current.from} → {cmp.current.to}</div></div>
                        <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-800"><div className="text-xs text-slate-500">{t('previous_period')}</div><div className="font-bold">{fmtNumber(cmp.previous.value, lang)}</div><div className="text-[11px] text-slate-400">{cmp.previous.from} → {cmp.previous.to}</div></div>
                        <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-800"><div className="text-xs text-slate-500">{t('change')}</div><div className="font-bold">{pct(cmp.change_pct)}</div></div>
                      </div>
                      <Chart kind="line" categories={charts.trend.periods.map((_, i) => i + 1)}
                        series={[{ name: t('current_period'), data: charts.trend.series[0]?.values || [] },
                          { name: t('previous_period'), data: charts.previous_trend.series[0]?.values || [], dashed: true }]} height={230} />
                    </>
                  ) : <p className="text-sm text-slate-400">{t('no_data')}</p>}
                </Card>
              </div>
            </>
          )}
        </div>
      )}
      {drill && charts && <DrillModal datasetId={charts.dataset_id} drill={drill} timeField={charts.time_field} range={charts.range} onClose={() => setDrill(null)} />}
    </div>
  );
}

export function DrillModal({ datasetId, drill, timeField, range, onClose }: {
  datasetId: number; drill: { field: string; value: string; filters: Filter[] }; timeField: string | null;
  range?: { from: string | null; to: string | null }; onClose: () => void;
}) {
  const { t } = useI18n();
  const [page, setPage] = useState(1);
  const [res, setRes] = useState<{ total: number; rows: Record<string, unknown>[] } | null>(null);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    api<{ total: number; rows: Record<string, unknown>[] }>('/api/analytics/query', {
      body: { dataset_id: datasetId, mode: 'records', filters: drill.filters, page, page_size: 25, time_field: timeField,
        date_from: range?.from || null, date_to: range?.to || null },
    }).then(setRes).catch(setErr);
  }, [datasetId, drill, page, timeField, range]);
  const cols = res?.rows[0] ? Object.keys(res.rows[0]).map((k) => ({ key: k, label: k })) : [];
  return (
    <Modal open onClose={onClose} wide title={`${t('drilldown')}: ${drill.field} = ${drill.value}`}>
      <ErrorBox error={err} />
      {!res ? <Spinner /> : <DataTable columns={cols} rows={res.rows} dense page={page} pageSize={25} total={res.total} onPage={setPage} />}
    </Modal>
  );
}
