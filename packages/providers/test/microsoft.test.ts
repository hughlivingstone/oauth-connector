import { describe, expect, it } from "vitest";
import {
  BASELINE_MICROSOFT_SCOPES,
  DEFAULT_MICROSOFT_SCOPES,
  MICROSOFT_OUTLOOK_MAIL_SCOPES,
  UnknownProviderScopeError,
  buildMicrosoftAuthorizationUrl,
  createPkcePair,
  resolveMicrosoftGrantedScopes,
  resolveMicrosoftOAuthScopes,
  validateMicrosoftScopes
} from "../src";

describe("Microsoft Outlook mail scope catalog", () => {
  it("accepts catalog scopes", () => {
    expect(validateMicrosoftScopes([...MICROSOFT_OUTLOOK_MAIL_SCOPES])).toEqual(
      [...MICROSOFT_OUTLOOK_MAIL_SCOPES]
    );
  });

  it("rejects unknown scopes", () => {
    expect(() =>
      validateMicrosoftScopes(["https://graph.microsoft.com/Contacts.Read"])
    ).toThrow(UnknownProviderScopeError);
  });

  it("resolves default tenant scopes with OAuth baseline scopes", () => {
    expect(resolveMicrosoftOAuthScopes([...DEFAULT_MICROSOFT_SCOPES])).toEqual([
      ...BASELINE_MICROSOFT_SCOPES,
      ...DEFAULT_MICROSOFT_SCOPES
    ]);
  });

  it("normalizes Microsoft short granted scopes to catalog URLs", () => {
    expect(resolveMicrosoftGrantedScopes("User.Read Mail.Send offline_access", [])).toEqual([
      "https://graph.microsoft.com/User.Read",
      "https://graph.microsoft.com/Mail.Send",
      "offline_access"
    ]);
  });
});

describe("Microsoft OAuth URL", () => {
  it("uses common authority, generic callback, opaque state, and PKCE", () => {
    const pkce = createPkcePair();
    const url = new URL(
      buildMicrosoftAuthorizationUrl({
        clientId: "client-id",
        redirectUri: "https://api.example.com/v1/oauth/callback",
        state: "opaque-state",
        scopes: resolveMicrosoftOAuthScopes([...DEFAULT_MICROSOFT_SCOPES]),
        codeChallenge: pkce.challenge
      })
    );

    expect(url.origin + url.pathname).toBe(
      "https://login.microsoftonline.com/common/oauth2/v2.0/authorize"
    );
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://api.example.com/v1/oauth/callback"
    );
    expect(url.searchParams.get("state")).toBe("opaque-state");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toBe(pkce.challenge);
    expect(url.searchParams.get("scope")?.split(" ")).toEqual([
      ...BASELINE_MICROSOFT_SCOPES,
      ...DEFAULT_MICROSOFT_SCOPES
    ]);
  });
});
