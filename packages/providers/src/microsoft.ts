import {
  ExchangeCodeInput,
  RefreshTokenInput,
  UnknownProviderScopeError,
  parseExpiresAt,
  parseJson,
  splitScopeString,
  unique
} from "./shared";

export const MICROSOFT_PROVIDER_KEY = "microsoft";
export const MICROSOFT_AUTHORITY = "common";
export const MICROSOFT_GRAPH_ORIGIN = "https://graph.microsoft.com";

export const BASELINE_MICROSOFT_SCOPES = [
  "openid",
  "profile",
  "email",
  "offline_access",
  "https://graph.microsoft.com/User.Read"
] as const;

export const MICROSOFT_USER_READ_SCOPE = "https://graph.microsoft.com/User.Read";

export const MICROSOFT_OUTLOOK_MAIL_SCOPES = [
  "https://graph.microsoft.com/Mail.ReadBasic",
  "https://graph.microsoft.com/Mail.ReadBasic.Shared",
  "https://graph.microsoft.com/Mail.Read",
  "https://graph.microsoft.com/Mail.Read.Shared",
  "https://graph.microsoft.com/Mail.ReadWrite",
  "https://graph.microsoft.com/Mail.ReadWrite.Shared",
  "https://graph.microsoft.com/Mail.Send",
  "https://graph.microsoft.com/Mail.Send.Shared",
  "https://graph.microsoft.com/MailboxSettings.Read",
  "https://graph.microsoft.com/MailboxSettings.ReadWrite",
] as const;

export const MICROSOFT_SEND_MAIL_SCOPE = "https://graph.microsoft.com/Mail.Send";
export const MICROSOFT_MAIL_READ_SCOPE = "https://graph.microsoft.com/Mail.Read";
export const MICROSOFT_MAIL_READWRITE_SCOPE =
  "https://graph.microsoft.com/Mail.ReadWrite";

export const MICROSOFT_CALENDAR_SCOPES = [
  "https://graph.microsoft.com/Calendars.Read",
  "https://graph.microsoft.com/Calendars.Read.Shared",
  "https://graph.microsoft.com/Calendars.ReadWrite",
  "https://graph.microsoft.com/Calendars.ReadWrite.Shared"
] as const;

export const MICROSOFT_CALENDARS_READ_SCOPE =
  "https://graph.microsoft.com/Calendars.Read";
export const MICROSOFT_CALENDARS_READWRITE_SCOPE =
  "https://graph.microsoft.com/Calendars.ReadWrite";

export const MICROSOFT_ONEDRIVE_SCOPES = [
  "https://graph.microsoft.com/Files.Read",
  "https://graph.microsoft.com/Files.Read.All",
  "https://graph.microsoft.com/Files.ReadWrite",
  "https://graph.microsoft.com/Files.ReadWrite.All"
] as const;

export const MICROSOFT_FILES_READ_SCOPE = "https://graph.microsoft.com/Files.Read";
export const MICROSOFT_FILES_READWRITE_SCOPE =
  "https://graph.microsoft.com/Files.ReadWrite";

export const MICROSOFT_GRAPH_SCOPES = [
  ...MICROSOFT_OUTLOOK_MAIL_SCOPES,
  ...MICROSOFT_CALENDAR_SCOPES,
  ...MICROSOFT_ONEDRIVE_SCOPES,
  MICROSOFT_USER_READ_SCOPE
] as const;

export const DEFAULT_MICROSOFT_SCOPES = [
  MICROSOFT_SEND_MAIL_SCOPE
] as const;

export interface MicrosoftAuthorizationUrlInput {
  clientId: string;
  redirectUri: string;
  state: string;
  scopes: string[];
  codeChallenge: string;
  authority?: string;
}

export interface MicrosoftTokenResult {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  expiresAt: Date;
  scope?: string;
  tokenType?: string;
}

export interface MicrosoftMeResult {
  id?: string;
  userPrincipalName?: string;
  mail?: string;
  displayName?: string;
}

export interface MicrosoftOAuthClientOptions {
  clientId: string;
  clientSecret: string;
  authority?: string;
  fetchImpl?: typeof fetch;
}

export function validateMicrosoftScopes(scopes: string[]): string[] {
  const supported = new Set<string>(MICROSOFT_GRAPH_SCOPES);
  const unknown = unique(scopes).filter((scope) => !supported.has(scope));
  if (unknown.length > 0) {
    throw new UnknownProviderScopeError(unknown, "Microsoft");
  }
  return unique(scopes);
}

