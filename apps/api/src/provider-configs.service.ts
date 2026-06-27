import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import {
  AuditService,
  OAuthProvider,
  OAuthProviderRegistry,
  PrismaService
} from "@oauth-vault/server";
import type { AdminAuditActor } from "./admin-auth.types";

@Injectable()
export class ProviderConfigsService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService,
    @Inject(OAuthProviderRegistry)
    private readonly providers: OAuthProviderRegistry
  ) {}

  listProviders() {
    return {
      providers: this.providers.list().map(formatProviderMetadata)
    };
  }

  getProviderScopes(providerKey: string) {
    return formatProviderScopes(this.providers.getOrThrow(providerKey));
  }

  async getProviderConfig(input: { tenantId: string; providerKey: string }) {
    await this.requireTenant(input.tenantId);
    const provider = this.providers.getOrThrow(input.providerKey);
    return this.prisma.providerConfig.upsert({
      where: {
        tenantId_providerKey: {
          tenantId: input.tenantId,
          providerKey: provider.key
        }
      },
      create: {
        tenantId: input.tenantId,
        providerKey: provider.key,
        scopes: [...provider.defaultScopes]
      },
      update: {}
    });
  }

  async updateProviderConfig(input: {
    tenantId: string;
    providerKey: string;
    scopes: string[];
    actor?: AdminAuditActor;
  }) {
    await this.requireTenant(input.tenantId);
    const provider = this.providers.getOrThrow(input.providerKey);
    if (!Array.isArray(input.scopes)) {
      throw new BadRequestException("scopes must be an array");
    }
    let scopes: string[];
    try {
      scopes = provider.validateConfigScopes(input.scopes);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : "Unsupported provider scope"
      );
    }

    const oldConfig = await this.getProviderConfig({
      tenantId: input.tenantId,
      providerKey: provider.key
    });
    const updated = await this.prisma.providerConfig.update({
      where: {
        tenantId_providerKey: {
          tenantId: input.tenantId,
          providerKey: provider.key
        }
      },
      data: { scopes }
    });

    const newlyRequestedScopes = scopes.filter((scope) => !oldConfig.scopes.includes(scope));
    let markedConnections = 0;
    if (newlyRequestedScopes.length > 0) {
      const result = await this.prisma.connection.updateMany({
        where: {
          tenantId: input.tenantId,
          providerKey: provider.key,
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
      eventType: "provider_config.updated",
      metadata: {
        providerKey: provider.key,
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
          providerKey: provider.key,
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

function formatProviderMetadata(provider: OAuthProvider) {
  return {
    providerKey: provider.key,
    displayName: provider.displayName,
    baselineScopes: [...provider.baselineScopes],
    defaultScopes: [...provider.defaultScopes],
    supportedScopes: [...provider.supportedScopes],
    capabilities: [...provider.capabilities],
    refreshMode: provider.refreshMode
  };
}

function formatProviderScopes(provider: OAuthProvider) {
  return {
    ...formatProviderMetadata(provider),
    scopeMetadata: provider.scopeMetadata.map((scope) => ({ ...scope }))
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
