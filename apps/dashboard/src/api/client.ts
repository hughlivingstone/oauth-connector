import type {
  AdminRole,
  AdminApiKeyMetadata,
  AdminConnection,
  AdminUser,
  ApiKeyMetadata,
  CreatedAdminInvite,
  CreatedApiKey,
  CurrentAdminSession,
  ListConnectionsFilters,
  OAuthWebhookConfig,
  IntegrationConfig,
  IntegrationMetadata,
  IntegrationScopes,
  TenantDetail,
  TenantSummary,
  Connection,
  AdminInvite,
  TenantStatus,
  WebhookDelivery,
  WebhookDeliveryAction
} from "./types";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "";

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

interface RequestOptions {
  method?: HttpMethod;
  body?: unknown;
  query?: Record<string, string | undefined>;
}

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, message: string, body: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const url = new URL(path, API_BASE_URL || window.location.origin);
  Object.entries(options.query ?? {}).forEach(([key, value]) => {
    if (value) {
      url.searchParams.set(key, value);
    }
  });

  const response = await fetch(url.toString(), {
    method: options.method ?? "GET",
    credentials: "include",
    headers:
      options.body === undefined
        ? undefined
        : {
            "content-type": "application/json"
          },
    body: options.body === undefined ? undefined : JSON.stringify(options.body)
  });

  const body = await parseBody(response);
  if (!response.ok) {
    throw new ApiError(response.status, errorMessage(body, response.statusText), body);
  }

  return body as T;
}

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function errorMessage(body: unknown, fallback: string): string {
  if (typeof body === "object" && body && "message" in body) {
    const message = (body as { message?: unknown }).message;
    if (Array.isArray(message)) {
      return message.join(", ");
    }
    if (typeof message === "string") {
      return message;
    }
  }
  return fallback || "Request failed";
}

