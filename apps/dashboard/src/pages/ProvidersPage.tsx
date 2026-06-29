import { useEffect, useMemo, useState } from "react";
import { RefreshCw, Save } from "lucide-react";
import { api } from "../api/client";
import type { ProviderConfig, ProviderMetadata, ProviderScopes } from "../api/types";
import { ErrorState, LoadingState } from "../components/States";
import { Table } from "../components/Table";
import { useToast } from "../components/Toast";
import { Button, Chip, Segment, StatCard } from "../components/primitives";
import { useAuth } from "../context/AuthContext";
import { useTenants } from "../context/TenantContext";
import { titleCase } from "../lib/format";

type ScopeView = "all" | "selected" | "available";

export function ProvidersPage() {
  const { permissions } = useAuth();
  const { selectedTenantId, selectedTenant } = useTenants();
  const { showToast } = useToast();
  const [providers, setProviders] = useState<ProviderMetadata[]>([]);
  const [selectedProviderKey, setSelectedProviderKey] = useState("");
  const [providerScopes, setProviderScopes] = useState<ProviderScopes | null>(null);
  const [providerConfig, setProviderConfig] = useState<ProviderConfig | null>(null);
  const [selectedScopes, setSelectedScopes] = useState<string[]>([]);
  const [scopeView, setScopeView] = useState<ScopeView>("all");
  const [loadingProviders, setLoadingProviders] = useState(true);
  const [loadingConfig, setLoadingConfig] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadProviders = async () => {
    setLoadingProviders(true);
    setError(null);
    try {
      const result = await api.listProviders();
      setProviders(result.providers);
      setSelectedProviderKey((current) => current || result.providers[0]?.providerKey || "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load providers");
    } finally {
      setLoadingProviders(false);
    }
  };

  useEffect(() => {
    void loadProviders();
  }, []);

  useEffect(() => {
    let ignore = false;
    async function loadProviderConfig() {
      if (!selectedProviderKey) {
        return;
      }
      setLoadingConfig(true);
      setError(null);
      try {
        const [scopes, config] = await Promise.all([
          api.getProviderScopes(selectedProviderKey),
          selectedTenantId
            ? api.getProviderConfig(selectedTenantId, selectedProviderKey)
            : Promise.resolve(null)
        ]);
        if (!ignore) {
          setProviderScopes(scopes);
          setProviderConfig(config);
          setSelectedScopes(config?.scopes ?? scopes.defaultScopes);
        }
      } catch (err) {
        if (!ignore) {
          setError(err instanceof Error ? err.message : "Unable to load provider config");
        }
      } finally {
        if (!ignore) {
          setLoadingConfig(false);
        }
      }
    }
    void loadProviderConfig();
    return () => {
      ignore = true;
    };
  }, [selectedProviderKey, selectedTenantId]);

  const selectedProvider = providers.find(
    (provider) => provider.providerKey === selectedProviderKey
  );

  const scopeRows = useMemo(() => {
    if (!providerScopes) {
      return [];
    }
    const metadataByScope = new Map(
      providerScopes.scopeMetadata.map((scope) => [scope.scope, scope])
    );
    return providerScopes.supportedScopes
      .map((scope) => ({
        scope,
        label: metadataByScope.get(scope)?.label ?? scope,
        description: metadataByScope.get(scope)?.description,
        group: metadataByScope.get(scope)?.group,
        selected: selectedScopes.includes(scope),
        baseline: providerScopes.baselineScopes.includes(scope),
        defaultScope: providerScopes.defaultScopes.includes(scope)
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
  }, [providerScopes, scopeView, selectedScopes]);

  const toggleScope = (scope: string) => {
    setSelectedScopes((current) =>
      current.includes(scope)
        ? current.filter((candidate) => candidate !== scope)
        : [...current, scope]
    );
  };

  const saveConfig = async () => {
    if (!selectedTenantId || !selectedProviderKey) {
      return;
    }
    setSaving(true);
    try {
      const saved = await api.updateProviderConfig(
        selectedTenantId,
        selectedProviderKey,
        selectedScopes
      );
      setProviderConfig(saved);
      setSelectedScopes(saved.scopes);
      showToast("Provider config saved", "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to save provider config", "error");
    } finally {
      setSaving(false);
    }
  };

  if (loadingProviders) {
    return <LoadingState label="Loading providers" />;
  }

  if (error && providers.length === 0) {
    return (
      <ErrorState
        message={error}
        action={
          <Button variant="secondary" onClick={() => void loadProviders()}>
            Retry
          </Button>
        }
      />
    );
  }

  return (
    <div className="page-stack providers-layout">
      <section className="section-block">
        <div className="section-heading">
          <div>
            <h3>Supported providers</h3>
            <p>Provider capabilities and refresh behavior exposed by the API.</p>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="Refresh providers"
            onClick={() => void loadProviders()}
          >
            <RefreshCw size={16} aria-hidden="true" />
          </button>
        </div>
        <Table
          rows={providers}
          getRowKey={(provider) => provider.providerKey}
          columns={[
            {
              key: "provider",
              header: "Provider",
              render: (provider) => (
                <button
                  type="button"
                  className={`table-link ${
                    selectedProviderKey === provider.providerKey ? "active" : ""
                  }`}
                  onClick={() => setSelectedProviderKey(provider.providerKey)}
                >
                  {provider.displayName}
                </button>
              )
            },
            {
              key: "capabilities",
              header: "Capabilities",
              render: (provider) => (
                <div className="chip-list">
                  {provider.capabilities.map((capability) => (
                    <Chip key={capability}>{capability}</Chip>
                  ))}
                </div>
              )
            },
            {
              key: "refresh",
              header: "Refresh",
              render: (provider) => titleCase(provider.refreshMode)
            }
          ]}
        />
      </section>

      <section className="section-block">
        <div className="section-heading">
          <div>
            <h3>{selectedProvider?.displayName ?? "Provider"} scopes</h3>
            <p>
              {selectedTenant
                ? `Tenant config for ${selectedTenant.name || selectedTenant.id}`
                : "Select a tenant to edit provider scopes."}
            </p>
          </div>
          <div className="toolbar-actions">
            <Segment
              value={scopeView}
              ariaLabel="Filter provider scopes"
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
          <LoadingState label="Loading provider config" />
        ) : error ? (
          <ErrorState title="Provider config unavailable" message={error} />
        ) : (
          <>
            <div className="stat-grid compact">
              <StatCard
                label="Selected scopes"
                value={selectedScopes.length}
                detail={providerConfig ? "Tenant override" : "Default preview"}
              />
              <StatCard
                label="Supported scopes"
                value={providerScopes?.supportedScopes.length ?? 0}
                detail="Provider registry"
              />
              <StatCard
                label="Baseline scopes"
                value={providerScopes?.baselineScopes.length ?? 0}
                detail="Provider minimum"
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
  );
}
