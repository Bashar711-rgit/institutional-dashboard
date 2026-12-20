import { ArrowLeft, ArrowRight, Eye, Search, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import DataTable from '@/components/DataTable';
import { Badge, Button, Card, ConfirmButton, ErrorBox, Input, PageHeader, Spinner, useToast } from '@/components/ui';
import { api, type Dataset } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtBytes, fmtDate, fmtNumber } from '@/lib/format';
import { useDataset, useDatasets } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';

export function qualityTone(score: number) {
  return score >= 95 ? 'green' : score >= 85 ? 'amber' : 'red';
}

export default function DataSources() {
  const { id } = useParams();
  return id ? <DatasetDetail id={Number(id)} /> : <DatasetList />;
}

function DatasetList() {
  const { t, lang, errMsg } = useI18n();
  const { can } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const { items, loading, reload } = useDatasets();
  return (
    <div>
      <PageHeader title={t('nav_sources')} subtitle={`${items.length} ${t('data_sources')} · ${fmtNumber(items.reduce((a, d) => a + d.row_count, 0), lang, 0)} ${t('rows')}`}
        actions={can('datasets.upload') && <Button onClick={() => nav('/import')}><Upload className="h-4 w-4" />{t('nav_import')}</Button>} />
      {loading ? <Spinner /> : (
        <Card bodyClass="p-0 sm:p-5">
          <DataTable<Dataset>
            rowKey={(d) => d.id}
            rows={items}
            columns={[
              { key: 'name', label: t('name'), render: (d) => (
                <div className="flex items-center gap-2">
                  <button className="font-medium text-brand-700 hover:underline dark:text-brand-200" onClick={() => nav(`/sources/${d.id}`)}>{d.name}</button>
                  {d.is_synthetic && <Badge tone="violet">{t('synthetic')}</Badge>}
                </div>) },
              { key: 'file_name', label: t('file_name'), render: (d) => <span className="text-slate-500">{d.file_name} · {d.file_type.toUpperCase()}</span> },
              { key: 'file_size', label: t('file_size'), render: (d) => fmtBytes(d.file_size) },
              { key: 'row_count', label: t('row_count'), render: (d) => fmtNumber(d.row_count, lang, 0) },
              { key: 'column_count', label: t('column_count') },
              { key: 'quality_score', label: t('quality_score'), render: (d) => <Badge tone={qualityTone(d.quality_score)}>{d.quality_score}</Badge> },
              { key: 'created_at', label: t('created_at'), render: (d) => fmtDate(d.created_at, lang) },
              { key: 'actions', label: t('actions'), render: (d) => (
                <div className="flex gap-1">
                  <Button variant="ghost" title={t('view_records')} onClick={() => nav(`/sources/${d.id}`)}><Eye className="h-4 w-4" /></Button>
                  <Button variant="ghost" title={t('nav_quality')} onClick={() => nav(`/quality?dataset=${d.id}`)}><ShieldCheck className="h-4 w-4" /></Button>
                  {can('datasets.delete') && (
                    <ConfirmButton title={t('delete')} onConfirm={async () => {
                      try { await api(`/api/datasets/${d.id}`, { method: 'DELETE' }); toast(t('deleted')); reload(); } catch (e) { toast(errMsg(e), 'err'); }
                    }}><Trash2 className="h-4 w-4 text-rose-500" /></ConfirmButton>
                  )}
                </div>) },
            ]}
          />
        </Card>
      )}
      <ImportHistory />
    </div>
  );
}

interface ImportRow { id: number; dataset_name: string; file_name: string; file_size: number; status: string; rows: number; message: string; duration_ms: number; created_at: string }

