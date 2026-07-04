import { BadRequestException } from "@nestjs/common";
import {
  ENVELOPE_ENCRYPTION_FORMAT_VERSION,
  GeneratedDataKey,
  buildDataKeyAad,
  buildSecretAad,
  createLocalEnvelopeKeyProvider,
  encryptSecretValue,
  normalizeAes256Key
} from "@oauth-vault/crypto";
import { describe, expect, it, vi } from "vitest";
import {
  OAUTH_WEBHOOK_SIGNING_PURPOSE,
  OAUTH_WEBHOOK_SUCCESS_EVENT,
  OAUTH_WEBHOOK_TEST_EVENT,
  OAuthWebhookService,
  signWebhookBody
} from "../src/oauth-webhook.service";

const now = new Date("2026-06-27T10:00:00.000Z");

describe("OAuthWebhookService", () => {
  it("creates a tenant webhook config with a one-time generated secret", async () => {
    const { service, prisma, audit } = createWebhookFixture();

    const result = await service.upsertConfig({
      tenantId: "tenant-1",
      url: "https://app.internal.example.com/webhooks",
      actor: { actorType: "admin", actorId: "admin-1" }
    });

    expect(result).toEqual(
      expect.objectContaining({
        tenantId: "tenant-1",
        url: "https://app.internal.example.com/webhooks",
        enabled: true,
        signingSecret: expect.any(String)
      })
    );
    expect(result.signingSecret).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(prisma.oAuthWebhookConfig.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: "tenant-1",
          secretCiphertext: expect.any(String)
        })
      })
    );
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "oauth_webhook_config.created",
        actorId: "admin-1"
      })
    );
  });

  it("rejects non-http webhook URLs", async () => {
    const { service } = createWebhookFixture();

    await expect(
      service.upsertConfig({
        tenantId: "tenant-1",
        url: "ftp://example.com/webhooks"
      })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("enqueues OAuth success deliveries only when the config is enabled", async () => {
    const { service, prisma } = createWebhookFixture({
      webhookConfig: createEncryptedConfig({ enabled: true })
    });

    await service.enqueueOAuthSuccess({
      tenantId: "tenant-1",
      userId: "user-1",
      integrationKey: "google-gmail",
      providerKey: "google",
      connectionId: "connection-1",
      grantedScopes: ["gmail.send"],
      occurredAt: now
    });

    expect(prisma.webhookDelivery.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: "tenant-1",
          type: OAUTH_WEBHOOK_SUCCESS_EVENT,
          payload: expect.objectContaining({
            type: OAUTH_WEBHOOK_SUCCESS_EVENT,
            userId: "user-1",
            integrationKey: "google-gmail",
            providerKey: "google",
            connectionId: "connection-1",
            grantedScopes: ["gmail.send"],
            occurredAt: now.toISOString()
          })
        })
      })
    );
  });

  it("signs and marks a successful delivery as delivered", async () => {
    const config = createEncryptedConfig({ signingSecret: "signing-secret" });
    const delivery = createDelivery({ attemptCount: 1 });
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 204,
      text: async () => ""
    }));
    const { service, prisma } = createWebhookFixture({
      webhookConfig: config,
      delivery,
      fetchImpl
    });

    await expect(service.deliver(delivery.id, now)).resolves.toMatchObject({
      claimed: true,
      delivered: true
    });

    const [, init] = fetchImpl.mock.calls[0];
    expect(init.headers["x-oauth-vault-event-id"]).toBe(delivery.id);
    expect(init.headers["x-oauth-vault-signature"]).toBe(
      signWebhookBody({
        eventId: delivery.id,
        timestamp: init.headers["x-oauth-vault-timestamp"],
        body: JSON.stringify(delivery.payload),
        signingSecret: "signing-secret"
      })
    );
    expect(prisma.webhookDelivery.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id: delivery.id },
        data: expect.objectContaining({
          status: "DELIVERED",
          lockedUntil: null,
          deliveredAt: expect.any(Date)
        })
      })
    );
  });

  it("schedules retry for retryable delivery failures", async () => {
    const delivery = createDelivery({ attemptCount: 1 });
    const { service, prisma } = createWebhookFixture({
      webhookConfig: createEncryptedConfig({ signingSecret: "signing-secret" }),
      delivery,
      fetchImpl: vi.fn(async () => ({
        ok: false,
        status: 500,
        text: async () => "unavailable"
      }))
    });

    await expect(service.deliver(delivery.id, now)).resolves.toMatchObject({
      claimed: true,
      retryScheduled: true
    });
    expect(prisma.webhookDelivery.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "PENDING",
          lockedUntil: null,
          nextAttemptAt: new Date("2026-06-27T10:00:30.000Z")
        })
      })
    );
  });

  it("lists recent deliveries for a tenant with dashboard filters", async () => {
    const delivery = createDelivery({ status: "FAILED" });
    const { service, prisma } = createWebhookFixture({ delivery });

    await expect(
      service.listDeliveries({
        tenantId: "tenant-1",
        status: "FAILED",
        limit: 10
      })
    ).resolves.toEqual({
      deliveries: [
        expect.objectContaining({
          id: delivery.id,
          tenantId: "tenant-1",
          status: "FAILED"
        })
      ]
    });
    expect(prisma.webhookDelivery.findMany).toHaveBeenCalledWith({
      where: {
        tenantId: "tenant-1",
        status: "FAILED"
      },
      orderBy: {
        createdAt: "desc"
      },
      take: 10
    });
  });

  it("enqueues dashboard test events", async () => {
    const { service, prisma, audit } = createWebhookFixture({
      webhookConfig: createEncryptedConfig({ enabled: true })
    });

    await expect(
      service.enqueueTestEvent({
        tenantId: "tenant-1",
        actor: { actorType: "admin_user", actorId: "admin-1" }
      })
    ).resolves.toEqual({
      delivery: expect.objectContaining({
        tenantId: "tenant-1",
        type: OAUTH_WEBHOOK_TEST_EVENT,
        status: "PENDING"
      })
    });
    expect(prisma.webhookDelivery.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: "tenant-1",
          type: OAUTH_WEBHOOK_TEST_EVENT,
          payload: expect.objectContaining({
            type: OAUTH_WEBHOOK_TEST_EVENT,
            test: true,
            requestedByActorType: "admin_user"
          })
        })
      })
    );
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "oauth_webhook.test_enqueued",
        actorId: "admin-1"
      })
    );
  });

  it("retries failed dashboard deliveries", async () => {
    const delivery = createDelivery({ status: "FAILED" });
    const { service, prisma, audit } = createWebhookFixture({ delivery });

    await expect(
      service.retryFailedDelivery({
        tenantId: "tenant-1",
        deliveryId: delivery.id,
        actor: { actorType: "admin_user", actorId: "admin-1" }
      })
    ).resolves.toEqual({
      delivery: expect.objectContaining({
        id: delivery.id,
        status: "PENDING",
        lastError: null
      })
    });
    expect(prisma.webhookDelivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: delivery.id },
        data: expect.objectContaining({
          status: "PENDING",
          lockedUntil: null,
          lastError: null
        })
      })
    );
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "oauth_webhook.retry_requested",
        actorId: "admin-1"
      })
    );
  });
});

