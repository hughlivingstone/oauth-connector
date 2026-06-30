import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import {
  BASELINE_GOOGLE_SCOPES,
  BASELINE_MICROSOFT_SCOPES,
  DEFAULT_GITHUB_SCOPES,
  DEFAULT_GOOGLE_SCOPES,
  DEFAULT_MICROSOFT_SCOPES,
  DEFAULT_NOTION_SCOPES,
  DEFAULT_SLACK_SCOPES,
  ExchangeCodeInput,
  GITHUB_API_ORIGIN,
  GITHUB_PROVIDER_KEY,
  GITHUB_PUBLIC_REPO_SCOPE,
  GITHUB_REPO_SCOPE,
  GITHUB_SCOPES,
  GitHubOAuthClient,
  GitHubOAuthError,
  GOOGLE_GMAIL_ORIGIN,
  GOOGLE_GMAIL_SEND_SCOPE,
  GOOGLE_PROVIDER_KEY,
  GOOGLE_WORKSPACE_SCOPES,
  GoogleOAuthClient,
  GoogleOAuthError,
  MICROSOFT_OUTLOOK_MAIL_SCOPES,
  MICROSOFT_PROVIDER_KEY,
  MICROSOFT_SEND_MAIL_SCOPE,
  MicrosoftOAuthClient,
  MicrosoftOAuthError,
  NOTION_API_ORIGIN,
  NOTION_COMMENTS_INSERT_SCOPE,
  NOTION_CONTENT_INSERT_SCOPE,
  NOTION_CONTENT_READ_SCOPE,
  NOTION_CONTENT_UPDATE_SCOPE,
  NOTION_PROVIDER_KEY,
  NOTION_SCOPES,
  NotionOAuthClient,
  NotionOAuthError,
  RefreshTokenInput,
  SLACK_API_ORIGIN,
  SLACK_CHAT_WRITE_SCOPE,
  SLACK_PROVIDER_KEY,
  SLACK_SCOPES,
  SlackOAuthClient,
  SlackOAuthError,
  buildGitHubAuthorizationUrl,
  buildGoogleAuthorizationUrl,
  buildMicrosoftAuthorizationUrl,
  buildNotionAuthorizationUrl,
  buildSlackAuthorizationUrl,
  resolveGitHubGrantedScopes,
  resolveGitHubOAuthScopes,
  resolveGoogleGrantedScopes,
  resolveGoogleOAuthScopes,
  resolveMicrosoftGrantedScopes,
  resolveMicrosoftOAuthScopes,
  resolveNotionGrantedScopes,
  resolveNotionOAuthScopes,
  resolveSlackGrantedScopes,
  resolveSlackOAuthScopes,
  validateGitHubScopes,
  validateGoogleScopes,
  validateMicrosoftScopes,
  validateNotionScopes,
  validateSlackScopes
} from "@oauth-vault/providers";
import { GITHUB_CLIENT } from "./github.provider";
import { GOOGLE_CLIENT } from "./google.provider";
import { MICROSOFT_CLIENT } from "./microsoft.provider";
import { NOTION_CLIENT } from "./notion.provider";
import { SLACK_CLIENT } from "./slack.provider";

export type ProviderRefreshFailureAction = "retry" | "reconnect_required";
export type ProviderCapability = "oauth" | "refresh" | "proxy";
export type ProviderRefreshMode = "stable_refresh" | "rotating_refresh" | "none";

export interface ProviderScopeMetadata {
  scope: string;
  label: string;
  description?: string;
  group?: string;
}

export interface ProviderAuthorizationUrlInput {
  clientId: string;
  redirectUri: string;
  state: string;
  scopes: string[];
  codeChallenge: string;
}

export interface ProviderTokenResult {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: Date;
  scope?: string;
  tokenType?: string;
  providerMetadata?: Record<string, unknown>;
}

export interface ProviderIdentity {
  providerAccountId?: string;
  displayName?: string;
}

