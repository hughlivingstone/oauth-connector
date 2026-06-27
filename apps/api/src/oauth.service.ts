import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  AuditService,
  OAuthProviderRegistry,
  OAuthWebhookService,
  PrismaService,
  TokenVaultService,
  computeRefreshAfter
} from "@oauth-vault/server";
import { createPkcePair } from "@oauth-vault/providers";
import { createHash, randomBytes } from "node:crypto";
import { ProviderConfigsService } from "./provider-configs.service";

@Injectable()
export class OAuthService {
  constructor(
    @Inject(ConfigService)
    private readonly config: ConfigService,
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(ProviderConfigsService)
    private readonly providerConfigs: ProviderConfigsService,
    @Inject(TokenVaultService)
    private readonly tokenVault: TokenVaultService,
    @Inject(AuditService)
    private readonly audit: AuditService,
    @Inject(OAuthWebhookService)
    private readonly oauthWebhooks: OAuthWebhookService,
    @Inject(OAuthProviderRegistry)
    private readonly providers: OAuthProviderRegistry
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
    const provider = this.providers.getOrThrow(input.providerKey);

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

    const providerConfig = await this.providerConfigs.getProviderConfig({
      tenantId: input.tenantId,
      providerKey: provider.key
    });
    const scopes = provider.resolveAuthorizationScopes(providerConfig.scopes);
    const state = base64Url(randomBytes(32));
    const pkce = createPkcePair();
    const redirectUri = `${this.config.getOrThrow<string>("PUBLIC_API_URL")}/v1/oauth/callback`;

    await this.prisma.oAuthState.create({
      data: {
        tenantId: input.tenantId,
        userId: user.id,
        providerKey: provider.key,
        stateHash: hashOpaqueState(state),
        codeVerifier: pkce.verifier,
        requestedScopes: scopes,
        redirectAfter: input.redirectAfter,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000)
      }
    });