export const api = {
  async login(input: { email: string; password: string }) {
    return request<{ user: AdminUser }>("/v1/admin/auth/login", {
      method: "POST",
      body: input
    });
  },

  async logout() {
    return request<{ loggedOut: boolean }>("/v1/admin/auth/logout", {
      method: "POST"
    });
  },

  async me() {
    return request<CurrentAdminSession>("/v1/admin/auth/me");
  },

  async listTenants() {
    return request<{ tenants: TenantSummary[] }>("/v1/admin/tenants");
  },

  async getTenant(tenantId: string) {
    return request<TenantDetail>(`/v1/admin/tenants/${encodeURIComponent(tenantId)}`);
  },

  async createTenant(input: { name?: string; status?: TenantStatus }) {
    return request<TenantDetail>("/v1/admin/tenants", {
      method: "POST",
      body: input
    });
  },

  async updateTenant(tenantId: string, input: { name?: string | null }) {
    return request<TenantDetail>(`/v1/admin/tenants/${encodeURIComponent(tenantId)}`, {
      method: "PUT",
      body: input
    });
  },

  async updateTenantStatus(tenantId: string, status: TenantStatus) {
    return request<TenantDetail>(
      `/v1/admin/tenants/${encodeURIComponent(tenantId)}/status`,
      {
        method: "PUT",
        body: { status }
      }
    );
  },

  async deleteTenant(tenantId: string) {
    return request<{ deleted: boolean; tenantId: string }>(
      `/v1/admin/tenants/${encodeURIComponent(tenantId)}`,
      {
        method: "DELETE"
      }
    );
  },

  async listIntegrations() {
    return request<{ integrations: IntegrationMetadata[] }>("/v1/admin/integrations");
  },

  async getIntegrationScopes(integrationKey: string) {
    return request<IntegrationScopes>(
      `/v1/admin/integrations/${encodeURIComponent(integrationKey)}/scopes`
    );
  },

  async getIntegrationConfig(tenantId: string, integrationKey: string) {
    return request<IntegrationConfig>(
      `/v1/admin/tenants/${encodeURIComponent(
        tenantId
      )}/integration-configs/${encodeURIComponent(integrationKey)}`
    );
  },

  async updateIntegrationConfig(
    tenantId: string,
    integrationKey: string,
    scopes: string[]
  ) {
    return request<IntegrationConfig>(
      `/v1/admin/tenants/${encodeURIComponent(
        tenantId
      )}/integration-configs/${encodeURIComponent(integrationKey)}`,
      {
        method: "PUT",
        body: { scopes }
      }
    );
  },

  async listConnections(tenantId: string, filters: ListConnectionsFilters = {}) {
    return request<{ connections: Connection[] }>(
      `/v1/admin/tenants/${encodeURIComponent(tenantId)}/connections`,
      {
        query: filters
      }
    );
  },

  async listAdminConnections(filters: ListConnectionsFilters = {}) {
    return request<{ connections: AdminConnection[] }>("/v1/admin/connections", {
      query: filters
    });
  },

  async revokeConnection(tenantId: string, connectionId: string) {
    return request<Connection>(
      `/v1/admin/tenants/${encodeURIComponent(
        tenantId
      )}/connections/${encodeURIComponent(connectionId)}`,
      {
        method: "DELETE"
      }
    );
  },

  async listApiKeys(tenantId: string) {
    return request<{ apiKeys: ApiKeyMetadata[] }>(
      `/v1/admin/tenants/${encodeURIComponent(tenantId)}/api-keys`
    );
  },

  async listAdminApiKeys(tenantId?: string) {
    return request<{ apiKeys: AdminApiKeyMetadata[] }>("/v1/admin/api-keys", {
      query: { tenantId }
    });
  },

  async createApiKey(tenantId: string, input: { name?: string }) {
    return request<CreatedApiKey>(`/v1/tenants/${encodeURIComponent(tenantId)}/api-keys`, {
      method: "POST",
      body: input
    });
  },

  async revokeApiKey(tenantId: string, apiKeyId: string) {
    return request<{ revoked: boolean }>(
      `/v1/tenants/${encodeURIComponent(tenantId)}/api-keys/${encodeURIComponent(
        apiKeyId
      )}`,
      {
        method: "DELETE"
      }
    );
  },

  async getOAuthWebhook(tenantId: string) {
    try {
      return await request<OAuthWebhookConfig>(
        `/v1/admin/tenants/${encodeURIComponent(tenantId)}/oauth-webhook`
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return null;
      }
      throw error;
    }
  },

  async updateOAuthWebhook(
    tenantId: string,
    input: { url: string; enabled?: boolean }
  ) {
    return request<OAuthWebhookConfig>(
      `/v1/admin/tenants/${encodeURIComponent(tenantId)}/oauth-webhook`,
      {
        method: "PUT",
        body: input
      }
    );
  },

  async rotateOAuthWebhookSecret(tenantId: string) {
    return request<OAuthWebhookConfig>(
      `/v1/admin/tenants/${encodeURIComponent(tenantId)}/oauth-webhook/rotate-secret`,
      {
        method: "POST"
      }
    );
  },

  async disableOAuthWebhook(tenantId: string) {
    return request<OAuthWebhookConfig>(
      `/v1/admin/tenants/${encodeURIComponent(tenantId)}/oauth-webhook`,
      {
        method: "DELETE"
      }
    );
  },

  async listWebhookDeliveries(
    tenantId: string,
    input: { status?: string; limit?: string } = {}
  ) {
    return request<{ deliveries: WebhookDelivery[] }>(
      `/v1/admin/tenants/${encodeURIComponent(tenantId)}/oauth-webhook/deliveries`,
      {
        query: input
      }
    );
  },

  async sendWebhookTest(tenantId: string, sendNow = false) {
    return request<WebhookDeliveryAction>(
      `/v1/admin/tenants/${encodeURIComponent(tenantId)}/oauth-webhook/test`,
      {
        method: "POST",
        body: { sendNow }
      }
    );
  },

  async retryWebhookDelivery(tenantId: string, deliveryId: string, sendNow = false) {
    return request<WebhookDeliveryAction>(
      `/v1/admin/tenants/${encodeURIComponent(
        tenantId
      )}/oauth-webhook/deliveries/${encodeURIComponent(deliveryId)}/retry`,
      {
        method: "POST",
        body: { sendNow }
      }
    );
  },

  async listAdminUsers() {
    return request<{ users: AdminUser[] }>("/v1/admin/users");
  },

  async updateAdminUserRole(userId: string, role: AdminRole) {
    return request<AdminUser>(`/v1/admin/users/${encodeURIComponent(userId)}/role`, {
      method: "PATCH",
      body: { role }
    });
  },

  async disableAdminUser(userId: string) {
    return request<{ disabled: boolean; user: AdminUser }>(
      `/v1/admin/users/${encodeURIComponent(userId)}/disable`,
      {
        method: "POST"
      }
    );
  },

  async listAdminInvites() {
    return request<{ invites: AdminInvite[] }>("/v1/admin/invites");
  },

  async createAdminInvite(role: AdminRole) {
    return request<CreatedAdminInvite>("/v1/admin/invites", {
      method: "POST",
      body: { role }
    });
  },

  async revokeAdminInvite(inviteId: string) {
    return request<{ revoked: boolean; invite: AdminInvite }>(
      `/v1/admin/invites/${encodeURIComponent(inviteId)}`,
      {
        method: "DELETE"
      }
    );
  }
};