export interface OAuthProvider {
  key: string;
  displayName: string;
  clientIdConfigKey: string;
  clientSecretConfigKey: string;
  capabilities: readonly ProviderCapability[];
  refreshMode: ProviderRefreshMode;
  baselineScopes: readonly string[];
  supportedScopes: readonly string[];
  defaultScopes: readonly string[];
  scopeMetadata: readonly ProviderScopeMetadata[];
  proxyRules: readonly ProviderProxyRule[];
  validateConfigScopes(scopes: string[]): string[];
  resolveAuthorizationScopes(configuredScopes: string[]): string[];
  buildAuthorizationUrl(input: ProviderAuthorizationUrlInput): string;
  exchangeCode(input: ExchangeCodeInput): Promise<ProviderTokenResult>;
  refresh(input: RefreshTokenInput): Promise<ProviderTokenResult>;
  getIdentity(accessToken: string): Promise<ProviderIdentity>;
  resolveGrantedScopes(tokenScope: string | undefined, fallbackScopes: string[]): string[];
  classifyRefreshFailure(error: unknown): ProviderRefreshFailureAction | undefined;
}

export interface ProviderProxyRule {
  method: string;
  origin: string;
  path: string;
  requiredScopes: readonly string[];
}

export const OAUTH_PROVIDERS = Symbol("OAUTH_PROVIDERS");

@Injectable()
export class OAuthProviderRegistry {
  private readonly providers: Map<string, OAuthProvider>;

  constructor(@Inject(OAUTH_PROVIDERS) providers: OAuthProvider[]) {
    this.providers = new Map(providers.map((provider) => [provider.key, provider]));
  }

  get(providerKey: string): OAuthProvider | undefined {
    return this.providers.get(providerKey);
  }

  getOrThrow(providerKey: string): OAuthProvider {
    const provider = this.get(providerKey);
    if (!provider) {
      throw new BadRequestException("Unsupported provider");
    }
    return provider;
  }

  list(): OAuthProvider[] {
    return Array.from(this.providers.values());
  }

  get refreshableProviderKeys(): string[] {
    return this.list()
      .filter((provider) => provider.capabilities.includes("refresh"))
      .map((provider) => provider.key);
  }
}

export const oauthProvidersProvider = {
  provide: OAUTH_PROVIDERS,
  inject: [
    MICROSOFT_CLIENT,
    GOOGLE_CLIENT,
    GITHUB_CLIENT,
    NOTION_CLIENT,
    SLACK_CLIENT
  ],
  useFactory: (
    microsoft: MicrosoftOAuthClient,
    google: GoogleOAuthClient,
    github: GitHubOAuthClient,
    notion: NotionOAuthClient,
    slack: SlackOAuthClient
  ): OAuthProvider[] => [
    createMicrosoftOAuthProvider(microsoft),
    createGoogleOAuthProvider(google),
    createGitHubOAuthProvider(github),
    createNotionOAuthProvider(notion),
    createSlackOAuthProvider(slack)
  ]
};

