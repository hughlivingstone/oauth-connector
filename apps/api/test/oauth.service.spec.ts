import { DEFAULT_MICROSOFT_SCOPES, BASELINE_MICROSOFT_SCOPES } from "@oauth-vault/providers";
import { describe, expect, it, vi } from "vitest";
import { OAuthService, hashOpaqueState } from "../src/oauth.service";

describe("OAuthService", () => {
  it("builds Microsoft authorize URL with generic callback, configured scopes, baseline scopes, PKCE, and opaque state storage", async () => {
    const oauthStateCreate = vi.fn(async ({ data }: any) => data);
    const prisma = {
      tenant: {
        findUnique: vi.fn(async () => ({ id: "tenant-1" }))
      },
      user: {
        upsert: vi.fn(async () => ({ id: "user-db-1", externalId: "user-1" }))
      },
      oAuthState: {
        create: oauthStateCreate
      }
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
      getMicrosoftConfig: vi.fn(async () => ({
        scopes: [...DEFAULT_MICROSOFT_SCOPES]
      }))
    };
    const audit = { write: vi.fn(async () => undefined) };
    const service = new OAuthService(
      config as any,
      prisma as any,
      providerConfigs as any,
      {} as any,
      audit as any,
      {} as any
    );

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
    expect(oauthStateCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          stateHash: hashOpaqueState(state ?? ""),
          requestedScopes: [...BASELINE_MICROSOFT_SCOPES, ...DEFAULT_MICROSOFT_SCOPES],
          codeVerifier: expect.any(String),
          redirectAfter: "https://app.example.com/done"
        })
      })
    );
    expect(oauthStateCreate.mock.calls[0][0].data.stateHash).not.toBe(state);
  });
});
