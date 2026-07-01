import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException
} from "@nestjs/common";
import {
  AuditService,
  OAuthIntegrationRegistry,
  PrismaService
} from "@oauth-vault/server";
import type { AdminAuditActor } from "./admin-auth.types";

const TENANT_STATUSES = ["ACTIVE", "SUSPENDED"] as const;
type TenantStatus = (typeof TENANT_STATUSES)[number];

@Injectable()
export class TenantsService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService,
    @Inject(OAuthIntegrationRegistry)
    private readonly integrations: OAuthIntegrationRegistry
  ) {}

  async createTenant(input: {
    name?: string;
    status?: string;
    actor?: AdminAuditActor;
  }) {
    const status = input.status ? normalizeTenantStatus(input.status) : "ACTIVE";
    const integrations = this.integrations.list();
    const result = await this.prisma.$transaction(async (tx) => {
      const created = await tx.tenant.create({
        data: {
          name: input.name,
          status
        }
      });
      const integrationConfigs = integrations.map((integration) => ({
        tenantId: created.id,
        integrationKey: integration.integrationKey,
        providerKey: integration.providerKey,
        scopes: [...integration.defaultScopes]
      }));
      if (integrationConfigs.length > 0) {
        await tx.integrationConfig.createMany({
          data: integrationConfigs
        });
      }
      return { tenant: created, integrationConfigs };
    });

    await this.audit.write({
      tenantId: result.tenant.id,
      ...auditActor(input.actor),
      eventType: "tenant.created",
      metadata: {
        defaultIntegrations: result.integrationConfigs.map(
          (config) => config.integrationKey
        )
      }
    });

    return {
      id: result.tenant.id,
      name: result.tenant.name,
      status: result.tenant.status,
      integrationConfigs: result.integrationConfigs,
      createdAt: result.tenant.createdAt,
      updatedAt: result.tenant.updatedAt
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
        integrationConfigs: {
          orderBy: { integrationKey: "asc" }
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
      integrationConfigs: tenant.integrationConfigs.map((config) => ({
        tenantId: config.tenantId,
        integrationKey: config.integrationKey,
        providerKey: config.providerKey,
        scopes: config.scopes
      }))
    };
  }

  async updateTenant(input: {
    tenantId: string;
    name?: string | null;
    actor?: AdminAuditActor;
  }) {
    if (input.name === undefined) {
      throw new BadRequestException("name is required");
    }

    await this.requireTenant(input.tenantId);
    const updated = await this.prisma.tenant.update({
      where: { id: input.tenantId },
      data: { name: input.name },
      include: tenantDetailInclude
    });
    await this.audit.write({
      tenantId: input.tenantId,
      ...auditActor(input.actor),
      eventType: "tenant.updated",
      metadata: { name: updated.name }
    });

    return formatTenantDetail(updated);
  }

  async updateTenantStatus(input: {
    tenantId: string;
    status: string;
    actor?: AdminAuditActor;
  }) {
    const status = normalizeTenantStatus(input.status);
    await this.requireTenant(input.tenantId);
    const updated = await this.prisma.tenant.update({
      where: { id: input.tenantId },
      data: { status },
      include: tenantDetailInclude
    });
    await this.audit.write({
      tenantId: input.tenantId,
      ...auditActor(input.actor),
      eventType: "tenant.status_updated",
      metadata: { status }
    });

    return formatTenantDetail(updated);
  }

  async deleteTenant(input: { tenantId: string; actor?: AdminAuditActor }) {
    const tenant = await this.requireTenant(input.tenantId);
    await this.audit.write({
      tenantId: input.tenantId,
      ...auditActor(input.actor),
      eventType: "tenant.deleted",
      metadata: {
        tenantId: tenant.id,
        name: tenant.name,
        status: tenant.status
      }
    });
    await this.prisma.tenant.delete({
      where: { id: input.tenantId }
    });

    return {
      deleted: true,
      tenantId: input.tenantId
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

const tenantDetailInclude = {
  integrationConfigs: {
    orderBy: { integrationKey: "asc" as const }
  },
  _count: {
    select: {
      apiKeys: true,
      connections: true
    }
  }
};

function formatTenantDetail(tenant: {
  id: string;
  name: string | null;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  _count: {
    apiKeys: number;
    connections: number;
  };
  integrationConfigs: Array<{
    tenantId: string;
    integrationKey: string;
    providerKey: string;
    scopes: string[];
  }>;
}) {
  return {
    ...formatTenantSummary(tenant),
    integrationConfigs: tenant.integrationConfigs.map((config) => ({
      tenantId: config.tenantId,
      integrationKey: config.integrationKey,
      providerKey: config.providerKey,
      scopes: config.scopes
    }))
  };
}

function formatTenantSummary(tenant: {
  id: string;
  name: string | null;
  status: string;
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
    status: tenant.status,
    apiKeyCount: tenant._count.apiKeys,
    connectionCount: tenant._count.connections,
    createdAt: tenant.createdAt,
    updatedAt: tenant.updatedAt
  };
}

function normalizeTenantStatus(status: string): TenantStatus {
  if ((TENANT_STATUSES as readonly string[]).includes(status)) {
    return status as TenantStatus;
  }
  throw new BadRequestException("Tenant status is invalid");
}

function auditActor(actor: AdminAuditActor | undefined) {
  if (actor) {
    return {
      actorType: actor.actorType,
      actorId: actor.actorId
    };
  }
  return {
    actorType: "system",
    actorId: undefined
  };
}
