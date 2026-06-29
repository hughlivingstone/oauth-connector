import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from "react";
import { api } from "../api/client";
import type { TenantSummary } from "../api/types";
import { useAuth } from "./AuthContext";

interface TenantContextValue {
  tenants: TenantSummary[];
  selectedTenantId: string;
  selectedTenant: TenantSummary | null;
  loading: boolean;
  error: string | null;
  setSelectedTenantId: (tenantId: string) => void;
  refreshTenants: () => Promise<void>;
}

const TenantContext = createContext<TenantContextValue | null>(null);
const storageKey = "oauth-vault-dashboard-tenant";

export function TenantProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const [tenants, setTenants] = useState<TenantSummary[]>([]);
  const [selectedTenantId, setSelectedTenantIdState] = useState(
    () => localStorage.getItem(storageKey) ?? ""
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshTenants = useCallback(async () => {
    if (status !== "authenticated") {
      setTenants([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await api.listTenants();
      setTenants(result.tenants);
      setSelectedTenantIdState((current) => {
        if (current && result.tenants.some((tenant) => tenant.id === current)) {
          return current;
        }
        const next = result.tenants[0]?.id ?? "";
        if (next) {
          localStorage.setItem(storageKey, next);
        }
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load tenants");
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    void refreshTenants();
  }, [refreshTenants]);

  const setSelectedTenantId = useCallback((tenantId: string) => {
    setSelectedTenantIdState(tenantId);
    if (tenantId) {
      localStorage.setItem(storageKey, tenantId);
    } else {
      localStorage.removeItem(storageKey);
    }
  }, []);

  const selectedTenant = useMemo(
    () => tenants.find((tenant) => tenant.id === selectedTenantId) ?? null,
    [selectedTenantId, tenants]
  );

  const value = useMemo(
    () => ({
      tenants,
      selectedTenantId,
      selectedTenant,
      loading,
      error,
      setSelectedTenantId,
      refreshTenants
    }),
    [
      error,
      loading,
      refreshTenants,
      selectedTenant,
      selectedTenantId,
      setSelectedTenantId,
      tenants
    ]
  );

  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
}

export function useTenants() {
  const context = useContext(TenantContext);
  if (!context) {
    throw new Error("useTenants must be used inside TenantProvider");
  }
  return context;
}
