import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { api } from "../api/client";
import type { AdminConnection } from "../api/types";
import { ErrorState, LoadingState } from "../components/States";
import { Table } from "../components/Table";
import { useToast } from "../components/Toast";
import { Button, Chip, PageHeader, StatusBadge } from "../components/primitives";
import { useAuth } from "../context/AuthContext";
import { useTenants } from "../context/TenantContext";
import { formatDateTime } from "../lib/format";

export function ConnectionsPage() {
  const { permissions } = useAuth();
  const { tenants } = useTenants();
  const { showToast } = useToast();
  const [connections, setConnections] = useState<AdminConnection[]>([]);
  const [tenantId, setTenantId] = useState("");
  const [integrationKey, setIntegrationKey] = useState("");
  const [providerKey, setProviderKey] = useState("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.listAdminConnections({
        tenantId: tenantId || undefined,
        integrationKey: integrationKey || undefined,
        providerKey: providerKey || undefined,
        status: status || undefined
      });
      setConnections(result.connections);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load connections");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const revoke = async (connection: AdminConnection) => {
    try {
      await api.revokeConnection(connection.tenantId, connection.id);
      showToast("Connection revoked", "success");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to revoke connection", "error");
    }
  };

  if (loading) {
    return <LoadingState label="Loading connections" />;
  }

  if (error) {
    return (
      <ErrorState
        message={error}
        action={
          <Button variant="secondary" onClick={() => void load()}>
            Retry
          </Button>
        }
      />
    );
  }

  return (
    <div className="page-stack">
      <PageHeader
        title="Connections"
        description="Connected OAuth accounts across tenants, with status and token refresh health."
        meta={<span className="result-count">{connections.length} shown</span>}
      />

      <section className="filter-panel" aria-label="Connection filters">
        <div className="filter-row">
          <label>
            <span>Tenant</span>
            <select value={tenantId} onChange={(event) => setTenantId(event.target.value)}>
              <option value="">All tenants</option>
              {tenants.map((tenant) => (
                <option key={tenant.id} value={tenant.id}>
                  {tenant.name || tenant.id}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Integration</span>
            <input
              value={integrationKey}
              onChange={(event) => setIntegrationKey(event.target.value)}
              placeholder="google-gmail"
            />
          </label>
          <label>
            <span>Provider family</span>
            <input
              value={providerKey}
              onChange={(event) => setProviderKey(event.target.value)}
              placeholder="google"
            />
          </label>
          <label>
            <span>Status</span>
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">All statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="REFRESH_FAILED_RETRYABLE">Refresh failed</option>
              <option value="RECONNECT_REQUIRED">Reconnect required</option>
              <option value="REVOKED">Revoked</option>
            </select>
          </label>
          <Button variant="secondary" onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden="true" />
            Apply filters
          </Button>
        </div>
      </section>

      <Table
        rows={connections}
        getRowKey={(connection) => connection.id}
        emptyTitle="No connections"
        emptyMessage="Connections appear once users complete OAuth flows."
        columns={[
          {
            key: "user",
            header: "User",
            render: (connection) => (
              <div className="cell-stack">
                <span>{connection.displayName || connection.userId}</span>
                <small>{connection.tenantName || connection.tenantId}</small>
              </div>
            )
          },
          {
            key: "integration",
            header: "Integration",
            render: (connection) => (
              <div className="cell-stack">
                <span>{connection.integrationKey}</span>
                <small>{connection.providerKey}</small>
              </div>
            )
          },
          {
            key: "scopes",
            header: "Scopes",
            render: (connection) => (
              <div className="chip-list">
                {connection.grantedScopes.slice(0, 3).map((scope) => (
                  <Chip key={scope}>{scope}</Chip>
                ))}
                {connection.grantedScopes.length > 3 ? (
                  <Chip tone="muted">+{connection.grantedScopes.length - 3}</Chip>
                ) : null}
              </div>
            )
          },
          {
            key: "status",
            header: "Status",
            render: (connection) => <StatusBadge status={connection.status} />
          },
          {
            key: "expires",
            header: "Expires",
            render: (connection) => formatDateTime(connection.expiresAt)
          },
          {
            key: "actions",
            header: "",
            className: "actions-cell",
            render: (connection) =>
              permissions.canEditConfig && connection.status !== "REVOKED" ? (
                <Button variant="ghost" onClick={() => void revoke(connection)}>
                  Revoke
                </Button>
              ) : (
                <span className="muted-line">-</span>
              )
          }
        ]}
      />
    </div>
  );
}