function createWebhookFixture(input: {
  webhookConfig?: any;
  delivery?: any;
  fetchImpl?: ReturnType<typeof vi.fn>;
} = {}) {
  const createdAt = now;
  const updatedAt = now;
  const prisma = {
    tenant: {
      findUnique: vi.fn(async ({ where }: any) =>
        where.id === "tenant-1" ? { id: "tenant-1" } : null
      )
    },
    oAuthWebhookConfig: {
      findUnique: vi.fn(async () => input.webhookConfig ?? null),
      create: vi.fn(async ({ data }: any) => ({
        ...data,
        createdAt,
        updatedAt
      })),
      update: vi.fn(async ({ data }: any) => ({
        ...(input.webhookConfig ?? createEncryptedConfig({})),
        ...data,
        updatedAt
      }))
    },
    webhookDelivery: {
      create: vi.fn(async ({ data }: any) => ({
        ...data,
        status: "PENDING",
        attemptCount: 0,
        nextAttemptAt: now,
        lockedUntil: null,
        lastError: null,
        deliveredAt: null,
        createdAt,
        updatedAt
      })),
      findMany: vi.fn(async ({ where }: any) => {
        if (
          input.delivery &&
          where.tenantId === input.delivery.tenantId &&
          (!where.status || where.status === input.delivery.status)
        ) {
          return [input.delivery];
        }
        return [];
      }),
      updateMany: vi.fn(async () => ({ count: 1 })),
      findUnique: vi.fn(async () => input.delivery ?? null),
      findFirst: vi.fn(async ({ where }: any) => {
        if (
          input.delivery &&
          where.id === input.delivery.id &&
          where.tenantId === input.delivery.tenantId
        ) {
          return input.delivery;
        }
        return null;
      }),
      update: vi.fn(async ({ data }: any) => ({
        ...(input.delivery ?? createDelivery({})),
        ...data,
        updatedAt
      }))
    }
  };
  const config = {
    get: vi.fn((key: string) => {
      const values: Record<string, string | number> = {
        TOKEN_ENCRYPTION_KEY: "test-key",
        WORKER_WEBHOOK_MAX_ATTEMPTS: 8,
        WORKER_WEBHOOK_RETRY_BASE_SECONDS: 30,
        WORKER_WEBHOOK_RETRY_MAX_SECONDS: 3600,
        WORKER_WEBHOOK_LOCK_SECONDS: 120,
        WORKER_WEBHOOK_TIMEOUT_MS: 10_000
      };
      return values[key];
    })
  };
  const audit = { write: vi.fn(async () => undefined) };
  const service = new OAuthWebhookService(config as any, prisma as any, audit as any);
  (service as any).fetchImpl =
    input.fetchImpl ??
    vi.fn(async () => ({
      ok: true,
      status: 204,
      text: async () => ""
    }));
  return { service, prisma, audit };
}

