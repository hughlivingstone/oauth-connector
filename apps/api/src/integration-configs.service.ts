import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  AuditService,
  OAuthIntegration,
  OAuthIntegrationRegistry,
  PrismaService
} from "@oauth-vault/server";
import type { AdminAuditActor } from "./admin-auth.types";

@Injectable()
export class IntegrationConfigsService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService,
    @Inject(OAuthIntegrationRegistry)
    private readonly integrations: OAuthIntegrationRegistry
  ) {}

  listIntegrations() {
    return {
      integrations: this.integrations.list().map(formatIntegrationMetadata)
    };
  }

  getIntegrationScopes(integrationKey: string) {
    return formatIntegrationScopes(this.integrations.getOrThrow(integrationKey));
  }

  async getIntegrationConfig(input: { tenantId: string; integrationKey: string }) {
    await this.requireTenant(input.tenantId);
    const integration = this.integrations.getOrThrow(input.integrationKey);
    return this.prisma.integrationConfig.upsert({
      where: {
        tenantId_integrationKey: {
          tenantId: input.tenantId,
          integrationKey: integration.integrationKey
        }
      },
      create: {
        tenantId: input.tenantId,
        integrationKey: integration.integrationKey,
        providerKey: integration.providerKey,
        scopes: [...integration.defaultScopes]
      },
      update: {}
    });
  }

  async updateIntegrationConfig(input: {
    tenantId: string;
    integrationKey: string;
    scopes: string[];
    actor?: AdminAuditActor;
  }) {
    await this.requireTenant(input.tenantId);
    const integration = this.integrations.getOrThrow(input.integrationKey);
    if (!Array.isArray(input.scopes)) {
      throw new BadRequestException("scopes must be an array");
    }
    let scopes: string[];
    try {
      scopes = integration.validateConfigScopes(input.scopes);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : "Unsupported integration scope"
      );
    }

    const oldConfig = await this.getIntegrationConfig({
      tenantId: input.tenantId,
      integrationKey: integration.integrationKey
    });
    const updated = await this.prisma.integrationConfig.update({
      where: {
        tenantId_integrationKey: {
          tenantId: input.tenantId,
          integrationKey: integration.integrationKey
        }
      },
      data: {
        providerKey: integration.providerKey,
        scopes
      }
    });

    const newlyRequestedScopes = scopes.filter((scope) => !oldConfig.scopes.includes(scope));
    let markedConnections = 0;
    if (newlyRequestedScopes.length > 0) {
      const result = await this.prisma.connection.updateMany({
        where: {
          tenantId: input.tenantId,
          integrationKey: integration.integrationKey,
          status: "ACTIVE",
          NOT: {
            grantedScopes: {
              hasEvery: scopes
            }
          }
        },
        data: {
          scopeUpdateAvailable: true
        }
      });
      markedConnections = result.count;
    }

    await this.audit.write({
      tenantId: input.tenantId,
      ...auditActor(input.actor),
      eventType: "integration_config.updated",
      metadata: {
        integrationKey: integration.integrationKey,
        providerKey: integration.providerKey,
        oldScopes: oldConfig.scopes,
        newScopes: scopes,
        markedConnections
      }
    });

    if (markedConnections > 0) {
      await this.audit.write({
        tenantId: input.tenantId,
        ...auditActor(input.actor),
        eventType: "connection.scope_update_available",
        metadata: {
          integrationKey: integration.integrationKey,
          providerKey: integration.providerKey,
          newlyRequestedScopes,
          markedConnections
        }
      });
    }

    return updated;
  }

  private async requireTenant(tenantId: string): Promise<void> {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException("Tenant not found");
    }
  }
}

function formatIntegrationMetadata(integration: OAuthIntegration) {
  return {
    integrationKey: integration.integrationKey,
    providerKey: integration.providerKey,
    displayName: integration.displayName,
    providerDisplayName: integration.providerDisplayName,
    baselineScopes: [...integration.baselineScopes],
    defaultScopes: [...integration.defaultScopes],
    supportedScopes: [...integration.supportedScopes],
    capabilities: [...integration.capabilities],
    refreshMode: integration.refreshMode
  };
}

function formatIntegrationScopes(integration: OAuthIntegration) {
  return {
    ...formatIntegrationMetadata(integration),
    scopeMetadata: integration.scopeMetadata.map((scope) => ({ ...scope }))
  };
}

function auditActor(actor: AdminAuditActor | undefined) {
  if (actor) {
    return {
      actorType: actor.actorType,
      actorId: actor.actorId
    };
  }
  return {
    actorType: "admin_key"
  };
}
