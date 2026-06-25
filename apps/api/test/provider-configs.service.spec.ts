import { BadRequestException } from "@nestjs/common";
import { DEFAULT_MICROSOFT_SCOPES, validateMicrosoftScopes } from "@oauth-vault/providers";
import { describe, expect, it, vi } from "vitest";
import { ProviderConfigsService } from "../src/provider-configs.service";

describe("ProviderConfigsService", () => {
  it("creates default Microsoft config when missing", async () => {
    const { prisma, audit, providers } = createProviderConfigFixture();
    const service = new ProviderConfigsService(prisma as any, audit as any, providers as any);

    await expect(service.getMicrosoftConfig("tenant-1")).resolves.toMatchObject({
      tenantId: "tenant-1",
      providerKey: "microsoft",
      scopes: [...DEFAULT_MICROSOFT_SCOPES]
    });
  });

  it("rejects unknown Microsoft scopes", async () => {
    const { prisma, audit, providers } = createProviderConfigFixture();
    const service = new ProviderConfigsService(prisma as any, audit as any, providers as any);

    await expect(
      service.updateMicrosoftConfig({
        tenantId: "tenant-1",
        scopes: ["https://graph.microsoft.com/Files.Read"]
      })
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("marks active connections when newly requested scopes require reconnect", async () => {
    const { prisma, audit, providers } = createProviderConfigFixture([
      "https://graph.microsoft.com/User.Read"
    ]);
    const service = new ProviderConfigsService(prisma as any, audit as any, providers as any);

    const config = await service.updateMicrosoftConfig({
      tenantId: "tenant-1",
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
    defaultScopes: DEFAULT_MICROSOFT_SCOPES,
    validateConfigScopes: vi.fn(validateMicrosoftScopes)
  };
  const providers = {
    getOrThrow: vi.fn((providerKey: string) => {
      if (providerKey !== "microsoft") {
        throw new BadRequestException("Unsupported provider");
      }
      return provider;
    })
  };
  return { prisma, audit, providers };
}