function createEncryptedConfig(input: {
  id?: string;
  tenantId?: string;
  url?: string;
  enabled?: boolean;
  signingSecret?: string;
}) {
  const id = input.id ?? "webhook-config-1";
  const tenantId = input.tenantId ?? "tenant-1";
  const context = {
    tenantId,
    purpose: OAUTH_WEBHOOK_SIGNING_PURPOSE,
    subjectId: id
  };
  const keyProvider = createLocalEnvelopeKeyProvider({
    key: normalizeAes256Key("test-key")
  });
  const generated = keyProvider.generateDataKey(
    buildDataKeyAad(buildSecretAad(context))
  ) as GeneratedDataKey;
  const encrypted = encryptSecretValue(
    input.signingSecret ?? "signing-secret",
    generated.plaintextKey,
    context
  );
  generated.plaintextKey.fill(0);
  return {
    id,
    tenantId,
    url: input.url ?? "https://app.internal.example.com/webhooks",
    enabled: input.enabled ?? true,
    secretAlgorithm: encrypted.algorithm,
    secretCiphertext: encrypted.ciphertext,
    secretNonce: encrypted.nonce,
    secretAuthTag: encrypted.authTag,
    secretAad: encrypted.aad,
    secretEncryptionFormatVersion: ENVELOPE_ENCRYPTION_FORMAT_VERSION,
    secretKeyProvider: generated.encryptedDataKey.keyProvider,
    secretKeyId: generated.encryptedDataKey.keyId,
    secretKeyAlgorithm: generated.encryptedDataKey.keyAlgorithm,
    secretEncryptedDataKey: generated.encryptedDataKey.ciphertext,
    secretEncryptedDataKeyNonce: generated.encryptedDataKey.nonce,
    secretEncryptedDataKeyAuthTag: generated.encryptedDataKey.authTag,
    secretKeyAad: generated.encryptedDataKey.aad,
    createdAt: now,
    updatedAt: now
  };
}

function createDelivery(input: { attemptCount?: number; status?: string } = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    tenantId: "tenant-1",
    type: OAUTH_WEBHOOK_SUCCESS_EVENT,
    payload: {
      eventId: "11111111-1111-4111-8111-111111111111",
      type: OAUTH_WEBHOOK_SUCCESS_EVENT,
      tenantId: "tenant-1",
      userId: "user-1",
      integrationKey: "google-gmail",
      providerKey: "google",
      connectionId: "connection-1",
      grantedScopes: ["gmail.send"],
      occurredAt: now.toISOString()
    },
    status: input.status ?? "DELIVERING",
    attemptCount: input.attemptCount ?? 1,
    nextAttemptAt: now,
    lockedUntil: new Date("2026-06-27T10:02:00.000Z"),
    lastError: null,
    deliveredAt: null,
    createdAt: now,
    updatedAt: now
  };
}
