import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import { AuditService, PrismaService } from "@oauth-vault/server";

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
    providerKey?: string;
  }) {
    const connections = await this.prisma.connection.findMany({
      where: {
        tenantId: input.tenantId,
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
      actorType: "api_key",
      actorId: input.apiKeyId,
      eventType: "connection.revoked",
      connectionId: input.connectionId,
      apiKeyId: input.apiKeyId,
      metadata: {
        providerKey: connection.providerKey,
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
