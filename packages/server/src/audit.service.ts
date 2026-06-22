import { Inject, Injectable } from "@nestjs/common";
import { redactSensitive } from "@oauth-vault/crypto";
import { Prisma } from "@prisma/client";
import { PrismaService } from "./prisma.service";

export interface AuditWriteInput {
  tenantId?: string;
  actorType?: string;
  actorId?: string;
  eventType: string;
  connectionId?: string;
  apiKeyId?: string;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class AuditService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async write(input: AuditWriteInput): Promise<void> {
    await this.prisma.auditEvent.create({
      data: {
        tenantId: input.tenantId,
        actorType: input.actorType,
        actorId: input.actorId,
        eventType: input.eventType,
        connectionId: input.connectionId,
        apiKeyId: input.apiKeyId,
        metadata: redactSensitive(input.metadata ?? {}) as Prisma.InputJsonValue
      }
    });
  }
}
