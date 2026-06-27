import { BadRequestException } from "@nestjs/common";
import {
  BASELINE_MICROSOFT_SCOPES,
  DEFAULT_MICROSOFT_SCOPES,
  buildMicrosoftAuthorizationUrl,
  resolveMicrosoftOAuthScopes
} from "@oauth-vault/providers";
import { describe, expect, it, vi } from "vitest";
import { OAuthService, hashOpaqueState } from "../src/oauth.service";

describe("OAuthService", () => {
  it("builds Microsoft authorize URL with generic callback, configured scopes, baseline scopes, PKCE, and opaque state storage", async () => {
    const { service, prisma } = createOAuthFixture();

    const result = await service.startAuthorization({
      tenantId: "tenant-1",
      providerKey: "microsoft",
      userId: "user-1",
      redirectAfter: "https://app.example.com/done"
    });

    const url = new URL(result.authorizationUrl);
    const state = url.searchParams.get("state");
    expect(url.origin + url.pathname).toBe(
      "https://login.microsoftonline.com/common/oauth2/v2.0/authorize"
    );
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://api.example.com/v1/oauth/callback"
    );
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("scope")?.split(" ")).toEqual([
      ...BASELINE_MICROSOFT_SCOPES,
      ...DEFAULT_MICROSOFT_SCOPES
    ]);
    expect(prisma.oAuthState.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          providerKey: "microsoft",
          stateHash: hashOpaqueState(state ?? ""),
          requestedScopes: [...BASELINE_MICROSOFT_SCOPES, ...DEFAULT_MICROSOFT_SCOPES],
          codeVerifier: expect.any(String),
          redirectAfter: "https://app.example.com/done"
        })
      })
    );
    expect(prisma.oAuthState.create.mock.calls[0][0].data.stateHash).not.toBe(state);
  });

  it("starts reconnect authorization from a reconnect-required connection", async () => {
    const { service, prisma } = createOAuthFixture({
      connection: {
        id: "connection-1",
        tenantId: "tenant-1",
        providerKey: "microsoft",
        status: "RECONNECT_REQUIRED",
        scopeUpdateAvailable: false,
        user: { externalId: "user-1" }
      }
    });

    const result = await service.startReconnect({
      tenantId: "tenant-1",
      connectionId: "connection-1",
      redirectAfter: "https://app.example.com/reconnected"
    });

    expect(result).toMatchObject({
      connectionId: "connection-1",
      providerKey: "microsoft",
      status: "RECONNECT_REQUIRED",
      authorizationUrl: expect.any(String)
    });
    expect(prisma.connection.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "connection-1",
          tenantId: "tenant-1"
        },
        include: { user: true }
      })
    );
    expect(prisma.user.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId_externalId: {
            tenantId: "tenant-1",
            externalId: "user-1"
          }
        }
      })
    );
  });

  it("rejects reconnect when no reconnect or scope update is pending", async () => {
    const { service } = createOAuthFixture({
      connection: {
        id: "connection-1",
        tenantId: "tenant-1",
        providerKey: "microsoft",
        status: "ACTIVE",
        scopeUpdateAvailable: false,
        user: { externalId: "user-1" }
      }
    });

    await expect(
      service.startReconnect({
        tenantId: "tenant-1",
        connectionId: "connection-1"
      })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("clears reconnect state and retry count on successful callback upsert", async () => {
    const state = "opaque-state";
    const tokenExpiresAt = new Date(Date.now() + 3600_000);
    const connectionUpsert = vi.fn(async () => ({
      id: "connection-1",
      tenantId: "tenant-1",
      providerKey: "microsoft"
    }));
    const oauthStateUpdate = vi.fn(async () => undefined);
    const { service, oauthWebhooks } = createOAuthFixture({
      providerOverrides: {
        exchangeCode: vi.fn(async () => ({
          accessToken: "access-token",
          refreshToken: "refresh-token",
          tokenType: "Bearer",
          expiresAt: tokenExpiresAt,
          scope: "https://graph.microsoft.com/Mail.Send"
        })),
        getIdentity: vi.fn(async () => ({
          providerAccountId: "provider-user-1",
          displayName: "User One"
        })),
        resolveGrantedScopes: vi.fn(() => ["https://graph.microsoft.com/Mail.Send"])
      },
      prismaOverrides: {
        oAuthState: {
          findUnique: vi.fn(async () => ({
            id: "oauth-state-1",
            tenantId: "tenant-1",
            userId: "user-db-1",
            providerKey: "microsoft",
            stateHash: hashOpaqueState(state),
            codeVerifier: "code-verifier",
            requestedScopes: ["https://graph.microsoft.com/Mail.Send"],
            redirectAfter: null,
            consumedAt: null,
            expiresAt: new Date(Date.now() + 60_000),
            user: { externalId: "user-1" }
          })),
          create: vi.fn(async ({ data }: any) => data),
          update: oauthStateUpdate,
          updateMany: vi.fn(async () => undefined)
        },
        $transaction: vi.fn(async (callback: any) =>
          callback({
            connection: {
              upsert: connectionUpsert
            },
            oAuthState: {
              update: oauthStateUpdate
            }
          })
        )
      }
    });

    await expect(
      service.handleCallback({ state, code: "authorization-code" })
    ).resolves.toMatchObject({ connectionId: "connection-1" });

    expect(connectionUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          status: "ACTIVE",
          scopeUpdateAvailable: false,
          reconnectRequiredAt: null,
          refreshFailureCount: 0,
          refreshAfter: expect.any(Date)
        })
      })
    );
    expect(oauthWebhooks.enqueueOAuthSuccessTx).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        tenantId: "tenant-1",
        userId: "user-1",
        providerKey: "microsoft",
        connectionId: "connection-1",
        grantedScopes: ["https://graph.microsoft.com/Mail.Send"]
      })
    );
  });

  it("enqueues a failure webhook when the provider returns an OAuth error", async () => {
    const state = "opaque-state";
    const oauthStateUpdate = vi.fn(async () => undefined);
    const { service, oauthWebhooks } = createOAuthFixture({
      prismaOverrides: {
        oAuthState: {
          findUnique: vi.fn(async () => ({
            id: "oauth-state-1",
            tenantId: "tenant-1",
            userId: "user-db-1",
            providerKey: "microsoft",
            stateHash: hashOpaqueState(state),
            codeVerifier: "code-verifier",
            requestedScopes: ["https://graph.microsoft.com/Mail.Send"],
            redirectAfter: "https://app.example.com/done",
            consumedAt: null,
            expiresAt: new Date(Date.now() + 60_000),
            user: { externalId: "user-1" }
          })),
          create: vi.fn(async ({ data }: any) => data),
          update: oauthStateUpdate,
          updateMany: vi.fn(async () => undefined)
        },
        $transaction: vi.fn(async (callback: any) =>
          callback({
            oAuthState: {
              update: oauthStateUpdate
            }
          })
        )
      }
    });

    await expect(
      service.handleCallback({ state, error: "access_denied" })
    ).resolves.toEqual({
      redirectTo: "https://app.example.com/done?oauth=error"
    });

    expect(oauthWebhooks.enqueueOAuthFailureTx).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        tenantId: "tenant-1",
        userId: "user-1",
        providerKey: "microsoft",
        error: "access_denied"
      })
    );
  });

  it("preserves an existing refresh token when callback omits a replacement", async () => {
    const state = "opaque-state";
    const tokenExpiresAt = new Date(Date.now() + 3600_000);
    const currentToken = {
      id: "token-version-1",
      tenantId: "tenant-1",
      connectionId: "connection-1",
      providerKey: "google",
      version: 1,
      current: true,
      expiresAt: new Date(Date.now() - 60_000)
    };
    const tokenVault = {
      decryptTokenVersion: vi.fn(() => ({
        accessToken: "old-access-token",
        refreshToken: "existing-refresh-token",
        tokenType: "Bearer",
        expiresAt: currentToken.expiresAt.toISOString(),
        grantedScopes: ["https://www.googleapis.com/auth/gmail.send"]
      })),
      writeNewVersionTx: vi.fn(async () => undefined)
    };
    const { service } = createOAuthFixture({
      providerKey: "google",
      providerOverrides: {
        refreshMode: "stable_refresh",
        exchangeCode: vi.fn(async () => ({
          accessToken: "access-token",
          tokenType: "Bearer",
          expiresAt: tokenExpiresAt,
          scope: "https://www.googleapis.com/auth/gmail.send"
        })),
        getIdentity: vi.fn(async () => ({
          providerAccountId: "google-user-1",
          displayName: "user@example.com"
        })),
        resolveGrantedScopes: vi.fn(() => [
          "https://www.googleapis.com/auth/gmail.send"
        ])
      },
      tokenVault,
      prismaOverrides: {
        oAuthState: {
          findUnique: vi.fn(async () => ({
            id: "oauth-state-1",
            tenantId: "tenant-1",
            userId: "user-db-1",
            providerKey: "google",
            stateHash: hashOpaqueState(state),
            codeVerifier: "code-verifier",
            requestedScopes: ["https://www.googleapis.com/auth/gmail.send"],
            redirectAfter: null,
            consumedAt: null,
            expiresAt: new Date(Date.now() + 60_000),
            user: { externalId: "user-1" }
          })),
          create: vi.fn(async ({ data }: any) => data),
          update: vi.fn(async () => undefined),
          updateMany: vi.fn(async () => undefined)
        },
        $transaction: vi.fn(async (callback: any) =>
          callback({
            connection: {
              upsert: vi.fn(async () => ({
                id: "connection-1",
                tenantId: "tenant-1",
                providerKey: "google"
              }))
            },
            tokenVersion: {
              findFirst: vi.fn(async () => currentToken)
            },
            oAuthState: {
              update: vi.fn(async () => undefined)
            }
          })
        )
      }
    });

    await service.handleCallback({ state, code: "authorization-code" });

    expect(tokenVault.writeNewVersionTx).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        payload: expect.objectContaining({
          refreshToken: "existing-refresh-token"
        })
      })
    );
  });
});

