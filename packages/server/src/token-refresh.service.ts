import { ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { TokenVersion } from "@prisma/client";
import { AuditService } from "./audit.service";
import {
  OAuthIntegration,
  OAuthIntegrationRegistry,
  IntegrationRefreshFailureAction
} from "./oauth-provider.registry";
import { PrismaService } from "./prisma.service";
import {
  DEFAULT_TOKEN_REFRESH_LEAD_SECONDS,
  computeRefreshAfter,
  computeRetryRefreshAfter,
  isNearExpiry
} from "./refresh-schedule";
import { TokenVaultService } from "./token-vault.service";

export const RETRYABLE_REFRESH_STATUS = "REFRESH_FAILED_RETRYABLE";
export type RefreshActorType = "broker" | "worker";

export interface EnsureFreshTokenOptions {
  forceRefresh?: boolean;
  actorType?: RefreshActorType;
}

export class MissingRefreshTokenError extends Error {
  constructor() {
    super("Connection is missing refresh token");
    this.name = "MissingRefreshTokenError";
  }
}

@Injectable()
export class TokenRefreshService {
  constructor(
    @Inject(ConfigService)
    private readonly config: ConfigService,
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(TokenVaultService)
    private readonly tokenVault: TokenVaultService,
    @Inject(AuditService)
    private readonly audit: AuditService,
    @Inject(OAuthIntegrationRegistry)
    private readonly integrations: OAuthIntegrationRegistry
  ) {}

  async ensureFreshToken(
    connectionId: string,
    options: EnsureFreshTokenOptions = {}
  ): Promise<{
    accessToken: string;
    expiresAt?: Date;
    tokenVersion: TokenVersion;
    refreshed: boolean;
  }> {
    const actorType = options.actorType ?? "broker";
    let refreshed = false;
    let decryptedVersion: TokenVersion | undefined;
    try {
      const result = await this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "connections" WHERE id = ${connectionId}::uuid FOR UPDATE`;
          const connection = await tx.connection.findUnique({
            where: { id: connectionId }
          });
          if (!connection) {
            throw new NotFoundException("Connection not found");
          }
          const integration = this.integrations.get(connection.integrationKey);
          if (
            !["ACTIVE", RETRYABLE_REFRESH_STATUS].includes(connection.status) ||
            !integration
          ) {
            throw new ForbiddenException("Connection cannot be refreshed");
          }

          const current = await tx.tokenVersion.findFirst({
            where: { connectionId, current: true }
          });
          if (!current) {
            throw new NotFoundException("Token version not found");
          }

          const payload = await this.tokenVault.decryptTokenVersion(current);
          decryptedVersion = current;
          const shouldRefresh =
            options.forceRefresh ||
            connection.status === RETRYABLE_REFRESH_STATUS ||
            isNearExpiry(current.expiresAt);
          if (!shouldRefresh) {
            return {
              accessToken: payload.accessToken,
              expiresAt: current.expiresAt ?? undefined,
              tokenVersion: current,
              refreshed: false
            };
          }

          if (!integration.capabilities.includes("refresh")) {
            throw new ForbiddenException("Connection cannot be refreshed");
          }
          if (!payload.refreshToken) {
            throw new MissingRefreshTokenError();
          }

          const token = await integration.refresh({
            refreshToken: payload.refreshToken,
            scopes: connection.grantedScopes
          });
          const grantedScopes = integration.resolveGrantedScopes(
            token.scope,
            connection.grantedScopes
          );

          const newTokenVersion = await this.tokenVault.writeNewVersionTx(tx, {
            tenantId: connection.tenantId,
            connectionId: connection.id,
            integrationKey: connection.integrationKey,
            providerKey: connection.providerKey,
            expiresAt: token.expiresAt,
            payload: {
              accessToken: token.accessToken,
              refreshToken: token.refreshToken ?? payload.refreshToken,
              tokenType: token.tokenType ?? payload.tokenType,
              expiresAt: token.expiresAt?.toISOString(),
              grantedScopes,
              providerAccountId: payload.providerAccountId,
              providerMetadata: token.providerMetadata ?? payload.providerMetadata
            }
          });

          await tx.connection.update({
            where: { id: connection.id },
            data: {
              grantedScopes,
              expiresAt: token.expiresAt ?? null,
              refreshAfter: token.expiresAt
                ? computeRefreshAfter(token.expiresAt, this.refreshLeadSeconds)
                : null,
              lastRefreshAt: new Date(),
              reconnectRequiredAt: null,
              refreshFailureCount: 0,
              status: "ACTIVE"
            }
          });

          refreshed = true;
          return {
            accessToken: token.accessToken,
            expiresAt: token.expiresAt,
            tokenVersion: newTokenVersion,
            refreshed: true
          };
        },
        { timeout: 20_000 }
      );

      if (decryptedVersion) {
        await this.auditTokenDecrypted(decryptedVersion, connectionId, actorType);
      }
      if (refreshed) {
        await this.audit.write({
          tenantId: result.tokenVersion.tenantId,
          actorType,
          eventType: "token.refreshed",
          connectionId,
          metadata: {
            providerKey: result.tokenVersion.providerKey,
            integrationKey: result.tokenVersion.integrationKey,
            tokenVersion: result.tokenVersion.version,
            expiresAt: result.expiresAt?.toISOString()
          }
        });
        await this.audit.write({
          tenantId: result.tokenVersion.tenantId,
          actorType: "system",
          eventType: "token.encrypted",
          connectionId,
          metadata: {
            providerKey: result.tokenVersion.providerKey,
            integrationKey: result.tokenVersion.integrationKey,
            tokenVersion: result.tokenVersion.version
          }
        });
      }

      return result;
    } catch (error) {
      if (decryptedVersion) {
        await this.auditTokenDecrypted(decryptedVersion, connectionId, actorType);
        await this.recordRefreshFailure(connectionId, error, actorType);
      }
      throw error;
    }
  }

  private async auditTokenDecrypted(
    tokenVersion: TokenVersion,
    connectionId: string,
    actorType: RefreshActorType
  ): Promise<void> {
    await this.audit.write({
      tenantId: tokenVersion.tenantId,
      actorType,
      eventType: "token.decrypted",
      connectionId,
      metadata: {
        providerKey: tokenVersion.providerKey,
        integrationKey: tokenVersion.integrationKey,
        tokenVersion: tokenVersion.version
      }
    });
  }

  private async recordRefreshFailure(
    connectionId: string,
    error: unknown,
    actorType: RefreshActorType
  ): Promise<void> {
    const connection = await this.prisma.connection.findUnique({
      where: { id: connectionId }
    });
    if (
      !connection ||
      !["ACTIVE", RETRYABLE_REFRESH_STATUS].includes(connection.status)
    ) {
      return;
    }

    const integration = this.integrations.get(connection.integrationKey);
    const failure = classifyRefreshFailure(error, integration);
    if (failure === "reconnect_required") {
      await this.prisma.connection.update({
        where: { id: connectionId },
        data: {
          status: "RECONNECT_REQUIRED",
          refreshAfter: null,
          reconnectRequiredAt: new Date()
        }
      });
      await this.audit.write({
        tenantId: connection.tenantId,
        actorType,
        eventType: "token.refresh_failed",
        connectionId,
        metadata: {
          providerKey: connection.providerKey,
          integrationKey: connection.integrationKey,
          error: error instanceof Error ? error.name : "unknown_error",
          action: "reconnect_required"
        }
      });
      await this.audit.write({
        tenantId: connection.tenantId,
        actorType,
        eventType: "connection.reconnect_required",
        connectionId,
        metadata: {
          providerKey: connection.providerKey,
          integrationKey: connection.integrationKey
        }
      });
      return;
    }

    const refreshFailureCount = connection.refreshFailureCount + 1;
    const nextRetryAt = computeRetryRefreshAfter({
      failureCount: refreshFailureCount,
      baseSeconds: this.config.get<number>("WORKER_REFRESH_RETRY_BASE_SECONDS") ?? 60,
      maxSeconds: this.config.get<number>("WORKER_REFRESH_RETRY_MAX_SECONDS") ?? 3600
    });

    await this.prisma.connection.update({
      where: { id: connectionId },
      data: {
        status: RETRYABLE_REFRESH_STATUS,
        refreshFailureCount,
        refreshAfter: nextRetryAt
      }
    });
    await this.audit.write({
      tenantId: connection.tenantId,
      actorType,
      eventType: "token.refresh_failed",
      connectionId,
      metadata: {
        providerKey: connection.providerKey,
        integrationKey: connection.integrationKey,
        error: error instanceof Error ? error.name : "unknown_error",
        action: "retry",
        refreshFailureCount,
        nextRetryAt: nextRetryAt.toISOString()
      }
    });
  }

  private get refreshLeadSeconds(): number {
    return (
      this.config.get<number>("TOKEN_REFRESH_LEAD_SECONDS") ??
      DEFAULT_TOKEN_REFRESH_LEAD_SECONDS
    );
  }
}

export type RefreshFailureAction = IntegrationRefreshFailureAction;

export function classifyRefreshFailure(
  error: unknown,
  integration?: Pick<OAuthIntegration, "classifyRefreshFailure">
): RefreshFailureAction {
  if (error instanceof MissingRefreshTokenError) {
    return "reconnect_required";
  }

  const providerAction = integration?.classifyRefreshFailure(error);
  if (providerAction) {
    return providerAction;
  }

  if (error instanceof DOMException) {
    return error.name === "AbortError" || error.name === "TimeoutError"
      ? "retry"
      : "retry";
  }

  if (error instanceof TypeError) {
    return "retry";
  }

  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code)
      : undefined;
  if (
    code &&
    ["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"].includes(code)
  ) {
    return "retry";
  }

  return "retry";
}
