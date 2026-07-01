import {
  ExchangeCodeInput,
  RefreshTokenInput,
  UnknownProviderScopeError,
  parseExpiresAt,
  parseJson,
  splitScopeString,
  unique
} from "./shared";

export const LINEAR_PROVIDER_KEY = "linear";
export const LINEAR_AUTHORIZATION_URL = "https://linear.app/oauth/authorize";
export const LINEAR_TOKEN_URL = "https://api.linear.app/oauth/token";
export const LINEAR_API_ORIGIN = "https://api.linear.app";
export const LINEAR_GRAPHQL_URL = `${LINEAR_API_ORIGIN}/graphql`;

export const LINEAR_SCOPES = [
  "read",
  "write",
  "issues:create",
  "comments:create",
  "admin"
] as const;

export const LINEAR_READ_SCOPE = "read";
export const LINEAR_WRITE_SCOPE = "write";
export const LINEAR_ISSUES_CREATE_SCOPE = "issues:create";
export const LINEAR_COMMENTS_CREATE_SCOPE = "comments:create";
export const LINEAR_ADMIN_SCOPE = "admin";
export const DEFAULT_LINEAR_SCOPES = [LINEAR_READ_SCOPE] as const;

export interface LinearAuthorizationUrlInput {
  clientId: string;
  redirectUri: string;
  state: string;
  scopes: string[];
  codeChallenge: string;
}

export interface LinearTokenResult {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  expiresAt?: Date;
  scope?: string;
  tokenType?: string;
}

export interface LinearViewerResult {
  id?: string;
  name?: string | null;
  displayName?: string | null;
  email?: string | null;
}

export interface LinearOAuthClientOptions {
  clientId: string;
  clientSecret: string;
  fetchImpl?: typeof fetch;
}

export function validateLinearScopes(scopes: string[]): string[] {
  const supported = new Set<string>(LINEAR_SCOPES);
  const normalized = unique(scopes);
  const unknown = normalized.filter((scope) => !supported.has(scope));
  if (unknown.length > 0) {
    throw new UnknownProviderScopeError(unknown, "Linear");
  }
  return normalized;
}

export function resolveLinearOAuthScopes(configuredScopes: string[]): string[] {
  return validateLinearScopes(configuredScopes);
}

export function buildLinearAuthorizationUrl(input: LinearAuthorizationUrlInput): string {
  const url = new URL(LINEAR_AUTHORIZATION_URL);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", validateLinearScopes(input.scopes).join(" "));
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export class LinearOAuthError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly providerError?: string
  ) {
    super(message);
    this.name = "LinearOAuthError";
  }
}

export class LinearOAuthClient {
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: LinearOAuthClientOptions) {
    this.clientId = options.clientId;
    this.clientSecret = options.clientSecret;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async exchangeCode(input: ExchangeCodeInput): Promise<LinearTokenResult> {
    return this.requestToken({
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: input.redirectUri,
      code_verifier: input.codeVerifier
    });
  }

  async refresh(input: RefreshTokenInput): Promise<LinearTokenResult> {
    return this.requestToken({
      grant_type: "refresh_token",
      refresh_token: input.refreshToken
    });
  }

  async getViewer(accessToken: string): Promise<LinearViewerResult> {
    const response = await this.fetchImpl(LINEAR_GRAPHQL_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        query: "query OAuthVaultViewer { viewer { id name displayName email } }"
      })
    });
    const body = await parseJson(response);
    if (!response.ok) {
      throw new LinearOAuthError(
        "Linear viewer request failed",
        response.status,
        extractLinearError(body)
      );
    }
    if (Array.isArray(body.errors) && body.errors.length > 0) {
      throw new LinearOAuthError("Linear viewer request failed", response.status);
    }
    const data = asRecord(body.data);
    const viewer = asRecord(data?.viewer);
    return (viewer ?? {}) as LinearViewerResult;
  }

  private async requestToken(body: Record<string, string>): Promise<LinearTokenResult> {
    const response = await this.fetchImpl(LINEAR_TOKEN_URL, {
      method: "POST",
      headers: {
        authorization: `Basic ${Buffer.from(`${this.clientId}:${this.clientSecret}`).toString(
          "base64"
        )}`,
        "content-type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams(body)
    });
    const json = await parseJson(response);
    if (!response.ok) {
      throw new LinearOAuthError(
        "Linear token request failed",
        response.status,
        extractLinearError(json)
      );
    }
    if (typeof json.access_token !== "string") {
      throw new LinearOAuthError("Linear token response did not include access_token");
    }
    const expiry =
      json.expires_in === undefined ? undefined : parseExpiresAt(json.expires_in, 3600);
    return {
      accessToken: json.access_token,
      refreshToken:
        typeof json.refresh_token === "string" ? json.refresh_token : undefined,
      expiresIn: expiry?.expiresIn,
      expiresAt: expiry?.expiresAt,
      scope: typeof json.scope === "string" ? json.scope : undefined,
      tokenType: typeof json.token_type === "string" ? json.token_type : undefined
    };
  }
}

export function resolveLinearGrantedScopes(
  tokenScope: string | undefined,
  fallbackScopes: string[]
): string[] {
  const parsed = splitScopeString(tokenScope);
  return parsed.length > 0 ? unique(parsed) : fallbackScopes;
}

function extractLinearError(body: Record<string, unknown>): string | undefined {
  if (typeof body.error === "string") {
    return body.error;
  }
  if (typeof body.error_description === "string") {
    return body.error_description;
  }
  return undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}
