import {
  GitHubOAuthError,
  GoogleOAuthError,
  LinearOAuthError,
  MicrosoftOAuthError,
  NotionOAuthError,
  SlackOAuthError
} from "@oauth-vault/providers";
import { describe, expect, it, vi } from "vitest";
import {
  OAuthIntegrationRegistry,
  classifyGitHubRefreshFailure,
  classifyGoogleRefreshFailure,
  classifyLinearRefreshFailure,
  classifyMicrosoftRefreshFailure,
  classifyNotionRefreshFailure,
  classifySlackRefreshFailure,
  createGitHubIntegration,
  createGoogleCalendarIntegration,
  createGoogleDriveIntegration,
  createGoogleGmailIntegration,
  createLinearIntegration,
  createMicrosoftCalendarIntegration,
  createMicrosoftOneDriveIntegration,
  createMicrosoftOutlookIntegration,
  createNotionIntegration,
  createSlackIntegration
} from "../src";

describe("OAuthIntegrationRegistry", () => {
  it("registers app-level integrations with provider-family metadata", () => {
    const registry = createRegistry();

    expect(registry.refreshableIntegrationKeys).toEqual([
      "google-gmail",
      "google-calendar",
      "google-drive",
      "microsoft-outlook",
      "microsoft-calendar",
      "microsoft-onedrive",
      "notion",
      "slack",
      "linear"
    ]);
    expect(registry.getOrThrow("google-gmail")).toMatchObject({
      integrationKey: "google-gmail",
      providerKey: "google",
      displayName: "Gmail",
      providerDisplayName: "Google",
      capabilities: ["oauth", "refresh", "proxy"],
      refreshMode: "stable_refresh",
      proxyRules: expect.arrayContaining([
        expect.objectContaining({
          path: "/gmail/v1/users/me/messages/send"
        })
      ])
    });
    expect(registry.getOrThrow("google-calendar")).toMatchObject({
      integrationKey: "google-calendar",
      providerKey: "google",
      proxyRules: expect.arrayContaining([
        expect.objectContaining({
          path: "/calendar/v3/calendars/primary/events"
        })
      ])
    });
    expect(registry.getOrThrow("microsoft-outlook")).toMatchObject({
      integrationKey: "microsoft-outlook",
      providerKey: "microsoft",
      proxyRules: expect.arrayContaining([
        expect.objectContaining({
          path: "/v1.0/me/sendMail"
        })
      ])
    });
    expect(registry.getOrThrow("microsoft-calendar")).toMatchObject({
      integrationKey: "microsoft-calendar",
      providerKey: "microsoft",
      proxyRules: expect.arrayContaining([
        expect.objectContaining({
          path: "/v1.0/me/events"
        })
      ])
    });
    expect(registry.getOrThrow("github")).toMatchObject({
      integrationKey: "github",
      providerKey: "github",
      capabilities: ["oauth", "proxy"],
      refreshMode: "none",
      proxyRules: expect.arrayContaining([
        expect.objectContaining({ path: "/user" }),
        expect.objectContaining({ path: "/repos/*/issues" })
      ])
    });
    expect(registry.getOrThrow("notion")).toMatchObject({
      integrationKey: "notion",
      providerKey: "notion",
      refreshMode: "rotating_refresh",
      proxyRules: expect.arrayContaining([
        expect.objectContaining({ path: "/v1/search" }),
        expect.objectContaining({ path: "/v1/blocks/*/children" })
      ])
    });
    expect(registry.getOrThrow("linear")).toMatchObject({
      integrationKey: "linear",
      providerKey: "linear",
      refreshMode: "stable_refresh",
      proxyRules: expect.arrayContaining([
        expect.objectContaining({ path: "/graphql" })
      ])
    });
  });

  it("throws cleanly for unsupported integrations", () => {
    const registry = new OAuthIntegrationRegistry([]);

    expect(() => registry.getOrThrow("unknown")).toThrow("Unsupported integration");
  });

  it("validates scopes against each app integration catalog", () => {
    const registry = createRegistry();

    expect(
      registry
        .getOrThrow("google-gmail")
        .validateConfigScopes(["https://www.googleapis.com/auth/gmail.send"])
    ).toEqual(["https://www.googleapis.com/auth/gmail.send"]);
    expect(() =>
      registry
        .getOrThrow("google-gmail")
        .validateConfigScopes(["https://www.googleapis.com/auth/calendar.events"])
    ).toThrow(/Unsupported Google integration scopes/);
  });

  it("wraps Microsoft refresh and granted-scope resolution behind integration methods", async () => {
    const microsoft = createMicrosoftClient();
    const integration = createMicrosoftOutlookIntegration(microsoft as any);

    await integration.refresh({
      refreshToken: "refresh-token",
      scopes: ["https://graph.microsoft.com/Mail.Send"]
    });

    expect(microsoft.refresh).toHaveBeenCalledWith({
      refreshToken: "refresh-token",
      scopes: ["https://graph.microsoft.com/Mail.Send"]
    });
    expect(integration.resolveGrantedScopes("Mail.Send", [])).toEqual([
      "https://graph.microsoft.com/Mail.Send"
    ]);
  });

  it("classifies refresh failures", () => {
    expect(
      classifyMicrosoftRefreshFailure(
        new MicrosoftOAuthError("invalid grant", 400, "invalid_grant")
      )
    ).toBe("reconnect_required");
    expect(classifyMicrosoftRefreshFailure(new MicrosoftOAuthError("busy", 429))).toBe(
      "retry"
    );
    expect(
      classifyGoogleRefreshFailure(
        new GoogleOAuthError("invalid grant", 400, "invalid_grant")
      )
    ).toBe("reconnect_required");
    expect(
      classifySlackRefreshFailure(
        new SlackOAuthError("revoked", 200, "token_revoked")
      )
    ).toBe("reconnect_required");
    expect(
      classifyGitHubRefreshFailure(
        new GitHubOAuthError("bad code", 400, "bad_verification_code")
      )
    ).toBe("reconnect_required");
    expect(
      classifyNotionRefreshFailure(
        new NotionOAuthError("invalid grant", 400, "invalid_grant")
      )
    ).toBe("reconnect_required");
    expect(
      classifyLinearRefreshFailure(
        new LinearOAuthError("invalid grant", 400, "invalid_grant")
      )
    ).toBe("reconnect_required");
  });
});

function createRegistry() {
  return new OAuthIntegrationRegistry([
    createGoogleGmailIntegration(createGoogleClient() as any),
    createGoogleCalendarIntegration(createGoogleClient() as any),
    createGoogleDriveIntegration(createGoogleClient() as any),
    createMicrosoftOutlookIntegration(createMicrosoftClient() as any),
    createMicrosoftCalendarIntegration(createMicrosoftClient() as any),
    createMicrosoftOneDriveIntegration(createMicrosoftClient() as any),
    createGitHubIntegration(createGitHubClient() as any),
    createNotionIntegration(createNotionClient() as any),
    createSlackIntegration(createSlackClient() as any),
    createLinearIntegration(createLinearClient() as any)
  ]);
}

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

function createLinearClient() {
  return {
    refresh: vi.fn(async () => ({
      accessToken: "access-token",
      refreshToken: "refresh-token-2",
      tokenType: "Bearer",
      expiresAt: new Date("2026-06-18T12:00:00.000Z"),
      scope: "read"
    })),
    exchangeCode: vi.fn(),
    getViewer: vi.fn()
  };
}
