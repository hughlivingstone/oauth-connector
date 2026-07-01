import { BadRequestException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { IntegrationConfigsService } from "../src/integration-configs.service";

const OUTLOOK_SEND_SCOPE = "https://graph.microsoft.com/Mail.Send";
const OUTLOOK_READ_SCOPE = "https://graph.microsoft.com/Mail.Read";

describe("IntegrationConfigsService", () => {
  it("creates default integration config when missing", async () => {
    const { prisma, audit, integrations } = createIntegrationConfigFixture();
    const service = new IntegrationConfigsService(
      prisma as any,
      audit as any,
      integrations as any
    );

    await expect(
      service.getIntegrationConfig({
        tenantId: "tenant-1",
        integrationKey: "microsoft-outlook"
      })
    ).resolves.toMatchObject({
      tenantId: "tenant-1",
      integrationKey: "microsoft-outlook",
      providerKey: "microsoft",
      scopes: [OUTLOOK_SEND_SCOPE]
    });
  });

  it("lists integration metadata and supported scopes", () => {
    const { prisma, audit, integrations } = createIntegrationConfigFixture();
    const service = new IntegrationConfigsService(
      prisma as any,
      audit as any,
      integrations as any
    );

    expect(service.listIntegrations()).toEqual({
      integrations: [
        expect.objectContaining({
          integrationKey: "microsoft-outlook",
          providerKey: "microsoft",
          displayName: "Outlook Mail",
          defaultScopes: [OUTLOOK_SEND_SCOPE],
          capabilities: ["oauth", "refresh", "proxy"]
        })
      ]
    });
    expect(service.getIntegrationScopes("microsoft-outlook")).toEqual(
      expect.objectContaining({
        integrationKey: "microsoft-outlook",
        providerKey: "microsoft",
        supportedScopes: expect.arrayContaining([OUTLOOK_SEND_SCOPE]),
        scopeMetadata: expect.arrayContaining([
          {
            scope: OUTLOOK_SEND_SCOPE,
            label: "Mail.Send"
          }
        ])
      })
    );
  });

  it("rejects scopes outside the selected app integration", async () => {
    const { prisma, audit, integrations } = createIntegrationConfigFixture();
    const service = new IntegrationConfigsService(
      prisma as any,
      audit as any,
      integrations as any
    );

    await expect(
      service.updateIntegrationConfig({
        tenantId: "tenant-1",
        integrationKey: "microsoft-outlook",
        scopes: ["https://graph.microsoft.com/Calendars.ReadWrite"]
      })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("marks active connections for the integration when new scopes require reconnect", async () => {
    const { prisma, audit, integrations } = createIntegrationConfigFixture([
      OUTLOOK_READ_SCOPE
    ]);
    const service = new IntegrationConfigsService(
      prisma as any,
      audit as any,
      integrations as any
    );

    const config = await service.updateIntegrationConfig({
      tenantId: "tenant-1",
      integrationKey: "microsoft-outlook",
      scopes: [OUTLOOK_READ_SCOPE, OUTLOOK_SEND_SCOPE]
    });

    expect(config.scopes).toEqual([OUTLOOK_READ_SCOPE, OUTLOOK_SEND_SCOPE]);
    expect(prisma.connection.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: "tenant-1",
          integrationKey: "microsoft-outlook",
          NOT: {
            grantedScopes: {
              hasEvery: [OUTLOOK_READ_SCOPE, OUTLOOK_SEND_SCOPE]
            }
          }
        }),
        data: { scopeUpdateAvailable: true }
      })
    );
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "connection.scope_update_available",
        metadata: expect.objectContaining({
          integrationKey: "microsoft-outlook",
          markedConnections: 2
        })
      })
    );
  });
});

function createIntegrationConfigFixture(initialScopes?: string[]) {
  const tenants = new Map([["tenant-1", { id: "tenant-1" }]]);
  let config: any =
    initialScopes === undefined
      ? undefined
      : {
          id: "config-1",
          tenantId: "tenant-1",
          integrationKey: "microsoft-outlook",
          providerKey: "microsoft",
          scopes: initialScopes
        };
  const prisma = {
    tenant: {
      findUnique: vi.fn(async ({ where }: any) => tenants.get(where.id) ?? null)
    },
    integrationConfig: {
      upsert: vi.fn(async ({ create }: any) => {
        config ??= { id: "config-1", ...create };
        return config;
      }),
      update: vi.fn(async ({ data }: any) => {
        config = { ...config, ...data };
        return config;
      })
    },
    connection: {
      updateMany: vi.fn(async () => ({ count: 2 }))
    }
  };
  const audit = {
    write: vi.fn(async () => undefined)
  };
  const integration = {
    integrationKey: "microsoft-outlook",
    providerKey: "microsoft",
    displayName: "Outlook Mail",
    providerDisplayName: "Microsoft",
    baselineScopes: ["openid", "profile", "email", "offline_access"],
    defaultScopes: [OUTLOOK_SEND_SCOPE],
    supportedScopes: [OUTLOOK_READ_SCOPE, OUTLOOK_SEND_SCOPE],
    capabilities: ["oauth", "refresh", "proxy"],
    refreshMode: "stable_refresh",
    scopeMetadata: [
      {
        scope: OUTLOOK_READ_SCOPE,
        label: "Mail.Read"
      },
      {
        scope: OUTLOOK_SEND_SCOPE,
        label: "Mail.Send"
      }
    ],
    validateConfigScopes: vi.fn((scopes: string[]) => {
      const supported = new Set([OUTLOOK_READ_SCOPE, OUTLOOK_SEND_SCOPE]);
      const unknown = scopes.filter((scope) => !supported.has(scope));
      if (unknown.length) {
        throw new Error(`Unsupported integration scopes: ${unknown.join(", ")}`);
      }
      return scopes;
    })
  };
  const integrations = {
    list: vi.fn(() => [integration]),
    getOrThrow: vi.fn((integrationKey: string) => {
      if (integrationKey !== "microsoft-outlook") {
        throw new BadRequestException("Unsupported integration");
      }
      return integration;
    })
  };
  return { prisma, audit, integrations };
}
