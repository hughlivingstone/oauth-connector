import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import {
  BASELINE_GOOGLE_SCOPES,
  BASELINE_MICROSOFT_SCOPES,
  DEFAULT_GITHUB_SCOPES,
  DEFAULT_LINEAR_SCOPES,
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
  GOOGLE_API_ORIGIN,
  GOOGLE_CALENDAR_EVENTS_SCOPE,
  GOOGLE_CALENDAR_READONLY_SCOPE,
  GOOGLE_DRIVE_FILE_SCOPE,
  GOOGLE_GMAIL_MODIFY_SCOPE,
  GOOGLE_GMAIL_ORIGIN,
  GOOGLE_GMAIL_READONLY_SCOPE,
  GOOGLE_GMAIL_SEND_SCOPE,
  GOOGLE_PROVIDER_KEY,
  GOOGLE_UPLOAD_ORIGIN,
  GOOGLE_WORKSPACE_SCOPES,
  GoogleOAuthClient,
  GoogleOAuthError,
  LINEAR_API_ORIGIN,
  LINEAR_COMMENTS_CREATE_SCOPE,
  LINEAR_GRAPHQL_URL,
  LINEAR_ISSUES_CREATE_SCOPE,
  LINEAR_PROVIDER_KEY,
  LINEAR_READ_SCOPE,
  LINEAR_SCOPES,
  LINEAR_WRITE_SCOPE,
  LinearOAuthClient,
  LinearOAuthError,
  MICROSOFT_CALENDARS_READ_SCOPE,
  MICROSOFT_CALENDARS_READWRITE_SCOPE,
  MICROSOFT_CALENDAR_SCOPES,
  MICROSOFT_FILES_READ_SCOPE,
  MICROSOFT_FILES_READWRITE_SCOPE,
  MICROSOFT_GRAPH_ORIGIN,
  MICROSOFT_MAIL_READ_SCOPE,
  MICROSOFT_MAIL_READWRITE_SCOPE,
  MICROSOFT_ONEDRIVE_SCOPES,
  MICROSOFT_OUTLOOK_MAIL_SCOPES,
  MICROSOFT_PROVIDER_KEY,
  MICROSOFT_SEND_MAIL_SCOPE,
  MicrosoftOAuthClient,
  MicrosoftOAuthError,
  NOTION_API_ORIGIN,
  NOTION_COMMENTS_INSERT_SCOPE,
  NOTION_COMMENTS_READ_SCOPE,
  NOTION_CONTENT_INSERT_SCOPE,
  NOTION_CONTENT_READ_SCOPE,
  NOTION_CONTENT_UPDATE_SCOPE,
  NOTION_PROVIDER_KEY,
  NOTION_SCOPES,
  NOTION_USERS_READ_SCOPE,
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
  buildLinearAuthorizationUrl,
  buildMicrosoftAuthorizationUrl,
  buildNotionAuthorizationUrl,
  buildSlackAuthorizationUrl,
  resolveGitHubGrantedScopes,
  resolveGitHubOAuthScopes,
  resolveGoogleGrantedScopes,
  resolveGoogleOAuthScopes,
  resolveLinearGrantedScopes,
  resolveLinearOAuthScopes,
  resolveMicrosoftGrantedScopes,
  resolveMicrosoftOAuthScopes,
  resolveNotionGrantedScopes,
  resolveNotionOAuthScopes,
  resolveSlackGrantedScopes,
  resolveSlackOAuthScopes,
  validateGitHubScopes,
  validateGoogleScopes,
  validateLinearScopes,
  validateMicrosoftScopes,
  validateNotionScopes,
  validateSlackScopes
} from "@oauth-vault/providers";
import { GITHUB_CLIENT } from "./github.provider";
import { GOOGLE_CLIENT } from "./google.provider";
import { LINEAR_CLIENT } from "./linear.provider";
import { MICROSOFT_CLIENT } from "./microsoft.provider";
import { NOTION_CLIENT } from "./notion.provider";
import { SLACK_CLIENT } from "./slack.provider";

