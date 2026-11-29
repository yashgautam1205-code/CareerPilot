import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiClient } from '../services/api.js';
import { setAccessToken } from '../services/session.js';

export interface AuthUser {
  id: string;
  email: string;
  profile: { id: string; firstName: string; lastName: string } | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (input: Record<string, unknown> & { email: string; password: string; firstName: string; lastName: string }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const restore = useCallback(async () => {
    try {
      const response = await apiClient.get<{ user: AuthUser }>('/auth/me');
      setUser(response.data?.user ?? null);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void restore();
  }, [restore]);

  const login = useCallback(async (email: string, password: string) => {
    const response = await apiClient.post<{ accessToken: string; user: AuthUser }>('/auth/login', { email, password });
    setAccessToken(response.data!.accessToken);
    setUser(response.data!.user);
  }, []);

  const register = useCallback(async (input: Record<string, unknown> & { email: string; password: string; firstName: string; lastName: string }) => {
    const response = await apiClient.post<{ accessToken: string; user: AuthUser }>('/auth/register', input);
    setAccessToken(response.data!.accessToken);
    setUser(response.data!.user);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiClient.post('/auth/logout');
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  }, []);

  const value = useMemo<AuthContextValue>(() => ({ user, loading, login, register, logout }), [user, loading, login, register, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider.');
  return context;
}
