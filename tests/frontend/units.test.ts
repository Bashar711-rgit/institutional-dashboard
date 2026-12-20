import { describe, expect, it } from 'vitest';
import { dictionaries, translate } from '@/lib/i18n';
import { isComplete, normalizeFilter, opsFor, prepareFilters } from '@/components/FilterBuilder';
import { buildOption } from '@/components/Chart';
import { fmtBytes, pct } from '@/lib/format';
import { loadSession, saveSession, type Session } from '@/lib/api';

describe('i18n', () => {
  it('Arabic and English dictionaries define the same keys', () => {
    expect(Object.keys(dictionaries.ar).sort()).toEqual(Object.keys(dictionaries.en).sort());
  });
  it('translates and falls back to the key', () => {
    expect(translate('ar', 'nav_dashboard')).toBe('الرئيسية');
    expect(translate('en', 'nav_dashboard')).toBe('Dashboard');
    expect(translate('en', 'missing_key_x')).toBe('missing_key_x');
  });
});

describe('filters', () => {
  it('offers type-appropriate operators', () => {
    expect(opsFor('numeric')).toContain('between');
    expect(opsFor('category')).toContain('in');
    expect(opsFor('category')).not.toContain('gt');
  });
  it('normalises values for the API', () => {
    expect(normalizeFilter({ field: 'a', op: 'gt', value: '5' }, 'numeric')).toEqual({ field: 'a', op: 'gt', value: 5 });
    expect(normalizeFilter({ field: 'a', op: 'between', value: ['1', '9'] }, 'numeric')).toEqual({ field: 'a', op: 'between', value: [1, 9] });
    expect(normalizeFilter({ field: 'c', op: 'in', value: 'x, y' }, 'category')).toEqual({ field: 'c', op: 'in', value: ['x', 'y'] });
    expect(normalizeFilter({ field: 'c', op: 'is_null', value: 'ignored' })).toEqual({ field: 'c', op: 'is_null' });
  });
  it('drops incomplete filters', () => {
    expect(isComplete({ field: 'a', op: 'eq', value: '' })).toBe(false);
    const cols = [{ name: 'a', dtype: 'numeric' as const }];
    expect(prepareFilters([{ field: 'a', op: 'eq', value: '' }, { field: 'a', op: 'lt', value: '3' }], cols)).toEqual([{ field: 'a', op: 'lt', value: 3 }]);
  });
});

describe('charts', () => {
  const props = { kind: 'bar' as const, categories: ['A', 'B'], series: [{ name: 's', data: [1, 2] }] };
  it('mirrors the category axis in RTL', () => {
    const rtl = buildOption(props, { rtl: true, dark: false, lang: 'ar' }) as { xAxis: { inverse: boolean }; yAxis: { position?: string } };
    const ltr = buildOption(props, { rtl: false, dark: false, lang: 'en' }) as { xAxis: { inverse: boolean } };
    expect(rtl.xAxis.inverse).toBe(true);
    expect(rtl.yAxis.position).toBe('right');
    expect(ltr.xAxis.inverse).toBe(false);
  });
  it('builds pie data from categories', () => {
    const opt = buildOption({ ...props, kind: 'pie' }, { rtl: true, dark: true, lang: 'ar' }) as { series: { data: { name: string; value: number }[] }[] };
    expect(opt.series[0].data).toEqual([{ name: 'A', value: 1 }, { name: 'B', value: 2 }]);
  });
});

describe('format & session', () => {
  it('formats bytes and percentages', () => {
    expect(fmtBytes(2048)).toBe('2.0 KB');
    expect(pct(12.345)).toBe('+12.3%');
    expect(pct(null)).toBe('—');
  });
  it('discards expired tokens', () => {
    const mk = (exp: number) => `x.${btoa(JSON.stringify({ exp }))}.y`;
    const base = { user: {}, organizations: [], current_org: { id: 1 }, role: 'viewer', permissions: [] } as unknown as Session;
    saveSession({ ...base, access_token: mk(Math.floor(Date.now() / 1000) + 3600) });
    expect(loadSession()).not.toBeNull();
    saveSession({ ...base, access_token: mk(Math.floor(Date.now() / 1000) - 10) });
    expect(loadSession()).toBeNull();
  });
});