export type IntegrationRefreshFailureAction = "retry" | "reconnect_required";
export type IntegrationCapability = "oauth" | "refresh" | "proxy";
export type IntegrationRefreshMode = "stable_refresh" | "rotating_refresh" | "none";

export const GOOGLE_GMAIL_INTEGRATION_KEY = "google-gmail";
export const GOOGLE_CALENDAR_INTEGRATION_KEY = "google-calendar";
export const GOOGLE_DRIVE_INTEGRATION_KEY = "google-drive";
export const MICROSOFT_OUTLOOK_INTEGRATION_KEY = "microsoft-outlook";
export const MICROSOFT_CALENDAR_INTEGRATION_KEY = "microsoft-calendar";
export const MICROSOFT_ONEDRIVE_INTEGRATION_KEY = "microsoft-onedrive";
export const GITHUB_INTEGRATION_KEY = "github";
export const SLACK_INTEGRATION_KEY = "slack";
export const NOTION_INTEGRATION_KEY = "notion";
export const LINEAR_INTEGRATION_KEY = "linear";

export interface IntegrationScopeMetadata {
  scope: string;
  label: string;
  description?: string;
  group?: string;
}

export interface IntegrationAuthorizationUrlInput {
  clientId: string;
  redirectUri: string;
  state: string;
  scopes: string[];
  codeChallenge: string;
}

export interface IntegrationTokenResult {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: Date;
  scope?: string;
  tokenType?: string;
  providerMetadata?: Record<string, unknown>;
}

export interface IntegrationIdentity {
  providerAccountId?: string;
  displayName?: string;
}

export interface OAuthIntegration {
  integrationKey: string;
  providerKey: string;
  displayName: string;
  providerDisplayName: string;
  clientIdConfigKey: string;
  clientSecretConfigKey: string;
  capabilities: readonly IntegrationCapability[];
  refreshMode: IntegrationRefreshMode;
  baselineScopes: readonly string[];
  supportedScopes: readonly string[];
  defaultScopes: readonly string[];
  scopeMetadata: readonly IntegrationScopeMetadata[];
  proxyRules: readonly IntegrationProxyRule[];
  validateConfigScopes(scopes: string[]): string[];
  resolveAuthorizationScopes(configuredScopes: string[]): string[];
  buildAuthorizationUrl(input: IntegrationAuthorizationUrlInput): string;
  exchangeCode(input: ExchangeCodeInput): Promise<IntegrationTokenResult>;
  refresh(input: RefreshTokenInput): Promise<IntegrationTokenResult>;
  getIdentity(accessToken: string): Promise<IntegrationIdentity>;
  resolveGrantedScopes(tokenScope: string | undefined, fallbackScopes: string[]): string[];
  classifyRefreshFailure(error: unknown): IntegrationRefreshFailureAction | undefined;
}

export interface IntegrationProxyRule {
  method: string;
  origin: string;
  path: string;
  requiredScopes: readonly string[];
}

export const OAUTH_INTEGRATIONS = Symbol("OAUTH_INTEGRATIONS");

@Injectable()
export class OAuthIntegrationRegistry {
  private readonly integrations: Map<string, OAuthIntegration>;

  constructor(@Inject(OAUTH_INTEGRATIONS) integrations: OAuthIntegration[]) {
    this.integrations = new Map(
      integrations.map((integration) => [integration.integrationKey, integration])
    );
  }

  get(integrationKey: string): OAuthIntegration | undefined {
    return this.integrations.get(integrationKey);
  }

  getOrThrow(integrationKey: string): OAuthIntegration {
    const integration = this.get(integrationKey);
    if (!integration) {
      throw new BadRequestException("Unsupported integration");
    }
    return integration;
  }

  list(): OAuthIntegration[] {
    return Array.from(this.integrations.values());
  }

