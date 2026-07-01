import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_LINEAR_SCOPES,
  LINEAR_AUTHORIZATION_URL,
  LINEAR_GRAPHQL_URL,
  LINEAR_TOKEN_URL,
  LinearOAuthClient,
  UnknownProviderScopeError,
  buildLinearAuthorizationUrl,
  resolveLinearGrantedScopes,
  resolveLinearOAuthScopes,
  validateLinearScopes
} from "../src";

describe("Linear capability catalog", () => {
  it("accepts supported OAuth scopes", () => {
    expect(validateLinearScopes(["read", "issues:create", "comments:create"])).toEqual([
      "read",
      "issues:create",
      "comments:create"
    ]);
  });

  it("rejects unknown OAuth scopes", () => {
    expect(() => validateLinearScopes(["workspace:admin"])).toThrow(
      UnknownProviderScopeError
    );
  });

  it("resolves granted scopes from Linear token scope responses", () => {
    expect(resolveLinearGrantedScopes("read write", ["read"])).toEqual([
      "read",
      "write"
    ]);
    expect(resolveLinearGrantedScopes(undefined, ["read"])).toEqual(["read"]);
  });
});

describe("Linear OAuth URL", () => {
  it("builds Linear's OAuth authorization URL with PKCE", () => {
    const url = new URL(
      buildLinearAuthorizationUrl({
        clientId: "client-id",
        redirectUri: "https://api.example.com/v1/oauth/callback",
        state: "opaque-state",
        scopes: resolveLinearOAuthScopes([...DEFAULT_LINEAR_SCOPES]),
        codeChallenge: "challenge"
      })
    );

    expect(url.origin + url.pathname).toBe(LINEAR_AUTHORIZATION_URL);
    expect(url.searchParams.get("client_id")).toBe("client-id");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://api.example.com/v1/oauth/callback"
    );
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("scope")).toBe("read");
    expect(url.searchParams.get("state")).toBe("opaque-state");
    expect(url.searchParams.has("actor")).toBe(false);
    expect(url.searchParams.get("code_challenge")).toBe("challenge");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
  });
});

describe("LinearOAuthClient", () => {
  it("exchanges and refreshes token pairs", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          access_token: "lin_access",
          refresh_token: "lin_refresh",
          expires_in: 3600,
          scope: "read write",
          token_type: "Bearer"
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" }
        }
      )
    );
    const client = new LinearOAuthClient({
      clientId: "client-id",
      clientSecret: "client-secret",
      fetchImpl: fetchImpl as any
    });

    await expect(
      client.exchangeCode({
        code: "code",
        codeVerifier: "verifier",
        redirectUri: "https://api.example.com/v1/oauth/callback"
      })
    ).resolves.toMatchObject({
      accessToken: "lin_access",
      refreshToken: "lin_refresh",
      expiresIn: 3600,
      scope: "read write",
      tokenType: "Bearer"
    });

    await client.refresh({ refreshToken: "lin_refresh" });

    expect(fetchImpl).toHaveBeenCalledWith(
      LINEAR_TOKEN_URL,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          authorization: `Basic ${Buffer.from("client-id:client-secret").toString(
            "base64"
          )}`
        })
      })
    );
    expect(String(fetchImpl.mock.calls[0][1]?.body)).toContain(
      "grant_type=authorization_code"
    );
    expect(String(fetchImpl.mock.calls[0][1]?.body)).toContain("code_verifier=verifier");
    expect(String(fetchImpl.mock.calls[1][1]?.body)).toContain(
      "grant_type=refresh_token"
    );
    expect(String(fetchImpl.mock.calls[1][1]?.body)).toContain(
      "refresh_token=lin_refresh"
    );
  });

  it("loads viewer identity from Linear GraphQL", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: {
            viewer: {
              id: "user-id",
              name: "Ada Lovelace",
              displayName: "Ada",
              email: "ada@example.com"
            }
          }
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" }
        }
      )
    );
    const client = new LinearOAuthClient({
      clientId: "client-id",
      clientSecret: "client-secret",
      fetchImpl: fetchImpl as any
    });

    await expect(client.getViewer("access-token")).resolves.toMatchObject({
      id: "user-id",
      displayName: "Ada",
      email: "ada@example.com"
    });
    expect(fetchImpl).toHaveBeenCalledWith(
      LINEAR_GRAPHQL_URL,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          authorization: "Bearer access-token"
        })
      })
    );
  });
});
