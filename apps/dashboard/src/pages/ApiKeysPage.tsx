import { FormEvent, useEffect, useState } from "react";
import { Plus, RefreshCw } from "lucide-react";
import { api } from "../api/client";
import type { AdminApiKeyMetadata } from "../api/types";
import { Modal } from "../components/Modal";
import { Reveal } from "../components/Reveal";
import { ErrorState, LoadingState } from "../components/States";
import { Table } from "../components/Table";
import { useToast } from "../components/Toast";
import { Button, Chip, PageHeader, StatusBadge } from "../components/primitives";
import { useAuth } from "../context/AuthContext";
import { useTenants } from "../context/TenantContext";
import { formatDateTime } from "../lib/format";

export function ApiKeysPage() {
  const { permissions } = useAuth();
  const { tenants, selectedTenantId } = useTenants();
  const { showToast } = useToast();
  const [apiKeys, setApiKeys] = useState<AdminApiKeyMetadata[]>([]);
  const [tenantId, setTenantId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [createdKey, setCreatedKey] = useState<string | null>(null);
  const effectiveTenantId = tenantId || selectedTenantId;

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.listAdminApiKeys(tenantId || undefined);
      setApiKeys(result.apiKeys);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load API keys");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [tenantId]);

  const createKey = async (event: FormEvent) => {
    event.preventDefault();
    if (!effectiveTenantId) {
      showToast("Select a tenant first", "error");
      return;
    }
    try {
      const created = await api.createApiKey(effectiveTenantId, {
        name: name.trim() || undefined
      });
      setCreatedKey(created.apiKey);
      setName("");
      showToast("API key created", "success");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to create API key", "error");
    }
  };

  const revoke = async (apiKey: AdminApiKeyMetadata) => {
    try {
      await api.revokeApiKey(apiKey.tenantId, apiKey.id);
      showToast("API key revoked", "success");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to revoke API key", "error");
    }
  };

  if (loading) {
    return <LoadingState label="Loading API keys" />;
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
        title="API keys"
        description="Tenant bearer keys for server-to-server access through the OAuth broker."
        meta={<span className="result-count">{apiKeys.length} shown</span>}
        actions={
          <Button disabled={!permissions.canEditConfig} onClick={() => setCreateOpen(true)}>
            <Plus size={15} aria-hidden="true" />
            Create key
          </Button>
        }
      />

      <section className="filter-panel" aria-label="API key filters">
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
          <Button variant="secondary" onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </section>

      <Table
        rows={apiKeys}
        getRowKey={(apiKey) => apiKey.id}
        emptyTitle="No API keys"
        emptyMessage="Create a tenant API key for server-to-server access."
        columns={[
          {
            key: "name",
            header: "Name",
            render: (apiKey) => apiKey.name || "Unnamed key"
          },
          {
            key: "key",
            header: "Key",
            render: (apiKey) => <code>vault_{apiKey.prefix}_...</code>
          },
          {
            key: "tenant",
            header: "Tenant",
            render: (apiKey) => apiKey.tenantName || apiKey.tenantId
          },
          {
            key: "scopes",
            header: "Scopes",
            render: () => <Chip>tenant API</Chip>
          },
          {
            key: "lastUsed",
            header: "Last used",
            render: (apiKey) => formatDateTime(apiKey.lastUsedAt)
          },
          {
            key: "status",
            header: "Status",
            render: (apiKey) => <StatusBadge status={apiKey.status} />
          },
          {
            key: "actions",
            header: "",
            className: "actions-cell",
            render: (apiKey) =>
              permissions.canEditConfig && apiKey.status === "ACTIVE" ? (
                <Button variant="ghost" onClick={() => void revoke(apiKey)}>
                  Revoke
                </Button>
              ) : null
          }
        ]}
      />

      <Modal
        open={createOpen}
        title="Create API key"
        onClose={() => {
          setCreateOpen(false);
          setCreatedKey(null);
        }}
        footer={
          createdKey ? (
            <Button
              onClick={() => {
                setCreateOpen(false);
                setCreatedKey(null);
              }}
            >
              Done
            </Button>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" form="create-api-key-form">
                Create
              </Button>
            </>
          )
        }
      >
        {createdKey ? (
          <div className="page-stack compact">
            <p className="muted-line">Copy this key now. It will not be shown again.</p>
            <Reveal value={createdKey} label="API key" />
          </div>
        ) : (
          <form id="create-api-key-form" className="form-grid" onSubmit={createKey}>
            <label>
              <span>Tenant</span>
              <select
                value={effectiveTenantId}
                onChange={(event) => setTenantId(event.target.value)}
                required
              >
                <option value="">Select tenant</option>
                {tenants.map((tenant) => (
                  <option key={tenant.id} value={tenant.id}>
                    {tenant.name || tenant.id}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Name</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Production server"
              />
            </label>
          </form>
        )}
      </Modal>
    </div>
  );
}