  get refreshableIntegrationKeys(): string[] {
    return this.list()
      .filter((integration) => integration.capabilities.includes("refresh"))
      .map((integration) => integration.integrationKey);
  }
}

export const oauthIntegrationsProvider = {
  provide: OAUTH_INTEGRATIONS,
  inject: [
    MICROSOFT_CLIENT,
    GOOGLE_CLIENT,
    GITHUB_CLIENT,
    NOTION_CLIENT,
    LINEAR_CLIENT,
    SLACK_CLIENT
  ],
  useFactory: (
    microsoft: MicrosoftOAuthClient,
    google: GoogleOAuthClient,
    github: GitHubOAuthClient,
    notion: NotionOAuthClient,
    linear: LinearOAuthClient,
    slack: SlackOAuthClient
  ): OAuthIntegration[] => [
    createGoogleGmailIntegration(google),
    createGoogleCalendarIntegration(google),
    createGoogleDriveIntegration(google),
    createMicrosoftOutlookIntegration(microsoft),
    createMicrosoftCalendarIntegration(microsoft),
    createMicrosoftOneDriveIntegration(microsoft),
    createGitHubIntegration(github),
    createSlackIntegration(slack),
    createNotionIntegration(notion),
    createLinearIntegration(linear)
  ]
};

export function createGoogleGmailIntegration(
  google: GoogleOAuthClient
): OAuthIntegration {
  return createGoogleIntegration(google, {
    integrationKey: GOOGLE_GMAIL_INTEGRATION_KEY,
    displayName: "Gmail",
    supportedScopes: [
      GOOGLE_GMAIL_SEND_SCOPE,
      GOOGLE_GMAIL_MODIFY_SCOPE,
      GOOGLE_GMAIL_READONLY_SCOPE
    ],
    defaultScopes: [GOOGLE_GMAIL_SEND_SCOPE],
    proxyRules: [
      ...alternateScopeRules("GET", GOOGLE_GMAIL_ORIGIN, "/gmail/v1/users/me/messages", [
        GOOGLE_GMAIL_READONLY_SCOPE,
        GOOGLE_GMAIL_MODIFY_SCOPE
      ]),
      ...alternateScopeRules("GET", GOOGLE_GMAIL_ORIGIN, "/gmail/v1/users/me/messages/*", [
        GOOGLE_GMAIL_READONLY_SCOPE,
        GOOGLE_GMAIL_MODIFY_SCOPE
      ]),
      {
        method: "POST",
        origin: GOOGLE_GMAIL_ORIGIN,
        path: "/gmail/v1/users/me/messages/send",
        requiredScopes: [GOOGLE_GMAIL_SEND_SCOPE]
      },
      {
        method: "POST",
        origin: GOOGLE_GMAIL_ORIGIN,
        path: "/gmail/v1/users/me/messages/*/modify",
        requiredScopes: [GOOGLE_GMAIL_MODIFY_SCOPE]
      }
    ]
  });
}

export function createGoogleCalendarIntegration(
  google: GoogleOAuthClient
): OAuthIntegration {
  return createGoogleIntegration(google, {
    integrationKey: GOOGLE_CALENDAR_INTEGRATION_KEY,
    displayName: "Google Calendar",
    supportedScopes: [GOOGLE_CALENDAR_EVENTS_SCOPE, GOOGLE_CALENDAR_READONLY_SCOPE],
    defaultScopes: [GOOGLE_CALENDAR_EVENTS_SCOPE],
    proxyRules: [
      ...alternateScopeRules(
        "GET",
        GOOGLE_API_ORIGIN,
        "/calendar/v3/calendars/primary/events",
        [GOOGLE_CALENDAR_READONLY_SCOPE, GOOGLE_CALENDAR_EVENTS_SCOPE]
      ),
      ...alternateScopeRules(
        "GET",
        GOOGLE_API_ORIGIN,
        "/calendar/v3/calendars/primary/events/*",
        [GOOGLE_CALENDAR_READONLY_SCOPE, GOOGLE_CALENDAR_EVENTS_SCOPE]
      ),
      {
        method: "POST",
        origin: GOOGLE_API_ORIGIN,
        path: "/calendar/v3/calendars/primary/events",
        requiredScopes: [GOOGLE_CALENDAR_EVENTS_SCOPE]
      },
      {
        method: "PATCH",
        origin: GOOGLE_API_ORIGIN,
        path: "/calendar/v3/calendars/primary/events/*",
        requiredScopes: [GOOGLE_CALENDAR_EVENTS_SCOPE]
      }
    ]
  });
}

