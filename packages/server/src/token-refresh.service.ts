import { ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  MICROSOFT_PROVIDER_KEY,
  MicrosoftOAuthClient,
  MicrosoftOAuthError,
  resolveMicrosoftGrantedScopes
} from "@oauth-vault/providers";
import { TokenVersion } from "@prisma/client";
import { AuditService } from "./audit.service";
import { MICROSOFT_CLIENT } from "./microsoft.provider";
import { PrismaService } from "./prisma.service";
import {
  computeRefreshAfter,
  computeRetryRefreshAfter,
  isNearExpiry
} from "./refresh-schedule";
import { TokenVaultService } from "./token-vault.service";

export const RETRYABLE_REFRESH_STATUS = "REFRESH_FAILED_RETRYABLE";
export type RefreshActorType = "broker" | "worker";

export interface EnsureFreshMicrosoftTokenOptions {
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
    @Inject(MICROSOFT_CLIENT)
    private readonly microsoft: MicrosoftOAuthClient
  ) {}

  async ensureFreshMicrosoftToken(
    connectionId: string,
    options: EnsureFreshMicrosoftTokenOptions = {}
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
          await tx.$queryRaw`SELECT id FROM "connections" WHERE id = ${connectionId} FOR UPDATE`;
          const connection = await tx.connection.findUnique({
            where: { id: connectionId }
          });
          if (!connection) {
            throw new NotFoundException("Connection not found");
          }
          if (
            !["ACTIVE", RETRYABLE_REFRESH_STATUS].includes(connection.status) ||
            connection.providerKey !== MICROSOFT_PROVIDER_KEY
          ) {
            throw new ForbiddenException("Connection cannot be refreshed");
          }

          const current = await tx.tokenVersion.findFirst({
            where: { connectionId, current: true }
          });
          if (!current) {
            throw new NotFoundException("Token version not found");
          }

          const payload = this.tokenVault.decryptTokenVersion(current);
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

          if (!payload.refreshToken) {
            throw new MissingRefreshTokenError();
          }

          const token = await this.microsoft.refresh({
            refreshToken: payload.refreshToken,
            scopes: connection.grantedScopes
          });
          const grantedScopes = resolveMicrosoftGrantedScopes(
            token.scope,
            connection.grantedScopes
          );

          const newTokenVersion = await this.tokenVault.writeNewVersionTx(tx, {
            tenantId: connection.tenantId,
            connectionId: connection.id,
            providerKey: connection.providerKey,
            expiresAt: token.expiresAt,
            payload: {
              accessToken: token.accessToken,
              refreshToken: token.refreshToken ?? payload.refreshToken,
              tokenType: token.tokenType ?? payload.tokenType,
              expiresAt: token.expiresAt.toISOString(),
              grantedScopes,
              providerAccountId: payload.providerAccountId
            }
          });

          await tx.connection.update({
            where: { id: connection.id },
            data: {
              grantedScopes,
              expiresAt: token.expiresAt,
              refreshAfter: computeRefreshAfter(token.expiresAt),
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
            tokenVersion: result.tokenVersion.version
          }
        });
      }

      return result;
    } catch (error) {
      if (decryptedVersion) {
        await this.auditTokenDecrypted(decryptedVersion, connectionId, actorType);
      }
      await this.recordRefreshFailure(connectionId, error, actorType);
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

    const failure = classifyRefreshFailure(error);
    if (failure === "reconnect_required") {
      await this.prisma.connection.update({
        where: { id: connectionId },
        data: {
          status: "RECONNECT_REQUIRED",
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
          error: error instanceof Error ? error.name : "unknown_error",
          action: "reconnect_required"
        }
      });
      await this.audit.write({
        tenantId: connection.tenantId,
        actorType,
        eventType: "connection.reconnect_required",
        connectionId,
        metadata: { providerKey: connection.providerKey }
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
        error: error instanceof Error ? error.name : "unknown_error",
        action: "retry",
        refreshFailureCount,
        nextRetryAt: nextRetryAt.toISOString()
      }
    });
  }
}

export type RefreshFailureAction = "retry" | "reconnect_required";

export function classifyRefreshFailure(error: unknown): RefreshFailureAction {
  if (error instanceof MissingRefreshTokenError) {
    return "reconnect_required";
  }

  if (error instanceof MicrosoftOAuthError) {
    if (error.providerError === "invalid_grant") {
      return "reconnect_required";
    }
    if (error.status === 408 || error.status === 429 || (error.status ?? 0) >= 500) {
      return "retry";
    }
    return "retry";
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