export function ImportHistory({ refreshKey = 0 }: { refreshKey?: number }) {
  const { t, lang } = useI18n();
  const { session } = useAuth();
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  useEffect(() => { api<ImportRow[]>('/api/datasets/imports').then(setRows).catch(() => setRows([])); }, [session?.current_org.id, refreshKey]);
  return (
    <Card title={t('import_history')} className="mt-5" bodyClass="p-0 sm:p-5">
      {!rows ? <Spinner /> : (
        <DataTable<ImportRow> rows={rows} rowKey={(r) => r.id} dense columns={[
          { key: 'created_at', label: t('date'), render: (r) => fmtDate(r.created_at, lang, true) },
          { key: 'dataset_name', label: t('name') },
          { key: 'file_name', label: t('file_name') },
          { key: 'file_size', label: t('file_size'), render: (r) => (r.file_size ? fmtBytes(r.file_size) : '—') },
          { key: 'rows', label: t('row_count'), render: (r) => fmtNumber(r.rows, lang, 0) },
          { key: 'status', label: t('status'), render: (r) => <Badge tone={r.status === 'success' ? 'green' : r.status === 'failed' ? 'red' : 'slate'}>{r.status === 'success' ? t('success') : r.status === 'failed' ? t('failed') : t('deleted')}</Badge> },
          { key: 'duration_ms', label: t('duration'), render: (r) => (r.duration_ms ? `${fmtNumber(r.duration_ms, lang, 0)} ms` : '—') },
          { key: 'message', label: t('message'), render: (r) => <span className="text-xs text-slate-500">{r.message}</span> },
        ]} />
      )}
    </Card>
  );
}

function DatasetDetail({ id }: { id: number }) {
  const { t, lang, dir } = useI18n();
  const nav = useNavigate();
  const ds = useDataset(id);
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [res, setRes] = useState<{ total: number; rows: Record<string, unknown>[] } | null>(null);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    const params = new URLSearchParams({ page: String(page), page_size: '25' });
    if (sortBy) { params.set('sort_by', sortBy); params.set('sort_dir', sortDir); }
    if (q) params.set('search', q);
    api<{ total: number; rows: Record<string, unknown>[] }>(`/api/datasets/${id}/records?${params}`).then(setRes).catch(setErr);
  }, [id, page, sortBy, sortDir, q]);
  if (!ds) return err ? <ErrorBox error={err} /> : <Spinner />;
  const Back = dir === 'rtl' ? ArrowRight : ArrowLeft;
  return (
    <div className="space-y-5">
      <PageHeader title={<span className="flex items-center gap-2">{ds.name}{ds.is_synthetic && <Badge tone="violet">{t('synthetic')}</Badge>}</span>}
        subtitle={ds.description}
        actions={<><Button variant="secondary" onClick={() => nav('/sources')}><Back className="h-4 w-4" />{t('back')}</Button>
          <Button variant="secondary" onClick={() => nav(`/quality?dataset=${ds.id}`)}><ShieldCheck className="h-4 w-4" />{t('nav_quality')}</Button></>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {[[t('row_count'), fmtNumber(ds.row_count, lang, 0)], [t('column_count'), ds.column_count], [t('file_size'), fmtBytes(ds.file_size)],
          [t('quality_score'), `${ds.quality_score}/100`], [t('created_at'), fmtDate(ds.created_at, lang)]].map(([a, b]) => (
          <div key={String(a)} className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500">{a}</div><div className="mt-1 text-lg font-bold">{b}</div>
          </div>
        ))}
      </div>
      <Card title={t('columns_schema')}>
        <div className="flex flex-wrap gap-2">
          {ds.columns.map((c) => (
            <div key={c.name} className="rounded-xl border border-slate-100 px-3 py-2 text-sm dark:border-slate-800">
              <div className="font-medium">{c.name}</div>
              <div className="mt-0.5 flex gap-2 text-xs text-slate-500"><Badge tone="blue">{t(`dtype_${c.dtype}`)}</Badge>{t('missing')}: {c.missing_count} · {t('unique')}: {c.unique_count}</div>
            </div>
          ))}
        </div>
      </Card>
      <Card title={t('view_records')} actions={
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setPage(1); setQ(search); }}>
          <Input placeholder={t('search')} value={search} onChange={(e) => setSearch(e.target.value)} className="w-48" />
          <Button variant="secondary" type="submit"><Search className="h-4 w-4" /></Button>
        </form>} bodyClass="p-0 sm:p-5">
        {!res ? <Spinner /> : (
          <DataTable rows={res.rows} dense page={page} pageSize={25} total={res.total} onPage={setPage}
            sortBy={sortBy} sortDir={sortDir}
            onSort={(k) => { if (sortBy === k) setSortDir(sortDir === 'asc' ? 'desc' : 'asc'); else { setSortBy(k); setSortDir('asc'); } setPage(1); }}
            columns={ds.columns.map((c) => ({ key: c.name, label: c.name, sortable: true }))} />
        )}
      </Card>
    </div>
  );
}
