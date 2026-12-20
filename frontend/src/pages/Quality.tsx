import { CheckCircle2, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Chart from '@/components/Chart';
import DataTable from '@/components/DataTable';
import { Badge, Card, ErrorBox, Field, PageHeader, Select, Spinner, StatCard } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtNumber } from '@/lib/format';
import { useDatasets } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { qualityTone } from './DataSources';

export interface QualityColumn {
  name: string; dtype: string; missing: number; missing_pct: number; unique: number; outliers: number; inconsistent: number;
  score: number; issues: { type: string; count: number }[]; stats?: Record<string, number | string>; top_values?: { value: string; count: number }[];
}
export interface QualityReport {
  rows: number; columns_count: number; missing_cells: number; missing_pct: number; duplicate_rows: number; duplicate_pct: number;
  outliers: number; outlier_pct: number; inconsistent_cells: number; score: number;
  consistency_checks: { check: string; column: string | null; count: number; passed: boolean }[];
  dimensions: { completeness: number; uniqueness: number; validity: number; consistency: number }; columns: QualityColumn[];
  generated_at: string;
}

export default function Quality() {
  const { t, lang } = useI18n();
  const [params, setParams] = useSearchParams();
  const { items, loading } = useDatasets();
  const selected = Number(params.get('dataset')) || items[0]?.id;
  const [report, setReport] = useState<QualityReport | null>(null);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    if (!selected) return;
    setReport(null);
    setErr(null);
    api<{ report: QualityReport }>(`/api/datasets/${selected}/quality`).then((r) => setReport(r.report)).catch(setErr);
  }, [selected]);

  return (
    <div className="space-y-5">
      <PageHeader title={t('quality_report')} subtitle={t('score_formula')} actions={
        <Field label={t('data_source')} className="min-w-[16rem]">
          <Select value={selected || ''} onChange={(e) => setParams({ dataset: e.target.value })}>
            {items.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>} />
      <ErrorBox error={err} />
      {(loading || (selected && !report && !err)) && <Spinner />}
      {!loading && !items.length && <p className="text-sm text-slate-400">{t('no_data')}</p>}
      {report && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatCard label={t('quality_score')} value={<span className={qualityTone(report.score) === 'green' ? 'text-emerald-600' : qualityTone(report.score) === 'amber' ? 'text-amber-600' : 'text-rose-600'}>{report.score}</span>} sub="/ 100" tone={qualityTone(report.score) === 'red' ? 'red' : qualityTone(report.score) === 'amber' ? 'amber' : 'green'} />
            <StatCard label={t('row_count')} value={fmtNumber(report.rows, lang, 0)} sub={`${report.columns_count} ${t('columns')}`} />
            <StatCard label={t('missing_values')} value={fmtNumber(report.missing_cells, lang, 0)} sub={`${report.missing_pct}%`} tone="amber" />
            <StatCard label={t('duplicates')} value={fmtNumber(report.duplicate_rows, lang, 0)} sub={`${report.duplicate_pct}%`} tone="violet" />
            <StatCard label={t('outliers')} value={fmtNumber(report.outliers, lang, 0)} sub={`${report.outlier_pct}%`} tone="red" />
            <StatCard label={t('inconsistent')} value={fmtNumber(report.inconsistent_cells, lang, 0)} tone="blue" />
          </div>
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <Card title={t('quality_score')}>
              <Chart kind="bar" categories={[t('completeness'), t('uniqueness'), t('validity'), t('consistency')]}
                series={[{ name: '%', data: [report.dimensions.completeness, report.dimensions.uniqueness, report.dimensions.validity, report.dimensions.consistency] }]}
                height={260} valueSuffix="%" />
            </Card>
            <Card title={`${t('missing_pct')} / ${t('outliers')}`} className="xl:col-span-2">
              <Chart kind="bar" categories={report.columns.map((c) => c.name)}
                series={[{ name: t('missing'), data: report.columns.map((c) => c.missing) }, { name: t('outliers'), data: report.columns.map((c) => c.outliers) },
                  { name: t('inconsistent'), data: report.columns.map((c) => c.inconsistent) }]} height={260} />
            </Card>
          </div>
          <Card title={t('consistency_checks')}>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {report.consistency_checks.map((c, i) => (
                <div key={i} className="flex items-center gap-3 rounded-xl border border-slate-100 px-3 py-2.5 text-sm dark:border-slate-800">
                  {c.passed ? <CheckCircle2 className="h-5 w-5 text-emerald-500" /> : <XCircle className="h-5 w-5 text-rose-500" />}
                  <div className="min-w-0">
                    <div className="font-medium">{t(`chk_${c.check}`)}</div>
                    <div className="text-xs text-slate-500">{c.passed ? t('passed') : `${c.column ?? ''} — ${c.count}`}</div>
                  </div>
                </div>
              ))}
            </div>
          </Card>
          <Card title={t('column_quality')} bodyClass="p-0 sm:p-5">
            <DataTable<QualityColumn> rows={report.columns} rowKey={(c) => c.name} columns={[
              { key: 'name', label: t('name'), render: (c) => <span className="font-medium">{c.name}</span> },
              { key: 'dtype', label: t('type'), render: (c) => <Badge tone="blue">{t(`dtype_${c.dtype}`)}</Badge> },
              { key: 'missing', label: t('missing'), render: (c) => `${c.missing} (${c.missing_pct}%)` },
              { key: 'unique', label: t('unique') },
              { key: 'outliers', label: t('outliers') },
              { key: 'inconsistent', label: t('inconsistent') },
              { key: 'stats', label: t('stats'), render: (c) => <span className="text-xs text-slate-500">{c.stats ? Object.entries(c.stats).map(([k, v]) => `${k}: ${typeof v === 'number' ? fmtNumber(v, lang) : v}`).join(' · ') : c.top_values ? c.top_values.slice(0, 3).map((v) => `${v.value} (${v.count})`).join(' · ') : '—'}</span> },
              { key: 'issues', label: t('issues'), render: (c) => c.issues.length ? <div className="flex flex-wrap gap-1">{c.issues.map((i) => <Badge key={i.type} tone="amber">{t(`chk_${i.type}`)}: {i.count}</Badge>)}</div> : <Badge tone="green">{t('passed')}</Badge> },
              { key: 'score', label: t('quality_score'), render: (c) => <Badge tone={qualityTone(c.score)}>{c.score}</Badge> },
            ]} />
          </Card>
        </>
      )}
    </div>
  );
}
