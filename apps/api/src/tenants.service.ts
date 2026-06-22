import { Injectable, NotFoundException } from "@nestjs/common";
import {
  DEFAULT_MICROSOFT_SCOPES,
  MICROSOFT_PROVIDER_KEY
} from "@oauth-vault/providers";
import { AuditService } from "./audit.service";
import { PrismaService } from "./prisma.service";

@Injectable()
export class TenantsService {
  constructor(
    private readonly prisma: PrismaService,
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

  async requireTenant(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException("Tenant not found");
    }
    return tenant;
  }
}
