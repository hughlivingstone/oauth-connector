export type IsoDateString = string;

export type SupportedProviderKey =
  | "microsoft"
  | "google"
  | "github"
  | "notion"
  | "linear"
  | "slack"
  | (string & {});
export type SupportedIntegrationKey =
  | "google-gmail"
  | "google-calendar"
  | "google-drive"
  | "microsoft-outlook"
  | "microsoft-calendar"
  | "microsoft-onedrive"
  | "github"
  | "slack"
  | "notion"
  | "linear"
  | (string & {});

export type ConnectionStatus =
  | "ACTIVE"
  | "REFRESH_FAILED_RETRYABLE"
  | "RECONNECT_REQUIRED"
  | "REVOKED"
  | "DELETED";

export interface OAuthVaultClientOptions {
  baseUrl: string;
  apiKey?: string;
  fetchImpl?: FetchImplementation;
}

export type FetchImplementation = (
  input: string,
  init?: FetchRequestInit
) => Promise<FetchResponse>;

export interface FetchRequestInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface FetchResponse {
  status: number;
  ok?: boolean;
  headers?: {
    get(name: string): string | null;
  };
  text(): Promise<string>;
}

export interface CreateTenantRequest {
  name?: string;
}

export interface CreateTenantResponse {
  id: string;
  name: string | null;
  integrationConfigs: IntegrationConfig[];
  createdAt: IsoDateString;
}

export interface IntegrationConfig {
  tenantId: string;
  integrationKey: SupportedIntegrationKey;
  providerKey: SupportedProviderKey;
  scopes: string[];
}

export interface AuthorizeConnectionRequest {
  integrationKey: SupportedIntegrationKey;
  userId: string;
  redirectAfter?: string;
}

export interface AuthorizeConnectionResponse {
  authorizationUrl: string;
}

export interface ListConnectionsRequest {
  userId?: string;
  integrationKey?: SupportedIntegrationKey | string;
  providerKey?: SupportedProviderKey | string;
}

export interface ListConnectionsResponse {
  connections: Connection[];
}

export interface Connection {
  id: string;
  tenantId: string;
  userId: string;
  integrationKey: SupportedIntegrationKey | string;
  providerKey: SupportedProviderKey | string;
  providerAccountId: string | null;
  displayName: string | null;
  grantedScopes: string[];
  status: ConnectionStatus;
  scopeUpdateAvailable: boolean;
  expiresAt: IsoDateString | null;
  refreshAfter: IsoDateString | null;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
}

export interface IssueTokenRequest {
  requiredScopes: string[];
}

export interface IssueTokenResponse {
  accessToken: string;
  expiresAt: IsoDateString | null;
  integrationKey: SupportedIntegrationKey | string;
  providerKey: SupportedProviderKey | string;
  connectionId: string;
  grantedScopes: string[];
}

export interface ProxyConnectionRequest {
  method: string;
  url: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface ProxyConnectionResponse<TBody = unknown> {
  status: number;
  body: TBody;
}

export interface OAuthVaultApiErrorOptions {
  status: number;
  method: string;
  url: string;
  body: unknown;
}

export class OAuthVaultApiError extends Error {
  readonly status: number;
  readonly method: string;
  readonly url: string;
  readonly body: unknown;

  constructor(message: string, options: OAuthVaultApiErrorOptions) {
    super(message);
    this.name = "OAuthVaultApiError";
    this.status = options.status;
    this.method = options.method;
    this.url = options.url;
    this.body = options.body;
    Object.setPrototypeOf(this, OAuthVaultApiError.prototype);
  }
}

export class OAuthVaultClient {
  private readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly fetchImpl: FetchImplementation;

