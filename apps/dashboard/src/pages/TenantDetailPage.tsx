import { useEffect, useState } from "react";
import { Cable, KeyRound, PlugZap } from "lucide-react";
import { api } from "../api/client";
import type { ApiKeyMetadata, Connection, TenantDetail } from "../api/types";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { Table } from "../components/Table";
import { Button, Chip, StatCard, StatusBadge } from "../components/primitives";
import { useToast } from "../components/Toast";
import { useAuth } from "../context/AuthContext";
import { useTenants } from "../context/TenantContext";
import { formatDateTime, shortId } from "../lib/format";
import { Link, useRouter } from "../lib/router";

interface TenantDetailData {
  tenant: TenantDetail;
  connections: Connection[];
  apiKeys: ApiKeyMetadata[];
}

export function TenantDetailPage({ tenantId }: { tenantId: string }) {
  const { permissions } = useAuth();
  const { setSelectedTenantId, refreshTenants } = useTenants();
  const { navigate } = useRouter();
  const { showToast } = useToast();
  const [data, setData] = useState<TenantDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async (ignoreRef?: { ignore: boolean }) => {
      setLoading(true);
      setError(null);
      try {
        const [tenant, connectionsResult, apiKeysResult] = await Promise.all([
          api.getTenant(tenantId),
          api.listConnections(tenantId),
          api.listApiKeys(tenantId)
        ]);
        if (!ignoreRef?.ignore) {
          setData({
            tenant,
            connections: connectionsResult.connections,
            apiKeys: apiKeysResult.apiKeys
          });
        }
      } catch (err) {
        if (!ignoreRef?.ignore) {
          setError(err instanceof Error ? err.message : "Unable to load tenant");
        }
      } finally {
        if (!ignoreRef?.ignore) {
          setLoading(false);
        }
      }
  };

  useEffect(() => {
    const ignoreRef = { ignore: false };
    void load(ignoreRef);
    return () => {
      ignoreRef.ignore = true;
    };
  }, [tenantId]);

  const setStatus = async (status: "ACTIVE" | "SUSPENDED") => {
    try {
      await api.updateTenantStatus(tenantId, status);
      await Promise.all([load(), refreshTenants()]);
      showToast(status === "ACTIVE" ? "Tenant reactivated" : "Tenant suspended", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to update tenant", "error");
    }
  };

  const deleteTenant = async () => {
    try {
      await api.deleteTenant(tenantId);
      await refreshTenants();
      showToast("Tenant deleted", "success");
      navigate("/tenants");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to delete tenant", "error");
    }
  };

  if (loading) {
    return <LoadingState label="Loading tenant" />;
  }

  if (error) {
    return <ErrorState title="Tenant unavailable" message={error} />;
  }

  if (!data) {
    return <EmptyState title="Tenant not found" message="No tenant data was returned." />;
  }

  const activeKeys = data.apiKeys.filter((key) => key.status === "ACTIVE").length;
  const activeConnections = data.connections.filter(
    (connection) => connection.status === "ACTIVE"
  ).length;

  return (
    <div className="page-stack">
      <div className="entity-header">
        <div>
          <span className="entity-kicker">Tenant record</span>
          <h2>{data.tenant.name || "Unnamed tenant"}</h2>
          <div className="row-actions">
            <code>{data.tenant.id}</code>
            <StatusBadge status={data.tenant.status} />
          </div>
        </div>
        <div className="toolbar-actions">
          <Button variant="secondary" onClick={() => setSelectedTenantId(data.tenant.id)}>
            Set as selected
          </Button>
          {permissions.canEditConfig ? (
            data.tenant.status === "ACTIVE" ? (
              <Button variant="secondary" onClick={() => void setStatus("SUSPENDED")}>
                Suspend
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => void setStatus("ACTIVE")}>
                Reactivate
              </Button>
            )
          ) : null}
          {permissions.canManageAdmin ? (
            <Button variant="danger" onClick={() => void deleteTenant()}>
              Delete
            </Button>
          ) : null}
        </div>
      </div>

      <div className="stat-grid">
        <StatCard
          label="Connections"
          value={data.connections.length}
          detail={`${activeConnections} active`}
          icon={<Cable size={16} aria-hidden="true" />}
          tone="accent"
        />
        <StatCard
          label="API keys"
          value={data.apiKeys.length}
          detail={`${activeKeys} active`}
          icon={<KeyRound size={16} aria-hidden="true" />}
        />
        <StatCard
          label="Integration configs"
          value={data.tenant.integrationConfigs.length}
          detail="Configured app integrations"
          icon={<PlugZap size={16} aria-hidden="true" />}
          tone="success"
        />
      </div>

      <section className="section-block">
        <div className="section-heading">
          <div>
            <h3>
              <PlugZap size={16} aria-hidden="true" />
              Integration configuration
            </h3>
            <p>Scopes requested by tenant OAuth apps.</p>
          </div>
          <Link to="/integrations" className="button secondary">
            Open Integrations
          </Link>
        </div>
        <Table
          rows={data.tenant.integrationConfigs}
          getRowKey={(config) => config.integrationKey}
          emptyTitle="No integration configs"
          emptyMessage="This tenant does not have integration config rows yet."
          columns={[
            {
              key: "integration",
              header: "Integration",
              render: (config) => config.integrationKey
            },
            {
              key: "provider",
              header: "Provider",
              render: (config) => config.providerKey
            },
            {
              key: "scopes",
              header: "Scopes",
              render: (config) => (
                <div className="chip-list">
                  {config.scopes.slice(0, 5).map((scope) => (
                    <Chip key={scope}>{scope}</Chip>
                  ))}
                  {config.scopes.length > 5 ? (
                    <Chip tone="muted">+{config.scopes.length - 5}</Chip>
                  ) : null}
                </div>
              )
            }
          ]}
        />
      </section>

      <section className="section-block two-column">
        <div className="panel-card">
          <div className="section-heading compact">
            <h3>
              <Cable size={16} aria-hidden="true" />
              Recent connections
            </h3>
            <Link to="/connections">View all</Link>
          </div>
          <Table
            rows={data.connections.slice(0, 5)}
            getRowKey={(connection) => connection.id}
            emptyTitle="No connections"
            emptyMessage="No OAuth accounts have been connected for this tenant."
            columns={[
              {
                key: "integration",
                header: "Integration",
                render: (connection) => connection.integrationKey
              },
              {
                key: "user",
                header: "User",
                render: (connection) => (
                  <div className="cell-stack">
                    <span>{connection.displayName || connection.userId}</span>
                    <code>{connection.userId}</code>
                  </div>
                )
              },
              {
                key: "status",
                header: "Status",
                render: (connection) => <StatusBadge status={connection.status} />
              }
            ]}
          />
        </div>

        <div className="panel-card">
          <div className="section-heading compact">
            <h3>
              <KeyRound size={16} aria-hidden="true" />
              API keys
            </h3>
            <Link to="/api-keys">Manage</Link>
          </div>
          <Table
            rows={data.apiKeys.slice(0, 5)}
            getRowKey={(apiKey) => apiKey.id}
            emptyTitle="No API keys"
            emptyMessage="Create an API key for broker and tenant API access."
            columns={[
              {
                key: "prefix",
                header: "Prefix",
                render: (apiKey) => <code>{apiKey.prefix}</code>
              },
              {
                key: "status",
                header: "Status",
                render: (apiKey) => <StatusBadge status={apiKey.status} />
              },
              {
                key: "updated",
                header: "Updated",
                render: (apiKey) => formatDateTime(apiKey.updatedAt)
              }
            ]}
          />
        </div>
      </section>

      <p className="muted-line">
        Created {formatDateTime(data.tenant.createdAt)}. Last updated{" "}
        {formatDateTime(data.tenant.updatedAt)}. Short id {shortId(data.tenant.id)}.
      </p>
    </div>
  );
}
