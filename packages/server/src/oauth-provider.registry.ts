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
  clientIdConfigKey: string;
  baselineScopes: readonly string[];
  supportedScopes: readonly string[];
  defaultScopes: readonly string[];
  validateConfigScopes(scopes: string[]): string[];
  resolveAuthorizationScopes(configuredScopes: string[]): string[];
  buildAuthorizationUrl(input: ProviderAuthorizationUrlInput): string;
  exchangeCode(input: ExchangeCodeInput): Promise<ProviderTokenResult>;
  refresh(input: RefreshTokenInput): Promise<ProviderTokenResult>;
  getIdentity(accessToken: string): Promise<ProviderIdentity>;
  resolveGrantedScopes(tokenScope: string | undefined, fallbackScopes: string[]): string[];
  classifyRefreshFailure(error: unknown): ProviderRefreshFailureAction | undefined;
}

@Injectable()
export class OAuthProviderRegistry {
  private readonly providers: Map<string, OAuthProvider>;

  constructor(
    @Inject(MICROSOFT_CLIENT)
    microsoft: MicrosoftOAuthClient
  ) {
    const microsoftProvider = createMicrosoftOAuthProvider(microsoft);
    this.providers = new Map([[microsoftProvider.key, microsoftProvider]]);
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
    return this.list().map((provider) => provider.key);
  }
}

export function createMicrosoftOAuthProvider(
  microsoft: MicrosoftOAuthClient
): OAuthProvider {
  return {
    key: MICROSOFT_PROVIDER_KEY,
    clientIdConfigKey: "MICROSOFT_CLIENT_ID",
    baselineScopes: BASELINE_MICROSOFT_SCOPES,
    supportedScopes: MICROSOFT_OUTLOOK_MAIL_SCOPES,
    defaultScopes: DEFAULT_MICROSOFT_SCOPES,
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