export function resolveMicrosoftOAuthScopes(configuredScopes: string[]): string[] {
  return unique([
    ...BASELINE_MICROSOFT_SCOPES,
    ...validateMicrosoftScopes(configuredScopes)
  ]);
}

export function buildMicrosoftAuthorizationUrl(
  input: MicrosoftAuthorizationUrlInput
): string {
  const authority = input.authority ?? MICROSOFT_AUTHORITY;
  const url = new URL(
    `https://login.microsoftonline.com/${authority}/oauth2/v2.0/authorize`
  );
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_mode", "query");
  url.searchParams.set("scope", input.scopes.join(" "));
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export class MicrosoftOAuthError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly providerError?: string
  ) {
    super(message);
    this.name = "MicrosoftOAuthError";
  }
}

export class MicrosoftOAuthClient {
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly authority: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: MicrosoftOAuthClientOptions) {
    this.clientId = options.clientId;
    this.clientSecret = options.clientSecret;
    this.authority = options.authority ?? MICROSOFT_AUTHORITY;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async exchangeCode(input: ExchangeCodeInput): Promise<MicrosoftTokenResult> {
    return this.requestToken({
      grant_type: "authorization_code",
      client_id: this.clientId,
      client_secret: this.clientSecret,
      code: input.code,
      redirect_uri: input.redirectUri,
      code_verifier: input.codeVerifier
    });
  }

  async refresh(input: RefreshTokenInput): Promise<MicrosoftTokenResult> {
    const body: Record<string, string> = {
      grant_type: "refresh_token",
      client_id: this.clientId,
      client_secret: this.clientSecret,
      refresh_token: input.refreshToken
    };
    if (input.scopes?.length) {
      body.scope = input.scopes.join(" ");
    }
    return this.requestToken(body);
  }

  async getMe(accessToken: string): Promise<MicrosoftMeResult> {
    const response = await this.fetchImpl(`${MICROSOFT_GRAPH_ORIGIN}/v1.0/me`, {
      headers: {
        authorization: `Bearer ${accessToken}`
      }
    });
    const body = await parseJson(response);
    if (!response.ok) {
      throw new MicrosoftOAuthError("Microsoft Graph /me request failed", response.status);
    }
    return body as MicrosoftMeResult;
  }

  private async requestToken(body: Record<string, string>): Promise<MicrosoftTokenResult> {
    const response = await this.fetchImpl(
      `https://login.microsoftonline.com/${this.authority}/oauth2/v2.0/token`,
      {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded"
        },
        body: new URLSearchParams(body)
      }
    );
    const json = await parseJson(response);
    if (!response.ok) {
      throw new MicrosoftOAuthError(
        "Microsoft token request failed",
        response.status,
        typeof json.error === "string" ? json.error : undefined
      );
    }

    if (typeof json.access_token !== "string") {
      throw new MicrosoftOAuthError("Microsoft token response did not include access_token");
    }

    const { expiresIn, expiresAt } = parseExpiresAt(json.expires_in);
    return {
      accessToken: json.access_token,
      refreshToken:
        typeof json.refresh_token === "string" ? json.refresh_token : undefined,
      expiresIn,
      expiresAt,
      scope: typeof json.scope === "string" ? json.scope : undefined,
      tokenType: typeof json.token_type === "string" ? json.token_type : undefined
    };
  }
}

export function resolveMicrosoftGrantedScopes(
  tokenScope: string | undefined,
  fallbackScopes: string[]
): string[] {
  const parsed = splitScopeString(tokenScope);
  return parsed.length > 0 ? normalizeMicrosoftGrantedScopes(parsed) : fallbackScopes;
}

export function normalizeMicrosoftGrantedScopes(scopes: string[]): string[] {
  return unique(scopes.map(normalizeMicrosoftScope));
}

function normalizeMicrosoftScope(scope: string): string {
  if (
    BASELINE_MICROSOFT_SCOPES.includes(
      scope as (typeof BASELINE_MICROSOFT_SCOPES)[number]
    ) ||
    scope.startsWith("https://")
  ) {
    return scope;
  }

  const graphScope = `${MICROSOFT_GRAPH_ORIGIN}/${scope}`;
  return MICROSOFT_GRAPH_SCOPES.includes(
    graphScope as (typeof MICROSOFT_GRAPH_SCOPES)[number]
  )
    ? graphScope
    : scope;
}