function createOAuthFixture(input: {
  providerKey?: string;
  connection?: Record<string, unknown> | null;
  providerOverrides?: Record<string, unknown>;
  prismaOverrides?: Record<string, unknown>;
  tokenVault?: Record<string, unknown>;
  oauthWebhooks?: Record<string, unknown>;
} = {}) {
  const providerKey = input.providerKey ?? "microsoft";
  const provider = {
    key: providerKey,
    clientIdConfigKey: "MICROSOFT_CLIENT_ID",
    refreshMode: "stable_refresh",
    resolveAuthorizationScopes: vi.fn(resolveMicrosoftOAuthScopes),
    buildAuthorizationUrl: vi.fn(buildMicrosoftAuthorizationUrl),
    exchangeCode: vi.fn(),
    getIdentity: vi.fn(),
    resolveGrantedScopes: vi.fn(),
    ...input.providerOverrides
  };
  const providers = {
    getOrThrow: vi.fn((providerKey: string) => {
      if (providerKey !== provider.key) {
        throw new BadRequestException("Unsupported provider");
      }
      return provider;
    })
  };
  const prisma = {
    tenant: {
      findUnique: vi.fn(async () => ({ id: "tenant-1" }))
    },
    user: {
      upsert: vi.fn(async () => ({ id: "user-db-1", externalId: "user-1" }))
    },
    connection: {
      findFirst: vi.fn(async () => input.connection ?? null)
    },
    oAuthState: {
      create: vi.fn(async ({ data }: any) => data)
    },
    ...input.prismaOverrides
  };
  const config = {
    getOrThrow: vi.fn((key: string) => {
      const values: Record<string, string> = {
        PUBLIC_API_URL: "https://api.example.com",
        MICROSOFT_CLIENT_ID: "client-id"
      };
      return values[key];
    })
  };
  const providerConfigs = {
    getProviderConfig: vi.fn(async () => ({
      scopes: [...DEFAULT_MICROSOFT_SCOPES]
    }))
  };
  const tokenVault = {
    writeNewVersionTx: vi.fn(async () => undefined),
    ...(input.tokenVault ?? {})
  };
  const audit = { write: vi.fn(async () => undefined) };
  const oauthWebhooks = {
    enqueueOAuthSuccessTx: vi.fn(async () => undefined),
    enqueueOAuthFailureTx: vi.fn(async () => undefined),
    ...(input.oauthWebhooks ?? {})
  };
  const service = new OAuthService(
    config as any,
    prisma as any,
    providerConfigs as any,
    tokenVault as any,
    audit as any,
    oauthWebhooks as any,
    providers as any
  );

  return {
    service,
    prisma,
    provider,
    providers,
    providerConfigs,
    tokenVault,
    audit,
    oauthWebhooks
  };
}
