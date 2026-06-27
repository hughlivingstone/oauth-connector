import {
  ExchangeCodeInput,
  RefreshTokenInput,
  UnknownProviderScopeError,
  parseExpiresAt,
  parseJson,
  splitCommaScopeString,
  splitScopeString,
  unique
} from "./shared";

export const SLACK_PROVIDER_KEY = "slack";
export const SLACK_AUTHORIZATION_URL = "https://slack.com/oauth/v2/authorize";
export const SLACK_API_ORIGIN = "https://slack.com";
export const SLACK_OAUTH_ACCESS_URL = "https://slack.com/api/oauth.v2.access";
export const SLACK_AUTH_TEST_URL = "https://slack.com/api/auth.test";

export const SLACK_TOKEN_ROTATION_MODES = ["required", "disabled"] as const;
export type SlackTokenRotationMode = (typeof SLACK_TOKEN_ROTATION_MODES)[number];

export const SLACK_SCOPES = [
  "bot:chat:write",
  "bot:chat:write.public",
  "bot:channels:read",
  "bot:channels:history",
  "bot:groups:read",
  "bot:groups:history",
  "user:search:read"
] as const;

export const SLACK_CHAT_WRITE_SCOPE = "bot:chat:write";
export const DEFAULT_SLACK_SCOPES = [SLACK_CHAT_WRITE_SCOPE] as const;

export interface SlackAuthorizationUrlInput {
  clientId: string;
  redirectUri: string;
  state: string;
  scopes: string[];
}

export interface SlackTokenResult {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  expiresAt?: Date;
  scope?: string;
  tokenType?: string;
  providerMetadata?: Record<string, unknown>;
}

export interface SlackAuthTestResult {
  ok?: boolean;
  url?: string;
  team?: string;
  user?: string;
  team_id?: string;
  user_id?: string;
  bot_id?: string;
  enterprise_id?: string;
  error?: string;
}

export interface SlackOAuthClientOptions {
  clientId: string;
  clientSecret: string;
  tokenRotationMode?: SlackTokenRotationMode;
  fetchImpl?: typeof fetch;
}

export function validateSlackScopes(scopes: string[]): string[] {
  const supported = new Set<string>(SLACK_SCOPES);
  const normalized = unique(scopes);
  const unknown = normalized.filter((scope) => !supported.has(scope));
  if (unknown.length > 0) {
    throw new UnknownProviderScopeError(unknown, "Slack");
  }
  return normalized;
}

export function resolveSlackOAuthScopes(configuredScopes: string[]): string[] {
  return validateSlackScopes(configuredScopes);
}

export function buildSlackAuthorizationUrl(input: SlackAuthorizationUrlInput): string {
  const scopes = splitSlackScopes(validateSlackScopes(input.scopes));
  const url = new URL(SLACK_AUTHORIZATION_URL);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("state", input.state);
  if (scopes.bot.length > 0) {
    url.searchParams.set("scope", scopes.bot.join(","));
  }
  if (scopes.user.length > 0) {
    url.searchParams.set("user_scope", scopes.user.join(","));
  }
  return url.toString();
}

export class SlackOAuthError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly providerError?: string
  ) {
    super(message);
    this.name = "SlackOAuthError";
  }
}

