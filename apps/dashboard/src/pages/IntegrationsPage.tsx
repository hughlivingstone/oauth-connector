import { useEffect, useMemo, useState } from "react";
import { RefreshCw, Save } from "lucide-react";
import { api } from "../api/client";
import type {
  IntegrationConfig,
  IntegrationMetadata,
  IntegrationScopes
} from "../api/types";
import { ErrorState, LoadingState } from "../components/States";
import { Table } from "../components/Table";
import { useToast } from "../components/Toast";
import { Button, Chip, PageHeader, Segment, StatCard } from "../components/primitives";
import { useAuth } from "../context/AuthContext";
import { useTenants } from "../context/TenantContext";
import { titleCase } from "../lib/format";

type ScopeView = "all" | "selected" | "available";

export function IntegrationsPage() {
  const { permissions } = useAuth();
  const { selectedTenantId, selectedTenant } = useTenants();
  const { showToast } = useToast();
  const [integrations, setIntegrations] = useState<IntegrationMetadata[]>([]);
  const [selectedIntegrationKey, setSelectedIntegrationKey] = useState("");
  const [integrationScopes, setIntegrationScopes] = useState<IntegrationScopes | null>(null);
  const [integrationConfig, setIntegrationConfig] = useState<IntegrationConfig | null>(null);
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);
  const [scopeView, setScopeView] = useState<ScopeView>("all");
  const [loadingIntegrations, setLoadingIntegrations] = useState(true);
  const [loadingConfig, setLoadingConfig] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadIntegrations = async () => {
    setLoadingIntegrations(true);
    setError(null);
    try {
      const result = await api.listIntegrations();
      setIntegrations(result.integrations);
      setSelectedIntegrationKey(
        (current) => current || result.integrations[0]?.integrationKey || ""
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load integrations");
    } finally {
      setLoadingIntegrations(false);
    }
  };

  useEffect(() => {
    void loadIntegrations();
  }, []);

  useEffect(() => {
    let ignore = false;
    async function loadIntegrationConfig() {
      if (!selectedIntegrationKey) {
        return;
      }
      setLoadingConfig(true);
      setError(null);
      try {
        const [scopes, config] = await Promise.all([
          api.getIntegrationScopes(selectedIntegrationKey),
          selectedTenantId
            ? api.getIntegrationConfig(selectedTenantId, selectedIntegrationKey)
            : Promise.resolve(null)
        ]);
        if (!ignore) {
          setIntegrationScopes(scopes);
          setIntegrationConfig(config);
          setSelectedScopes(config?.scopes ?? scopes.defaultScopes);
        }
      } catch (err) {
        if (!ignore) {
          setError(err instanceof Error ? err.message : "Unable to load integration config");
        }
      } finally {
        if (!ignore) {
          setLoadingConfig(false);
        }
      }
    }
    void loadIntegrationConfig();
    return () => {
      ignore = true;
    };
  }, [selectedIntegrationKey, selectedTenantId]);

  const selectedIntegration = integrations.find(
    (integration) => integration.integrationKey === selectedIntegrationKey
  );

  const scopeRows = useMemo(() => {
    if (!integrationScopes) {
      return [];
    }
    const metadataByScope = new Map(
      integrationScopes.scopeMetadata.map((scope) => [scope.scope, scope])
    );
    return integrationScopes.supportedScopes
      .map((scope) => ({
        scope,
        label: metadataByScope.get(scope)?.label ?? scope,
        description: metadataByScope.get(scope)?.description,
        group: metadataByScope.get(scope)?.group,
        selected: selectedScopes.includes(scope),
        baseline: integrationScopes.baselineScopes.includes(scope),
        defaultScope: integrationScopes.defaultScopes.includes(scope)
      }))
      .filter((scope) => {
        if (scopeView === "selected") {
          return scope.selected;
        }
        if (scopeView === "available") {
          return !scope.selected;
        }
        return true;
      });
  }, [integrationScopes, scopeView, selectedScopes]);

  const toggleScope = (scope: string) => {
    setSelectedScopes((current) =>
      current.includes(scope)
        ? current.filter((candidate) => candidate !== scope)
        : [...current, scope]
    );
  };

  const saveConfig = async () => {
    if (!selectedTenantId || !selectedIntegrationKey) {
      return;
    }
    setSaving(true);
    try {
      const saved = await api.updateIntegrationConfig(
        selectedTenantId,
        selectedIntegrationKey,
        selectedScopes
      );
      setIntegrationConfig(saved);
      setSelectedScopes(saved.scopes);
      showToast("Integration config saved", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to save integration config", "error");
    } finally {
      setSaving(false);
    }
  };

  if (loadingIntegrations) {
    return <LoadingState label="Loading integrations" />;
  }

  if (error && integrations.length === 0) {
    return (
      <ErrorState
        message={error}
        action={
          <Button variant="secondary" onClick={() => void loadIntegrations()}>
            Retry
          </Button>
        }
      />
    );
  }

  return (
    <div className="page-stack">
      <PageHeader
        title="Integrations"
        description="Provider capabilities and tenant-level OAuth scope boundaries."
        meta={
          selectedTenant ? (
            <span className="result-count">{selectedTenant.name || selectedTenant.id}</span>
          ) : (
            <span className="result-count">No tenant selected</span>
          )
        }
      />

      <div className="integrations-layout">
        <section className="section-block">
          <div className="section-heading">
            <div>
              <h3>Supported integrations</h3>
              <p>App-level credential boundaries grouped by provider family.</p>
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label="Refresh integrations"
              onClick={() => void loadIntegrations()}
            >
              <RefreshCw size={16} aria-hidden="true" />
            </button>
          </div>
          <Table
            rows={integrations}
            getRowKey={(integration) => integration.integrationKey}
            columns={[
              {
                key: "integration",
                header: "Integration",
                render: (integration) => (
                  <button
                    type="button"
                    className={`table-link ${
                      selectedIntegrationKey === integration.integrationKey ? "active" : ""
                    }`}
                    onClick={() => setSelectedIntegrationKey(integration.integrationKey)}
                  >
                    {integration.displayName}
                  </button>
                )
              },
              {
                key: "provider",
                header: "Provider",
                render: (integration) => integration.providerDisplayName
              },
              {
                key: "capabilities",
                header: "Capabilities",
                render: (integration) => (
                  <div className="chip-list">
                    {integration.capabilities.map((capability) => (
                      <Chip key={capability}>{capability}</Chip>
                    ))}
                  </div>
                )
              },
              {
                key: "refresh",
                header: "Refresh",
                render: (integration) => titleCase(integration.refreshMode)
              }
            ]}
          />
        </section>

        <section className="section-block">
          <div className="section-heading">
            <div>
              <h3>{selectedIntegration?.displayName ?? "Integration"} scopes</h3>
              <p>
                {selectedTenant
                  ? `Tenant config for ${selectedTenant.name || selectedTenant.id}`
                  : "Select a tenant to edit integration scopes."}
              </p>
            </div>
            <div className="toolbar-actions">
              <Segment
                value={scopeView}
                ariaLabel="Filter integration scopes"
                onChange={setScopeView}
                options={[
                  { value: "all", label: "All" },
                  { value: "selected", label: "Selected" },
                  { value: "available", label: "Available" }
                ]}
              />
              <Button
                disabled={!permissions.canEditConfig || !selectedTenantId || saving}
                onClick={() => void saveConfig()}
              >
                <Save size={15} aria-hidden="true" />
                {saving ? "Saving" : "Save"}
              </Button>
            </div>
          </div>

          {loadingConfig ? (
            <LoadingState label="Loading integration config" />
          ) : error ? (
            <ErrorState title="Integration config unavailable" message={error} />
          ) : (
            <>
              <div className="stat-grid compact">
                <StatCard
                  label="Selected scopes"
                  value={selectedScopes.length}
                  detail={integrationConfig ? "Tenant override" : "Default preview"}
                  tone="accent"
                />
                <StatCard
                  label="Supported scopes"
                  value={integrationScopes?.supportedScopes.length ?? 0}
                  detail="Integration registry"
                />
                <StatCard
                  label="Baseline scopes"
                  value={integrationScopes?.baselineScopes.length ?? 0}
                  detail="Integration minimum"
                  tone="success"
                />
              </div>

              <div className="scope-list">
                {scopeRows.map((scope) => (
                  <label className="scope-row" key={scope.scope}>
                    <input
                      type="checkbox"
                      checked={scope.selected}
                      disabled={!permissions.canEditConfig || !selectedTenantId}
                      onChange={() => toggleScope(scope.scope)}
                    />
                    <span>
                      <strong>{scope.label}</strong>
                      <code>{scope.scope}</code>
                      {scope.description ? <small>{scope.description}</small> : null}
                    </span>
                    <span className="chip-list">
                      {scope.group ? <Chip>{scope.group}</Chip> : null}
                      {scope.baseline ? <Chip tone="success">baseline</Chip> : null}
                      {scope.defaultScope ? <Chip tone="muted">default</Chip> : null}
                    </span>
                  </label>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
