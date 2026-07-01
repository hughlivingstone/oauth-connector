import {
  ExchangeCodeInput,
  RefreshTokenInput,
  UnknownProviderScopeError,
  parseExpiresAt,
  parseJson,
  splitScopeString,
  unique
} from "./shared";

export const GOOGLE_PROVIDER_KEY = "google";
export const GOOGLE_AUTHORIZATION_URL =
  "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
export const GOOGLE_GMAIL_ORIGIN = "https://gmail.googleapis.com";
export const GOOGLE_API_ORIGIN = "https://www.googleapis.com";
export const GOOGLE_UPLOAD_ORIGIN = "https://www.googleapis.com";

export const BASELINE_GOOGLE_SCOPES = ["openid", "email", "profile"] as const;

export const GOOGLE_WORKSPACE_SCOPES = [
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.readonly"
] as const;

export const GOOGLE_GMAIL_SEND_SCOPE =
  "https://www.googleapis.com/auth/gmail.send";
export const GOOGLE_GMAIL_MODIFY_SCOPE =
  "https://www.googleapis.com/auth/gmail.modify";
export const GOOGLE_GMAIL_READONLY_SCOPE =
  "https://www.googleapis.com/auth/gmail.readonly";
export const GOOGLE_DRIVE_FILE_SCOPE =
  "https://www.googleapis.com/auth/drive.file";
export const GOOGLE_CALENDAR_EVENTS_SCOPE =
  "https://www.googleapis.com/auth/calendar.events";
export const GOOGLE_CALENDAR_READONLY_SCOPE =
  "https://www.googleapis.com/auth/calendar.readonly";

export const DEFAULT_GOOGLE_SCOPES = [GOOGLE_GMAIL_SEND_SCOPE] as const;

export interface GoogleAuthorizationUrlInput {
  clientId: string;
  redirectUri: string;
  state: string;
  scopes: string[];
  codeChallenge: string;
  prompt?: string;
}

export interface GoogleTokenResult {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
  expiresAt: Date;
  scope?: string;
  tokenType?: string;
}

export interface GoogleMeResult {
  sub?: string;
  email?: string;
  name?: string;
}

export interface GoogleOAuthClientOptions {
  clientId: string;
  clientSecret: string;
  fetchImpl?: typeof fetch;
}

export function validateGoogleScopes(scopes: string[]): string[] {
  const supported = new Set<string>(GOOGLE_WORKSPACE_SCOPES);
  const unknown = unique(scopes).filter((scope) => !supported.has(scope));
  if (unknown.length > 0) {
    throw new UnknownProviderScopeError(unknown, "Google");
  }
  return unique(scopes);
}

export function resolveGoogleOAuthScopes(configuredScopes: string[]): string[] {
  return unique([...BASELINE_GOOGLE_SCOPES, ...validateGoogleScopes(configuredScopes)]);
}

export function buildGoogleAuthorizationUrl(input: GoogleAuthorizationUrlInput): string {
  const url = new URL(GOOGLE_AUTHORIZATION_URL);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("scope", input.scopes.join(" "));
  url.searchParams.set("state", input.state);
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("prompt", input.prompt ?? "consent");
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export class GoogleOAuthError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly providerError?: string
  ) {
    super(message);
    this.name = "GoogleOAuthError";
  }
}

export class GoogleOAuthClient {
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: GoogleOAuthClientOptions) {
    this.clientId = options.clientId;
    this.clientSecret = options.clientSecret;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async exchangeCode(input: ExchangeCodeInput): Promise<GoogleTokenResult> {
    return this.requestToken({
      grant_type: "authorization_code",
      client_id: this.clientId,
      client_secret: this.clientSecret,
      code: input.code,
      redirect_uri: input.redirectUri,
      code_verifier: input.codeVerifier
    });
  }

  async refresh(input: RefreshTokenInput): Promise<GoogleTokenResult> {
    return this.requestToken({
      grant_type: "refresh_token",
      client_id: this.clientId,
      client_secret: this.clientSecret,
      refresh_token: input.refreshToken
    });
  }

  async getMe(accessToken: string): Promise<GoogleMeResult> {
    const response = await this.fetchImpl(GOOGLE_USERINFO_URL, {
      headers: {
        authorization: `Bearer ${accessToken}`
      }
    });
    const body = await parseJson(response);
    if (!response.ok) {
      throw new GoogleOAuthError("Google userinfo request failed", response.status);
    }
    return body as GoogleMeResult;
  }

  private async requestToken(body: Record<string, string>): Promise<GoogleTokenResult> {
    const response = await this.fetchImpl(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams(body)
    });
    const json = await parseJson(response);
    if (!response.ok) {
      throw new GoogleOAuthError(
        "Google token request failed",
        response.status,
        typeof json.error === "string" ? json.error : undefined
      );
    }

    if (typeof json.access_token !== "string") {
      throw new GoogleOAuthError("Google token response did not include access_token");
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

export function resolveGoogleGrantedScopes(
  tokenScope: string | undefined,
  fallbackScopes: string[]
): string[] {
  const parsed = splitScopeString(tokenScope);
  return parsed.length > 0 ? unique(parsed) : fallbackScopes;
}
