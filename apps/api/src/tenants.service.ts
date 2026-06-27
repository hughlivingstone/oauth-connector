import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  AuditService,
  OAuthProviderRegistry,
  PrismaService
} from "@oauth-vault/server";

@Injectable()
export class TenantsService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService,
    @Inject(OAuthProviderRegistry)
    private readonly providers: OAuthProviderRegistry
  ) {}

  async createTenant(input: { name?: string }) {
    const providers = this.providers.list();
    const result = await this.prisma.$transaction(async (tx) => {
      const created = await tx.tenant.create({
        data: {
          name: input.name
        }
      });
      const providerConfigs = providers.map((provider) => ({
        tenantId: created.id,
        providerKey: provider.key,
        scopes: [...provider.defaultScopes]
      }));
      if (providerConfigs.length > 0) {
        await tx.providerConfig.createMany({
          data: providerConfigs
        });
      }
      return { tenant: created, providerConfigs };
    });

    await this.audit.write({
      tenantId: result.tenant.id,
      actorType: "system",
      eventType: "tenant.created",
      metadata: {
        defaultProviders: result.providerConfigs.map((config) => config.providerKey)
      }
    });

    return {
      id: result.tenant.id,
      name: result.tenant.name,
      providerConfigs: result.providerConfigs,
      createdAt: result.tenant.createdAt
    };
  }

  async listTenants() {
    const tenants = await this.prisma.tenant.findMany({
      include: {
        _count: {
          select: {
            apiKeys: true,
            connections: true
          }
        }
      },
      orderBy: {
        createdAt: "desc"
      }
    });

    return {
      tenants: tenants.map(formatTenantSummary)
    };
  }

  async getTenant(input: { tenantId: string }) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: input.tenantId },
      include: {
        providerConfigs: {
          orderBy: { providerKey: "asc" }
        },
        _count: {
          select: {
            apiKeys: true,
            connections: true
          }
        }
      }
    });
    if (!tenant) {
      throw new NotFoundException("Tenant not found");
    }

    return {
      ...formatTenantSummary(tenant),
      providerConfigs: tenant.providerConfigs.map((config) => ({
        tenantId: config.tenantId,
        providerKey: config.providerKey,
        scopes: config.scopes
      }))
    };
  }

  async requireTenant(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException("Tenant not found");
    }
    return tenant;
  }
}

function formatTenantSummary(tenant: {
  id: string;
  name: string | null;
  createdAt: Date;
  updatedAt: Date;
  _count: {
    apiKeys: number;
    connections: number;
  };
}) {
  return {
    id: tenant.id,
    name: tenant.name,
    apiKeyCount: tenant._count.apiKeys,
    connectionCount: tenant._count.connections,
    createdAt: tenant.createdAt,
    updatedAt: tenant.updatedAt
  };
}
