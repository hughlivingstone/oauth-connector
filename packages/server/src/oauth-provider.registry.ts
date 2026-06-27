import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import {
  BASELINE_MICROSOFT_SCOPES,
  DEFAULT_MICROSOFT_SCOPES,
  ExchangeCodeInput,
  MICROSOFT_OUTLOOK_MAIL_SCOPES,
  MICROSOFT_PROVIDER_KEY,
  MicrosoftOAuthClient,
  MicrosoftOAuthError,
  RefreshTokenInput,
  buildMicrosoftAuthorizationUrl,
  resolveMicrosoftGrantedScopes,
  resolveMicrosoftOAuthScopes,
  validateMicrosoftScopes
} from "@oauth-vault/providers";
import { MICROSOFT_CLIENT } from "./microsoft.provider";

export type ProviderRefreshFailureAction = "retry" | "reconnect_required";
export type ProviderCapability = "oauth" | "refresh" | "proxy";

export interface ProviderScopeMetadata {
  scope: string;
  label: string;
  description?: string;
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
  expiresAt: Date;
  scope?: string;
  tokenType?: string;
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
  baselineScopes: readonly string[];
  supportedScopes: readonly string[];
  defaultScopes: readonly string[];
  scopeMetadata: readonly ProviderScopeMetadata[];
  validateConfigScopes(scopes: string[]): string[];
  resolveAuthorizationScopes(configuredScopes: string[]): string[];
  buildAuthorizationUrl(input: ProviderAuthorizationUrlInput): string;
  exchangeCode(input: ExchangeCodeInput): Promise<ProviderTokenResult>;
  refresh(input: RefreshTokenInput): Promise<ProviderTokenResult>;
  getIdentity(accessToken: string): Promise<ProviderIdentity>;
  resolveGrantedScopes(tokenScope: string | undefined, fallbackScopes: string[]): string[];
  classifyRefreshFailure(error: unknown): ProviderRefreshFailureAction | undefined;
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
  inject: [MICROSOFT_CLIENT],
  useFactory: (microsoft: MicrosoftOAuthClient): OAuthProvider[] => [
    createMicrosoftOAuthProvider(microsoft)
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
    baselineScopes: BASELINE_MICROSOFT_SCOPES,
    supportedScopes: MICROSOFT_OUTLOOK_MAIL_SCOPES,
    defaultScopes: DEFAULT_MICROSOFT_SCOPES,
    scopeMetadata: MICROSOFT_OUTLOOK_MAIL_SCOPES.map((scope) => ({
      scope,
      label: scope.replace("https://graph.microsoft.com/", "")
    })),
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
