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

  it("rejects keys for suspended tenants", async () => {
    const { prisma, audit, tenants } = createApiKeyFixture();
    const service = new ApiKeysService(prisma as any, audit as any);
    const created = await service.createApiKey({ tenantId: "tenant-1" });
    tenants.set("tenant-1", { id: "tenant-1", name: "Acme", status: "SUSPENDED" });

    await expect(service.authenticate(created.apiKey)).resolves.toBeNull();
  });

  it("does not allow revocation across tenants", async () => {
    const { prisma, audit } = createApiKeyFixture();
    const service = new ApiKeysService(prisma as any, audit as any);
    await service.createApiKey({ tenantId: "tenant-1" });

    await expect(
      service.revokeApiKey({ apiKeyId: "api-key-1", tenantId: "tenant-2" })
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("lists API key metadata without hashes or raw secrets", async () => {
    const { prisma, audit } = createApiKeyFixture();
    const service = new ApiKeysService(prisma as any, audit as any);
    await service.createApiKey({ tenantId: "tenant-1", name: "dashboard" });

    const result = await service.listApiKeys({ tenantId: "tenant-1" });

    expect(result.apiKeys).toEqual([
      expect.objectContaining({
        id: "api-key-1",
        tenantId: "tenant-1",
        name: "dashboard",
        prefix: expect.any(String),
        status: "ACTIVE"
      })
    ]);
    expect(result.apiKeys[0]).not.toHaveProperty("apiKey");
    expect(result.apiKeys[0]).not.toHaveProperty("keyHash");
    expect(prisma.apiKey.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: "tenant-1" },
        select: expect.not.objectContaining({
          keyHash: true
        }),
        orderBy: { createdAt: "desc" }
      })
    );
  });

  it("lists admin API key metadata with tenant names", async () => {
    const { prisma, audit } = createApiKeyFixture();
    const service = new ApiKeysService(prisma as any, audit as any);
    await service.createApiKey({ tenantId: "tenant-1", name: "dashboard" });

    await expect(service.listAdminApiKeys()).resolves.toEqual({
      apiKeys: [
        expect.objectContaining({
          id: "api-key-1",
          tenantId: "tenant-1",
          tenantName: "Acme",
          name: "dashboard",
          prefix: expect.any(String),
          status: "ACTIVE"
        })
      ]
    });
    expect(prisma.apiKey.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: undefined },
        select: expect.objectContaining({
          tenant: {
            select: {
              name: true
            }
          }
        }),
        orderBy: { createdAt: "desc" }
      })
    );
  });

  it("does not list API keys for a missing tenant", async () => {
    const { prisma, audit } = createApiKeyFixture();
    const service = new ApiKeysService(prisma as any, audit as any);

    await expect(service.listApiKeys({ tenantId: "missing" })).rejects.toBeInstanceOf(
      NotFoundException
    );
  });
});

function createApiKeyFixture() {
  const tenants = new Map([
    ["tenant-1", { id: "tenant-1", name: "Acme", status: "ACTIVE" }]
  ]);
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
          createdAt: new Date("2026-06-18T10:00:00.000Z"),
          updatedAt: new Date("2026-06-18T10:00:00.000Z"),
          lastUsedAt: null,
          revokedAt: null,
          ...data
        };
        records.push(created);
        return created;
      }),
      findMany: vi.fn(async ({ where }: any) =>
        records
          .filter((record) => !where.tenantId || record.tenantId === where.tenantId)
          .map((record) => ({
            ...record,
            tenant: tenants.get(record.tenantId)
          }))
      ),
      findUnique: vi.fn(async ({ where }: any) => {
        const withTenant = (record: any) =>
          record
            ? {
                ...record,
                tenant: tenants.get(record.tenantId)
              }
            : null;
        if (where.prefix) {
          return withTenant(records.find((record) => record.prefix === where.prefix));
        }
        return withTenant(records.find((record) => record.id === where.id));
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
  return { prisma, audit, tenants };
}
