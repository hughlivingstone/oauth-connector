import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException
} from "@nestjs/common";
import { AuditService, PrismaService } from "@oauth-vault/server";
import type { AdminAuditActor } from "./admin-auth.types";

const CONNECTION_STATUSES = [
  "ACTIVE",
  "REFRESH_FAILED_RETRYABLE",
  "RECONNECT_REQUIRED",
  "REVOKED",
  "DELETED"
] as const;
type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

@Injectable()
export class ConnectionsService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService
  ) {}

  async listConnections(input: {
    tenantId: string;
    userId?: string;
    integrationKey?: string;
    providerKey?: string;
  }) {
    const connections = await this.prisma.connection.findMany({
      where: {
        tenantId: input.tenantId,
        integrationKey: input.integrationKey,
        providerKey: input.providerKey,
        user: input.userId
          ? {
              externalId: input.userId
            }
          : undefined
      },
      include: {
        user: true
      },
      orderBy: {
        createdAt: "desc"
      }
    });

    return {
      connections: connections.map((connection) => ({
        id: connection.id,
        tenantId: connection.tenantId,
        userId: connection.user.externalId,
        integrationKey: connection.integrationKey,
        providerKey: connection.providerKey,
        providerAccountId: connection.providerAccountId,
        displayName: connection.displayName,
        grantedScopes: connection.grantedScopes,
        status: connection.status,
        scopeUpdateAvailable: connection.scopeUpdateAvailable,
        expiresAt: connection.expiresAt,
        refreshAfter: connection.refreshAfter,
        reconnectRequiredAt: connection.reconnectRequiredAt,
        createdAt: connection.createdAt,
        updatedAt: connection.updatedAt
      }))
    };
  }

  async listAdminConnections(input: {
    tenantId?: string;
    integrationKey?: string;
    providerKey?: string;
    status?: string;
  }) {
    const status = input.status ? normalizeConnectionStatus(input.status) : undefined;
    const connections = await this.prisma.connection.findMany({
      where: {
        tenantId: input.tenantId,
        integrationKey: input.integrationKey,
        providerKey: input.providerKey,
        status
      },
      include: {
        user: true,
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
      connections: connections.map((connection) => ({
        ...formatConnection(connection),
        tenantName: connection.tenant.name
      }))
    };
  }

  async getConnection(input: { tenantId: string; connectionId: string }) {
    const connection = await this.prisma.connection.findFirst({
      where: {
        id: input.connectionId,
        tenantId: input.tenantId
      },
      include: { user: true }
    });
    if (!connection) {
      throw new NotFoundException("Connection not found");
    }
    return formatConnection(connection);
  }

  async revokeConnection(input: {
    tenantId: string;
    connectionId: string;
    apiKeyId?: string;
    actor?: AdminAuditActor;
  }) {
    const connection = await this.prisma.connection.findFirst({
      where: {
        id: input.connectionId,
        tenantId: input.tenantId
      },
      include: { user: true }
    });
    if (!connection) {
      throw new NotFoundException("Connection not found");
    }

    const revoked = await this.prisma.connection.update({
      where: { id: connection.id },
      data: { status: "REVOKED" },
      include: { user: true }
    });
    await this.audit.write({
      tenantId: input.tenantId,
      ...revokeAuditActor(input),
      eventType: "connection.revoked",
      connectionId: input.connectionId,
      apiKeyId: input.apiKeyId,
      metadata: {
        providerKey: connection.providerKey,
        integrationKey: connection.integrationKey,
        userId: connection.user.externalId
      }
    });

    return formatConnection(revoked);
  }
}

function formatConnection(connection: {
  id: string;
  tenantId: string;
  user: { externalId: string };
  providerKey: string;
  integrationKey: string;
  providerAccountId: string | null;
  displayName: string | null;
  grantedScopes: string[];
  status: string;
  scopeUpdateAvailable: boolean;
  expiresAt: Date | null;
  refreshAfter: Date | null;
  reconnectRequiredAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: connection.id,
    tenantId: connection.tenantId,
    userId: connection.user.externalId,
    integrationKey: connection.integrationKey,
    providerKey: connection.providerKey,
    providerAccountId: connection.providerAccountId,
    displayName: connection.displayName,
    grantedScopes: connection.grantedScopes,
    status: connection.status,
    scopeUpdateAvailable: connection.scopeUpdateAvailable,
    expiresAt: connection.expiresAt,
    refreshAfter: connection.refreshAfter,
    reconnectRequiredAt: connection.reconnectRequiredAt,
    createdAt: connection.createdAt,
    updatedAt: connection.updatedAt
  };
}

function normalizeConnectionStatus(status: string): ConnectionStatus {
  if ((CONNECTION_STATUSES as readonly string[]).includes(status)) {
    return status as ConnectionStatus;
  }
  throw new BadRequestException("Connection status is invalid");
}

function revokeAuditActor(input: {
  apiKeyId?: string;
  actor?: AdminAuditActor;
}) {
  if (input.actor) {
    return {
      actorType: input.actor.actorType,
      actorId: input.actor.actorId
    };
  }
  return {
    actorType: "api_key",
    actorId: input.apiKeyId
  };
}
