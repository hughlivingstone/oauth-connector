import { BadRequestException } from "@nestjs/common";
import { DEFAULT_MICROSOFT_SCOPES, validateMicrosoftScopes } from "@oauth-vault/providers";
import { describe, expect, it, vi } from "vitest";
import { ProviderConfigsService } from "../src/provider-configs.service";

describe("ProviderConfigsService", () => {
  it("creates default Microsoft config when missing", async () => {
    const { prisma, audit, providers } = createProviderConfigFixture();
    const service = new ProviderConfigsService(prisma as any, audit as any, providers as any);

    await expect(
      service.getProviderConfig({ tenantId: "tenant-1", providerKey: "microsoft" })
    ).resolves.toMatchObject({
      tenantId: "tenant-1",
      providerKey: "microsoft",
      scopes: [...DEFAULT_MICROSOFT_SCOPES]
    });
  });

  it("lists provider metadata and supported scopes", () => {
    const { prisma, audit, providers } = createProviderConfigFixture();
    const service = new ProviderConfigsService(prisma as any, audit as any, providers as any);

    expect(service.listProviders()).toEqual({
      providers: [
        expect.objectContaining({
          providerKey: "microsoft",
          displayName: "Microsoft",
          defaultScopes: [...DEFAULT_MICROSOFT_SCOPES],
          capabilities: ["oauth", "refresh", "proxy"]
        })
      ]
    });
    expect(service.getProviderScopes("microsoft")).toEqual(
      expect.objectContaining({
        providerKey: "microsoft",
        supportedScopes: expect.arrayContaining(["https://graph.microsoft.com/Mail.Send"]),
        scopeMetadata: expect.arrayContaining([
          {
            scope: "https://graph.microsoft.com/Mail.Send",
            label: "Mail.Send"
          }
        ])
      })
    );
  });

  it("rejects unknown Microsoft scopes", async () => {
    const { prisma, audit, providers } = createProviderConfigFixture();
    const service = new ProviderConfigsService(prisma as any, audit as any, providers as any);

    await expect(
      service.updateProviderConfig({
        tenantId: "tenant-1",
        providerKey: "microsoft",
        scopes: ["https://graph.microsoft.com/Files.Read"]
      })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("marks active connections when newly requested scopes require reconnect", async () => {
    const { prisma, audit, providers } = createProviderConfigFixture([
      "https://graph.microsoft.com/User.Read"
    ]);
    const service = new ProviderConfigsService(prisma as any, audit as any, providers as any);

    const config = await service.updateProviderConfig({
      tenantId: "tenant-1",
      providerKey: "microsoft",
      scopes: [
        "https://graph.microsoft.com/User.Read",
        "https://graph.microsoft.com/Mail.Send"
      ]
    });

    expect(config.scopes).toEqual([
      "https://graph.microsoft.com/User.Read",
      "https://graph.microsoft.com/Mail.Send"
    ]);
    expect(prisma.connection.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: "tenant-1",
          providerKey: "microsoft",
          NOT: {
            grantedScopes: {
              hasEvery: [
                "https://graph.microsoft.com/User.Read",
                "https://graph.microsoft.com/Mail.Send"
              ]
            }
          }
        }),
        data: { scopeUpdateAvailable: true }
      })
    );
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "connection.scope_update_available",
        metadata: expect.objectContaining({ markedConnections: 2 })
      })
    );
  });
});

function createProviderConfigFixture(initialScopes?: string[]) {
  const tenants = new Map([["tenant-1", { id: "tenant-1" }]]);
  let config: any =
    initialScopes === undefined
      ? undefined
      : {
          id: "config-1",
          tenantId: "tenant-1",
          providerKey: "microsoft",
          scopes: initialScopes
        };
  const prisma = {
    tenant: {
      findUnique: vi.fn(async ({ where }: any) => tenants.get(where.id) ?? null)
    },
    providerConfig: {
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
  const provider = {
    key: "microsoft",
    displayName: "Microsoft",
    baselineScopes: ["openid", "profile", "email", "offline_access"],
    defaultScopes: DEFAULT_MICROSOFT_SCOPES,
    supportedScopes: [
      "https://graph.microsoft.com/User.Read",
      "https://graph.microsoft.com/Mail.Send"
    ],
    capabilities: ["oauth", "refresh", "proxy"],
    scopeMetadata: [
      {
        scope: "https://graph.microsoft.com/User.Read",
        label: "User.Read"
      },
      {
        scope: "https://graph.microsoft.com/Mail.Send",
        label: "Mail.Send"
      }
    ],
    validateConfigScopes: vi.fn(validateMicrosoftScopes)
  };
  const providers = {
    list: vi.fn(() => [provider]),
    getOrThrow: vi.fn((providerKey: string) => {
      if (providerKey !== "microsoft") {
        throw new BadRequestException("Unsupported provider");
      }
      return provider;
    })
  };
  return { prisma, audit, providers };
}
