import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, loadSession, saveSession, setUnauthorizedHandler, type Session } from './api';

interface AuthCtx {
  session: Session | null;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  switchOrg: (orgId: number) => Promise<void>;
  refresh: () => Promise<void>;
  setSession: (s: Session) => void;
  can: (perm: string) => boolean;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSessionState] = useState<Session | null>(() => loadSession());

  const setSession = useCallback((s: Session | null) => {
    saveSession(s);
    setSessionState(s);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => setSession(null));
  }, [setSession]);

  const login = useCallback(async (username: string, password: string) => {
    const s = await api<Session>('/api/auth/login', { body: { username, password } });
    setSession(s);
  }, [setSession]);

  const logout = useCallback(async () => {
    try {
      await api('/api/auth/logout', { method: 'POST', body: {} });
    } catch {
      /* token may already be invalid */
    }
    setSession(null);
  }, [setSession]);

  const switchOrg = useCallback(async (orgId: number) => {
    const s = await api<Session>('/api/auth/switch-org', { body: { org_id: orgId } });
    setSession(s);
  }, [setSession]);

  const refresh = useCallback(async () => {
    const cur = loadSession();
    if (!cur) return;
    const me = await api<Omit<Session, 'access_token'>>('/api/auth/me');
    setSession({ ...cur, ...me, access_token: cur.access_token });
  }, [setSession]);

  const can = useCallback((perm: string) => !!session?.permissions.includes(perm), [session]);

  const value = useMemo(
    () => ({ session, login, logout, switchOrg, refresh, setSession: (s: Session) => setSession(s), can }),
    [session, login, logout, switchOrg, refresh, setSession, can],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('AuthProvider missing');
  return c;
}