export class SlackOAuthClient {
  public readonly tokenRotationMode: SlackTokenRotationMode;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: SlackOAuthClientOptions) {
    this.clientId = options.clientId;
    this.clientSecret = options.clientSecret;
    this.tokenRotationMode = options.tokenRotationMode ?? "required";
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async exchangeCode(input: ExchangeCodeInput): Promise<SlackTokenResult> {
    return this.requestToken({
      code: input.code,
      client_id: this.clientId,
      client_secret: this.clientSecret,
      redirect_uri: input.redirectUri
    });
  }

  async refresh(input: RefreshTokenInput): Promise<SlackTokenResult> {
    if (this.tokenRotationMode === "disabled") {
      throw new SlackOAuthError("Slack token rotation is disabled");
    }
    return this.requestToken({
      grant_type: "refresh_token",
      client_id: this.clientId,
      client_secret: this.clientSecret,
      refresh_token: input.refreshToken
    });
  }

  async getIdentity(accessToken: string): Promise<SlackAuthTestResult> {
    const response = await this.fetchImpl(SLACK_AUTH_TEST_URL, {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/x-www-form-urlencoded"
      }
    });
    const body = (await parseJson(response)) as SlackAuthTestResult;
    if (!response.ok) {
      throw new SlackOAuthError("Slack auth.test request failed", response.status);
    }
    if (body.ok !== true) {
      throw new SlackOAuthError(
        "Slack auth.test request failed",
        response.status,
        typeof body.error === "string" ? body.error : undefined
      );
    }
    return body;
  }

  private async requestToken(body: Record<string, string>): Promise<SlackTokenResult> {
    const response = await this.fetchImpl(SLACK_OAUTH_ACCESS_URL, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams(body)
    });
    const json = await parseJson(response);
    if (!response.ok) {
      throw new SlackOAuthError("Slack token request failed", response.status);
    }
    if (json.ok !== true) {
      throw new SlackOAuthError(
        "Slack token request failed",
        response.status,
        typeof json.error === "string" ? json.error : undefined
      );
    }
    return this.parseTokenResponse(json);
  }

  private parseTokenResponse(json: Record<string, unknown>): SlackTokenResult {
    const authedUser = asRecord(json.authed_user);
    const accessToken =
      typeof json.access_token === "string"
        ? json.access_token
        : typeof authedUser?.access_token === "string"
          ? authedUser.access_token
          : undefined;
    if (!accessToken) {
      throw new SlackOAuthError("Slack token response did not include access_token");
    }

    const tokenType =
      typeof json.token_type === "string"
        ? json.token_type
        : typeof authedUser?.token_type === "string"
          ? authedUser.token_type
          : undefined;
    const refreshToken =
      typeof json.refresh_token === "string"
        ? json.refresh_token
        : typeof authedUser?.refresh_token === "string"
          ? authedUser.refresh_token
          : undefined;
    const expiresInValue = json.expires_in ?? authedUser?.expires_in;

    if (this.tokenRotationMode === "required" && (!refreshToken || !expiresInValue)) {
      throw new SlackOAuthError(
        "Slack token rotation is required but the response was not rotatable",
        200,
        "token_rotation_required"
      );
    }

    const expiry =
      expiresInValue === undefined ? undefined : parseExpiresAt(expiresInValue, 43_200);
    const scope = resolveSlackResponseScope(json, tokenType);

    return {
      accessToken,
      refreshToken,
      expiresIn: expiry?.expiresIn,
      expiresAt: expiry?.expiresAt,
      scope,
      tokenType,
      providerMetadata: extractSlackProviderMetadata(json)
    };
  }
}

export function resolveSlackGrantedScopes(
  tokenScope: string | undefined,
  fallbackScopes: string[]
): string[] {
  const parsed = splitScopeString(tokenScope);
  return parsed.length > 0 ? unique(parsed) : fallbackScopes;
}

function resolveSlackResponseScope(
  json: Record<string, unknown>,
  tokenType?: string
): string | undefined {
  const scopes: string[] = [];
  const authedUser = asRecord(json.authed_user);

  if (typeof json.scope === "string") {
    const prefix = tokenType === "user" ? "user" : "bot";
    scopes.push(...prefixSlackScopes(splitCommaScopeString(json.scope), prefix));
  }
  if (typeof authedUser?.scope === "string") {
    scopes.push(...prefixSlackScopes(splitCommaScopeString(authedUser.scope), "user"));
  }

  const uniqueScopes = unique(scopes);
  return uniqueScopes.length > 0 ? uniqueScopes.join(" ") : undefined;
}

function prefixSlackScopes(scopes: string[], prefix: "bot" | "user"): string[] {
  return scopes.map((scope) => (scope.startsWith(`${prefix}:`) ? scope : `${prefix}:${scope}`));
}

function splitSlackScopes(scopes: string[]): { bot: string[]; user: string[] } {
  return scopes.reduce(
    (acc, scope) => {
      if (scope.startsWith("bot:")) {
        acc.bot.push(scope.slice("bot:".length));
      } else if (scope.startsWith("user:")) {
        acc.user.push(scope.slice("user:".length));
      }
      return acc;
    },
    { bot: [] as string[], user: [] as string[] }
  );
}

function extractSlackProviderMetadata(
  json: Record<string, unknown>
): Record<string, unknown> {
  const team = asRecord(json.team);
  const enterprise = asRecord(json.enterprise);
  const authedUser = asRecord(json.authed_user);
  const metadata: Record<string, unknown> = {};

  assignIfString(metadata, "teamId", team?.id);
  assignIfString(metadata, "teamName", team?.name);
  assignIfString(metadata, "enterpriseId", enterprise?.id);
  assignIfString(metadata, "enterpriseName", enterprise?.name);
  assignIfString(metadata, "botUserId", json.bot_user_id);
  assignIfString(metadata, "botId", json.bot_id);
  assignIfString(metadata, "appId", json.app_id);
  assignIfString(metadata, "authedUserId", authedUser?.id);

  return metadata;
}

function assignIfString(
  target: Record<string, unknown>,
  key: string,
  value: unknown
): void {
  if (typeof value === "string" && value.length > 0) {
    target[key] = value;
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
