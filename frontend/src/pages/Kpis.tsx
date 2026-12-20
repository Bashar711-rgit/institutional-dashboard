import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import Chart from '@/components/Chart';
import FilterBuilder, { prepareFilters } from '@/components/FilterBuilder';
import { Badge, Button, Card, ConfirmButton, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Textarea, useToast } from '@/components/ui';
import { api, type Agg, type BreakdownItem, type Filter, type KPI } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtNumber, pct } from '@/lib/format';
import { useDataset, useDatasets } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { statusTone } from './Dashboard';

const AGGS: Agg[] = ['sum', 'avg', 'count', 'min', 'max'];
const TYPES = ['operational', 'service', 'quality', 'financial', 'volume'];

type Draft = Omit<KPI, 'id'> & { id?: number };

const empty = (datasetId: number): Draft => ({
  name: '', description: '', kpi_type: 'operational', dataset_id: datasetId, agg_func: 'count', field: null, filters: [],
  group_field: null, time_field: null, target_value: null, threshold_value: null, direction: 'higher_better', unit: '',
});

export default function Kpis() {
  const { t, lang, errMsg } = useI18n();
  const { can, session } = useAuth();
  const toast = useToast();
  const { items: datasets } = useDatasets();
  const [kpis, setKpis] = useState<KPI[] | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const load = useCallback(() => {
    api<KPI[]>('/api/kpis/values', { body: { period: 'all' } }).then(setKpis).catch(setErr);
  }, []);
  useEffect(load, [load, session?.current_org.id]);

  return (
    <div className="space-y-5">
      <PageHeader title={t('nav_kpis')} subtitle={`${kpis?.length ?? 0} ${t('kpi_count')}`}
        actions={can('kpis.manage') && <Button disabled={!datasets.length} onClick={() => setDraft(empty(datasets[0].id))}><Plus className="h-4 w-4" />{t('new_kpi')}</Button>} />
      <ErrorBox error={err} />
      {!kpis ? <Spinner /> : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {kpis.map((k) => (
            <Card key={k.id} title={k.name} actions={<Badge tone={statusTone(k.status)}>{t(k.status === 'no_data' ? 'no_data_status' : k.status || 'normal')}</Badge>}>
              <div className="text-3xl font-bold tabular-nums">{fmtNumber(k.value, lang)} <span className="text-base font-normal text-slate-400">{k.unit}</span></div>
              {k.error && <p className="mt-1 text-xs text-rose-600">{errMsg({ code: k.error })}</p>}
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-slate-500">
                <dt>{t('data_source')}</dt><dd className="truncate text-slate-700 dark:text-slate-300">{k.dataset_name}</dd>
                <dt>{t('agg_func')}</dt><dd className="text-slate-700 dark:text-slate-300">{k.agg_func.toUpperCase()}({k.field || '*'})</dd>
                <dt>{t('target')} / {t('threshold')}</dt><dd className="text-slate-700 dark:text-slate-300">{fmtNumber(k.target_value, lang)} / {fmtNumber(k.threshold_value, lang)}</dd>
                <dt>{t('direction')}</dt><dd className="text-slate-700 dark:text-slate-300">{t(k.direction)}</dd>
                <dt>{t('kpi_type')}</dt><dd className="text-slate-700 dark:text-slate-300">{t(`kt_${k.kpi_type}`)}</dd>
                {k.filters.length > 0 && <><dt>{t('filters')}</dt><dd className="text-slate-700 dark:text-slate-300">{k.filters.map((f) => `${f.field} ${t(`op_${f.op}`)} ${f.value ?? ''}`).join('، ')}</dd></>}
                {k.comparison && <><dt>{t('change')}</dt><dd>{pct(k.comparison.change_pct)}</dd></>}
              </dl>
              {can('kpis.manage') && (
                <div className="mt-4 flex justify-end gap-1 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <Button variant="ghost" onClick={() => setDraft({ ...k })}><Pencil className="h-4 w-4" />{t('edit')}</Button>
                  <ConfirmButton onConfirm={async () => {
                    try { await api(`/api/kpis/${k.id}`, { method: 'DELETE' }); toast(t('deleted')); load(); } catch (e) { toast(errMsg(e), 'err'); }
                  }}><Trash2 className="h-4 w-4 text-rose-500" /></ConfirmButton>
                </div>
              )}
            </Card>
          ))}
          {kpis.length === 0 && <p className="text-sm text-slate-400">{t('no_data')}</p>}
        </div>
      )}
      {draft && <KpiEditor draft={draft} datasets={datasets.map((d) => ({ id: d.id, name: d.name }))} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); toast(t('saved')); load(); }} />}
    </div>
  );
}

