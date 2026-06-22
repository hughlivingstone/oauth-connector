import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  MICROSOFT_PROVIDER_KEY,
  MicrosoftOAuthClient,
  buildMicrosoftAuthorizationUrl,
  createPkcePair,
  resolveMicrosoftGrantedScopes,
  resolveMicrosoftOAuthScopes,
} from "@oauth-vault/providers";
import { createHash, randomBytes } from "node:crypto";
import { AuditService } from "./audit.service";
import { MICROSOFT_CLIENT } from "./microsoft.provider";
import { PrismaService } from "./prisma.service";
import { ProviderConfigsService } from "./provider-configs.service";
import { TokenVaultService } from "./token-vault.service";

@Injectable()
export class OAuthService {
  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly providerConfigs: ProviderConfigsService,
    private readonly tokenVault: TokenVaultService,
    private readonly audit: AuditService,
    @Inject(MICROSOFT_CLIENT)
    private readonly microsoft: MicrosoftOAuthClient
  ) {}

  async startAuthorization(input: {
    tenantId: string;
    providerKey: string;
    userId: string;
    redirectAfter?: string;
  }) {
    if (!input.tenantId || !input.userId) {
      throw new BadRequestException("tenantId and userId are required");
    }
    if (input.providerKey !== MICROSOFT_PROVIDER_KEY) {
      throw new BadRequestException("Unsupported provider");
    }

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: input.tenantId }
    });
    if (!tenant) {
      throw new NotFoundException("Tenant not found");
    }

    const user = await this.prisma.user.upsert({
      where: {
        tenantId_externalId: {
          tenantId: input.tenantId,
          externalId: input.userId
        }
      },
      create: {
        tenantId: input.tenantId,
        externalId: input.userId
      },
      update: {}
    });

    const providerConfig = await this.providerConfigs.getMicrosoftConfig(input.tenantId);
    const scopes = resolveMicrosoftOAuthScopes(providerConfig.scopes);
    const state = base64Url(randomBytes(32));
    const pkce = createPkcePair();
    const redirectUri = `${this.config.getOrThrow<string>("PUBLIC_API_URL")}/v1/oauth/callback`;

    await this.prisma.oAuthState.create({
      data: {
        tenantId: input.tenantId,
        userId: user.id,
        providerKey: MICROSOFT_PROVIDER_KEY,
        stateHash: hashOpaqueState(state),
        codeVerifier: pkce.verifier,
        requestedScopes: scopes,
        redirectAfter: input.redirectAfter,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000)
      }
    });

    const authorizationUrl = buildMicrosoftAuthorizationUrl({
      clientId: this.config.getOrThrow<string>("MICROSOFT_CLIENT_ID"),
      redirectUri,
      state,
      scopes,
      codeChallenge: pkce.challenge
    });

    await this.audit.write({
      tenantId: input.tenantId,
      actorType: "api_key",
      eventType: "oauth.start",
      metadata: {
        providerKey: MICROSOFT_PROVIDER_KEY,
        userId: input.userId,
        scopes
      }
    });

    return { authorizationUrl };
  }

  async handleCallback(query: {
    state?: string;
    code?: string;
    error?: string;
    error_description?: string;
  }): Promise<{ connectionId?: string; redirectTo?: string }> {
    if (!query.state) {
      throw new BadRequestException("Missing OAuth state");
    }

    const oauthState = await this.prisma.oAuthState.findUnique({
      where: { stateHash: hashOpaqueState(query.state) },
      include: { user: true }
    });
    if (!oauthState || oauthState.consumedAt || oauthState.expiresAt <= new Date()) {
      throw new BadRequestException("Invalid or expired OAuth state");
    }

    if (query.error) {
      await this.prisma.oAuthState.update({
        where: { id: oauthState.id },
        data: { consumedAt: new Date() }
      });
      await this.audit.write({
        tenantId: oauthState.tenantId,
        actorType: "provider",
        eventType: "oauth.failure",
        metadata: {
          providerKey: oauthState.providerKey,
          error: query.error
        }
      });
      return {
        redirectTo: withOAuthResult(oauthState.redirectAfter, "error")
      };
    }

    if (!query.code) {
      throw new BadRequestException("Missing OAuth code");
    }

    try {
      const redirectUri = `${this.config.getOrThrow<string>("PUBLIC_API_URL")}/v1/oauth/callback`;
      const token = await this.microsoft.exchangeCode({
        code: query.code,
        codeVerifier: oauthState.codeVerifier,
        redirectUri
      });
      const me = await this.microsoft.getMe(token.accessToken);
      const grantedScopes = resolveMicrosoftGrantedScopes(
        token.scope,
        oauthState.requestedScopes
      );

      const connection = await this.prisma.$transaction(async (tx) => {
        const upserted = await tx.connection.upsert({
          where: {
            tenantId_userId_providerKey: {
              tenantId: oauthState.tenantId,
              userId: oauthState.userId,
              providerKey: oauthState.providerKey
            }
          },
          create: {
            tenantId: oauthState.tenantId,
            userId: oauthState.userId,
            providerKey: oauthState.providerKey,
            providerAccountId: me.id ?? oauthState.user.externalId,
            displayName: me.displayName ?? me.userPrincipalName ?? me.mail,
            grantedScopes,
            status: "ACTIVE",
            scopeUpdateAvailable: false,
            expiresAt: token.expiresAt,
            refreshAfter: computeRefreshAfter(token.expiresAt)
          },
          update: {
            providerAccountId: me.id ?? oauthState.user.externalId,
            displayName: me.displayName ?? me.userPrincipalName ?? me.mail,
            grantedScopes,
            status: "ACTIVE",
            scopeUpdateAvailable: false,
            reconnectRequiredAt: null,
            expiresAt: token.expiresAt,
            refreshAfter: computeRefreshAfter(token.expiresAt)
          }
        });

        await this.tokenVault.writeNewVersionTx(tx, {
          tenantId: oauthState.tenantId,
          connectionId: upserted.id,
          providerKey: oauthState.providerKey,
          expiresAt: token.expiresAt,
          payload: {
            accessToken: token.accessToken,
            refreshToken: token.refreshToken,
            tokenType: token.tokenType,
            expiresAt: token.expiresAt.toISOString(),
            grantedScopes,
            providerAccountId: me.id
          }
        });

        await tx.oAuthState.update({
          where: { id: oauthState.id },
          data: { consumedAt: new Date() }
        });

        return upserted;
      });

      await this.audit.write({
        tenantId: oauthState.tenantId,
        actorType: "provider",
        eventType: "oauth.success",
        connectionId: connection.id,
        metadata: {
          providerKey: oauthState.providerKey,
          grantedScopes
        }
      });
      await this.audit.write({
        tenantId: oauthState.tenantId,
        actorType: "system",
        eventType: "token.encrypted",
        connectionId: connection.id,
        metadata: {
          providerKey: oauthState.providerKey,
          expiresAt: token.expiresAt.toISOString()
        }
      });

      return {
        connectionId: connection.id,
        redirectTo: withOAuthResult(oauthState.redirectAfter, "success")
      };
    } catch (error) {
      await this.prisma.oAuthState.updateMany({
        where: {
          id: oauthState.id,
          consumedAt: null
        },
        data: { consumedAt: new Date() }
      });
      await this.audit.write({
        tenantId: oauthState.tenantId,
        actorType: "provider",
        eventType: "oauth.failure",
        metadata: {
          providerKey: oauthState.providerKey,
          error: error instanceof Error ? error.name : "unknown_error"
        }
      });
      throw error;
    }
  }
}

export function hashOpaqueState(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}

export function computeRefreshAfter(expiresAt: Date): Date {
  return new Date(Math.max(Date.now(), expiresAt.getTime() - 5 * 60 * 1000));
}

function withOAuthResult(redirectAfter: string | null, result: "success" | "error") {
  if (!redirectAfter) {
    return undefined;
  }
  const url = new URL(redirectAfter);
  url.searchParams.set("oauth", result);
  return url.toString();
}

function base64Url(bytes: Buffer): string {
  return bytes
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}