    const authorizationUrl = provider.buildAuthorizationUrl({
      clientId: this.config.getOrThrow<string>(provider.clientIdConfigKey),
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
        providerKey: provider.key,
        userId: input.userId,
        scopes
      }
    });

    return { authorizationUrl };
  }

  async startReconnect(input: {
    tenantId: string;
    connectionId: string;
    redirectAfter?: string;
  }) {
    if (!input.connectionId) {
      throw new BadRequestException("connectionId is required");
    }

    const connection = await this.prisma.connection.findFirst({
      where: {
        id: input.connectionId,
        tenantId: input.tenantId
      },
      include: { user: true }
    });
    if (!connection) {
      throw new NotFoundException("Connection not found");
    }
    if (["REVOKED", "DELETED"].includes(connection.status)) {
      throw new ForbiddenException("Connection cannot be reconnected");
    }
    if (connection.status !== "RECONNECT_REQUIRED" && !connection.scopeUpdateAvailable) {
      throw new BadRequestException("Connection does not require reconnect");
    }

    const result = await this.startAuthorization({
      tenantId: input.tenantId,
      providerKey: connection.providerKey,
      userId: connection.user.externalId,
      redirectAfter: input.redirectAfter
    });

    return {
      connectionId: connection.id,
      providerKey: connection.providerKey,
      status: connection.status,
      authorizationUrl: result.authorizationUrl
    };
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
      await this.prisma.$transaction(async (tx) => {
        await tx.oAuthState.update({
          where: { id: oauthState.id },
          data: { consumedAt: new Date() }
        });
        await this.oauthWebhooks.enqueueOAuthFailureTx(tx, {
          tenantId: oauthState.tenantId,
          userId: oauthState.user.externalId,
          providerKey: oauthState.providerKey,
          error: query.error ?? "provider_error"
        });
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
      await this.prisma.$transaction(async (tx) => {
        await tx.oAuthState.update({
          where: { id: oauthState.id },
          data: { consumedAt: new Date() }
        });
        await this.oauthWebhooks.enqueueOAuthFailureTx(tx, {
          tenantId: oauthState.tenantId,
          userId: oauthState.user.externalId,
          providerKey: oauthState.providerKey,
          error: "missing_code"
        });
      });
      throw new BadRequestException("Missing OAuth code");
    }

    let connectionCommitted = false;
    try {
      const redirectUri = `${this.config.getOrThrow<string>("PUBLIC_API_URL")}/v1/oauth/callback`;
      const provider = this.providers.getOrThrow(oauthState.providerKey);
      const token = await provider.exchangeCode({
        code: query.code,
        codeVerifier: oauthState.codeVerifier,
        redirectUri
      });
      const identity = await provider.getIdentity(token.accessToken);
      const grantedScopes = provider.resolveGrantedScopes(
        token.scope,
        oauthState.requestedScopes
      );
      let preservedRefreshTokenAudit:
        | {
            tenantId: string;
            providerKey: string;
            connectionId: string;
            tokenVersion: number;
          }
        | undefined;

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
            providerAccountId: identity.providerAccountId ?? oauthState.user.externalId,
            displayName: identity.displayName,
            grantedScopes,
            status: "ACTIVE",
            scopeUpdateAvailable: false,
            expiresAt: token.expiresAt ?? null,
            refreshAfter: token.expiresAt ? computeRefreshAfter(token.expiresAt) : null
          },
          update: {
            providerAccountId: identity.providerAccountId ?? oauthState.user.externalId,
            displayName: identity.displayName,
            grantedScopes,
            status: "ACTIVE",
            scopeUpdateAvailable: false,
            reconnectRequiredAt: null,
            refreshFailureCount: 0,
            expiresAt: token.expiresAt ?? null,
            refreshAfter: token.expiresAt ? computeRefreshAfter(token.expiresAt) : null
          }
        });

        let refreshToken = token.refreshToken;
        if (!refreshToken) {
          const current = await tx.tokenVersion.findFirst({
            where: {
              connectionId: upserted.id,
              current: true
            }
          });
          if (current) {
            const previousPayload = this.tokenVault.decryptTokenVersion(current);
            refreshToken = previousPayload.refreshToken;
            preservedRefreshTokenAudit = {
              tenantId: current.tenantId,
              providerKey: current.providerKey,
              connectionId: current.connectionId,
              tokenVersion: current.version
            };
          }
        }
        if (provider.refreshMode !== "none" && token.expiresAt && !refreshToken) {
          throw new BadRequestException("Provider did not return a refresh token");
        }

        await this.tokenVault.writeNewVersionTx(tx, {
          tenantId: oauthState.tenantId,
          connectionId: upserted.id,
          providerKey: oauthState.providerKey,
          expiresAt: token.expiresAt,
          payload: {
            accessToken: token.accessToken,
            refreshToken,
            tokenType: token.tokenType,
            expiresAt: token.expiresAt?.toISOString(),
            grantedScopes,
            providerAccountId: identity.providerAccountId,
            providerMetadata: token.providerMetadata
          }
        });

        await tx.oAuthState.update({
          where: { id: oauthState.id },
          data: { consumedAt: new Date() }
        });

        await this.oauthWebhooks.enqueueOAuthSuccessTx(tx, {
          tenantId: oauthState.tenantId,
          userId: oauthState.user.externalId,
          providerKey: oauthState.providerKey,
          connectionId: upserted.id,
          grantedScopes
        });

        return upserted;
      });
      connectionCommitted = true;

      if (preservedRefreshTokenAudit) {
        await this.audit.write({
          tenantId: preservedRefreshTokenAudit.tenantId,
          actorType: "system",
          eventType: "token.decrypted",
          connectionId: preservedRefreshTokenAudit.connectionId,
          metadata: {
            providerKey: preservedRefreshTokenAudit.providerKey,
            tokenVersion: preservedRefreshTokenAudit.tokenVersion,
            reason: "preserve_refresh_token"
          }
        });
      }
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
          expiresAt: token.expiresAt?.toISOString()
        }
      });

      return {
        connectionId: connection.id,
        redirectTo: withOAuthResult(oauthState.redirectAfter, "success")
      };
    } catch (error) {
      if (!connectionCommitted) {
        await this.prisma.$transaction(async (tx) => {
          await tx.oAuthState.updateMany({
            where: {
              id: oauthState.id,
              consumedAt: null
            },
            data: { consumedAt: new Date() }
          });
          await this.oauthWebhooks.enqueueOAuthFailureTx(tx, {
            tenantId: oauthState.tenantId,
            userId: oauthState.user.externalId,
            providerKey: oauthState.providerKey,
            error: oauthCallbackErrorName(error)
          });
        });
      }
      await this.audit.write({
        tenantId: oauthState.tenantId,
        actorType: "provider",
        eventType: "oauth.failure",
        metadata: {
          providerKey: oauthState.providerKey,
          error: oauthCallbackErrorName(error)
        }
      });
      throw error;
    }
  }
}

export function hashOpaqueState(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}

function oauthCallbackErrorName(error: unknown): string {
  return error instanceof Error ? error.name : "unknown_error";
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
