import clsx from 'clsx';
import { CheckCircle2, FileSpreadsheet, UploadCloud } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import DataTable from '@/components/DataTable';
import { Badge, Button, Card, ErrorBox, Field, Input, PageHeader, Spinner, Textarea, useToast } from '@/components/ui';
import { api, upload, type DType } from '@/lib/api';
import { fmtBytes, fmtNumber } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { ImportHistory, qualityTone } from './DataSources';
import type { QualityReport } from './Quality';

const ALLOWED = ['csv', 'xlsx', 'xlsm', 'xls'];

interface Preview {
  file_name: string; file_size: number; file_type: string;
  preview: { columns: { name: string; dtype: DType }[]; rows: Record<string, unknown>[]; row_count: number };
  quality: QualityReport;
}

export default function ImportData() {
  const { t, lang } = useI18n();
  const toast = useToast();
  const nav = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState<'none' | 'preview' | 'save'>('none');
  const [error, setError] = useState<unknown>(null);
  const [maxMb, setMaxMb] = useState(60);
  const [historyKey, setHistoryKey] = useState(0);

  useEffect(() => { api<{ settings: { max_upload_mb: number } }>('/api/settings').then((s) => setMaxMb(s.settings.max_upload_mb)).catch(() => {}); }, []);

  const choose = async (f: File | undefined) => {
    setError(null);
    setPreview(null);
    if (!f) return;
    const ext = f.name.split('.').pop()?.toLowerCase() || '';
    if (!ALLOWED.includes(ext)) { setFile(null); setError({ code: 'unsupported_file_type' }); return; }
    if (f.size > maxMb * 1024 * 1024) { setFile(null); setError({ code: 'file_too_large' }); return; }
    if (f.size === 0) { setFile(null); setError({ code: 'empty_file' }); return; }
    setFile(f);
    setName(f.name.replace(/\.[^.]+$/, ''));
    setBusy('preview');
    try {
      const fd = new FormData();
      fd.append('file', f);
      setPreview(await upload<Preview>('/api/datasets/preview', fd));
    } catch (e) {
      setError(e);
    } finally {
      setBusy('none');
    }
  };

  const save = async () => {
    if (!file) return;
    setBusy('save');
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('name', name.trim());
      fd.append('description', description);
      fd.append('category', category);
      const res = await upload<{ id: number }>('/api/datasets', fd);
      toast(t('import_success'));
      setHistoryKey((k) => k + 1);
      nav(`/quality?dataset=${res.id}`);
    } catch (e) {
      setError(e);
      setHistoryKey((k) => k + 1);
    } finally {
      setBusy('none');
    }
  };

  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); void choose(e.dataTransfer.files?.[0]); };
  const q = preview?.quality;

  return (
    <div className="space-y-5">
      <PageHeader title={t('nav_import')} subtitle={t('upload_title')} />
      <Card>
        <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
          onClick={() => inputRef.current?.click()} role="button" tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && inputRef.current?.click()}
          className={clsx('flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition',
            drag ? 'border-brand-400 bg-brand-50 dark:bg-brand-950' : 'border-slate-200 hover:border-brand-300 dark:border-slate-700')}>
          <UploadCloud className="h-10 w-10 text-brand-500" />
          <p className="mt-3 font-medium">{t('drop_hint')}</p>
          <p className="mt-1 text-xs text-slate-500">{t('supported_types')} {maxMb} MB</p>
          <input ref={inputRef} type="file" className="hidden" accept=".csv,.xlsx,.xlsm,.xls" data-testid="file-input"
            onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
        {file && (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 px-4 py-3 text-sm dark:bg-slate-800">
            <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
            <span className="font-medium">{file.name}</span>
            <span className="text-slate-500">{fmtBytes(file.size)}</span>
            {preview && <Badge tone="blue">{fmtNumber(preview.preview.row_count, lang, 0)} {t('rows')} · {preview.preview.columns.length} {t('columns')}</Badge>}
          </div>
        )}
        <div className="mt-4"><ErrorBox error={error} /></div>
      </Card>

      {busy === 'preview' && <Spinner />}
      {preview && q && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {[[t('quality_score'), <Badge key="s" tone={qualityTone(q.score)}>{q.score}/100</Badge>], [t('missing_values'), `${q.missing_cells} (${q.missing_pct}%)`],
              [t('duplicates'), q.duplicate_rows], [t('outliers'), q.outliers], [t('inconsistent'), q.inconsistent_cells]].map(([a, b], i) => (
              <div key={i} className="rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="text-xs text-slate-500">{a}</div><div className="mt-1 text-lg font-bold">{b}</div>
              </div>
            ))}
          </div>
          <Card title={t('inferred_types')}>
            <div className="flex flex-wrap gap-2">
              {preview.preview.columns.map((c) => <Badge key={c.name} tone="blue">{c.name}: {t(`dtype_${c.dtype}`)}</Badge>)}
            </div>
          </Card>
          <Card title={t('preview_data')} bodyClass="p-0 sm:p-5">
            <DataTable rows={preview.preview.rows} dense columns={preview.preview.columns.map((c) => ({ key: c.name, label: c.name }))} />
          </Card>
          <Card title={t('confirm_import')}>
            <div className="grid gap-4 md:grid-cols-3">
              <Field label={t('dataset_name')}><Input value={name} onChange={(e) => setName(e.target.value)} required /></Field>
              <Field label={`${t('category')} (${t('optional')})`}><Input value={category} onChange={(e) => setCategory(e.target.value)} /></Field>
              <Field label={`${t('description')} (${t('optional')})`} className="md:col-span-3"><Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
            </div>
            <div className="mt-4 flex justify-end">
              <Button onClick={save} loading={busy === 'save'} disabled={!name.trim()}><CheckCircle2 className="h-4 w-4" />{t('confirm_import')}</Button>
            </div>
          </Card>
        </>
      )}
      <ImportHistory refreshKey={historyKey} />
    </div>
  );
}