export function createMicrosoftOAuthProvider(
  microsoft: MicrosoftOAuthClient
): OAuthProvider {
  return {
    key: MICROSOFT_PROVIDER_KEY,
    displayName: "Microsoft",
    clientIdConfigKey: "MICROSOFT_CLIENT_ID",
    clientSecretConfigKey: "MICROSOFT_CLIENT_SECRET",
    capabilities: ["oauth", "refresh", "proxy"],
    refreshMode: "stable_refresh",
    baselineScopes: BASELINE_MICROSOFT_SCOPES,
    supportedScopes: MICROSOFT_OUTLOOK_MAIL_SCOPES,
    defaultScopes: DEFAULT_MICROSOFT_SCOPES,
    scopeMetadata: MICROSOFT_OUTLOOK_MAIL_SCOPES.map((scope) => ({
      scope,
      label: scope.replace("https://graph.microsoft.com/", ""),
      group: "outlook"
    })),
    proxyRules: [
      {
        method: "POST",
        origin: "https://graph.microsoft.com",
        path: "/v1.0/me/sendMail",
        requiredScopes: [MICROSOFT_SEND_MAIL_SCOPE]
      }
    ],
    validateConfigScopes: validateMicrosoftScopes,
    resolveAuthorizationScopes: resolveMicrosoftOAuthScopes,
    buildAuthorizationUrl: buildMicrosoftAuthorizationUrl,
    exchangeCode: (input) => microsoft.exchangeCode(input),
    refresh: (input) => microsoft.refresh(input),
    getIdentity: async (accessToken) => {
      const me = await microsoft.getMe(accessToken);
      return {
        providerAccountId: me.id,
        displayName: me.displayName ?? me.userPrincipalName ?? me.mail
      };
    },
    resolveGrantedScopes: resolveMicrosoftGrantedScopes,
    classifyRefreshFailure: classifyMicrosoftRefreshFailure
  };
}

export function createGoogleOAuthProvider(google: GoogleOAuthClient): OAuthProvider {
  return {
    key: GOOGLE_PROVIDER_KEY,
    displayName: "Google",
    clientIdConfigKey: "GOOGLE_CLIENT_ID",
    clientSecretConfigKey: "GOOGLE_CLIENT_SECRET",
    capabilities: ["oauth", "refresh", "proxy"],
    refreshMode: "stable_refresh",
    baselineScopes: BASELINE_GOOGLE_SCOPES,
    supportedScopes: GOOGLE_WORKSPACE_SCOPES,
    defaultScopes: DEFAULT_GOOGLE_SCOPES,
    scopeMetadata: GOOGLE_WORKSPACE_SCOPES.map((scope) => ({
      scope,
      label: scope.replace("https://www.googleapis.com/auth/", ""),
      group: googleScopeGroup(scope)
    })),
    proxyRules: [
      {
        method: "POST",
        origin: GOOGLE_GMAIL_ORIGIN,
        path: "/gmail/v1/users/me/messages/send",
        requiredScopes: [GOOGLE_GMAIL_SEND_SCOPE]
      }
    ],
    validateConfigScopes: validateGoogleScopes,
    resolveAuthorizationScopes: resolveGoogleOAuthScopes,
    buildAuthorizationUrl: buildGoogleAuthorizationUrl,
    exchangeCode: (input) => google.exchangeCode(input),
    refresh: (input) => google.refresh(input),
    getIdentity: async (accessToken) => {
      const me = await google.getMe(accessToken);
      return {
        providerAccountId: me.sub,
        displayName: me.name ?? me.email
      };
    },
    resolveGrantedScopes: resolveGoogleGrantedScopes,
    classifyRefreshFailure: classifyGoogleRefreshFailure
  };
}

export function createGitHubOAuthProvider(github: GitHubOAuthClient): OAuthProvider {
  return {
    key: GITHUB_PROVIDER_KEY,
    displayName: "GitHub",
    clientIdConfigKey: "GITHUB_CLIENT_ID",
    clientSecretConfigKey: "GITHUB_CLIENT_SECRET",
    capabilities: ["oauth", "proxy"],
    refreshMode: "none",
    baselineScopes: [],
    supportedScopes: GITHUB_SCOPES,
    defaultScopes: DEFAULT_GITHUB_SCOPES,
    scopeMetadata: GITHUB_SCOPES.map((scope) => ({
      scope,
      label: scope,
      group: githubScopeGroup(scope)
    })),
    proxyRules: [
      {
        method: "GET",
        origin: GITHUB_API_ORIGIN,
        path: "/user",
        requiredScopes: []
      },
      {
        method: "GET",
        origin: GITHUB_API_ORIGIN,
        path: "/repos/*/issues",
        requiredScopes: [GITHUB_PUBLIC_REPO_SCOPE]
      },
      {
        method: "GET",
        origin: GITHUB_API_ORIGIN,
        path: "/repos/*/issues",
        requiredScopes: [GITHUB_REPO_SCOPE]
      }
    ],
    validateConfigScopes: validateGitHubScopes,
    resolveAuthorizationScopes: resolveGitHubOAuthScopes,
    buildAuthorizationUrl: buildGitHubAuthorizationUrl,
    exchangeCode: (input) => github.exchangeCode(input),
    refresh: (input) => github.refresh(input),
    getIdentity: async (accessToken) => {
      const me = await github.getMe(accessToken);
      return {
        providerAccountId: me.id === undefined ? me.login : String(me.id),
        displayName: me.name ?? me.login ?? me.email ?? undefined
      };
    },
    resolveGrantedScopes: resolveGitHubGrantedScopes,
    classifyRefreshFailure: classifyGitHubRefreshFailure
  };
}

