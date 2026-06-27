import { NotFoundException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { TenantsService } from "../src/tenants.service";

describe("TenantsService", () => {
  it("lists tenants with dashboard summary counts", async () => {
    const { prisma, audit, providers } = createTenantsFixture();
    const service = new TenantsService(prisma as any, audit as any, providers as any);

    await expect(service.listTenants()).resolves.toEqual({
      tenants: [
        expect.objectContaining({
          id: "tenant-1",
          name: "Acme",
          apiKeyCount: 2,
          connectionCount: 3
        })
      ]
    });
    expect(prisma.tenant.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: {
          _count: {
            select: {
              apiKeys: true,
              connections: true
            }
          }
        },
        orderBy: { createdAt: "desc" }
      })
    );
  });

  it("gets tenant dashboard detail with provider configs", async () => {
    const { prisma, audit, providers } = createTenantsFixture();
    const service = new TenantsService(prisma as any, audit as any, providers as any);

    await expect(service.getTenant({ tenantId: "tenant-1" })).resolves.toEqual(
      expect.objectContaining({
        id: "tenant-1",
        apiKeyCount: 2,
        connectionCount: 3,
        providerConfigs: [
          {
            tenantId: "tenant-1",
            providerKey: "microsoft",
            scopes: ["https://graph.microsoft.com/User.Read"]
          }
        ]
      })
    );
  });

  it("throws when tenant dashboard detail is missing", async () => {
    const { prisma, audit, providers } = createTenantsFixture();
    const service = new TenantsService(prisma as any, audit as any, providers as any);

    await expect(service.getTenant({ tenantId: "missing" })).rejects.toBeInstanceOf(
      NotFoundException
    );
  });

  it("creates default provider configs for every registered provider", async () => {
    const { prisma, audit, providers } = createTenantsFixture();
    const service = new TenantsService(prisma as any, audit as any, providers as any);

    await expect(service.createTenant({ name: "Acme" })).resolves.toEqual(
      expect.objectContaining({
        id: "tenant-created",
        name: "Acme",
        providerConfigs: [
          {
            tenantId: "tenant-created",
            providerKey: "microsoft",
            scopes: ["https://graph.microsoft.com/User.Read"]
          },
          {
            tenantId: "tenant-created",
            providerKey: "google",
            scopes: ["https://www.googleapis.com/auth/gmail.send"]
          },
          {
            tenantId: "tenant-created",
            providerKey: "slack",
            scopes: ["bot:chat:write"]
          }
        ]
      })
    );
    expect(prisma.providerConfig.createMany).toHaveBeenCalledWith({
      data: [
        {
          tenantId: "tenant-created",
          providerKey: "microsoft",
          scopes: ["https://graph.microsoft.com/User.Read"]
        },
        {
          tenantId: "tenant-created",
          providerKey: "google",
          scopes: ["https://www.googleapis.com/auth/gmail.send"]
        },
        {
          tenantId: "tenant-created",
          providerKey: "slack",
          scopes: ["bot:chat:write"]
        }
      ]
    });
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "tenant.created",
        metadata: { defaultProviders: ["microsoft", "google", "slack"] }
      })
    );
  });
});

function createTenantsFixture() {
  const tenant = {
    id: "tenant-1",
    name: "Acme",
    createdAt: new Date("2026-06-18T10:00:00.000Z"),
    updatedAt: new Date("2026-06-18T10:05:00.000Z"),
    _count: {
      apiKeys: 2,
      connections: 3
    },
    providerConfigs: [
      {
        tenantId: "tenant-1",
        providerKey: "microsoft",
        scopes: ["https://graph.microsoft.com/User.Read"]
      }
    ]
  };
  const prisma = {
    tenant: {
      findMany: vi.fn(async () => [tenant]),
      findUnique: vi.fn(async ({ where }: any) =>
        where.id === tenant.id ? tenant : null
      ),
      create: vi.fn(async ({ data }: any) => ({
        id: "tenant-created",
        name: data.name,
        createdAt: new Date("2026-06-18T10:00:00.000Z")
      }))
    },
    providerConfig: {
      createMany: vi.fn(async ({ data }: any) => ({ count: data.length }))
    },
    $transaction: vi.fn(async (callback: any) => callback(prisma))
  };
  const providers = {
    list: vi.fn(() => [
      {
        key: "microsoft",
        defaultScopes: ["https://graph.microsoft.com/User.Read"]
      },
      {
        key: "google",
        defaultScopes: ["https://www.googleapis.com/auth/gmail.send"]
      },
      {
        key: "slack",
        defaultScopes: ["bot:chat:write"]
      }
    ])
  };
  const audit = {
    write: vi.fn(async () => undefined)
  };
  return { prisma, audit, providers };
}
