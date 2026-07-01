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
import {
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse
} from "@nestjs/swagger";
import { ConnectionResponseDto, ListConnectionsResponseDto } from "./api-docs.dto";
import { ConnectionsService } from "./connections.service";
import { TENANT_API_KEY_SECURITY } from "./openapi";
import { TenantAuthGuard, TenantAuthenticatedRequest } from "./tenant-auth.guard";

@Controller()
@ApiTags("Connections")
@ApiBearerAuth(TENANT_API_KEY_SECURITY)
@ApiUnauthorizedResponse({ description: "Tenant API key required." })
export class ConnectionsController {
  constructor(
    @Inject(ConnectionsService)
    private readonly connections: ConnectionsService
  ) {}

  @Get("/v1/connections")
  @UseGuards(TenantAuthGuard)
  @ApiOperation({ summary: "List tenant connections" })
  @ApiQuery({ name: "userId", required: false })
  @ApiQuery({ name: "integrationKey", required: false, example: "google-gmail" })
  @ApiQuery({ name: "providerKey", required: false, example: "slack" })
  @ApiOkResponse({ type: ListConnectionsResponseDto })
  async listConnections(
    @Req() request: TenantAuthenticatedRequest,
    @Query("userId") userId?: string,
    @Query("integrationKey") integrationKey?: string,
    @Query("providerKey") providerKey?: string
  ) {
    return this.connections.listConnections({
      tenantId: request.tenantAuth.tenantId,
      userId,
      integrationKey,
      providerKey
    });
  }

  @Get("/v1/connections/:connectionId")
  @UseGuards(TenantAuthGuard)
  @ApiOperation({ summary: "Get a tenant connection" })
  @ApiParam({ name: "connectionId", format: "uuid" })
  @ApiOkResponse({ type: ConnectionResponseDto })
  @ApiNotFoundResponse({ description: "Connection not found." })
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
  @ApiOperation({ summary: "Revoke a tenant connection" })
  @ApiParam({ name: "connectionId", format: "uuid" })
  @ApiOkResponse({ type: ConnectionResponseDto })
  @ApiNotFoundResponse({ description: "Connection not found." })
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
