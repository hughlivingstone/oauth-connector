import { ForbiddenException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  MICROSOFT_PROVIDER_KEY,
  MicrosoftOAuthClient,
  resolveMicrosoftGrantedScopes
} from "@oauth-vault/providers";
import { Connection, TokenVersion } from "@prisma/client";
import { AuditService } from "./audit.service";
import { MICROSOFT_CLIENT } from "./microsoft.provider";
import { computeRefreshAfter } from "./oauth.service";
import { PrismaService } from "./prisma.service";
import { TokenVaultService } from "./token-vault.service";

const REFRESH_SKEW_MS = 2 * 60 * 1000;

@Injectable()
export class TokenRefreshService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokenVault: TokenVaultService,
    private readonly audit: AuditService,
    @Inject(MICROSOFT_CLIENT)
    private readonly microsoft: MicrosoftOAuthClient
  ) {}

  async ensureFreshMicrosoftToken(connectionId: string): Promise<{
    accessToken: string;
    expiresAt?: Date;
    tokenVersion: TokenVersion;
    refreshed: boolean;
  }> {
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
            connection.status !== "ACTIVE" ||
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
          if (!isNearExpiry(current.expiresAt)) {
            return {
              accessToken: payload.accessToken,
              expiresAt: current.expiresAt ?? undefined,
              tokenVersion: current,
              refreshed: false
            };
          }

          if (!payload.refreshToken) {
            throw new ForbiddenException("Connection is missing refresh token");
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
        await this.audit.write({
          tenantId: decryptedVersion.tenantId,
          actorType: "broker",
          eventType: "token.decrypted",
          connectionId,
          metadata: {
            providerKey: decryptedVersion.providerKey,
            tokenVersion: decryptedVersion.version
          }
        });
      }
      if (refreshed) {
        await this.audit.write({
          tenantId: result.tokenVersion.tenantId,
          actorType: "broker",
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
        await this.audit.write({
          tenantId: decryptedVersion.tenantId,
          actorType: "broker",
          eventType: "token.decrypted",
          connectionId,
          metadata: {
            providerKey: decryptedVersion.providerKey,
            tokenVersion: decryptedVersion.version
          }
        });
      }
      await this.markReconnectRequired(connectionId, error);
      throw error;
    }
  }

  private async markReconnectRequired(connectionId: string, error: unknown): Promise<void> {
    const connection = await this.prisma.connection.findUnique({
      where: { id: connectionId }
    });
    if (!connection || connection.status !== "ACTIVE") {
      return;
    }

    await this.prisma.connection.update({
      where: { id: connectionId },
      data: {
        status: "RECONNECT_REQUIRED",
        reconnectRequiredAt: new Date()
      }
    });
    await this.audit.write({
      tenantId: connection.tenantId,
      actorType: "broker",
      eventType: "token.refresh_failed",
      connectionId,
      metadata: {
        providerKey: connection.providerKey,
        error: error instanceof Error ? error.name : "unknown_error"
      }
    });
    await this.audit.write({
      tenantId: connection.tenantId,
      actorType: "broker",
      eventType: "connection.reconnect_required",
      connectionId,
      metadata: { providerKey: connection.providerKey }
    });
  }
}

export function isNearExpiry(expiresAt?: Date | null): boolean {
  if (!expiresAt) {
    return false;
  }
  return expiresAt.getTime() <= Date.now() + REFRESH_SKEW_MS;
}
