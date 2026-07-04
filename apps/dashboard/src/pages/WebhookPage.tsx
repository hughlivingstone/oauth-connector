import { FormEvent, useEffect, useState } from "react";
import { RefreshCw, Send } from "lucide-react";
import { api } from "../api/client";
import type { OAuthWebhookConfig, WebhookDelivery } from "../api/types";
import { Reveal } from "../components/Reveal";
import { ErrorState, LoadingState } from "../components/States";
import { Table } from "../components/Table";
import { useToast } from "../components/Toast";
import { Button, Chip, PageHeader, StatCard, StatusBadge, Toggle } from "../components/primitives";
import { useAuth } from "../context/AuthContext";
import { useTenants } from "../context/TenantContext";
import { formatDateTime } from "../lib/format";

export function WebhookPage() {
  const { permissions } = useAuth();
  const { selectedTenantId, selectedTenant } = useTenants();
  const { showToast } = useToast();
  const [config, setConfig] = useState<OAuthWebhookConfig | null>(null);
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);
  const [url, setUrl] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);

  const load = async () => {
    if (!selectedTenantId) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [webhook, deliveryResult] = await Promise.all([
        api.getOAuthWebhook(selectedTenantId),
        api.listWebhookDeliveries(selectedTenantId, { limit: "25" })
      ]);
      setConfig(webhook);
      setUrl(webhook?.url ?? "");
      setEnabled(webhook?.enabled ?? true);
      setDeliveries(deliveryResult.deliveries);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load webhook");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [selectedTenantId]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedTenantId) {
      return;
    }
    try {
      const saved = await api.updateOAuthWebhook(selectedTenantId, { url, enabled });
      setConfig(saved);
      setSecret(saved.signingSecret ?? null);
      showToast("Webhook saved", "success");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to save webhook", "error");
    }
  };

  const rotate = async () => {
    if (!selectedTenantId) {
      return;
    }
    try {
      const rotated = await api.rotateOAuthWebhookSecret(selectedTenantId);
      setConfig(rotated);
      setSecret(rotated.signingSecret ?? null);
      showToast("Signing secret rotated", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to rotate secret", "error");
    }
  };

  const sendTest = async () => {
    if (!selectedTenantId) {
      return;
    }
    try {
      const result = await api.sendWebhookTest(selectedTenantId, false);
      setDeliveries((current) => [result.delivery, ...current]);
      showToast("Test webhook queued", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to send test", "error");
    }
  };

  const retry = async (delivery: WebhookDelivery) => {
    if (!selectedTenantId) {
      return;
    }
    try {
      await api.retryWebhookDelivery(selectedTenantId, delivery.id, false);
      showToast("Retry scheduled", "success");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to retry delivery", "error");
    }
  };

  if (!selectedTenantId) {
    return <ErrorState title="No tenant selected" message="Select a tenant first." />;
  }

  if (loading) {
    return <LoadingState label="Loading webhook" />;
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
        title="OAuth completion webhook"
        description="Tenant callback endpoint for OAuth success, failure, and test delivery events."
        meta={
          selectedTenant ? (
            <span className="result-count">{selectedTenant.name || selectedTenant.id}</span>
          ) : null
        }
      />

      <div className="section-block two-column">
        <form className="panel-card" onSubmit={save}>
          <div className="section-heading compact">
            <div>
              <h3>Endpoint</h3>
              <p>{selectedTenant?.name || selectedTenantId}</p>
            </div>
            <StatusBadge status={enabled ? "ACTIVE" : "DISABLED"} />
          </div>
          <div className="form-grid">
            <label>
              <span>Delivery URL</span>
              <input
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://app.example.com/oauth-vault/webhooks"
                required
              />
            </label>
            <Toggle
              checked={enabled}
              disabled={!permissions.canEditConfig}
              onChange={setEnabled}
              label={enabled ? "Enabled" : "Disabled"}
            />
            {secret ? (
              <div>
                <span className="field-label">New signing secret</span>
                <Reveal value={secret} label="signing secret" />
              </div>
            ) : null}
          </div>
          <div className="toolbar-actions">
            <Button disabled={!permissions.canEditConfig} type="submit">
              Save
            </Button>
            <Button
              disabled={!permissions.canEditConfig || !config}
              variant="secondary"
              onClick={() => void rotate()}
            >
              Rotate secret
            </Button>
            <Button
              disabled={!permissions.canEditConfig || !config?.enabled}
              variant="secondary"
              onClick={() => void sendTest()}
            >
              <Send size={15} aria-hidden="true" />
              Send test
            </Button>
          </div>
        </form>

        <div className="panel-card">
          <div className="section-heading compact">
            <h3>Subscribed events</h3>
          </div>
          <div className="chip-list block">
            <Chip>oauth.connection.succeeded</Chip>
            <Chip>oauth.connection.failed</Chip>
            <Chip>oauth.webhook.test</Chip>
          </div>
          <p className="muted-line">
            OAuth Vault currently sends completion and failure events for tenant OAuth
            flows. Event selection can be expanded later without changing this UI.
          </p>
        </div>
      </div>

      <div className="stat-grid compact">
        <StatCard label="Deliveries" value={deliveries.length} detail="Recent events" />
        <StatCard
          label="Failed"
          value={deliveries.filter((delivery) => delivery.status === "FAILED").length}
          detail="Retryable from dashboard"
          tone={deliveries.some((delivery) => delivery.status === "FAILED") ? "danger" : "neutral"}
        />
        <StatCard
          label="Endpoint"
          value={config ? "Configured" : "Missing"}
          detail={config?.enabled ? "Accepting deliveries" : "Disabled"}
          tone={config?.enabled ? "success" : "warning"}
        />
      </div>

      <section className="section-block">
        <div className="section-heading">
          <h3>Recent deliveries</h3>
          <Button variant="secondary" onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden="true" />
            Refresh
          </Button>
        </div>
        <Table
          rows={deliveries}
          getRowKey={(delivery) => delivery.id}
          emptyTitle="No deliveries"
          emptyMessage="Webhook deliveries appear after OAuth completion events."
          columns={[
            {
              key: "event",
              header: "Event",
              render: (delivery) => <code>{delivery.type}</code>
            },
            {
              key: "status",
              header: "Status",
              render: (delivery) => <StatusBadge status={delivery.status} />
            },
            {
              key: "attempts",
              header: "Attempts",
              render: (delivery) => delivery.attemptCount
            },
            {
              key: "when",
              header: "When",
              render: (delivery) => formatDateTime(delivery.createdAt)
            },
            {
              key: "error",
              header: "Last error",
              render: (delivery) => delivery.lastError || "-"
            },
            {
              key: "actions",
              header: "",
              className: "actions-cell",
              render: (delivery) =>
                permissions.canEditConfig && delivery.status === "FAILED" ? (
                  <Button variant="ghost" onClick={() => void retry(delivery)}>
                    Retry
                  </Button>
                ) : null
            }
          ]}
        />
      </section>
    </div>
  );
}