export function createNotionOAuthProvider(notion: NotionOAuthClient): OAuthProvider {
  return {
    key: NOTION_PROVIDER_KEY,
    displayName: "Notion",
    clientIdConfigKey: "NOTION_CLIENT_ID",
    clientSecretConfigKey: "NOTION_CLIENT_SECRET",
    capabilities: ["oauth", "refresh", "proxy"],
    refreshMode: "rotating_refresh",
    baselineScopes: [],
    supportedScopes: NOTION_SCOPES,
    defaultScopes: DEFAULT_NOTION_SCOPES,
    scopeMetadata: NOTION_SCOPES.map((scope) => ({
      scope,
      label: notionScopeLabel(scope),
      group: scope.split(":")[0]
    })),
    proxyRules: [
      {
        method: "POST",
        origin: NOTION_API_ORIGIN,
        path: "/v1/search",
        requiredScopes: [NOTION_CONTENT_READ_SCOPE]
      },
      {
        method: "GET",
        origin: NOTION_API_ORIGIN,
        path: "/v1/pages/*",
        requiredScopes: [NOTION_CONTENT_READ_SCOPE]
      },
      {
        method: "PATCH",
        origin: NOTION_API_ORIGIN,
        path: "/v1/pages/*",
        requiredScopes: [NOTION_CONTENT_UPDATE_SCOPE]
      },
      {
        method: "POST",
        origin: NOTION_API_ORIGIN,
        path: "/v1/pages",
        requiredScopes: [NOTION_CONTENT_INSERT_SCOPE]
      },
      {
        method: "POST",
        origin: NOTION_API_ORIGIN,
        path: "/v1/comments",
        requiredScopes: [NOTION_COMMENTS_INSERT_SCOPE]
      }
    ],
    validateConfigScopes: validateNotionScopes,
    resolveAuthorizationScopes: resolveNotionOAuthScopes,
    buildAuthorizationUrl: buildNotionAuthorizationUrl,
    exchangeCode: (input) => notion.exchangeCode(input),
    refresh: (input) => notion.refresh(input),
    getIdentity: async (accessToken) => {
      const me = await notion.getMe(accessToken);
      return {
        providerAccountId: me.id,
        displayName: me.name ?? me.bot?.workspace_name ?? me.person?.email
      };
    },
    resolveGrantedScopes: resolveNotionGrantedScopes,
    classifyRefreshFailure: classifyNotionRefreshFailure
  };
}