export function createGoogleDriveIntegration(
  google: GoogleOAuthClient
): OAuthIntegration {
  return createGoogleIntegration(google, {
    integrationKey: GOOGLE_DRIVE_INTEGRATION_KEY,
    displayName: "Google Drive",
    supportedScopes: [GOOGLE_DRIVE_FILE_SCOPE],
    defaultScopes: [GOOGLE_DRIVE_FILE_SCOPE],
    proxyRules: [
      {
        method: "GET",
        origin: GOOGLE_API_ORIGIN,
        path: "/drive/v3/files",
        requiredScopes: [GOOGLE_DRIVE_FILE_SCOPE]
      },
      {
        method: "GET",
        origin: GOOGLE_API_ORIGIN,
        path: "/drive/v3/files/*",
        requiredScopes: [GOOGLE_DRIVE_FILE_SCOPE]
      },
      {
        method: "POST",
        origin: GOOGLE_API_ORIGIN,
        path: "/drive/v3/files",
        requiredScopes: [GOOGLE_DRIVE_FILE_SCOPE]
      },
      {
        method: "PATCH",
        origin: GOOGLE_API_ORIGIN,
        path: "/drive/v3/files/*",
        requiredScopes: [GOOGLE_DRIVE_FILE_SCOPE]
      },
      {
        method: "POST",
        origin: GOOGLE_UPLOAD_ORIGIN,
        path: "/upload/drive/v3/files",
        requiredScopes: [GOOGLE_DRIVE_FILE_SCOPE]
      },
      {
        method: "PATCH",
        origin: GOOGLE_UPLOAD_ORIGIN,
        path: "/upload/drive/v3/files/*",
        requiredScopes: [GOOGLE_DRIVE_FILE_SCOPE]
      }
    ]
  });
}

export function createMicrosoftOutlookIntegration(
  microsoft: MicrosoftOAuthClient
): OAuthIntegration {
  return createMicrosoftIntegration(microsoft, {
    integrationKey: MICROSOFT_OUTLOOK_INTEGRATION_KEY,
    displayName: "Outlook Mail",
    supportedScopes: MICROSOFT_OUTLOOK_MAIL_SCOPES,
    defaultScopes: [MICROSOFT_SEND_MAIL_SCOPE],
    proxyRules: [
      ...alternateScopeRules("GET", MICROSOFT_GRAPH_ORIGIN, "/v1.0/me/messages", [
        MICROSOFT_MAIL_READ_SCOPE,
        MICROSOFT_MAIL_READWRITE_SCOPE
      ]),
      ...alternateScopeRules("GET", MICROSOFT_GRAPH_ORIGIN, "/v1.0/me/messages/*", [
        MICROSOFT_MAIL_READ_SCOPE,
        MICROSOFT_MAIL_READWRITE_SCOPE
      ]),
      {
        method: "POST",
        origin: MICROSOFT_GRAPH_ORIGIN,
        path: "/v1.0/me/sendMail",
        requiredScopes: [MICROSOFT_SEND_MAIL_SCOPE]
      }
    ]
  });
}

