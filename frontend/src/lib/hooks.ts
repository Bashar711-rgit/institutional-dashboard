import { useEffect, useState } from 'react';
import { api, type Dataset, type KPI } from './api';
import { useAuth } from './auth';

/** Datasets of the current organisation (reloads when the org changes). */
export function useDatasets() {
  const { session } = useAuth();
  const [items, setItems] = useState<Dataset[]>([]);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    api<Dataset[]>('/api/datasets').then((d) => alive && setItems(d)).catch(() => alive && setItems([])).finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [session?.current_org.id, version]);
  return { items, loading, reload: () => setVersion((v) => v + 1) };
}

/** Full dataset metadata (columns, distinct category values, date bounds). */
export function useDataset(id: number | null | undefined) {
  const [ds, setDs] = useState<Dataset | null>(null);
  useEffect(() => {
    if (!id) { setDs(null); return; }
    let alive = true;
    api<Dataset>(`/api/datasets/${id}`).then((d) => alive && setDs(d)).catch(() => alive && setDs(null));
    return () => { alive = false; };
  }, [id]);
  return ds;
}

export function useKpis(deps: unknown[] = []) {
  const { session } = useAuth();
  const [items, setItems] = useState<KPI[]>([]);
  useEffect(() => {
    let alive = true;
    api<KPI[]>('/api/kpis').then((d) => alive && setItems(d)).catch(() => alive && setItems([]));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.current_org.id, ...deps]);
  return items;
}
