import { describe, expect, it, vi } from "vitest";
import {
  BASELINE_GOOGLE_SCOPES,
  DEFAULT_GOOGLE_SCOPES,
  GOOGLE_AUTHORIZATION_URL,
  GOOGLE_TOKEN_URL,
  GOOGLE_WORKSPACE_SCOPES,
  GoogleOAuthClient,
  UnknownProviderScopeError,
  buildGoogleAuthorizationUrl,
  createPkcePair,
  resolveGoogleGrantedScopes,
  resolveGoogleOAuthScopes,
  validateGoogleScopes
} from "../src";

describe("Google Workspace scope catalog", () => {
  it("accepts catalog scopes", () => {
    expect(validateGoogleScopes([...GOOGLE_WORKSPACE_SCOPES])).toEqual([
      ...GOOGLE_WORKSPACE_SCOPES
    ]);
  });

  it("rejects unknown scopes", () => {
    expect(() =>
      validateGoogleScopes(["https://www.googleapis.com/auth/cloud-platform"])
    ).toThrow(UnknownProviderScopeError);
  });

  it("resolves configured scopes with Google OAuth baseline scopes", () => {
    expect(resolveGoogleOAuthScopes([...DEFAULT_GOOGLE_SCOPES])).toEqual([
      ...BASELINE_GOOGLE_SCOPES,
      ...DEFAULT_GOOGLE_SCOPES
    ]);
  });

  it("uses token scope when Google returns granted scopes", () => {
    expect(
      resolveGoogleGrantedScopes(
        "https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/drive.file",
        ["fallback"]
      )
    ).toEqual([
      "https://www.googleapis.com/auth/gmail.send",
      "https://www.googleapis.com/auth/drive.file"
    ]);
  });
});

describe("Google OAuth URL", () => {
  it("uses offline access, incremental authorization, PKCE, and baseline scopes", () => {
    const pkce = createPkcePair();
    const url = new URL(
      buildGoogleAuthorizationUrl({
        clientId: "client-id",
        redirectUri: "https://api.example.com/v1/oauth/callback",
        state: "opaque-state",
        scopes: resolveGoogleOAuthScopes([...DEFAULT_GOOGLE_SCOPES]),
        codeChallenge: pkce.challenge
      })
    );

    expect(url.origin + url.pathname).toBe(GOOGLE_AUTHORIZATION_URL);
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://api.example.com/v1/oauth/callback"
    );
    expect(url.searchParams.get("state")).toBe("opaque-state");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("include_granted_scopes")).toBe("true");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe(pkce.challenge);
    expect(url.searchParams.get("scope")?.split(" ")).toEqual([
      ...BASELINE_GOOGLE_SCOPES,
      ...DEFAULT_GOOGLE_SCOPES
    ]);
  });
});

describe("GoogleOAuthClient", () => {
  it("exchanges and refreshes tokens through Google's token endpoint", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          access_token: "access-token",
          refresh_token: "refresh-token",
          expires_in: 3600,
          token_type: "Bearer",
          scope: "https://www.googleapis.com/auth/gmail.send"
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" }
        }
      )
    );
    const client = new GoogleOAuthClient({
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
      accessToken: "access-token",
      refreshToken: "refresh-token",
      tokenType: "Bearer",
      scope: "https://www.googleapis.com/auth/gmail.send"
    });

    await client.refresh({ refreshToken: "refresh-token" });

    expect(fetchImpl).toHaveBeenCalledWith(
      GOOGLE_TOKEN_URL,
      expect.objectContaining({
        method: "POST"
      })
    );
    expect(String(fetchImpl.mock.calls[0][1]?.body)).toContain(
      "grant_type=authorization_code"
    );
    expect(String(fetchImpl.mock.calls[1][1]?.body)).toContain(
      "grant_type=refresh_token"
    );
  });
});
