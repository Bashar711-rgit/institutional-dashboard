import { Plus, Trash2 } from 'lucide-react';
import type { Column, Filter } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Button, Input, Select } from './ui';

const OPS_BY_TYPE: Record<string, string[]> = {
  numeric: ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'between', 'is_null', 'not_null'],
  datetime: ['eq', 'gt', 'gte', 'lt', 'lte', 'between', 'is_null', 'not_null'],
  category: ['eq', 'ne', 'in', 'contains', 'is_null', 'not_null'],
  boolean: ['eq', 'ne', 'is_null', 'not_null'],
  text: ['eq', 'ne', 'contains', 'is_null', 'not_null'],
};

export function opsFor(dtype: string | undefined) {
  return OPS_BY_TYPE[dtype || 'text'] || OPS_BY_TYPE.text;
}

/** Normalises a UI filter into the API shape (numbers for numeric fields, arrays for between/in). */
export function normalizeFilter(f: Filter, dtype?: string): Filter {
  const num = (v: unknown) => (v === '' || v === undefined || v === null ? v : Number(v));
  if (f.op === 'is_null' || f.op === 'not_null') return { field: f.field, op: f.op };
  if (f.op === 'between') {
    const arr = Array.isArray(f.value) ? f.value : ['', ''];
    return { field: f.field, op: f.op, value: dtype === 'numeric' ? arr.map(num) : arr };
  }
  if (f.op === 'in') {
    const arr = Array.isArray(f.value) ? f.value : String(f.value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    return { field: f.field, op: f.op, value: arr };
  }
  if (dtype === 'numeric') return { ...f, value: num(f.value) };
  if (dtype === 'boolean') return { ...f, value: f.value === true || f.value === 'true' };
  return f;
}

export function isComplete(f: Filter): boolean {
  if (!f.field) return false;
  if (f.op === 'is_null' || f.op === 'not_null') return true;
  if (f.op === 'between') return Array.isArray(f.value) && f.value.every((v) => v !== '' && v !== undefined);
  return f.value !== '' && f.value !== undefined && f.value !== null;
}

export default function FilterBuilder({ columns, value, onChange, distinct }: {
  columns: Column[]; value: Filter[]; onChange: (f: Filter[]) => void; distinct?: Record<string, string[]>;
}) {
  const { t } = useI18n();
  const update = (i: number, patch: Partial<Filter>) => onChange(value.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  return (
    <div className="space-y-2">
      {value.map((f, i) => {
        const col = columns.find((c) => c.name === f.field);
        const dtype = col?.dtype;
        const inputType = dtype === 'numeric' ? 'number' : dtype === 'datetime' ? 'date' : 'text';
        const options = distinct?.[f.field];
        return (
          <div key={i} className="grid grid-cols-12 items-center gap-2">
            <Select className="col-span-12 sm:col-span-4" value={f.field} aria-label={t('field')}
              onChange={(e) => update(i, { field: e.target.value, op: opsFor(columns.find((c) => c.name === e.target.value)?.dtype)[0], value: '' })}>
              {columns.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </Select>
            <Select className="col-span-5 sm:col-span-3" value={f.op} aria-label="operator"
              onChange={(e) => update(i, { op: e.target.value, value: e.target.value === 'between' ? ['', ''] : '' })}>
              {opsFor(dtype).map((o) => <option key={o} value={o}>{t(`op_${o}`)}</option>)}
            </Select>
            <div className="col-span-6 sm:col-span-4">
              {f.op === 'is_null' || f.op === 'not_null' ? null : f.op === 'between' ? (
                <div className="flex gap-1">
                  <Input type={inputType} value={String((f.value as unknown[])?.[0] ?? '')} onChange={(e) => update(i, { value: [e.target.value, (f.value as unknown[])?.[1] ?? ''] })} />
                  <Input type={inputType} value={String((f.value as unknown[])?.[1] ?? '')} onChange={(e) => update(i, { value: [(f.value as unknown[])?.[0] ?? '', e.target.value] })} />
                </div>
              ) : dtype === 'boolean' ? (
                <Select value={String(f.value ?? '')} onChange={(e) => update(i, { value: e.target.value })}>
                  <option value="">—</option><option value="true">{t('yes')}</option><option value="false">{t('no')}</option>
                </Select>
              ) : options && (f.op === 'eq' || f.op === 'ne') ? (
                <Select value={String(f.value ?? '')} onChange={(e) => update(i, { value: e.target.value })}>
                  <option value="">—</option>
                  {options.map((o) => <option key={o} value={o}>{o}</option>)}
                </Select>
              ) : (
                <Input type={f.op === 'in' ? 'text' : inputType} placeholder={f.op === 'in' ? 'a, b, c' : ''}
                  value={Array.isArray(f.value) ? f.value.join(', ') : String(f.value ?? '')} onChange={(e) => update(i, { value: e.target.value })} />
              )}
            </div>
            <button type="button" className="col-span-1 rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={t('delete')}
              onClick={() => onChange(value.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
          </div>
        );
      })}
      <Button type="button" variant="secondary" disabled={!columns.length}
        onClick={() => onChange([...value, { field: columns[0]?.name ?? '', op: opsFor(columns[0]?.dtype)[0], value: '' }])}>
        <Plus className="h-4 w-4" /> {t('add_filter')}
      </Button>
    </div>
  );
}

export function prepareFilters(filters: Filter[], columns: Column[]): Filter[] {
  return filters.filter(isComplete).map((f) => normalizeFilter(f, columns.find((c) => c.name === f.field)?.dtype));
}
