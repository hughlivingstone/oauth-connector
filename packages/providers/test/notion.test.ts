import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_NOTION_SCOPES,
  NOTION_API_VERSION,
  NOTION_AUTHORIZATION_URL,
  NOTION_TOKEN_URL,
  NotionOAuthClient,
  UnknownProviderScopeError,
  buildNotionAuthorizationUrl,
  resolveNotionGrantedScopes,
  resolveNotionOAuthScopes,
  validateNotionScopes
} from "../src";

describe("Notion capability catalog", () => {
  it("accepts supported capability labels", () => {
    expect(validateNotionScopes(["content:read", "comments:insert"])).toEqual([
      "content:read",
      "comments:insert"
    ]);
  });

  it("rejects unknown capability labels", () => {
    expect(() => validateNotionScopes(["workspace:admin"])).toThrow(
      UnknownProviderScopeError
    );
  });

  it("uses configured capabilities because Notion does not return OAuth scopes", () => {
    expect(resolveNotionGrantedScopes(undefined, ["content:read"])).toEqual([
      "content:read"
    ]);
  });
});

describe("Notion OAuth URL", () => {
  it("builds Notion's public connection authorization URL", () => {
    const url = new URL(
      buildNotionAuthorizationUrl({
        clientId: "client-id",
        redirectUri: "https://api.example.com/v1/oauth/callback",
        state: "opaque-state",
        scopes: resolveNotionOAuthScopes([...DEFAULT_NOTION_SCOPES]),
        codeChallenge: "unused"
      })
    );

    expect(url.origin + url.pathname).toBe(NOTION_AUTHORIZATION_URL);
    expect(url.searchParams.get("owner")).toBe("user");
    expect(url.searchParams.get("client_id")).toBe("client-id");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://api.example.com/v1/oauth/callback"
    );
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("state")).toBe("opaque-state");
    expect(url.searchParams.has("scope")).toBe(false);
    expect(url.searchParams.has("code_challenge")).toBe(false);
  });
});

describe("NotionOAuthClient", () => {
  it("exchanges and refreshes rotating token pairs", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          access_token: "ntn_access",
          refresh_token: "nrt_refresh",
          token_type: "bearer",
          bot_id: "bot-id",
          workspace_id: "workspace-id",
          workspace_name: "Example Workspace",
          workspace_icon: null,
          duplicated_template_id: null,
          owner: {
            type: "user",
            user: { id: "user-id", object: "user" }
          }
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" }
        }
      )
    );
    const client = new NotionOAuthClient({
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
      accessToken: "ntn_access",
      refreshToken: "nrt_refresh",
      tokenType: "bearer",
      providerMetadata: {
        botId: "bot-id",
        workspaceId: "workspace-id",
        workspaceName: "Example Workspace"
      }
    });

    await client.refresh({ refreshToken: "nrt_refresh" });

    expect(fetchImpl).toHaveBeenCalledWith(
      NOTION_TOKEN_URL,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          authorization: `Basic ${Buffer.from("client-id:client-secret").toString(
            "base64"
          )}`,
          "notion-version": NOTION_API_VERSION
        })
      })
    );
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body))).toMatchObject({
      grant_type: "authorization_code",
      code: "code"
    });
    expect(JSON.parse(String(fetchImpl.mock.calls[1][1]?.body))).toMatchObject({
      grant_type: "refresh_token",
      refresh_token: "nrt_refresh"
    });
  });
});