export function createMicrosoftCalendarIntegration(
  microsoft: MicrosoftOAuthClient
): OAuthIntegration {
  return createMicrosoftIntegration(microsoft, {
    integrationKey: MICROSOFT_CALENDAR_INTEGRATION_KEY,
    displayName: "Microsoft Calendar",
    supportedScopes: MICROSOFT_CALENDAR_SCOPES,
    defaultScopes: [MICROSOFT_CALENDARS_READWRITE_SCOPE],
    proxyRules: [
      ...alternateScopeRules("GET", MICROSOFT_GRAPH_ORIGIN, "/v1.0/me/events", [
        MICROSOFT_CALENDARS_READ_SCOPE,
        MICROSOFT_CALENDARS_READWRITE_SCOPE
      ]),
      ...alternateScopeRules("GET", MICROSOFT_GRAPH_ORIGIN, "/v1.0/me/events/*", [
        MICROSOFT_CALENDARS_READ_SCOPE,
        MICROSOFT_CALENDARS_READWRITE_SCOPE
      ]),
      {
        method: "POST",
        origin: MICROSOFT_GRAPH_ORIGIN,
        path: "/v1.0/me/events",
        requiredScopes: [MICROSOFT_CALENDARS_READWRITE_SCOPE]
      },
      {
        method: "PATCH",
        origin: MICROSOFT_GRAPH_ORIGIN,
        path: "/v1.0/me/events/*",
        requiredScopes: [MICROSOFT_CALENDARS_READWRITE_SCOPE]
      }
    ]
  });
}

export function createMicrosoftOneDriveIntegration(
  microsoft: MicrosoftOAuthClient
): OAuthIntegration {
  return createMicrosoftIntegration(microsoft, {
    integrationKey: MICROSOFT_ONEDRIVE_INTEGRATION_KEY,
    displayName: "OneDrive",
    supportedScopes: MICROSOFT_ONEDRIVE_SCOPES,
    defaultScopes: [MICROSOFT_FILES_READWRITE_SCOPE],
    proxyRules: [
      ...alternateScopeRules(
        "GET",
        MICROSOFT_GRAPH_ORIGIN,
        "/v1.0/me/drive/root/children",
        [MICROSOFT_FILES_READ_SCOPE, MICROSOFT_FILES_READWRITE_SCOPE]
      ),
      ...alternateScopeRules("GET", MICROSOFT_GRAPH_ORIGIN, "/v1.0/me/drive/items/*", [
        MICROSOFT_FILES_READ_SCOPE,
        MICROSOFT_FILES_READWRITE_SCOPE
      ]),
      ...alternateScopeRules(
        "GET",
        MICROSOFT_GRAPH_ORIGIN,
        "/v1.0/me/drive/items/*/content",
        [MICROSOFT_FILES_READ_SCOPE, MICROSOFT_FILES_READWRITE_SCOPE]
      ),
      {
        method: "POST",
        origin: MICROSOFT_GRAPH_ORIGIN,
        path: "/v1.0/me/drive/root/children",
        requiredScopes: [MICROSOFT_FILES_READWRITE_SCOPE]
      },
      {
        method: "PATCH",
        origin: MICROSOFT_GRAPH_ORIGIN,
        path: "/v1.0/me/drive/items/*",
        requiredScopes: [MICROSOFT_FILES_READWRITE_SCOPE]
      },
      {
        method: "PUT",
        origin: MICROSOFT_GRAPH_ORIGIN,
        path: "/v1.0/me/drive/items/*/content",
        requiredScopes: [MICROSOFT_FILES_READWRITE_SCOPE]
      }
    ]
  });
}

