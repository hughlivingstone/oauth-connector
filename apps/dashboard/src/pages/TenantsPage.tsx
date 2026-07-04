import { FormEvent, useMemo, useState } from "react";
import { Cable, DatabaseZap, KeyRound, Plus, RefreshCw, ShieldCheck } from "lucide-react";
import { api } from "../api/client";
import { Modal } from "../components/Modal";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { Table } from "../components/Table";
import { useToast } from "../components/Toast";
import { Button, PageHeader, StatCard, StatusBadge } from "../components/primitives";
import { useAuth } from "../context/AuthContext";
import { useTenants } from "../context/TenantContext";
import { formatDateTime, shortId } from "../lib/format";
import { Link, useRouter } from "../lib/router";

export function TenantsPage() {
  const { permissions } = useAuth();
  const {
    tenants,
    loading,
    error,
    refreshTenants,
    selectedTenantId,
    setSelectedTenantId
  } = useTenants();
  const { navigate } = useRouter();
  const { showToast } = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const totals = useMemo(
    () =>
      tenants.reduce(
        (acc, tenant) => ({
          apiKeys: acc.apiKeys + tenant.apiKeyCount,
          connections: acc.connections + tenant.connectionCount
        }),
        { apiKeys: 0, connections: 0 }
      ),
    [tenants]
  );

  const createTenant = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      const created = await api.createTenant({ name: name.trim() || undefined });
      await refreshTenants();
      setSelectedTenantId(created.id);
      setCreateOpen(false);
      setName("");
      showToast("Tenant created", "success");
      navigate(`/tenants/${encodeURIComponent(created.id)}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to create tenant", "error");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <LoadingState label="Loading tenants" />;
  }

  if (error) {
    return (
      <ErrorState
        message={error}
        action={
          <Button variant="secondary" onClick={() => void refreshTenants()}>
            Retry
          </Button>
        }
      />
    );
  }

  return (
    <div className="page-stack">
      <PageHeader
        title="Tenants"
        description="Workspaces that own integration scopes, connected OAuth accounts, and tenant API keys."
        actions={
          <>
            <button
              type="button"
              className="icon-button"
              aria-label="Refresh tenants"
              onClick={() => void refreshTenants()}
            >
              <RefreshCw size={16} aria-hidden="true" />
            </button>
            <Button
              disabled={!permissions.canEditConfig}
              onClick={() => setCreateOpen(true)}
            >
              <Plus size={15} aria-hidden="true" />
              New tenant
            </Button>
          </>
        }
      />

      <div className="stat-grid">
        <StatCard
          label="Tenants"
          value={tenants.length}
          detail="Configured workspaces"
          icon={<DatabaseZap size={16} aria-hidden="true" />}
          tone="accent"
        />
        <StatCard
          label="Active"
          value={tenants.filter((tenant) => tenant.status === "ACTIVE").length}
          detail="Serving tenant API keys"
          icon={<ShieldCheck size={16} aria-hidden="true" />}
          tone="success"
        />
        <StatCard
          label="Connections"
          value={totals.connections}
          detail="Stored OAuth accounts"
          icon={<Cable size={16} aria-hidden="true" />}
        />
        <StatCard
          label="API keys"
          value={totals.apiKeys}
          detail="Tenant bearer keys"
          icon={<KeyRound size={16} aria-hidden="true" />}
        />
      </div>

      {tenants.length === 0 ? (
        <EmptyState
          title="No tenants"
          message="Create a tenant to start configuring OAuth integrations and broker keys."
          action={
            permissions.canEditConfig ? (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus size={15} aria-hidden="true" />
                New Tenant
              </Button>
            ) : null
          }
        />
      ) : (
        <Table
          rows={tenants}
          getRowKey={(tenant) => tenant.id}
          columns={[
            {
              key: "name",
              header: "Tenant",
              render: (tenant) => (
                <div className="cell-stack">
                  <Link to={`/tenants/${encodeURIComponent(tenant.id)}`}>
                    {tenant.name || "Unnamed tenant"}
                  </Link>
                  <code>{shortId(tenant.id)}</code>
                </div>
              )
            },
            {
              key: "status",
              header: "Status",
              render: (tenant) => <StatusBadge status={tenant.status} />
            },
            {
              key: "connections",
              header: "Connections",
              render: (tenant) => tenant.connectionCount
            },
            {
              key: "keys",
              header: "API keys",
              render: (tenant) => tenant.apiKeyCount
            },
            {
              key: "created",
              header: "Created",
              render: (tenant) => formatDateTime(tenant.createdAt)
            },
            {
              key: "updated",
              header: "Updated",
              render: (tenant) => formatDateTime(tenant.updatedAt)
            },
            {
              key: "actions",
              header: "",
              className: "actions-cell",
              render: (tenant) => (
                <Button
                  variant={tenant.id === selectedTenantId ? "secondary" : "ghost"}
                  onClick={() => setSelectedTenantId(tenant.id)}
                >
                  {tenant.id === selectedTenantId ? "Selected" : "Select"}
                </Button>
              )
            }
          ]}
        />
      )}

      <Modal
        open={createOpen}
        title="Create tenant"
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="create-tenant-form" disabled={submitting}>
              {submitting ? "Creating" : "Create"}
            </Button>
          </>
        }
      >
        <form id="create-tenant-form" className="form-grid" onSubmit={createTenant}>
          <label>
            <span>Name</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Acme Inc."
            />
          </label>
        </form>
      </Modal>
    </div>
  );
}