function KpiEditor({ draft: initial, datasets, onClose, onSaved }: {
  draft: Draft; datasets: { id: number; name: string }[]; onClose: () => void; onSaved: () => void;
}) {
  const { t, lang } = useI18n();
  const [d, setD] = useState<Draft>(initial);
  const [filters, setFilters] = useState<Filter[]>(initial.filters || []);
  const ds = useDataset(d.dataset_id);
  const cols = ds?.columns || [];
  const numeric = cols.filter((c) => c.dtype === 'numeric');
  const dates = cols.filter((c) => c.dtype === 'datetime');
  const groups = cols.filter((c) => c.dtype === 'category' || c.dtype === 'boolean' || c.dtype === 'text');
  const [preview, setPreview] = useState<{ value: number | null; status: string; breakdown?: BreakdownItem[] } | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));

  const body = () => ({ ...d, filters: prepareFilters(filters, cols), field: d.agg_func === 'count' ? (d.field || null) : d.field });

  useEffect(() => {
    if (!ds || (d.agg_func !== 'count' && !d.field)) { setPreview(null); return; }
    const id = setTimeout(() => {
      api<{ value: number | null; status: string; breakdown?: BreakdownItem[] }>('/api/kpis/preview', { body: body() })
        .then((p) => { setPreview(p); setErr(null); }).catch(setErr);
    }, 350);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, filters, ds]);

  const save = async () => {
    setBusy(true);
    setErr(null);
    try {
      if (d.id) await api(`/api/kpis/${d.id}`, { method: 'PUT', body: body() });
      else await api('/api/kpis', { body: body() });
      onSaved();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const numOrNull = (v: string) => (v === '' ? null : Number(v));

  return (
    <Modal open wide onClose={onClose} title={d.id ? t('edit_kpi') : t('new_kpi')}
      footer={<><Button variant="secondary" onClick={onClose}>{t('cancel')}</Button><Button loading={busy} disabled={!d.name.trim()} onClick={save}>{t('save')}</Button></>}>
      <div className="grid gap-4 md:grid-cols-3">
        <Field label={t('name')} className="md:col-span-2"><Input value={d.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label={t('kpi_type')}>
          <Select value={d.kpi_type} onChange={(e) => set({ kpi_type: e.target.value })}>{TYPES.map((k) => <option key={k} value={k}>{t(`kt_${k}`)}</option>)}</Select>
        </Field>
        <Field label={t('data_source')}>
          <Select value={d.dataset_id} onChange={(e) => { set({ dataset_id: Number(e.target.value), field: null, group_field: null, time_field: null }); setFilters([]); }}>
            {datasets.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </Select>
        </Field>
        <Field label={t('agg_func')}>
          <Select value={d.agg_func} onChange={(e) => set({ agg_func: e.target.value as Agg })}>{AGGS.map((a) => <option key={a} value={a}>{t(`agg_${a}`)}</option>)}</Select>
        </Field>
        <Field label={t('field')}>
          <Select value={d.field || ''} onChange={(e) => set({ field: e.target.value || null })}>
            <option value="">{d.agg_func === 'count' ? '* (rows)' : '—'}</option>
            {(d.agg_func === 'count' ? cols : numeric).map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label={t('group_field')}>
          <Select value={d.group_field || ''} onChange={(e) => set({ group_field: e.target.value || null })}>
            <option value="">—</option>{groups.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label={t('time_field')}>
          <Select value={d.time_field || ''} onChange={(e) => set({ time_field: e.target.value || null })}>
            <option value="">—</option>{dates.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label={t('direction')}>
          <Select value={d.direction} onChange={(e) => set({ direction: e.target.value as Draft['direction'] })}>
            <option value="higher_better">{t('higher_better')}</option><option value="lower_better">{t('lower_better')}</option>
          </Select>
        </Field>
        <Field label={t('target')}><Input type="number" step="any" value={d.target_value ?? ''} onChange={(e) => set({ target_value: numOrNull(e.target.value) })} /></Field>
        <Field label={t('threshold')}><Input type="number" step="any" value={d.threshold_value ?? ''} onChange={(e) => set({ threshold_value: numOrNull(e.target.value) })} /></Field>
        <Field label={t('unit')}><Input value={d.unit} onChange={(e) => set({ unit: e.target.value })} /></Field>
        <Field label={t('description')} className="md:col-span-3"><Textarea rows={2} value={d.description} onChange={(e) => set({ description: e.target.value })} /></Field>
        <div className="md:col-span-3">
          <div className="mb-2 text-sm font-medium text-slate-600 dark:text-slate-300">{t('filters')}</div>
          <FilterBuilder columns={cols} value={filters} onChange={setFilters} distinct={ds?.distinct_values} />
        </div>
      </div>
      <div className="mt-5 rounded-2xl bg-slate-50 p-4 dark:bg-slate-800/60">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium">{t('calc_preview')}</span>
          {preview && <Badge tone={statusTone(preview.status)}>{t(preview.status === 'no_data' ? 'no_data_status' : preview.status)}</Badge>}
        </div>
        <div className="mt-1 text-3xl font-bold tabular-nums">{preview ? fmtNumber(preview.value, lang) : '—'} <span className="text-base font-normal text-slate-400">{d.unit}</span></div>
        {preview?.breakdown && preview.breakdown.length > 0 && (
          <Chart kind="bar" height={200} categories={preview.breakdown.map((b) => b.key)} series={[{ name: d.name || 'KPI', data: preview.breakdown.map((b) => b.value) }]} />
        )}
        <div className="mt-2"><ErrorBox error={err} /></div>
      </div>
    </Modal>
  );
}
