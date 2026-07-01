import { BadRequestException, NotFoundException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { TenantsService } from "../src/tenants.service";

describe("TenantsService", () => {
  it("lists tenants with dashboard summary counts", async () => {
    const { prisma, audit, integrations } = createTenantsFixture();
    const service = new TenantsService(prisma as any, audit as any, integrations as any);

    await expect(service.listTenants()).resolves.toEqual({
      tenants: [
        expect.objectContaining({
          id: "tenant-1",
          name: "Acme",
          status: "ACTIVE",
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

  it("gets tenant dashboard detail with integration configs", async () => {
    const { prisma, audit, integrations } = createTenantsFixture();
    const service = new TenantsService(prisma as any, audit as any, integrations as any);

    await expect(service.getTenant({ tenantId: "tenant-1" })).resolves.toEqual(
      expect.objectContaining({
        id: "tenant-1",
        status: "ACTIVE",
        apiKeyCount: 2,
        connectionCount: 3,
        integrationConfigs: [
          {
            tenantId: "tenant-1",
            integrationKey: "microsoft-outlook",
            providerKey: "microsoft",
            scopes: ["https://graph.microsoft.com/Mail.Send"]
          }
        ]
      })
    );
  });

  it("throws when tenant dashboard detail is missing", async () => {
    const { prisma, audit, integrations } = createTenantsFixture();
    const service = new TenantsService(prisma as any, audit as any, integrations as any);

    await expect(service.getTenant({ tenantId: "missing" })).rejects.toBeInstanceOf(
      NotFoundException
    );
  });

  it("creates default integration configs for every registered integration", async () => {
    const { prisma, audit, integrations } = createTenantsFixture();
    const service = new TenantsService(prisma as any, audit as any, integrations as any);

    await expect(service.createTenant({ name: "Acme" })).resolves.toEqual(
      expect.objectContaining({
        id: "tenant-created",
        name: "Acme",
        status: "ACTIVE",
        integrationConfigs: [
          {
            tenantId: "tenant-created",
            integrationKey: "microsoft-outlook",
            providerKey: "microsoft",
            scopes: ["https://graph.microsoft.com/Mail.Send"]
          },
          {
            tenantId: "tenant-created",
            integrationKey: "google-gmail",
            providerKey: "google",
            scopes: ["https://www.googleapis.com/auth/gmail.send"]
          },
          {
            tenantId: "tenant-created",
            integrationKey: "slack",
            providerKey: "slack",
            scopes: ["bot:chat:write"]
          }
        ]
      })
    );
    expect(prisma.integrationConfig.createMany).toHaveBeenCalledWith({
      data: [
        {
          tenantId: "tenant-created",
          integrationKey: "microsoft-outlook",
          providerKey: "microsoft",
          scopes: ["https://graph.microsoft.com/Mail.Send"]
        },
        {
          tenantId: "tenant-created",
          integrationKey: "google-gmail",
          providerKey: "google",
          scopes: ["https://www.googleapis.com/auth/gmail.send"]
        },
        {
          tenantId: "tenant-created",
          integrationKey: "slack",
          providerKey: "slack",
          scopes: ["bot:chat:write"]
        }
      ]
    });
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "tenant.created",
        metadata: { defaultIntegrations: ["microsoft-outlook", "google-gmail", "slack"] }
      })
    );
  });

  it("creates a dashboard tenant with requested status and admin audit actor", async () => {
    const { prisma, audit, integrations } = createTenantsFixture();
    const service = new TenantsService(prisma as any, audit as any, integrations as any);

    await expect(
      service.createTenant({
        name: "Suspended",
        status: "SUSPENDED",
        actor: { actorType: "admin_user", actorId: "admin-1" }
      })
    ).resolves.toMatchObject({
      name: "Suspended",
      status: "SUSPENDED"
    });
    expect(prisma.tenant.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          name: "Suspended",
          status: "SUSPENDED"
        }
      })
    );
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        actorType: "admin_user",
        actorId: "admin-1",
        eventType: "tenant.created"
      })
    );
  });

  it("updates tenant metadata for the dashboard", async () => {
    const { prisma, audit, integrations } = createTenantsFixture();
    const service = new TenantsService(prisma as any, audit as any, integrations as any);

    await expect(
      service.updateTenant({
        tenantId: "tenant-1",
        name: "Acme Renamed",
        actor: { actorType: "admin_user", actorId: "admin-1" }
      })
    ).resolves.toMatchObject({
      id: "tenant-1",
      name: "Acme Renamed",
      status: "ACTIVE"
    });
    expect(prisma.tenant.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "tenant-1" },
        data: { name: "Acme Renamed" }
      })
    );
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "tenant.updated",
        actorId: "admin-1"
      })
    );
  });

  it("updates tenant status for the dashboard", async () => {
    const { prisma, audit, integrations } = createTenantsFixture();
    const service = new TenantsService(prisma as any, audit as any, integrations as any);

    await expect(
      service.updateTenantStatus({
        tenantId: "tenant-1",
        status: "SUSPENDED",
        actor: { actorType: "admin_user", actorId: "admin-1" }
      })
    ).resolves.toMatchObject({
      id: "tenant-1",
      status: "SUSPENDED"
    });
    expect(prisma.tenant.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "tenant-1" },
        data: { status: "SUSPENDED" }
      })
    );
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "tenant.status_updated",
        metadata: { status: "SUSPENDED" }
      })
    );
  });

  it("rejects invalid tenant status updates", async () => {
    const { prisma, audit, integrations } = createTenantsFixture();
    const service = new TenantsService(prisma as any, audit as any, integrations as any);

    await expect(
      service.updateTenantStatus({ tenantId: "tenant-1", status: "PAUSED" })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("deletes tenants with an admin audit event", async () => {
    const { prisma, audit, integrations } = createTenantsFixture();
    const service = new TenantsService(prisma as any, audit as any, integrations as any);

    await expect(
      service.deleteTenant({
        tenantId: "tenant-1",
        actor: { actorType: "admin_user", actorId: "admin-1" }
      })
    ).resolves.toEqual({
      deleted: true,
      tenantId: "tenant-1"
    });
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "tenant.deleted",
        actorId: "admin-1",
        metadata: expect.objectContaining({ tenantId: "tenant-1" })
      })
    );
    expect(prisma.tenant.delete).toHaveBeenCalledWith({
      where: { id: "tenant-1" }
    });
  });
});

