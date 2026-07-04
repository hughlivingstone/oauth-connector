import { describe, expect, it } from "vitest";
import {
  decryptSecretValue,
  decryptSecretValueEnvelope,
  decryptTokenPayload,
  decryptTokenPayloadEnvelope,
  encryptSecretValueEnvelope,
  encryptSecretValue,
  encryptTokenPayloadEnvelope,
  encryptTokenPayload,
  createLocalEnvelopeKeyProvider,
  normalizeAes256Key,
  redactSensitive
} from "../src";

const key = normalizeAes256Key("test-key");
const context = {
  tenantId: "tenant-1",
  connectionId: "connection-1",
  integrationKey: "microsoft-outlook",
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

  it("round trips OAuth token payloads with envelope encryption", async () => {
    const keyProvider = createLocalEnvelopeKeyProvider({ key, keyId: "test-local-key" });
    const encrypted = await encryptTokenPayloadEnvelope(
      {
        accessToken: "access-token",
        refreshToken: "refresh-token",
        expiresAt: "2026-06-17T12:00:00.000Z",
        grantedScopes: ["https://graph.microsoft.com/Mail.Send"]
      },
      keyProvider,
      context
    );

    expect(encrypted.ciphertext).not.toContain("access-token");
    expect(encrypted.encryptedDataKey.ciphertext).not.toContain("access-token");
    expect(encrypted.encryptedDataKey.keyProvider).toBe("local-static");
    expect(encrypted.encryptedDataKey.keyId).toBe("test-local-key");
    expect(encrypted.encryptedDataKey.ciphertext).not.toEqual(encrypted.ciphertext);
    expect(() => decryptTokenPayload(encrypted, key, context)).toThrow();
    await expect(
      decryptTokenPayloadEnvelope(encrypted, keyProvider, context)
    ).resolves.toEqual({
      accessToken: "access-token",
      refreshToken: "refresh-token",
      expiresAt: "2026-06-17T12:00:00.000Z",
      grantedScopes: ["https://graph.microsoft.com/Mail.Send"]
    });
  });

  it("fails envelope decryption when the wrapped data key AAD changes", async () => {
    const keyProvider = createLocalEnvelopeKeyProvider({ key });
    const encrypted = await encryptTokenPayloadEnvelope(
      { accessToken: "access-token", grantedScopes: [] },
      keyProvider,
      context
    );

    await expect(
      decryptTokenPayloadEnvelope(encrypted, keyProvider, {
        ...context,
        tenantId: "other-tenant"
      })
    ).rejects.toThrow(/AAD mismatch/);
  });

  it("round trips encrypted secret values with separate AAD", () => {
    const secretContext = {
      tenantId: "tenant-1",
      purpose: "oauth_webhook_signing_secret",
      subjectId: "webhook-config-1"
    };
    const encrypted = encryptSecretValue("signing-secret", key, secretContext);

    expect(encrypted.ciphertext).not.toContain("signing-secret");
    expect(decryptSecretValue(encrypted, key, secretContext)).toBe("signing-secret");
    expect(() =>
      decryptSecretValue(encrypted, key, {
        ...secretContext,
        subjectId: "other-config"
      })
    ).toThrow(/AAD mismatch/);
  });

  it("round trips encrypted secret values with envelope encryption", async () => {
    const keyProvider = createLocalEnvelopeKeyProvider({ key });
    const secretContext = {
      tenantId: "tenant-1",
      purpose: "oauth_webhook_signing_secret",
      subjectId: "webhook-config-1"
    };
    const encrypted = await encryptSecretValueEnvelope(
      "signing-secret",
      keyProvider,
      secretContext
    );

    expect(encrypted.ciphertext).not.toContain("signing-secret");
    expect(() => decryptSecretValue(encrypted, key, secretContext)).toThrow();
    await expect(
      decryptSecretValueEnvelope(encrypted, keyProvider, secretContext)
    ).resolves.toBe("signing-secret");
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
