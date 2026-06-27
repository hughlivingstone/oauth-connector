import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Put,
  Query,
  Req,
  UseGuards
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse
} from "@nestjs/swagger";
import {
  adminAuditActor,
  type AdminAuthenticatedRequest,
  RequireAdminRole
} from "./admin-auth.types";
import { AdminGuard } from "./admin.guard";
import { ApiKeysService } from "./api-keys.service";
import {
  ListApiKeysResponseDto,
  ListConnectionsResponseDto,
  ListProvidersResponseDto,
  ListTenantsResponseDto,
  ProviderConfigResponseDto,
  ProviderScopesResponseDto,
  TenantDetailResponseDto,
  UpdateProviderConfigRequestDto
} from "./api-docs.dto";
import { ConnectionsService } from "./connections.service";
import { ADMIN_API_KEY_SECURITY, ADMIN_SESSION_COOKIE_SECURITY } from "./openapi";
import { ProviderConfigsService } from "./provider-configs.service";
import { TenantsService } from "./tenants.service";

@Controller()
@UseGuards(AdminGuard)
@RequireAdminRole("VIEWER")
@ApiTags("Provider Config")
@ApiSecurity(ADMIN_SESSION_COOKIE_SECURITY)
@ApiSecurity(ADMIN_API_KEY_SECURITY)
@ApiUnauthorizedResponse({ description: "Admin session cookie or API key required." })
export class AdminController {
  constructor(
    @Inject(ProviderConfigsService)
    private readonly providerConfigs: ProviderConfigsService,
    @Inject(TenantsService)
    private readonly tenants: TenantsService,
    @Inject(ApiKeysService)
    private readonly apiKeys: ApiKeysService,
    @Inject(ConnectionsService)
    private readonly connections: ConnectionsService
  ) {}

  @Get("/v1/admin/tenants")
  @ApiOperation({
    summary: "List tenants for the admin dashboard",
    description:
      "Read-only deployment admin endpoint for tenant discovery. Counts are metadata only and do not include API key secrets."
  })
  @ApiOkResponse({ type: ListTenantsResponseDto })
  async listTenants() {
    return this.tenants.listTenants();
  }

  @Get("/v1/admin/tenants/:tenantId")
  @ApiOperation({ summary: "Get tenant dashboard detail" })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiOkResponse({ type: TenantDetailResponseDto })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  async getTenant(@Param("tenantId") tenantId: string) {
    return this.tenants.getTenant({ tenantId });
  }

  @Get("/v1/admin/tenants/:tenantId/api-keys")
  @ApiOperation({
    summary: "List tenant API key metadata",
    description:
      "Returns API key metadata for dashboard management. Raw API key secrets and hashes are never returned."
  })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiOkResponse({ type: ListApiKeysResponseDto })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  async listApiKeys(@Param("tenantId") tenantId: string) {
    return this.apiKeys.listApiKeys({ tenantId });
  }

  @Get("/v1/admin/tenants/:tenantId/connections")
  @ApiOperation({ summary: "List tenant connections for the admin dashboard" })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiQuery({ name: "userId", required: false })
  @ApiQuery({ name: "providerKey", required: false, example: "microsoft" })
  @ApiOkResponse({ type: ListConnectionsResponseDto })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  async listConnections(
    @Param("tenantId") tenantId: string,
    @Query("userId") userId?: string,
    @Query("providerKey") providerKey?: string
  ) {
    await this.tenants.requireTenant(tenantId);
    return this.connections.listConnections({ tenantId, userId, providerKey });
  }

  @Get("/v1/admin/providers")
  @ApiOperation({ summary: "List supported providers" })
  @ApiOkResponse({ type: ListProvidersResponseDto })
  listProviders() {
    return this.providerConfigs.listProviders();
  }

  @Get("/v1/admin/providers/:providerKey/scopes")
  @ApiOperation({ summary: "List supported provider scopes" })
  @ApiParam({ name: "providerKey", example: "microsoft" })
  @ApiOkResponse({ type: ProviderScopesResponseDto })
  getProviderScopes(@Param("providerKey") providerKey: string) {
    return this.providerConfigs.getProviderScopes(providerKey);
  }

  @Get("/v1/admin/tenants/:tenantId/provider-configs/:providerKey")
  @ApiOperation({ summary: "Get a tenant provider config" })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiParam({ name: "providerKey", example: "microsoft" })
  @ApiOkResponse({ type: ProviderConfigResponseDto })
  @ApiBadRequestResponse({ description: "tenantId or providerKey is invalid." })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  async getProviderConfig(
    @Param("tenantId") tenantId: string,
    @Param("providerKey") providerKey: string
  ) {
    const config = await this.providerConfigs.getProviderConfig({ tenantId, providerKey });
    return {
      tenantId: config.tenantId,
      providerKey: config.providerKey,
      scopes: config.scopes
    };
  }

  @Put("/v1/admin/tenants/:tenantId/provider-configs/:providerKey")
  @RequireAdminRole("EDITOR")
  @ApiOperation({
    summary: "Update a tenant provider config",
    description:
      "Scopes are validated against the provider scope list. Newly requested scopes mark existing active connections for reconnect when needed."
  })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiParam({ name: "providerKey", example: "microsoft" })
  @ApiBody({ type: UpdateProviderConfigRequestDto })
  @ApiOkResponse({ type: ProviderConfigResponseDto })
  @ApiBadRequestResponse({ description: "tenantId, providerKey, or scopes are invalid." })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  async updateProviderConfig(
    @Req() request: AdminAuthenticatedRequest,
    @Param("tenantId") tenantId: string,
    @Param("providerKey") providerKey: string,
    @Body() body: UpdateProviderConfigRequestDto
  ) {
    const config = await this.providerConfigs.updateProviderConfig({
      tenantId,
      providerKey,
      scopes: body.scopes,
      actor: adminAuditActor(request.adminAuth)
    });
    return {
      tenantId: config.tenantId,
      providerKey: config.providerKey,
      scopes: config.scopes
    };
  }
}
