import { NotFoundException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { ConnectionsService } from "../src/connections.service";

describe("ConnectionsService", () => {
  it("gets a connection owned by the authenticated tenant", async () => {
    const { prisma, audit } = createConnectionsFixture();
    const service = new ConnectionsService(prisma as any, audit as any);

    await expect(
      service.getConnection({ tenantId: "tenant-1", connectionId: "connection-1" })
    ).resolves.toMatchObject({
      id: "connection-1",
      tenantId: "tenant-1",
      userId: "user-1",
      integrationKey: "microsoft-outlook",
      providerKey: "microsoft",
      status: "ACTIVE",
      reconnectRequiredAt: null
    });
  });

  it("lists tenant connections for dashboard views", async () => {
    const { prisma, audit } = createConnectionsFixture();
    const service = new ConnectionsService(prisma as any, audit as any);

    await expect(
      service.listConnections({
        tenantId: "tenant-1",
        userId: "user-1",
        integrationKey: "microsoft-outlook",
        providerKey: "microsoft"
      })
    ).resolves.toEqual({
      connections: [
        expect.objectContaining({
          id: "connection-1",
          tenantId: "tenant-1",
          userId: "user-1",
          providerKey: "microsoft"
        })
      ]
    });
    expect(prisma.connection.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: "tenant-1",
          integrationKey: "microsoft-outlook",
          providerKey: "microsoft",
          user: {
            externalId: "user-1"
          }
        },
        include: { user: true },
        orderBy: { createdAt: "desc" }
      })
    );
  });

  it("lists admin connections with tenant names and dashboard filters", async () => {
    const { prisma, audit } = createConnectionsFixture();
    const service = new ConnectionsService(prisma as any, audit as any);

    await expect(
      service.listAdminConnections({
        tenantId: "tenant-1",
        integrationKey: "microsoft-outlook",
        providerKey: "microsoft",
        status: "ACTIVE"
      })
    ).resolves.toEqual({
      connections: [
        expect.objectContaining({
          id: "connection-1",
          tenantId: "tenant-1",
          tenantName: "Acme",
          providerKey: "microsoft",
          status: "ACTIVE"
        })
      ]
    });
    expect(prisma.connection.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: "tenant-1",
          integrationKey: "microsoft-outlook",
          providerKey: "microsoft",
          status: "ACTIVE"
        },
        include: {
          user: true,
          tenant: {
            select: {
              name: true
            }
          }
        },
        orderBy: { createdAt: "desc" }
      })
    );
  });

  it("exposes reconnect-required timestamps in connection responses", async () => {
    const reconnectRequiredAt = new Date("2026-06-18T11:00:00.000Z");
    const { prisma, audit } = createConnectionsFixture({
      status: "RECONNECT_REQUIRED",
      reconnectRequiredAt
    });
    const service = new ConnectionsService(prisma as any, audit as any);

    await expect(
      service.getConnection({ tenantId: "tenant-1", connectionId: "connection-1" })
    ).resolves.toMatchObject({
      status: "RECONNECT_REQUIRED",
      reconnectRequiredAt
    });
  });

  it("does not return connections for another tenant", async () => {
    const { prisma, audit } = createConnectionsFixture();
    const service = new ConnectionsService(prisma as any, audit as any);

    await expect(
      service.getConnection({ tenantId: "tenant-2", connectionId: "connection-1" })
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("revokes a tenant-owned connection", async () => {
    const { prisma, audit } = createConnectionsFixture();
    const service = new ConnectionsService(prisma as any, audit as any);

    const revoked = await service.revokeConnection({
      tenantId: "tenant-1",
      connectionId: "connection-1"
    });

    expect(revoked.status).toBe("REVOKED");
    expect(prisma.connection.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "connection-1" },
        data: { status: "REVOKED" }
      })
    );
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        actorType: "api_key",
        eventType: "connection.revoked",
        connectionId: "connection-1"
      })
    );
  });

  it("revokes a tenant-owned connection with admin audit actor", async () => {
    const { prisma, audit } = createConnectionsFixture();
    const service = new ConnectionsService(prisma as any, audit as any);

    await service.revokeConnection({
      tenantId: "tenant-1",
      connectionId: "connection-1",
      actor: { actorType: "admin_user", actorId: "admin-1" }
    });

    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        actorType: "admin_user",
        actorId: "admin-1",
        eventType: "connection.revoked",
        connectionId: "connection-1"
      })
    );
  });
});

function createConnectionsFixture(connectionOverrides: Record<string, unknown> = {}) {
  const connection = {
    id: "connection-1",
    tenantId: "tenant-1",
    tenant: { name: "Acme" },
    user: { externalId: "user-1" },
    integrationKey: "microsoft-outlook",
    providerKey: "microsoft",
    providerAccountId: "provider-user-1",
    displayName: "User One",
    grantedScopes: ["https://graph.microsoft.com/User.Read"],
    status: "ACTIVE",
    scopeUpdateAvailable: false,
    expiresAt: new Date("2026-06-18T12:00:00.000Z"),
    refreshAfter: new Date("2026-06-18T11:55:00.000Z"),
    reconnectRequiredAt: null,
    createdAt: new Date("2026-06-18T10:00:00.000Z"),
    updatedAt: new Date("2026-06-18T10:00:00.000Z"),
    ...connectionOverrides
  };
  const prisma = {
    connection: {
      findMany: vi.fn(async ({ where }: any) => {
        if (
          where.tenantId === connection.tenantId &&
          (!where.integrationKey || where.integrationKey === connection.integrationKey) &&
          (!where.providerKey || where.providerKey === connection.providerKey) &&
          (!where.status || where.status === connection.status) &&
          (!where.user || where.user.externalId === connection.user.externalId)
        ) {
          return [connection];
        }
        return [];
      }),
      findFirst: vi.fn(async ({ where }: any) => {
        if (where.id === connection.id && where.tenantId === connection.tenantId) {
          return connection;
        }
        return null;
      }),
      update: vi.fn(async ({ data }: any) => ({
        ...connection,
        ...data
      }))
    }
  };
  const audit = {
    write: vi.fn(async () => undefined)
  };
  return { prisma, audit };
}
