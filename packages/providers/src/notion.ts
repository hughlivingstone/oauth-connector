import {
  ExchangeCodeInput,
  RefreshTokenInput,
  UnknownProviderScopeError,
  parseExpiresAt,
  parseJson,
  unique
} from "./shared";

export const NOTION_PROVIDER_KEY = "notion";
export const NOTION_AUTHORIZATION_URL = "https://api.notion.com/v1/oauth/authorize";
export const NOTION_TOKEN_URL = "https://api.notion.com/v1/oauth/token";
export const NOTION_API_ORIGIN = "https://api.notion.com";
export const NOTION_USERS_ME_URL = `${NOTION_API_ORIGIN}/v1/users/me`;
export const NOTION_API_VERSION = "2026-03-11";

export const NOTION_SCOPES = [
  "content:read",
  "content:update",
  "content:insert",
  "comments:read",
  "comments:insert",
  "users:read",
  "users:read_email"
] as const;

export const NOTION_CONTENT_READ_SCOPE = "content:read";
export const NOTION_CONTENT_UPDATE_SCOPE = "content:update";
export const NOTION_CONTENT_INSERT_SCOPE = "content:insert";
export const NOTION_COMMENTS_READ_SCOPE = "comments:read";
export const NOTION_COMMENTS_INSERT_SCOPE = "comments:insert";
export const NOTION_USERS_READ_SCOPE = "users:read";
export const DEFAULT_NOTION_SCOPES = [NOTION_CONTENT_READ_SCOPE] as const;

export interface NotionAuthorizationUrlInput {
  clientId: string;
  redirectUri: string;
  state: string;
  scopes: string[];
  codeChallenge: string;
}

export interface NotionTokenResult {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  expiresAt?: Date;
  scope?: string;
  tokenType?: string;
  providerMetadata?: Record<string, unknown>;
}

export interface NotionMeResult {
  id?: string;
  name?: string | null;
  type?: string;
  bot?: {
    owner?: unknown;
    workspace_name?: string | null;
  };
  person?: {
    email?: string;
  };
}

export interface NotionOAuthClientOptions {
  clientId: string;
  clientSecret: string;
  fetchImpl?: typeof fetch;
}

export function validateNotionScopes(scopes: string[]): string[] {
  const supported = new Set<string>(NOTION_SCOPES);
  const normalized = unique(scopes);
  const unknown = normalized.filter((scope) => !supported.has(scope));
  if (unknown.length > 0) {
    throw new UnknownProviderScopeError(unknown, "Notion");
  }
  return normalized;
}

export function resolveNotionOAuthScopes(configuredScopes: string[]): string[] {
  return validateNotionScopes(configuredScopes);
}

export function buildNotionAuthorizationUrl(input: NotionAuthorizationUrlInput): string {
  validateNotionScopes(input.scopes);
  const url = new URL(NOTION_AUTHORIZATION_URL);
  url.searchParams.set("owner", "user");
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", input.state);
  return url.toString();
}

export class NotionOAuthError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly providerError?: string
  ) {
    super(message);
    this.name = "NotionOAuthError";
  }
}

export class NotionOAuthClient {
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: NotionOAuthClientOptions) {
    this.clientId = options.clientId;
    this.clientSecret = options.clientSecret;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async exchangeCode(input: ExchangeCodeInput): Promise<NotionTokenResult> {
    return this.requestToken({
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: input.redirectUri
    });
  }

  async refresh(input: RefreshTokenInput): Promise<NotionTokenResult> {
    return this.requestToken({
      grant_type: "refresh_token",
      refresh_token: input.refreshToken
    });
  }

  async getMe(accessToken: string): Promise<NotionMeResult> {
    const response = await this.fetchImpl(NOTION_USERS_ME_URL, {
      headers: {
        authorization: `Bearer ${accessToken}`,
        "notion-version": NOTION_API_VERSION
      }
    });
    const body = await parseJson(response);
    if (!response.ok) {
      throw new NotionOAuthError(
        "Notion users/me request failed",
        response.status,
        typeof body.code === "string" ? body.code : undefined
      );
    }
    return body as NotionMeResult;
  }

  private async requestToken(body: Record<string, string>): Promise<NotionTokenResult> {
    const response = await this.fetchImpl(NOTION_TOKEN_URL, {
      method: "POST",
      headers: {
        accept: "application/json",
        authorization: `Basic ${Buffer.from(`${this.clientId}:${this.clientSecret}`).toString(
          "base64"
        )}`,
        "content-type": "application/json",
        "notion-version": NOTION_API_VERSION
      },
      body: JSON.stringify(body)
    });
    const json = await parseJson(response);
    if (!response.ok) {
      throw new NotionOAuthError(
        "Notion token request failed",
        response.status,
        typeof json.code === "string"
          ? json.code
          : typeof json.error === "string"
            ? json.error
            : undefined
      );
    }
    if (typeof json.access_token !== "string") {
      throw new NotionOAuthError("Notion token response did not include access_token");
    }
    const expiry = parseExpiresAt(json.expires_in, 3600);
    return {
      accessToken: json.access_token,
      refreshToken:
        typeof json.refresh_token === "string" ? json.refresh_token : undefined,
      expiresIn: expiry.expiresIn,
      expiresAt: expiry.expiresAt,
      scope: undefined,
      tokenType: typeof json.token_type === "string" ? json.token_type : undefined,
      providerMetadata: extractNotionProviderMetadata(json)
    };
  }
}

export function resolveNotionGrantedScopes(
  _tokenScope: string | undefined,
  fallbackScopes: string[]
): string[] {
  return unique(fallbackScopes);
}

function extractNotionProviderMetadata(
  json: Record<string, unknown>
): Record<string, unknown> {
  return {
    botId: typeof json.bot_id === "string" ? json.bot_id : undefined,
    workspaceId:
      typeof json.workspace_id === "string" ? json.workspace_id : undefined,
    workspaceName:
      typeof json.workspace_name === "string" ? json.workspace_name : undefined,
    workspaceIcon:
      typeof json.workspace_icon === "string" ? json.workspace_icon : undefined,
    duplicatedTemplateId:
      typeof json.duplicated_template_id === "string"
        ? json.duplicated_template_id
        : undefined,
    owner: typeof json.owner === "object" && json.owner !== null ? json.owner : undefined
  };
}
