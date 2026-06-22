import { describe, expect, it } from "vitest";
import {
  decryptTokenPayload,
  encryptTokenPayload,
  normalizeAes256Key,
  redactSensitive
} from "../src";

const key = normalizeAes256Key("test-key");
const context = {
  tenantId: "tenant-1",
  connectionId: "connection-1",
  providerKey: "microsoft",
  tokenVersion: 1
};

describe("token encryption", () => {
  it("round trips OAuth token payloads", () => {
    const encrypted = encryptTokenPayload(
      {
        accessToken: "access-token",
        refreshToken: "refresh-token",
        expiresAt: "2026-06-17T12:00:00.000Z",
        grantedScopes: ["https://graph.microsoft.com/Mail.Send"]
      },
      key,
      context
    );

    expect(encrypted.ciphertext).not.toContain("access-token");
    expect(decryptTokenPayload(encrypted, key, context)).toEqual({
      accessToken: "access-token",
      refreshToken: "refresh-token",
      expiresAt: "2026-06-17T12:00:00.000Z",
      grantedScopes: ["https://graph.microsoft.com/Mail.Send"]
    });
  });

  it("fails when AAD changes", () => {
    const encrypted = encryptTokenPayload(
      { accessToken: "access-token", grantedScopes: [] },
      key,
      context
    );

    expect(() =>
      decryptTokenPayload(encrypted, key, { ...context, tenantId: "other-tenant" })
    ).toThrow(/AAD mismatch/);
  });

  it("redacts tokens and email body fields from metadata", () => {
    const redacted = redactSensitive({
      authorization: "Bearer token",
      accessToken: "access",
      message: {
        body: "full email body",
        subject: "safe subject"
      }
    });

    expect(redacted).toEqual({
      authorization: "[REDACTED]",
      accessToken: "[REDACTED]",
      message: {
        body: "[REDACTED]",
        subject: "safe subject"
      }
    });
  });
});
