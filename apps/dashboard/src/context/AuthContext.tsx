import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from "react";
import { api, ApiError } from "../api/client";
import type { CurrentAdminSession, Permissions } from "../api/types";

type AuthStatus = "loading" | "authenticated" | "anonymous";

interface AuthContextValue {
  session: CurrentAdminSession | null;
  status: AuthStatus;
  error: string | null;
  permissions: Permissions;
  refresh: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const anonymousPermissions: Permissions = {
  canReadAdmin: false,
  canEditConfig: false,
  canManageAdmin: false
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<CurrentAdminSession | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setError(null);
    try {
      const current = await api.me();
      setSession(current);
      setStatus("authenticated");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setSession(null);
        setStatus("anonymous");
        return;
      }
      setSession(null);
      setStatus("anonymous");
      setError(err instanceof Error ? err.message : "Unable to load admin session");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(
    async (email: string, password: string) => {
      await api.login({ email, password });
      await refresh();
    },
    [refresh]
  );

  const logout = useCallback(async () => {
    await api.logout();
    setSession(null);
    setStatus("anonymous");
  }, []);

  const permissions = useMemo(
    () => (session ? permissionsForRole(session.role) : anonymousPermissions),
    [session]
  );

  const value = useMemo(
    () => ({
      session,
      status,
      error,
      permissions,
      refresh,
      login,
      logout
    }),
    [error, login, logout, permissions, refresh, session, status]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return context;
}

function permissionsForRole(role: CurrentAdminSession["role"]): Permissions {
  const rank = role === "ADMIN" ? 3 : role === "EDITOR" ? 2 : 1;
  return {
    canReadAdmin: rank >= 1,
    canEditConfig: rank >= 2,
    canManageAdmin: rank >= 3
  };
}
