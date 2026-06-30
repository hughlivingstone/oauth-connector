import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_GITHUB_SCOPES,
  GITHUB_AUTHORIZATION_URL,
  GITHUB_TOKEN_URL,
  GitHubOAuthClient,
  UnknownProviderScopeError,
  buildGitHubAuthorizationUrl,
  createPkcePair,
  resolveGitHubGrantedScopes,
  resolveGitHubOAuthScopes,
  validateGitHubScopes
} from "../src";

describe("GitHub scope catalog", () => {
  it("accepts supported scopes", () => {
    expect(validateGitHubScopes(["read:user", "user:email", "public_repo"])).toEqual([
      "read:user",
      "user:email",
      "public_repo"
    ]);
  });

  it("rejects unknown scopes", () => {
    expect(() => validateGitHubScopes(["admin:org"])).toThrow(
      UnknownProviderScopeError
    );
  });

  it("uses comma-delimited token scopes when GitHub returns granted scopes", () => {
    expect(resolveGitHubGrantedScopes("read:user,user:email", ["fallback"])).toEqual([
      "read:user",
      "user:email"
    ]);
  });
});

describe("GitHub OAuth URL", () => {
  it("uses PKCE and space-delimited scopes", () => {
    const pkce = createPkcePair();
    const url = new URL(
      buildGitHubAuthorizationUrl({
        clientId: "client-id",
        redirectUri: "https://api.example.com/v1/oauth/callback",
        state: "opaque-state",
        scopes: resolveGitHubOAuthScopes([...DEFAULT_GITHUB_SCOPES]),
        codeChallenge: pkce.challenge
      })
    );

    expect(url.origin + url.pathname).toBe(GITHUB_AUTHORIZATION_URL);
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://api.example.com/v1/oauth/callback"
    );
    expect(url.searchParams.get("state")).toBe("opaque-state");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe(pkce.challenge);
    expect(url.searchParams.get("scope")?.split(" ")).toEqual([
      ...DEFAULT_GITHUB_SCOPES
    ]);
  });
});

describe("GitHubOAuthClient", () => {
  it("exchanges tokens through GitHub's JSON token endpoint", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          access_token: "gho_access",
          token_type: "bearer",
          scope: "read:user,user:email"
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" }
        }
      )
    );
    const client = new GitHubOAuthClient({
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
      accessToken: "gho_access",
      tokenType: "bearer",
      scope: "read:user,user:email"
    });

    expect(fetchImpl).toHaveBeenCalledWith(
      GITHUB_TOKEN_URL,
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          accept: "application/json"
        })
      })
    );
    expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body))).toMatchObject({
      client_id: "client-id",
      code: "code",
      code_verifier: "verifier"
    });
  });

  it("does not refresh OAuth app tokens", async () => {
    const client = new GitHubOAuthClient({
      clientId: "client-id",
      clientSecret: "client-secret",
      fetchImpl: vi.fn() as any
    });

    await expect(client.refresh({ refreshToken: "refresh" })).rejects.toThrow(
      "not refreshable"
    );
  });
});
