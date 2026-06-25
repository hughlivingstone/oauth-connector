import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { AuditService, PrismaService } from "@oauth-vault/server";
import {
  DEFAULT_MICROSOFT_SCOPES,
  MICROSOFT_PROVIDER_KEY
} from "@oauth-vault/providers";

@Injectable()
export class TenantsService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService
  ) {}

  async createTenant(input: { name?: string }) {
    const tenant = await this.prisma.$transaction(async (tx) => {
      const created = await tx.tenant.create({
        data: {
          name: input.name
        }
      });
      await tx.providerConfig.create({
        data: {
          tenantId: created.id,
          providerKey: MICROSOFT_PROVIDER_KEY,
          scopes: [...DEFAULT_MICROSOFT_SCOPES]
        }
      });
      return created;
    });

    await this.audit.write({
      tenantId: tenant.id,
      actorType: "system",
      eventType: "tenant.created",
      metadata: { defaultProvider: MICROSOFT_PROVIDER_KEY }
    });

    return {
      id: tenant.id,
      name: tenant.name,
      microsoftScopes: [...DEFAULT_MICROSOFT_SCOPES],
      createdAt: tenant.createdAt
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
