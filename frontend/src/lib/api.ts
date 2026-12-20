// Thin fetch wrapper: base URL from env, JWT + tenant header, JSON errors -> ApiError.
export const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

const TOKEN_KEY = 'idash.session';

export interface Org { id: number; name: string; sector: string; role: string }
export interface User {
  id: number; username: string; full_name: string; email: string; is_active: boolean;
  is_superadmin: boolean; preferred_lang: string; last_login_at: string | null; role?: string;
}
export interface Session {
  access_token: string; user: User; organizations: Org[]; current_org: Org; role: string; permissions: string[];
}

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    const payload = JSON.parse(atob(s.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (!payload.exp || payload.exp * 1000 < Date.now()) {
      localStorage.removeItem(TOKEN_KEY);
      return null;
    }
    return s;
  } catch {
    return null;
  }
}

export function saveSession(s: Session | null) {
  if (s) localStorage.setItem(TOKEN_KEY, JSON.stringify(s));
  else localStorage.removeItem(TOKEN_KEY);
}

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

function headers(extra?: Record<string, string>): Record<string, string> {
  const h: Record<string, string> = { ...(extra || {}) };
  const s = loadSession();
  if (s) {
    h.Authorization = `Bearer ${s.access_token}`;
    h['X-Org-Id'] = String(s.current_org.id);
  }
  return h;
}

async function handle<T>(res: Response): Promise<T> {
  if (res.status === 401) {
    const body = await res.json().catch(() => ({}));
    if (onUnauthorized && body.detail !== 'invalid_credentials') onUnauthorized();
    throw new ApiError(401, body.detail || 'not_authenticated');
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    let code = 'request_failed';
    if (typeof body.detail === 'string') code = body.detail;
    else if (Array.isArray(body.detail)) code = 'validation_error';
    throw new ApiError(res.status, code);
  }
  const ct = res.headers.get('content-type') || '';
  return (ct.includes('application/json') ? res.json() : (res.blob() as unknown)) as Promise<T>;
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'),
    headers: headers(opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined),
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  return handle<T>(res);
}

export async function upload<T = unknown>(path: string, form: FormData): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { method: 'POST', headers: headers(), body: form });
  return handle<T>(res);
}

export async function download(path: string, filename: string, body?: unknown) {
  const res = await fetch(`${API_URL}${path}`, {
    method: body !== undefined ? 'POST' : 'GET',
    headers: headers(body !== undefined ? { 'Content-Type': 'application/json' } : undefined),
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const blob = await handle<Blob>(res);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- shared domain types
export type DType = 'numeric' | 'datetime' | 'category' | 'text' | 'boolean';
export interface Column { name: string; dtype: DType; missing_count?: number; unique_count?: number }
export interface Dataset {
  id: number; name: string; description: string; category: string; file_name: string; file_type: string;
  file_size: number; row_count: number; column_count: number; quality_score: number; is_synthetic: boolean;
  created_at: string; columns: Column[]; distinct_values?: Record<string, string[]>; date_bounds?: Record<string, [string, string]>;
}
export interface Filter { field: string; op: string; value?: unknown }
export type Agg = 'sum' | 'avg' | 'count' | 'min' | 'max';
export interface KPI {
  id: number; name: string; description: string; kpi_type: string; dataset_id: number; agg_func: Agg;
  field: string | null; filters: Filter[]; group_field: string | null; time_field: string | null;
  target_value: number | null; threshold_value: number | null; direction: 'higher_better' | 'lower_better'; unit: string;
  value?: number | null; status?: string; dataset_name?: string; error?: string | null;
  comparison?: { current: { from: string; to: string; value: number | null }; previous: { from: string; to: string; value: number | null }; change_pct: number | null } | null;
}
export interface BreakdownItem { key: string | number; value: number | null }
export interface TrendResult { periods: (string | number)[]; series: { name: string | number; values: (number | null)[] }[] }
