import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { AuditService, PrismaService } from "@oauth-vault/server";
import {
  DEFAULT_MICROSOFT_SCOPES,
  MICROSOFT_PROVIDER_KEY,
  validateMicrosoftScopes
} from "@oauth-vault/providers";

@Injectable()
export class ProviderConfigsService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService
  ) {}

  async getMicrosoftConfig(tenantId: string) {
    await this.requireTenant(tenantId);
    return this.prisma.providerConfig.upsert({
      where: {
        tenantId_providerKey: {
          tenantId,
          providerKey: MICROSOFT_PROVIDER_KEY
        }
      },
      create: {
        tenantId,
        providerKey: MICROSOFT_PROVIDER_KEY,
        scopes: [...DEFAULT_MICROSOFT_SCOPES]
      },
      update: {}
    });
  }

  async updateMicrosoftConfig(input: { tenantId: string; scopes: string[] }) {
    await this.requireTenant(input.tenantId);
    if (!Array.isArray(input.scopes)) {
      throw new BadRequestException("scopes must be an array");
    }
    let scopes: string[];
    try {
      scopes = validateMicrosoftScopes(input.scopes);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : "Unsupported Microsoft scope"
      );
    }

    const oldConfig = await this.getMicrosoftConfig(input.tenantId);
    const updated = await this.prisma.providerConfig.update({
      where: {
        tenantId_providerKey: {
          tenantId: input.tenantId,
          providerKey: MICROSOFT_PROVIDER_KEY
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
          providerKey: MICROSOFT_PROVIDER_KEY,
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
      actorType: "admin",
      eventType: "provider_config.updated",
      metadata: {
        providerKey: MICROSOFT_PROVIDER_KEY,
        oldScopes: oldConfig.scopes,
        newScopes: scopes,
        markedConnections
      }
    });

    if (markedConnections > 0) {
      await this.audit.write({
        tenantId: input.tenantId,
        actorType: "admin",
        eventType: "connection.scope_update_available",
        metadata: {
          providerKey: MICROSOFT_PROVIDER_KEY,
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