function createTenantsFixture() {
  const tenant = {
    id: "tenant-1",
    name: "Acme",
    status: "ACTIVE",
    createdAt: new Date("2026-06-18T10:00:00.000Z"),
    updatedAt: new Date("2026-06-18T10:05:00.000Z"),
    _count: {
      apiKeys: 2,
      connections: 3
    },
    integrationConfigs: [
      {
        tenantId: "tenant-1",
        integrationKey: "microsoft-outlook",
        providerKey: "microsoft",
        scopes: ["https://graph.microsoft.com/Mail.Send"]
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
        status: data.status,
        createdAt: new Date("2026-06-18T10:00:00.000Z"),
        updatedAt: new Date("2026-06-18T10:00:00.000Z")
      })),
      update: vi.fn(async ({ data }: any) => ({
        ...tenant,
        ...data
      })),
      delete: vi.fn(async () => tenant)
    },
    integrationConfig: {
      createMany: vi.fn(async ({ data }: any) => ({ count: data.length }))
    },
    $transaction: vi.fn(async (callback: any) => callback(prisma))
  };
  const integrations = {
    list: vi.fn(() => [
      {
        integrationKey: "microsoft-outlook",
        providerKey: "microsoft",
        defaultScopes: ["https://graph.microsoft.com/Mail.Send"]
      },
      {
        integrationKey: "google-gmail",
        providerKey: "google",
        defaultScopes: ["https://www.googleapis.com/auth/gmail.send"]
      },
      {
        integrationKey: "slack",
        providerKey: "slack",
        defaultScopes: ["bot:chat:write"]
      }
    ])
  };
  const audit = {
    write: vi.fn(async () => undefined)
  };
  return { prisma, audit, integrations };
}