  constructor(options: OAuthVaultClientOptions) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl);
    this.apiKey = options.apiKey;
    this.fetchImpl = resolveFetch(options.fetchImpl);
  }

  async createTenant(
    input: CreateTenantRequest = {}
  ): Promise<CreateTenantResponse> {
    return this.request<CreateTenantResponse>("POST", "/v1/tenants", {
      body: input,
      auth: false
    });
  }

  async authorizeConnection(
    input: AuthorizeConnectionRequest
  ): Promise<AuthorizeConnectionResponse> {
    return this.request<AuthorizeConnectionResponse>(
      "POST",
      "/v1/connections/authorize",
      {
        body: input
      }
    );
  }

  async startConnectionAuthorization(
    input: AuthorizeConnectionRequest
  ): Promise<AuthorizeConnectionResponse> {
    return this.authorizeConnection(input);
  }

  async listConnections(
    input: ListConnectionsRequest = {}
  ): Promise<ListConnectionsResponse> {
    return this.request<ListConnectionsResponse>("GET", "/v1/connections", {
      query: {
        userId: input.userId,
        integrationKey: input.integrationKey,
        providerKey: input.providerKey
      }
    });
  }

  async getConnection(connectionId: string): Promise<Connection> {
    return this.request<Connection>(
      "GET",
      `/v1/connections/${encodePathSegment(connectionId, "connectionId")}`
    );
  }

  async deleteConnection(connectionId: string): Promise<Connection> {
    return this.request<Connection>(
      "DELETE",
      `/v1/connections/${encodePathSegment(connectionId, "connectionId")}`
    );
  }

  async revokeConnection(connectionId: string): Promise<Connection> {
    return this.deleteConnection(connectionId);
  }

  async issueToken(
    connectionId: string,
    input: IssueTokenRequest
  ): Promise<IssueTokenResponse> {
    return this.request<IssueTokenResponse>(
      "POST",
      `/v1/connections/${encodePathSegment(connectionId, "connectionId")}/token`,
      {
        body: input
      }
    );
  }

  async proxy<TBody = unknown>(
    connectionId: string,
    input: ProxyConnectionRequest
  ): Promise<ProxyConnectionResponse<TBody>> {
    return this.request<ProxyConnectionResponse<TBody>>(
      "POST",
      `/v1/connections/${encodePathSegment(connectionId, "connectionId")}/proxy`,
      {
        body: input
      }
    );
  }

  private async request<T>(
    method: string,
    path: string,
    options: {
      body?: unknown;
      query?: Record<string, string | undefined>;
      auth?: boolean;
    } = {}
  ): Promise<T> {
    const url = this.buildUrl(path, options.query);
    const headers: Record<string, string> = {
      accept: "application/json"
    };

    if (options.auth !== false) {
      headers.authorization = `Bearer ${this.requireApiKey()}`;
    }

    const init: FetchRequestInit = {
      method,
      headers
    };

    if (options.body !== undefined) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(options.body);
    }

    const response = await this.fetchImpl(url, init);
    const responseBody = await parseResponseBody(response);
    if (!isSuccess(response)) {
      throw new OAuthVaultApiError(
        formatApiErrorMessage(response.status, responseBody),
        {
          status: response.status,
          method,
          url,
          body: responseBody
        }
      );
    }

    return responseBody as T;
  }

  private buildUrl(path: string, query?: Record<string, string | undefined>): string {
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) {
        url.searchParams.set(key, value);
      }
    }
    return url.toString();
  }

  private requireApiKey(): string {
    if (!this.apiKey) {
      throw new Error("apiKey is required for this OAuth Vault endpoint");
    }
    return this.apiKey;
  }
}

export function createOAuthVaultClient(
  options: OAuthVaultClientOptions
): OAuthVaultClient {
  return new OAuthVaultClient(options);
}

function normalizeBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim();
  if (!trimmed) {
    throw new Error("baseUrl is required");
  }
  try {
    new URL(trimmed);
  } catch {
    throw new Error("baseUrl must be an absolute URL");
  }
  return trimmed.replace(/\/+$/, "");
}

function resolveFetch(fetchImpl?: FetchImplementation): FetchImplementation {
  if (fetchImpl) {
    return fetchImpl;
  }
  const globalFetch = globalThis.fetch as unknown as FetchImplementation | undefined;
  if (!globalFetch) {
    throw new Error("fetchImpl is required when global fetch is unavailable");
  }
  return globalFetch;
}

async function parseResponseBody(response: FetchResponse): Promise<unknown> {
  const text = await response.text();
  if (!text) {
    return undefined;
  }
  const contentType = response.headers?.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return parseJsonOrText(text);
  }
  return parseJsonOrText(text);
}

function parseJsonOrText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function isSuccess(response: FetchResponse): boolean {
  if (typeof response.ok === "boolean") {
    return response.ok;
  }
  return response.status >= 200 && response.status < 300;
}

function formatApiErrorMessage(status: number, body: unknown): string {
  const detail = extractErrorDetail(body);
  if (!detail) {
    return `OAuth Vault API request failed with status ${status}`;
  }
  return `OAuth Vault API request failed with status ${status}: ${detail}`;
}

function extractErrorDetail(body: unknown): string | undefined {
  if (typeof body === "string") {
    return body;
  }
  if (!body || typeof body !== "object") {
    return undefined;
  }
  const message = (body as { message?: unknown }).message;
  if (typeof message === "string") {
    return message;
  }
  if (Array.isArray(message)) {
    return message.filter((item) => typeof item === "string").join(", ");
  }
  return undefined;
}

function encodePathSegment(value: string, name: string): string {
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return encodeURIComponent(value);
}
