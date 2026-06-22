import {
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Query,
  Req,
  UseGuards
} from "@nestjs/common";
import { ConnectionsService } from "./connections.service";
import { TenantAuthGuard, TenantAuthenticatedRequest } from "./tenant-auth.guard";

@Controller()
export class ConnectionsController {
  constructor(
    @Inject(ConnectionsService)
    private readonly connections: ConnectionsService
  ) {}

  @Get("/v1/connections")
  @UseGuards(TenantAuthGuard)
  async listConnections(
    @Req() request: TenantAuthenticatedRequest,
    @Query("userId") userId?: string,
    @Query("providerKey") providerKey?: string
  ) {
    return this.connections.listConnections({
      tenantId: request.tenantAuth.tenantId,
      userId,
      providerKey
    });
  }

  @Get("/v1/connections/:connectionId")
  @UseGuards(TenantAuthGuard)
  async getConnection(
    @Req() request: TenantAuthenticatedRequest,
    @Param("connectionId") connectionId: string
  ) {
    return this.connections.getConnection({
      tenantId: request.tenantAuth.tenantId,
      connectionId
    });
  }

  @Delete("/v1/connections/:connectionId")
  @UseGuards(TenantAuthGuard)
  async revokeConnection(
    @Req() request: TenantAuthenticatedRequest,
    @Param("connectionId") connectionId: string
  ) {
    return this.connections.revokeConnection({
      tenantId: request.tenantAuth.tenantId,
      connectionId,
      apiKeyId: request.tenantAuth.apiKeyId
    });
  }
}