export function createSlackOAuthProvider(slack: SlackOAuthClient): OAuthProvider {
  const rotating = slack.tokenRotationMode !== "disabled";
  return {
    key: SLACK_PROVIDER_KEY,
    displayName: "Slack",
    clientIdConfigKey: "SLACK_CLIENT_ID",
    clientSecretConfigKey: "SLACK_CLIENT_SECRET",
    capabilities: rotating ? ["oauth", "refresh", "proxy"] : ["oauth", "proxy"],
    refreshMode: rotating ? "rotating_refresh" : "none",
    baselineScopes: [],
    supportedScopes: SLACK_SCOPES,
    defaultScopes: DEFAULT_SLACK_SCOPES,
    scopeMetadata: SLACK_SCOPES.map((scope) => ({
      scope,
      label: scope.replace(/^bot:/, "").replace(/^user:/, ""),
      group: scope.startsWith("bot:") ? "bot" : "user"
    })),
    proxyRules: [
      {
        method: "POST",
        origin: SLACK_API_ORIGIN,
        path: "/api/chat.postMessage",
        requiredScopes: [SLACK_CHAT_WRITE_SCOPE]
      }
    ],
    validateConfigScopes: validateSlackScopes,
    resolveAuthorizationScopes: resolveSlackOAuthScopes,
    buildAuthorizationUrl: buildSlackAuthorizationUrl,
    exchangeCode: (input) => slack.exchangeCode(input),
    refresh: (input) => slack.refresh(input),
    getIdentity: async (accessToken) => {
      const auth = await slack.getIdentity(accessToken);
      const accountParts = [auth.enterprise_id, auth.team_id, auth.user_id].filter(
        Boolean
      );
      return {
        providerAccountId:
          accountParts.length > 0 ? accountParts.join(":") : auth.bot_id ?? auth.team_id,
        displayName: auth.team ?? auth.user ?? auth.url
      };
    },
    resolveGrantedScopes: resolveSlackGrantedScopes,
    classifyRefreshFailure: classifySlackRefreshFailure
  };
}

export function classifyGitHubRefreshFailure(
  error: unknown
): ProviderRefreshFailureAction | undefined {
  if (!(error instanceof GitHubOAuthError)) {
    return undefined;
  }
  if (["bad_verification_code", "incorrect_client_credentials"].includes(error.providerError ?? "")) {
    return "reconnect_required";
  }
  return "retry";
}

export function classifyNotionRefreshFailure(
  error: unknown
): ProviderRefreshFailureAction | undefined {
  if (!(error instanceof NotionOAuthError)) {
    return undefined;
  }
  if (
    [
      "invalid_grant",
      "invalid_client",
      "unauthorized_client",
      "invalid_request"
    ].includes(error.providerError ?? "")
  ) {
    return "reconnect_required";
  }
  return "retry";
}

export function classifyMicrosoftRefreshFailure(
  error: unknown
): ProviderRefreshFailureAction | undefined {
  if (!(error instanceof MicrosoftOAuthError)) {
    return undefined;
  }
  if (error.providerError === "invalid_grant") {
    return "reconnect_required";
  }
  return "retry";
}

export function classifyGoogleRefreshFailure(
  error: unknown
): ProviderRefreshFailureAction | undefined {
  if (!(error instanceof GoogleOAuthError)) {
    return undefined;
  }
  if (error.providerError === "invalid_grant") {
    return "reconnect_required";
  }
  return "retry";
}

export function classifySlackRefreshFailure(
  error: unknown
): ProviderRefreshFailureAction | undefined {
  if (!(error instanceof SlackOAuthError)) {
    return undefined;
  }
  if (
    [
      "invalid_auth",
      "invalid_grant",
      "invalid_refresh_token",
      "token_expired",
      "token_revoked",
      "not_authed"
    ].includes(error.providerError ?? "")
  ) {
    return "reconnect_required";
  }
  return "retry";
}

function googleScopeGroup(scope: string): string {
  if (scope.includes("/gmail.")) {
    return "gmail";
  }
  if (scope.includes("/drive.")) {
    return "drive";
  }
  if (scope.includes("/calendar.")) {
    return "calendar";
  }
  return "google";
}

function githubScopeGroup(scope: string): string {
  if (scope.includes("repo")) {
    return "repo";
  }
  if (scope.includes("org")) {
    return "org";
  }
  if (scope.includes("project")) {
    return "project";
  }
  return "user";
}

function notionScopeLabel(scope: string): string {
  return scope.replace("content:", "").replace("comments:", "").replace("users:", "");
}
