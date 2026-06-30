import {
  GitHubOAuthError,
  GoogleOAuthError,
  MicrosoftOAuthError,
  NotionOAuthError,
  SlackOAuthError
} from "@oauth-vault/providers";
import { describe, expect, it, vi } from "vitest";
import {
  OAuthProviderRegistry,
  classifyGitHubRefreshFailure,
  classifyGoogleRefreshFailure,
  classifyMicrosoftRefreshFailure,
  classifyNotionRefreshFailure,
  classifySlackRefreshFailure,
  createGitHubOAuthProvider,
  createGoogleOAuthProvider,
  createMicrosoftOAuthProvider,
  createNotionOAuthProvider,
  createSlackOAuthProvider
} from "../src";

describe("OAuthProviderRegistry", () => {
  it("registers Microsoft, Google, GitHub, Notion, and Slack providers", () => {
    const registry = new OAuthProviderRegistry([
      createMicrosoftOAuthProvider(createMicrosoftClient() as any),
      createGoogleOAuthProvider(createGoogleClient() as any),
      createGitHubOAuthProvider(createGitHubClient() as any),
      createNotionOAuthProvider(createNotionClient() as any),
      createSlackOAuthProvider(createSlackClient() as any)
    ]);

    expect(registry.refreshableProviderKeys).toEqual([
      "microsoft",
      "google",
      "notion",
      "slack"
    ]);
    expect(registry.getOrThrow("microsoft")).toMatchObject({
      key: "microsoft",
      displayName: "Microsoft",
      clientIdConfigKey: "MICROSOFT_CLIENT_ID",
      clientSecretConfigKey: "MICROSOFT_CLIENT_SECRET",
      capabilities: ["oauth", "refresh", "proxy"],
      refreshMode: "stable_refresh",
      proxyRules: [
        expect.objectContaining({
          path: "/v1.0/me/sendMail"
        })
      ]
    });
    expect(registry.getOrThrow("google")).toMatchObject({
      key: "google",
      displayName: "Google",
      clientIdConfigKey: "GOOGLE_CLIENT_ID",
      clientSecretConfigKey: "GOOGLE_CLIENT_SECRET",
      capabilities: ["oauth", "refresh", "proxy"],
      refreshMode: "stable_refresh",
      proxyRules: [
        expect.objectContaining({
          path: "/gmail/v1/users/me/messages/send"
        })
      ]
    });
    expect(registry.getOrThrow("slack")).toMatchObject({
      key: "slack",
      displayName: "Slack",
      clientIdConfigKey: "SLACK_CLIENT_ID",
      clientSecretConfigKey: "SLACK_CLIENT_SECRET",
      capabilities: ["oauth", "refresh", "proxy"],
      refreshMode: "rotating_refresh",
      proxyRules: [
        expect.objectContaining({
          path: "/api/chat.postMessage"
        })
      ]
    });
    expect(registry.getOrThrow("github")).toMatchObject({
      key: "github",
      displayName: "GitHub",
      clientIdConfigKey: "GITHUB_CLIENT_ID",
      clientSecretConfigKey: "GITHUB_CLIENT_SECRET",
      capabilities: ["oauth", "proxy"],
      refreshMode: "none",
      proxyRules: expect.arrayContaining([
        expect.objectContaining({
          path: "/user"
        }),
        expect.objectContaining({
          path: "/repos/*/issues"
        })
      ])
    });
    expect(registry.getOrThrow("notion")).toMatchObject({
      key: "notion",
      displayName: "Notion",
      clientIdConfigKey: "NOTION_CLIENT_ID",
      clientSecretConfigKey: "NOTION_CLIENT_SECRET",
      capabilities: ["oauth", "refresh", "proxy"],
      refreshMode: "rotating_refresh",
      proxyRules: expect.arrayContaining([
        expect.objectContaining({
          path: "/v1/search"
        }),
        expect.objectContaining({
          path: "/v1/pages/*"
        })
      ])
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

  it("classifies Google and Slack reconnect-required refresh failures", () => {
    expect(
      classifyGoogleRefreshFailure(
        new GoogleOAuthError("invalid grant", 400, "invalid_grant")
      )
    ).toBe("reconnect_required");
    expect(classifyGoogleRefreshFailure(new GoogleOAuthError("busy", 429))).toBe(
      "retry"
    );

    expect(
      classifySlackRefreshFailure(
        new SlackOAuthError("revoked", 200, "token_revoked")
      )
    ).toBe("reconnect_required");
    expect(classifySlackRefreshFailure(new SlackOAuthError("busy", 429))).toBe(
      "retry"
    );
  });

  it("classifies GitHub and Notion provider failures", () => {
    expect(
      classifyGitHubRefreshFailure(
        new GitHubOAuthError("bad code", 400, "bad_verification_code")
      )
    ).toBe("reconnect_required");
    expect(classifyGitHubRefreshFailure(new GitHubOAuthError("busy", 429))).toBe(
      "retry"
    );

    expect(
      classifyNotionRefreshFailure(
        new NotionOAuthError("invalid grant", 400, "invalid_grant")
      )
    ).toBe("reconnect_required");
    expect(classifyNotionRefreshFailure(new NotionOAuthError("busy", 429))).toBe(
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

function createGoogleClient() {
  return {
    refresh: vi.fn(async () => ({
      accessToken: "access-token",
      refreshToken: "refresh-token-2",
      tokenType: "Bearer",
      expiresAt: new Date("2026-06-18T12:00:00.000Z"),
      scope: "https://www.googleapis.com/auth/gmail.send"
    })),
    exchangeCode: vi.fn(),
    getMe: vi.fn()
  };
}

function createGitHubClient() {
  return {
    refresh: vi.fn(),
    exchangeCode: vi.fn(),
    getMe: vi.fn()
  };
}

function createNotionClient() {
  return {
    refresh: vi.fn(async () => ({
      accessToken: "access-token",
      refreshToken: "refresh-token-2",
      tokenType: "bearer",
      expiresAt: new Date("2026-06-18T12:00:00.000Z")
    })),
    exchangeCode: vi.fn(),
    getMe: vi.fn()
  };
}

function createSlackClient() {
  return {
    tokenRotationMode: "required",
    refresh: vi.fn(async () => ({
      accessToken: "access-token",
      refreshToken: "refresh-token-2",
      tokenType: "bot",
      expiresAt: new Date("2026-06-18T12:00:00.000Z"),
      scope: "bot:chat:write"
    })),
    exchangeCode: vi.fn(),
    getIdentity: vi.fn()
  };
}
