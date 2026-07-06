import { ForbiddenException } from "@nestjs/common";
import { MicrosoftOAuthError } from "@oauth-vault/providers";
import { describe, expect, it, vi } from "vitest";
import {
  MissingRefreshTokenError,
  RETRYABLE_REFRESH_STATUS,
  TokenRefreshService,
  classifyRefreshFailure
} from "../src";

describe("TokenRefreshService", () => {
  it("marks transient refresh failures as retryable with backoff", async () => {
    const { service, prisma, audit } = createRefreshFixture({
      microsoftRefreshError: new MicrosoftOAuthError("rate limited", 429)
    });

    await expect(
      service.ensureFreshToken("connection-1", { forceRefresh: true })
    ).rejects.toBeInstanceOf(MicrosoftOAuthError);

    expect(prisma.connection.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "connection-1" },
        data: expect.objectContaining({
          status: RETRYABLE_REFRESH_STATUS,
          refreshFailureCount: 1,
          refreshAfter: expect.any(Date)
        })
      })
    );
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "token.refresh_failed",
        metadata: expect.objectContaining({
          action: "retry",
          refreshFailureCount: 1
        })
      })
    );
  });

  it("marks invalid_grant as reconnect-required", async () => {
    const { service, prisma, audit } = createRefreshFixture({
      microsoftRefreshError: new MicrosoftOAuthError("invalid grant", 400, "invalid_grant")
    });

    await expect(
      service.ensureFreshToken("connection-1", { forceRefresh: true })
    ).rejects.toBeInstanceOf(MicrosoftOAuthError);

    expect(prisma.connection.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "connection-1" },
        data: expect.objectContaining({
          status: "RECONNECT_REQUIRED",
          refreshAfter: null,
          reconnectRequiredAt: expect.any(Date)
        })
      })
    );
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "connection.reconnect_required"
      })
    );
  });

  it("restores retryable connections to active after successful refresh", async () => {
    const { service, prisma } = createRefreshFixture({
      connectionOverrides: {
        status: RETRYABLE_REFRESH_STATUS,
        refreshFailureCount: 2
      }
    });

    await expect(
      service.ensureFreshToken("connection-1", {
        forceRefresh: true,
        actorType: "worker"
      })
    ).resolves.toMatchObject({
      accessToken: "new-access-token",
      refreshed: true
    });

    expect(prisma.connection.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "ACTIVE",
          refreshFailureCount: 0,
          reconnectRequiredAt: null
        })
      })
    );
  });

  it("uses the same shared refresh path for broker-triggered refreshes", async () => {
    const { service, microsoft } = createRefreshFixture();

    await service.ensureFreshToken("connection-1");

    expect(microsoft.refresh).toHaveBeenCalledWith({
      refreshToken: "refresh-token",
      scopes: ["https://graph.microsoft.com/Mail.Send"]
    });
  });

  it("classifies missing refresh tokens as reconnect-required", () => {
    expect(classifyRefreshFailure(new MissingRefreshTokenError())).toBe(
      "reconnect_required"
    );
    expect(classifyRefreshFailure(new TypeError("fetch failed"))).toBe("retry");
  });

  it("does not mark inactive connections when refresh is forbidden before decrypt", async () => {
    const { service, prisma } = createRefreshFixture({
      connectionOverrides: {
        status: "REVOKED"
      }
    });

    await expect(
      service.ensureFreshToken("connection-1", { forceRefresh: true })
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.connection.update).not.toHaveBeenCalled();
  });
});

function createRefreshFixture(input: {
  connectionOverrides?: Record<string, unknown>;
  microsoftRefreshError?: Error;
} = {}) {
  const connection = {
    id: "connection-1",
    tenantId: "tenant-1",
    integrationKey: "microsoft-outlook",
    providerKey: "microsoft",
    status: "ACTIVE",
    grantedScopes: ["https://graph.microsoft.com/Mail.Send"],
    refreshFailureCount: 0,
    ...input.connectionOverrides
  };
  const currentToken = {
    id: "token-version-1",
    tenantId: "tenant-1",
    connectionId: "connection-1",
    integrationKey: "microsoft-outlook",
    providerKey: "microsoft",
    version: 1,
    current: true,
    expiresAt: new Date(Date.now() - 60_000)
  };
  const nextToken = {
    ...currentToken,
    id: "token-version-2",
    version: 2,
    expiresAt: new Date(Date.now() + 3600_000)
  };
  const prisma = {
    $transaction: vi.fn(async (callback: any) => callback(prisma)),
    $queryRaw: vi.fn(async () => []),
    connection: {
      findUnique: vi.fn(async () => connection),
      update: vi.fn(async ({ data }: any) => Object.assign(connection, data))
    },
    tokenVersion: {
      findFirst: vi.fn(async () => currentToken)
    }
  };
  const tokenVault = {
    decryptTokenVersion: vi.fn(() => ({
      accessToken: "old-access-token",
      refreshToken: "refresh-token",
      tokenType: "Bearer",
      expiresAt: currentToken.expiresAt.toISOString(),
      grantedScopes: connection.grantedScopes,
      providerAccountId: "provider-user-1"
    })),
    writeNewVersionTx: vi.fn(async () => nextToken)
  };
  const audit = {
    write: vi.fn(async () => undefined)
  };
  const microsoft = {
    refresh: vi.fn(async () => {
      if (input.microsoftRefreshError) {
        throw input.microsoftRefreshError;
      }
      return {
        accessToken: "new-access-token",
        refreshToken: "new-refresh-token",
        tokenType: "Bearer",
        expiresAt: nextToken.expiresAt,
        scope: "https://graph.microsoft.com/Mail.Send"
      };
    })
  };
  const integration = {
    integrationKey: "microsoft-outlook",
    providerKey: "microsoft",
    capabilities: ["oauth", "refresh", "proxy"],
    refresh: microsoft.refresh,
    resolveGrantedScopes: vi.fn((tokenScope: string | undefined, fallbackScopes: string[]) =>
      tokenScope ? tokenScope.split(/\s+/).filter(Boolean) : fallbackScopes
    ),
    classifyRefreshFailure: vi.fn((error: unknown) => {
      if (error instanceof MicrosoftOAuthError) {
        return error.providerError === "invalid_grant" ? "reconnect_required" : "retry";
      }
      return undefined;
    })
  };
  const integrations = {
    get: vi.fn((integrationKey: string) =>
      integrationKey === "microsoft-outlook" ? integration : undefined
    )
  };
  const config = {
    get: vi.fn((key: string) => {
      const values: Record<string, number> = {
        TOKEN_REFRESH_LEAD_SECONDS: 900,
        WORKER_REFRESH_RETRY_BASE_SECONDS: 60,
        WORKER_REFRESH_RETRY_MAX_SECONDS: 3600
      };
      return values[key];
    })
  };
  const service = new TokenRefreshService(
    config as any,
    prisma as any,
    tokenVault as any,
    audit as any,
    integrations as any
  );
  return { service, prisma, tokenVault, audit, microsoft, integrations };
}
