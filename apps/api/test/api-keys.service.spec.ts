import { NotFoundException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { ApiKeysService, hashApiKey, parseApiKeyPrefix } from "../src/api-keys.service";

describe("ApiKeysService", () => {
  it("generates a one-time key, stores only hash and prefix, and authenticates it", async () => {
    const { prisma, audit } = createApiKeyFixture();
    const service = new ApiKeysService(prisma as any, audit as any);

    const created = await service.createApiKey({
      tenantId: "tenant-1",
      name: "backend"
    });

    expect(created.apiKey).toMatch(/^vault_[A-Za-z0-9_-]{12}_[A-Za-z0-9_-]+$/);
    expect(prisma.apiKey.records[0].prefix).toBe(parseApiKeyPrefix(created.apiKey));
    expect(prisma.apiKey.records[0].keyHash).toBe(hashApiKey(created.apiKey));
    expect(prisma.apiKey.records[0].keyHash).not.toContain(created.apiKey);

    await expect(service.authenticate(created.apiKey)).resolves.toEqual({
      apiKeyId: "api-key-1",
      tenantId: "tenant-1",
      prefix: created.prefix
    });
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "api_key.used",
        metadata: { prefix: created.prefix }
      })
    );
  });

  it("rejects revoked keys", async () => {
    const { prisma, audit } = createApiKeyFixture();
    const service = new ApiKeysService(prisma as any, audit as any);
    const created = await service.createApiKey({ tenantId: "tenant-1" });

    await service.revokeApiKey({ apiKeyId: "api-key-1", tenantId: "tenant-1" });

    await expect(service.authenticate(created.apiKey)).resolves.toBeNull();
    expect(prisma.apiKey.records[0].status).toBe("REVOKED");
  });

  it("does not allow revocation across tenants", async () => {
    const { prisma, audit } = createApiKeyFixture();
    const service = new ApiKeysService(prisma as any, audit as any);
    await service.createApiKey({ tenantId: "tenant-1" });

    await expect(
      service.revokeApiKey({ apiKeyId: "api-key-1", tenantId: "tenant-2" })
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

function createApiKeyFixture() {
  const tenants = new Map([["tenant-1", { id: "tenant-1" }]]);
  const records: any[] = [];
  const prisma = {
    tenant: {
      findUnique: vi.fn(async ({ where }: any) => tenants.get(where.id) ?? null)
    },
    apiKey: {
      records,
      create: vi.fn(async ({ data }: any) => {
        const created = {
          id: `api-key-${records.length + 1}`,
          status: "ACTIVE",
          ...data
        };
        records.push(created);
        return created;
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.prefix) {
          return records.find((record) => record.prefix === where.prefix) ?? null;
        }
        return records.find((record) => record.id === where.id) ?? null;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const record = records.find((entry) => entry.id === where.id);
        Object.assign(record, data);
        return record;
      })
    }
  };
  const audit = {
    write: vi.fn(async () => undefined)
  };
  return { prisma, audit };
}
