import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SLACK_SCOPES,
  SLACK_AUTHORIZATION_URL,
  SLACK_OAUTH_ACCESS_URL,
  SLACK_SCOPES,
  SlackOAuthClient,
  UnknownProviderScopeError,
  buildSlackAuthorizationUrl,
  resolveSlackGrantedScopes,
  resolveSlackOAuthScopes,
  validateSlackScopes
} from "../src";

describe("Slack scope catalog", () => {
  it("accepts prefixed catalog scopes", () => {
    expect(validateSlackScopes([...SLACK_SCOPES])).toEqual([...SLACK_SCOPES]);
  });

  it("rejects unprefixed and unknown scopes", () => {
    expect(() => validateSlackScopes(["chat:write"])).toThrow(
      UnknownProviderScopeError
    );
    expect(() => validateSlackScopes(["bot:files:write"])).toThrow(
      UnknownProviderScopeError
    );
  });

  it("uses prefixed token scopes when Slack returns granted scopes", () => {
    expect(resolveSlackGrantedScopes("bot:chat:write user:search:read", [])).toEqual([
      "bot:chat:write",
      "user:search:read"
    ]);
  });
});

describe("Slack OAuth URL", () => {
  it("separates bot and user scopes into Slack's authorize parameters", () => {
    const url = new URL(
      buildSlackAuthorizationUrl({
        clientId: "client-id",
        redirectUri: "https://api.example.com/v1/oauth/callback",
        state: "opaque-state",
        scopes: resolveSlackOAuthScopes([
          ...DEFAULT_SLACK_SCOPES,
          "bot:channels:read",
          "user:search:read"
        ])
      })
    );

    expect(url.origin + url.pathname).toBe(SLACK_AUTHORIZATION_URL);
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://api.example.com/v1/oauth/callback"
    );
    expect(url.searchParams.get("state")).toBe("opaque-state");
    expect(url.searchParams.get("scope")?.split(",")).toEqual([
      "chat:write",
      "channels:read"
    ]);
    expect(url.searchParams.get("user_scope")).toBe("search:read");
    expect(url.searchParams.has("code_challenge")).toBe(false);
  });
});

describe("SlackOAuthClient", () => {
  it("parses rotatable bot token responses with prefixed bot and user scopes", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          access_token: "xoxe.xoxb-access",
          refresh_token: "xoxe-refresh",
          expires_in: 43_200,
          token_type: "bot",
          scope: "chat:write,channels:read",
          bot_user_id: "U-bot",
          app_id: "A-app",
          team: {
            id: "T-team",
            name: "Example Workspace"
          },
          authed_user: {
            id: "U-user",
            scope: "search:read"
          }
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" }
        }
      )
    );
    const client = new SlackOAuthClient({
      clientId: "client-id",
      clientSecret: "client-secret",
      fetchImpl: fetchImpl as any
    });

    await expect(
      client.exchangeCode({
        code: "code",
        codeVerifier: "ignored",
        redirectUri: "https://api.example.com/v1/oauth/callback"
      })
    ).resolves.toMatchObject({
      accessToken: "xoxe.xoxb-access",
      refreshToken: "xoxe-refresh",
      tokenType: "bot",
      scope: "bot:chat:write bot:channels:read user:search:read",
      providerMetadata: {
        teamId: "T-team",
        teamName: "Example Workspace",
        botUserId: "U-bot",
        appId: "A-app",
        authedUserId: "U-user"
      }
    });

    expect(fetchImpl).toHaveBeenCalledWith(
      SLACK_OAUTH_ACCESS_URL,
      expect.objectContaining({
        method: "POST"
      })
    );
  });

  it("stores replacement refresh tokens during refresh", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          access_token: "xoxe.xoxb-access-2",
          refresh_token: "xoxe-refresh-2",
          expires_in: 43_200,
          token_type: "bot",
          scope: "chat:write"
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" }
        }
      )
    );
    const client = new SlackOAuthClient({
      clientId: "client-id",
      clientSecret: "client-secret",
      fetchImpl: fetchImpl as any
    });

    await expect(client.refresh({ refreshToken: "xoxe-refresh-1" })).resolves.toMatchObject({
      accessToken: "xoxe.xoxb-access-2",
      refreshToken: "xoxe-refresh-2",
      scope: "bot:chat:write"
    });
    expect(String(fetchImpl.mock.calls[0][1]?.body)).toContain(
      "grant_type=refresh_token"
    );
  });
});
