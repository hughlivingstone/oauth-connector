import { MicrosoftOAuthError } from "@oauth-vault/providers";
import { describe, expect, it, vi } from "vitest";
import {
  OAuthProviderRegistry,
  classifyMicrosoftRefreshFailure,
  createMicrosoftOAuthProvider
} from "../src";

describe("OAuthProviderRegistry", () => {
  it("registers Microsoft as the current refreshable provider", () => {
    const registry = new OAuthProviderRegistry([
      createMicrosoftOAuthProvider(createMicrosoftClient() as any)
    ]);

    expect(registry.refreshableProviderKeys).toEqual(["microsoft"]);
    expect(registry.getOrThrow("microsoft")).toMatchObject({
      key: "microsoft",
      displayName: "Microsoft",
      clientIdConfigKey: "MICROSOFT_CLIENT_ID",
      clientSecretConfigKey: "MICROSOFT_CLIENT_SECRET",
      capabilities: ["oauth", "refresh", "proxy"]
    });
  });

  it("throws cleanly for unsupported providers", () => {
    const registry = new OAuthProviderRegistry([]);

    expect(() => registry.getOrThrow("unknown")).toThrow("Unsupported provider");
  });

  it("wraps Microsoft refresh and granted-scope resolution behind provider methods", async () => {
    const microsoft = createMicrosoftClient();
    const provider = createMicrosoftOAuthProvider(microsoft as any);

    await provider.refresh({
      refreshToken: "refresh-token",
      scopes: ["https://graph.microsoft.com/Mail.Send"]
    });

    expect(microsoft.refresh).toHaveBeenCalledWith({
      refreshToken: "refresh-token",
      scopes: ["https://graph.microsoft.com/Mail.Send"]
    });
    expect(provider.resolveGrantedScopes("Mail.Send", [])).toEqual([
      "https://graph.microsoft.com/Mail.Send"
    ]);
  });

  it("classifies Microsoft invalid_grant as reconnect-required", () => {
    expect(
      classifyMicrosoftRefreshFailure(
        new MicrosoftOAuthError("invalid grant", 400, "invalid_grant")
      )
    ).toBe("reconnect_required");
    expect(classifyMicrosoftRefreshFailure(new MicrosoftOAuthError("busy", 429))).toBe(
      "retry"
    );
  });
});

function createMicrosoftClient() {
  return {
    refresh: vi.fn(async () => ({
      accessToken: "access-token",
      refreshToken: "refresh-token-2",
      tokenType: "Bearer",
      expiresAt: new Date("2026-06-18T12:00:00.000Z"),
      scope: "Mail.Send"
    })),
    exchangeCode: vi.fn(),
    getMe: vi.fn()
  };
}
