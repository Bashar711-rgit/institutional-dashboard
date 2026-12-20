import clsx from 'clsx';
import { ArrowDown, ArrowUp } from 'lucide-react';
import type { ReactNode } from 'react';
import { useI18n } from '@/lib/i18n';
import { Button, Empty } from './ui';

export interface Col<T> {
  key: string;
  label: ReactNode;
  render?: (row: T) => ReactNode;
  className?: string;
  sortable?: boolean;
}

export default function DataTable<T extends object>({
  columns, rows, sortBy, sortDir, onSort, page, pageSize, total, onPage, rowKey, dense,
}: {
  columns: Col<T>[]; rows: T[]; sortBy?: string | null; sortDir?: 'asc' | 'desc'; onSort?: (key: string) => void;
  page?: number; pageSize?: number; total?: number; onPage?: (p: number) => void; rowKey?: (r: T, i: number) => string | number; dense?: boolean;
}) {
  const { t } = useI18n();
  const pages = total && pageSize ? Math.max(1, Math.ceil(total / pageSize)) : 1;
  return (
    <div>
      <div className="overflow-x-auto rounded-xl border border-slate-100 dark:border-slate-800">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className={clsx('whitespace-nowrap px-3 py-2.5 text-start font-semibold', c.className)}>
                  {c.sortable && onSort ? (
                    <button type="button" className="inline-flex items-center gap-1 hover:text-brand-700" onClick={() => onSort(c.key)}>
                      {c.label}
                      {sortBy === c.key && (sortDir === 'desc' ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
                    </button>
                  ) : c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((r, i) => (
              <tr key={rowKey ? rowKey(r, i) : i} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                {columns.map((c) => (
                  <td key={c.key} className={clsx('whitespace-nowrap px-3 text-slate-700 dark:text-slate-200', dense ? 'py-1.5' : 'py-2.5', c.className)}>
                    {c.render ? c.render(r) : formatCell((r as Record<string, unknown>)[c.key])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && <Empty />}
      </div>
      {onPage && total !== undefined && pages > 1 && (
        <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
          <span>{t('page')} {page} {t('of')} {pages} — {total.toLocaleString()} {t('rows')}</span>
          <div className="flex gap-2">
            <Button variant="secondary" disabled={(page ?? 1) <= 1} onClick={() => onPage((page ?? 1) - 1)}>{t('previous')}</Button>
            <Button variant="secondary" disabled={(page ?? 1) >= pages} onClick={() => onPage((page ?? 1) + 1)}>{t('next')}</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function formatCell(v: unknown): ReactNode {
  if (v === null || v === undefined || v === '') return <span className="text-slate-300">—</span>;
  if (typeof v === 'boolean') return v ? '✓' : '✗';
  if (typeof v === 'number') return <span className="tabular-nums">{Number.isInteger(v) ? v.toLocaleString('en-US') : v.toLocaleString('en-US', { maximumFractionDigits: 4 })}</span>;
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}