export function createGitHubIntegration(github: GitHubOAuthClient): OAuthIntegration {
  return {
    integrationKey: GITHUB_INTEGRATION_KEY,
    providerKey: GITHUB_PROVIDER_KEY,
    displayName: "GitHub",
    providerDisplayName: "GitHub",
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
      { method: "GET", origin: GITHUB_API_ORIGIN, path: "/user", requiredScopes: [] },
      ...githubRepoRules("GET", "/repos/*/issues"),
      ...githubRepoRules("POST", "/repos/*/issues"),
      ...githubRepoRules("GET", "/repos/*/issues/*"),
      ...githubRepoRules("POST", "/repos/*/issues/*/comments"),
      ...githubRepoRules("GET", "/repos/*/pulls"),
      ...githubRepoRules("GET", "/repos/*/pulls/*"),
      ...githubRepoRules("GET", "/repos/*/pulls/*/comments"),
      ...githubRepoRules("POST", "/repos/*/pulls/*/comments"),
      ...githubRepoRules("GET", "/repos/*/contents"),
      ...githubRepoRules("GET", "/repos/*/contents/*")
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

export function createNotionIntegration(notion: NotionOAuthClient): OAuthIntegration {
  return {
    integrationKey: NOTION_INTEGRATION_KEY,
    providerKey: NOTION_PROVIDER_KEY,
    displayName: "Notion",
    providerDisplayName: "Notion",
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
        method: "GET",
        origin: NOTION_API_ORIGIN,
        path: "/v1/blocks/*/children",
        requiredScopes: [NOTION_CONTENT_READ_SCOPE]
      },
      {
        method: "PATCH",
        origin: NOTION_API_ORIGIN,
        path: "/v1/blocks/*/children",
        requiredScopes: [NOTION_CONTENT_INSERT_SCOPE]
      },
      {
        method: "GET",
        origin: NOTION_API_ORIGIN,
        path: "/v1/comments",
        requiredScopes: [NOTION_COMMENTS_READ_SCOPE]
      },
      {
        method: "POST",
        origin: NOTION_API_ORIGIN,
        path: "/v1/comments",
        requiredScopes: [NOTION_COMMENTS_INSERT_SCOPE]
      },
      {
        method: "GET",
        origin: NOTION_API_ORIGIN,
        path: "/v1/users",
        requiredScopes: [NOTION_USERS_READ_SCOPE]
      },
      {
        method: "GET",
        origin: NOTION_API_ORIGIN,
        path: "/v1/users/*",
        requiredScopes: [NOTION_USERS_READ_SCOPE]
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

export function createSlackIntegration(slack: SlackOAuthClient): OAuthIntegration {
  const rotating = slack.tokenRotationMode !== "disabled";
  return {
    integrationKey: SLACK_INTEGRATION_KEY,
    providerKey: SLACK_PROVIDER_KEY,
    displayName: "Slack",
    providerDisplayName: "Slack",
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
      ...slackConversationRules("POST", "/api/conversations.list", [
        "bot:channels:read",
        "bot:groups:read"
      ]),
      ...slackConversationRules("POST", "/api/conversations.info", [
        "bot:channels:read",
        "bot:groups:read"
      ]),
      ...slackConversationRules("POST", "/api/conversations.history", [
        "bot:channels:history",
        "bot:groups:history"
      ]),
      ...slackConversationRules("POST", "/api/conversations.replies", [
        "bot:channels:history",
        "bot:groups:history"
      ]),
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

export function createLinearIntegration(linear: LinearOAuthClient): OAuthIntegration {
  const graphQlPath = new URL(LINEAR_GRAPHQL_URL).pathname;
  return {
    integrationKey: LINEAR_INTEGRATION_KEY,
    providerKey: LINEAR_PROVIDER_KEY,
    displayName: "Linear",
    providerDisplayName: "Linear",
    clientIdConfigKey: "LINEAR_CLIENT_ID",
    clientSecretConfigKey: "LINEAR_CLIENT_SECRET",
    capabilities: ["oauth", "refresh", "proxy"],
    refreshMode: "stable_refresh",
    baselineScopes: [],
    supportedScopes: LINEAR_SCOPES,
    defaultScopes: DEFAULT_LINEAR_SCOPES,
    scopeMetadata: LINEAR_SCOPES.map((scope) => ({
      scope,
      label: linearScopeLabel(scope),
      group: linearScopeGroup(scope)
    })),
    proxyRules: [
      {
        method: "POST",
        origin: LINEAR_API_ORIGIN,
        path: graphQlPath,
        requiredScopes: [LINEAR_READ_SCOPE]
      },
      {
        method: "POST",
        origin: LINEAR_API_ORIGIN,
        path: graphQlPath,
        requiredScopes: [LINEAR_WRITE_SCOPE]
      },
      {
        method: "POST",
        origin: LINEAR_API_ORIGIN,
        path: graphQlPath,
        requiredScopes: [LINEAR_ISSUES_CREATE_SCOPE]
      },
      {
        method: "POST",
        origin: LINEAR_API_ORIGIN,
        path: graphQlPath,
        requiredScopes: [LINEAR_COMMENTS_CREATE_SCOPE]
      }
    ],
    validateConfigScopes: validateLinearScopes,
    resolveAuthorizationScopes: resolveLinearOAuthScopes,
    buildAuthorizationUrl: buildLinearAuthorizationUrl,
    exchangeCode: (input) => linear.exchangeCode(input),
    refresh: (input) => linear.refresh(input),
    getIdentity: async (accessToken) => {
      const viewer = await linear.getViewer(accessToken);
      return {
        providerAccountId: viewer.id,
        displayName: viewer.displayName ?? viewer.name ?? viewer.email ?? undefined
      };
    },
    resolveGrantedScopes: resolveLinearGrantedScopes,
    classifyRefreshFailure: classifyLinearRefreshFailure
  };
}

export function classifyGitHubRefreshFailure(
  error: unknown
): IntegrationRefreshFailureAction | undefined {
  if (!(error instanceof GitHubOAuthError)) {
    return undefined;
  }
  if (
    ["bad_verification_code", "incorrect_client_credentials"].includes(
      error.providerError ?? ""
    )
  ) {
    return "reconnect_required";
  }
  return "retry";
}

export function classifyNotionRefreshFailure(
  error: unknown
): IntegrationRefreshFailureAction | undefined {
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
): IntegrationRefreshFailureAction | undefined {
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
): IntegrationRefreshFailureAction | undefined {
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
): IntegrationRefreshFailureAction | undefined {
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

export function classifyLinearRefreshFailure(
  error: unknown
): IntegrationRefreshFailureAction | undefined {
  if (!(error instanceof LinearOAuthError)) {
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

function createGoogleIntegration(
  google: GoogleOAuthClient,
  input: {
    integrationKey: string;
    displayName: string;
    supportedScopes: readonly string[];
    defaultScopes: readonly string[];
    proxyRules: readonly IntegrationProxyRule[];
  }
): OAuthIntegration {
  return {
    integrationKey: input.integrationKey,
    providerKey: GOOGLE_PROVIDER_KEY,
    displayName: input.displayName,
    providerDisplayName: "Google",
    clientIdConfigKey: "GOOGLE_CLIENT_ID",
    clientSecretConfigKey: "GOOGLE_CLIENT_SECRET",
    capabilities: ["oauth", "refresh", "proxy"],
    refreshMode: "stable_refresh",
    baselineScopes: BASELINE_GOOGLE_SCOPES,
    supportedScopes: input.supportedScopes,
    defaultScopes: input.defaultScopes,
    scopeMetadata: input.supportedScopes.map((scope) => ({
      scope,
      label: scope.replace("https://www.googleapis.com/auth/", ""),
      group: googleScopeGroup(scope)
    })),
    proxyRules: input.proxyRules,
    validateConfigScopes: (scopes) => validateSubsetScopes(scopes, input.supportedScopes, "Google"),
    resolveAuthorizationScopes: (configuredScopes) =>
      resolveGoogleOAuthScopes(validateSubsetScopes(configuredScopes, input.supportedScopes, "Google")),
    buildAuthorizationUrl: buildGoogleAuthorizationUrl,
    exchangeCode: (tokenInput) => google.exchangeCode(tokenInput),
    refresh: (tokenInput) => google.refresh(tokenInput),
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

function createMicrosoftIntegration(
  microsoft: MicrosoftOAuthClient,
  input: {
    integrationKey: string;
    displayName: string;
    supportedScopes: readonly string[];
    defaultScopes: readonly string[];
    proxyRules: readonly IntegrationProxyRule[];
  }
): OAuthIntegration {
  return {
    integrationKey: input.integrationKey,
    providerKey: MICROSOFT_PROVIDER_KEY,
    displayName: input.displayName,
    providerDisplayName: "Microsoft",
    clientIdConfigKey: "MICROSOFT_CLIENT_ID",
    clientSecretConfigKey: "MICROSOFT_CLIENT_SECRET",
    capabilities: ["oauth", "refresh", "proxy"],
    refreshMode: "stable_refresh",
    baselineScopes: BASELINE_MICROSOFT_SCOPES,
    supportedScopes: input.supportedScopes,
    defaultScopes: input.defaultScopes,
    scopeMetadata: input.supportedScopes.map((scope) => ({
      scope,
      label: scope.replace("https://graph.microsoft.com/", ""),
      group: microsoftScopeGroup(scope)
    })),
    proxyRules: input.proxyRules,
    validateConfigScopes: (scopes) =>
      validateSubsetScopes(scopes, input.supportedScopes, "Microsoft"),
    resolveAuthorizationScopes: (configuredScopes) =>
      resolveMicrosoftOAuthScopes(
        validateSubsetScopes(configuredScopes, input.supportedScopes, "Microsoft")
      ),
    buildAuthorizationUrl: buildMicrosoftAuthorizationUrl,
    exchangeCode: (tokenInput) => microsoft.exchangeCode(tokenInput),
    refresh: (tokenInput) => microsoft.refresh(tokenInput),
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

function alternateScopeRules(
  method: string,
  origin: string,
  path: string,
  scopes: readonly string[]
): IntegrationProxyRule[] {
  return scopes.map((scope) => ({
    method,
    origin,
    path,
    requiredScopes: [scope]
  }));
}

function githubRepoRules(method: string, path: string): IntegrationProxyRule[] {
  return [
    {
      method,
      origin: GITHUB_API_ORIGIN,
      path,
      requiredScopes: [GITHUB_PUBLIC_REPO_SCOPE]
    },
    {
      method,
      origin: GITHUB_API_ORIGIN,
      path,
      requiredScopes: [GITHUB_REPO_SCOPE]
    }
  ];
}

function slackConversationRules(
  method: string,
  path: string,
  scopes: readonly string[]
): IntegrationProxyRule[] {
  return scopes.map((scope) => ({
    method,
    origin: SLACK_API_ORIGIN,
    path,
    requiredScopes: [scope]
  }));
}

function validateSubsetScopes(
  scopes: string[],
  supportedScopes: readonly string[],
  providerName: string
): string[] {
  if (providerName === "Google") {
    validateGoogleScopes(scopes);
  } else if (providerName === "Microsoft") {
    validateMicrosoftScopes(scopes);
  }
  const supported = new Set<string>(supportedScopes);
  const normalized = Array.from(new Set(scopes));
  const unknown = normalized.filter((scope) => !supported.has(scope));
  if (unknown.length > 0) {
    throw new BadRequestException(
      `Unsupported ${providerName} integration scopes: ${unknown.join(", ")}`
    );
  }
  return normalized;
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

function microsoftScopeGroup(scope: string): string {
  if (scope.includes("/Mail.")) {
    return "outlook";
  }
  if (scope.includes("/Calendars.")) {
    return "calendar";
  }
  if (scope.includes("/Files.")) {
    return "onedrive";
  }
  return "microsoft";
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

function linearScopeLabel(scope: string): string {
  return scope.replace("issues:", "issues ").replace("comments:", "comments ");
}

function linearScopeGroup(scope: string): string {
  if (scope.includes("issues")) {
    return "issues";
  }
  if (scope.includes("comments")) {
    return "comments";
  }
  if (scope === "admin") {
    return "admin";
  }
  return "workspace";
}
