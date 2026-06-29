import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { AuditService, PrismaService } from "@oauth-vault/server";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { AdminAuditActor } from "./admin-auth.types";

export interface CreatedApiKey {
  id: string;
  tenantId: string;
  prefix: string;
  apiKey: string;
}

export interface AuthenticatedApiKey {
  apiKeyId: string;
  tenantId: string;
  prefix: string;
}

@Injectable()
export class ApiKeysService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService
  ) {}

  async createApiKey(input: {
    tenantId: string;
    name?: string;
    actor?: AdminAuditActor;
  }): Promise<CreatedApiKey> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: input.tenantId }
    });
    if (!tenant) {
      throw new NotFoundException("Tenant not found");
    }

    const prefix = base64Url(randomBytes(9));
    const secret = base64Url(randomBytes(32));
    const apiKey = `vault_${prefix}_${secret}`;
    const created = await this.prisma.apiKey.create({
      data: {
        tenantId: input.tenantId,
        name: input.name,
        prefix,
        keyHash: hashApiKey(apiKey)
      }
    });

    await this.audit.write({
      tenantId: input.tenantId,
      ...auditActor(input.actor, input.tenantId),
      eventType: "api_key.created",
      apiKeyId: created.id,
      metadata: { prefix }
    });

    return {
      id: created.id,
      tenantId: created.tenantId,
      prefix,
      apiKey
    };
  }

  async listApiKeys(input: { tenantId: string }) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: input.tenantId }
    });
    if (!tenant) {
      throw new NotFoundException("Tenant not found");
    }

    const apiKeys = await this.prisma.apiKey.findMany({
      where: { tenantId: input.tenantId },
      select: {
        id: true,
        tenantId: true,
        name: true,
        prefix: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        lastUsedAt: true,
        revokedAt: true
      },
      orderBy: {
        createdAt: "desc"
      }
    });

    return {
      apiKeys: apiKeys.map((apiKey) => ({
        id: apiKey.id,
        tenantId: apiKey.tenantId,
        name: apiKey.name,
        prefix: apiKey.prefix,
        status: apiKey.status,
        createdAt: apiKey.createdAt,
        updatedAt: apiKey.updatedAt,
        lastUsedAt: apiKey.lastUsedAt,
        revokedAt: apiKey.revokedAt
      }))
    };
  }

  async listAdminApiKeys(input: { tenantId?: string } = {}) {
    const apiKeys = await this.prisma.apiKey.findMany({
      where: {
        tenantId: input.tenantId
      },
      select: {
        id: true,
        tenantId: true,
        name: true,
        prefix: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        lastUsedAt: true,
        revokedAt: true,
        tenant: {
          select: {
            name: true
          }
        }
      },
      orderBy: {
        createdAt: "desc"
      }
    });

    return {
      apiKeys: apiKeys.map((apiKey) => ({
        id: apiKey.id,
        tenantId: apiKey.tenantId,
        tenantName: apiKey.tenant.name,
        name: apiKey.name,
        prefix: apiKey.prefix,
        status: apiKey.status,
        createdAt: apiKey.createdAt,
        updatedAt: apiKey.updatedAt,
        lastUsedAt: apiKey.lastUsedAt,
        revokedAt: apiKey.revokedAt
      }))
    };
  }

  async authenticate(rawKey: string): Promise<AuthenticatedApiKey | null> {
    const prefix = parseApiKeyPrefix(rawKey);
    if (!prefix) {
      return null;
    }

    const apiKey = await this.prisma.apiKey.findUnique({
      where: { prefix },
      include: {
        tenant: {
          select: {
            status: true
          }
        }
      }
    });
    if (!apiKey || apiKey.status !== "ACTIVE" || apiKey.tenant.status !== "ACTIVE") {
      return null;
    }

    if (!constantTimeEqual(apiKey.keyHash, hashApiKey(rawKey))) {
      return null;
    }

    await this.prisma.apiKey.update({
      where: { id: apiKey.id },
      data: { lastUsedAt: new Date() }
    });
    await this.audit.write({
      tenantId: apiKey.tenantId,
      actorType: "api_key",
      actorId: apiKey.id,
      eventType: "api_key.used",
      apiKeyId: apiKey.id,
      metadata: { prefix }
    });

    return {
      apiKeyId: apiKey.id,
      tenantId: apiKey.tenantId,
      prefix
    };
  }

  async revokeApiKey(input: {
    apiKeyId: string;
    tenantId?: string;
    actor?: AdminAuditActor;
  }): Promise<void> {
    const apiKey = await this.prisma.apiKey.findUnique({
      where: { id: input.apiKeyId }
    });
    if (!apiKey || (input.tenantId && apiKey.tenantId !== input.tenantId)) {
      throw new NotFoundException("API key not found");
    }

    await this.prisma.apiKey.update({
      where: { id: apiKey.id },
      data: {
        status: "REVOKED",
        revokedAt: new Date()
      }
    });
    await this.audit.write({
      tenantId: apiKey.tenantId,
      ...auditActor(input.actor, apiKey.tenantId),
      eventType: "api_key.revoked",
      apiKeyId: apiKey.id,
      metadata: { prefix: apiKey.prefix }
    });
  }
}

function auditActor(actor: AdminAuditActor | undefined, tenantId: string) {
  if (actor) {
    return {
      actorType: actor.actorType,
      actorId: actor.actorId
    };
  }
  return {
    actorType: "tenant",
    actorId: tenantId
  };
}

export function hashApiKey(rawKey: string): string {
  return createHash("sha256").update(rawKey).digest("hex");
}

export function parseApiKeyPrefix(rawKey: string): string | null {
  const match = /^vault_([A-Za-z0-9_-]{12})_[A-Za-z0-9_-]+$/.exec(rawKey);
  return match?.[1] ?? null;
}

function constantTimeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, "utf8");
  const rightBuffer = Buffer.from(right, "utf8");
  return (
    leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
  );
}

function base64Url(bytes: Buffer): string {
  return bytes
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}
