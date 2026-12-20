import * as echarts from 'echarts';
import { useEffect, useRef } from 'react';
import { useI18n } from '@/lib/i18n';
import { useTheme } from '@/lib/theme';
import { fmtCompact, fmtNumber } from '@/lib/format';

export const PALETTE = ['#2a5291', '#3fa796', '#e0a13a', '#c45b6b', '#7a68c4', '#5a9fd6', '#8aa04a', '#d17f3e', '#6b7a8f', '#b5cdea'];

export type ChartKind = 'bar' | 'hbar' | 'line' | 'area' | 'pie';
export interface ChartSeries { name: string; data: (number | null)[]; dashed?: boolean }

interface Props {
  kind: ChartKind;
  categories?: (string | number)[];
  series: ChartSeries[];
  height?: number;
  onSelect?: (category: string, seriesName: string) => void;
  valueSuffix?: string;
}

export function buildOption(p: Props, opts: { rtl: boolean; dark: boolean; lang: 'ar' | 'en' }): echarts.EChartsOption {
  const text = opts.dark ? '#cbd5e1' : '#475569';
  const grid = opts.dark ? '#1e293b' : '#eef2f7';
  const font = '"IBM Plex Sans Arabic", "IBM Plex Sans", sans-serif';
  const fmt = (v: number) => fmtCompact(v, opts.lang);
  const tooltipFmt = (v: unknown) => `${fmtNumber(typeof v === 'number' ? v : Number(v), opts.lang)}${p.valueSuffix ?? ''}`;
  const base: echarts.EChartsOption = {
    color: PALETTE,
    backgroundColor: 'transparent',
    textStyle: { fontFamily: font, color: text },
    animationDuration: 400,
  };
  if (p.kind === 'pie') {
    const s = p.series[0];
    return {
      ...base,
      tooltip: { trigger: 'item', valueFormatter: tooltipFmt },
      legend: { type: 'scroll', bottom: 0, textStyle: { color: text }, align: opts.rtl ? 'right' : 'left' },
      series: [{
        type: 'pie', radius: ['45%', '72%'], center: ['50%', '45%'], itemStyle: { borderRadius: 6, borderColor: opts.dark ? '#0f172a' : '#fff', borderWidth: 2 },
        label: { color: text, formatter: '{d}%' },
        data: (p.categories || []).map((c, i) => ({ name: String(c), value: s?.data[i] ?? 0 })),
      }],
    };
  }
  const horizontal = p.kind === 'hbar';
  const catAxis = {
    type: 'category' as const,
    data: (p.categories || []).map(String),
    inverse: horizontal ? true : opts.rtl,
    axisLabel: { color: text, hideOverlap: (p.categories?.length ?? 0) > 8, interval: (p.categories?.length ?? 0) <= 8 ? 0 : ('auto' as const), ...(horizontal ? { width: 110, overflow: 'truncate' as const } : { width: 90, overflow: 'truncate' as const }) },
    axisLine: { lineStyle: { color: grid } },
    axisTick: { show: false },
  };
  const valAxis = {
    type: 'value' as const,
    inverse: horizontal ? opts.rtl : false,
    position: (!horizontal && opts.rtl ? 'right' : undefined) as 'right' | undefined,
    axisLabel: { color: text, formatter: fmt },
    splitLine: { lineStyle: { color: grid } },
  };
  return {
    ...base,
    tooltip: { trigger: 'axis', valueFormatter: tooltipFmt, axisPointer: { type: p.kind === 'line' || p.kind === 'area' ? 'line' : 'shadow' } },
    legend: p.series.length > 1 ? { top: 0, textStyle: { color: text }, align: opts.rtl ? 'right' : 'left' } : undefined,
    grid: { left: 12, right: 12, top: p.series.length > 1 ? 34 : 12, bottom: 8, containLabel: true },
    xAxis: horizontal ? valAxis : catAxis,
    yAxis: horizontal ? catAxis : valAxis,
    series: p.series.map((s) => ({
      name: s.name,
      type: p.kind === 'line' || p.kind === 'area' ? 'line' : 'bar',
      data: s.data,
      smooth: true,
      showSymbol: (s.data.length || 0) < 40,
      connectNulls: true,
      barMaxWidth: 34,
      itemStyle: { borderRadius: horizontal ? (opts.rtl ? [4, 0, 0, 4] : [0, 4, 4, 0]) : [4, 4, 0, 0] },
      lineStyle: s.dashed ? { type: 'dashed' } : undefined,
      areaStyle: p.kind === 'area' ? { opacity: 0.12 } : undefined,
    })) as echarts.SeriesOption[],
  };
}

export default function Chart(props: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const inst = useRef<echarts.ECharts | null>(null);
  const { dir, lang } = useI18n();
  const { theme } = useTheme();
  const onSelect = useRef(props.onSelect);
  onSelect.current = props.onSelect;

  useEffect(() => {
    if (!ref.current) return;
    const chart = echarts.init(ref.current, undefined, { renderer: 'canvas' });
    inst.current = chart;
    chart.on('click', (params) => {
      const p = params as { name?: string; seriesName?: string };
      if (onSelect.current && p.name !== undefined) onSelect.current(String(p.name), String(p.seriesName ?? ''));
    });
    let raf = 0;
    const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => chart.resize()); });
    ro.observe(ref.current);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
      chart.dispose();
      inst.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = inst.current;
    if (!chart) return;
    chart.setOption(buildOption(props, { rtl: dir === 'rtl', dark: theme === 'dark', lang }), true);
    // Layout may have changed (direction / sidebar / theme): re-measure after paint.
    const id = requestAnimationFrame(() => chart.resize());
    return () => cancelAnimationFrame(id);
  }, [props, dir, theme, lang]);

  return <div ref={ref} style={{ height: props.height ?? 280, width: '100%', cursor: props.onSelect ? 'pointer' : 'default' }} />;
}
