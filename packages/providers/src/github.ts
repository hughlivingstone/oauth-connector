import {
  ExchangeCodeInput,
  RefreshTokenInput,
  UnknownProviderScopeError,
  parseJson,
  splitCommaScopeString,
  unique
} from "./shared";

export const GITHUB_PROVIDER_KEY = "github";
export const GITHUB_AUTHORIZATION_URL = "https://github.com/login/oauth/authorize";
export const GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token";
export const GITHUB_API_ORIGIN = "https://api.github.com";
export const GITHUB_USER_URL = `${GITHUB_API_ORIGIN}/user`;

export const GITHUB_SCOPES = [
  "read:user",
  "user:email",
  "public_repo",
  "repo",
  "repo:status",
  "read:org",
  "read:project"
] as const;

export const GITHUB_READ_USER_SCOPE = "read:user";
export const GITHUB_USER_EMAIL_SCOPE = "user:email";
export const GITHUB_PUBLIC_REPO_SCOPE = "public_repo";
export const GITHUB_REPO_SCOPE = "repo";
export const DEFAULT_GITHUB_SCOPES = [
  GITHUB_READ_USER_SCOPE,
  GITHUB_USER_EMAIL_SCOPE
] as const;

export interface GitHubAuthorizationUrlInput {
  clientId: string;
  redirectUri: string;
  state: string;
  scopes: string[];
  codeChallenge: string;
  allowSignup?: boolean;
  prompt?: string;
}

export interface GitHubTokenResult {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: Date;
  scope?: string;
  tokenType?: string;
}

export interface GitHubMeResult {
  id?: number;
  login?: string;
  name?: string | null;
  email?: string | null;
}

export interface GitHubOAuthClientOptions {
  clientId: string;
  clientSecret: string;
  fetchImpl?: typeof fetch;
}

export function validateGitHubScopes(scopes: string[]): string[] {
  const supported = new Set<string>(GITHUB_SCOPES);
  const normalized = unique(scopes);
  const unknown = normalized.filter((scope) => !supported.has(scope));
  if (unknown.length > 0) {
    throw new UnknownProviderScopeError(unknown, "GitHub");
  }
  return normalized;
}

export function resolveGitHubOAuthScopes(configuredScopes: string[]): string[] {
  return validateGitHubScopes(configuredScopes);
}

export function buildGitHubAuthorizationUrl(input: GitHubAuthorizationUrlInput): string {
  const url = new URL(GITHUB_AUTHORIZATION_URL);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("scope", validateGitHubScopes(input.scopes).join(" "));
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (input.allowSignup !== undefined) {
    url.searchParams.set("allow_signup", String(input.allowSignup));
  }
  if (input.prompt) {
    url.searchParams.set("prompt", input.prompt);
  }
  return url.toString();
}

export class GitHubOAuthError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly providerError?: string
  ) {
    super(message);
    this.name = "GitHubOAuthError";
  }
}

export class GitHubOAuthClient {
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: GitHubOAuthClientOptions) {
    this.clientId = options.clientId;
    this.clientSecret = options.clientSecret;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async exchangeCode(input: ExchangeCodeInput): Promise<GitHubTokenResult> {
    const response = await this.fetchImpl(GITHUB_TOKEN_URL, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json"
      },
      body: JSON.stringify({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        code: input.code,
        redirect_uri: input.redirectUri,
        code_verifier: input.codeVerifier
      })
    });
    const json = await parseJson(response);
    if (!response.ok) {
      throw new GitHubOAuthError(
        "GitHub token request failed",
        response.status,
        typeof json.error === "string" ? json.error : undefined
      );
    }
    if (typeof json.error === "string") {
      throw new GitHubOAuthError("GitHub token request failed", response.status, json.error);
    }
    if (typeof json.access_token !== "string") {
      throw new GitHubOAuthError("GitHub token response did not include access_token");
    }
    return {
      accessToken: json.access_token,
      scope: typeof json.scope === "string" ? json.scope : undefined,
      tokenType: typeof json.token_type === "string" ? json.token_type : undefined
    };
  }

  async refresh(_input: RefreshTokenInput): Promise<GitHubTokenResult> {
    throw new GitHubOAuthError("GitHub OAuth app tokens are not refreshable");
  }

  async getMe(accessToken: string): Promise<GitHubMeResult> {
    const response = await this.fetchImpl(GITHUB_USER_URL, {
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${accessToken}`,
        "x-github-api-version": "2022-11-28"
      }
    });
    const body = await parseJson(response);
    if (!response.ok) {
      throw new GitHubOAuthError("GitHub /user request failed", response.status);
    }
    return body as GitHubMeResult;
  }
}

export function resolveGitHubGrantedScopes(
  tokenScope: string | undefined,
  fallbackScopes: string[]
): string[] {
  const parsed = splitCommaScopeString(tokenScope);
  return parsed.length > 0 ? unique(parsed) : fallbackScopes;
}
