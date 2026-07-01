import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards
} from "@nestjs/common";
import { OAuthWebhookService } from "@oauth-vault/server";
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiCreatedResponse,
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
  AdminCreateTenantRequestDto,
  CONNECTION_STATUSES,
  ConnectionResponseDto,
  DeleteTenantResponseDto,
  ListAdminApiKeysResponseDto,
  ListAdminConnectionsResponseDto,
  ListApiKeysResponseDto,
  ListConnectionsResponseDto,
  ListIntegrationsResponseDto,
  ListTenantsResponseDto,
  ListWebhookDeliveriesResponseDto,
  OAuthWebhookConfigResponseDto,
  IntegrationConfigResponseDto,
  IntegrationScopesResponseDto,
  TestOAuthWebhookRequestDto,
  TenantDetailResponseDto,
  TenantResponseDto,
  UpdateTenantRequestDto,
  UpdateTenantStatusRequestDto,
  UpdateOAuthWebhookConfigRequestDto,
  UpdateIntegrationConfigRequestDto,
  WEBHOOK_DELIVERY_STATUSES,
  WebhookDeliveryActionResponseDto
} from "./api-docs.dto";
import { ConnectionsService } from "./connections.service";
import { IntegrationConfigsService } from "./integration-configs.service";
import { ADMIN_API_KEY_SECURITY, ADMIN_SESSION_COOKIE_SECURITY } from "./openapi";
import { TenantsService } from "./tenants.service";

@Controller()
@UseGuards(AdminGuard)
@RequireAdminRole("VIEWER")
@ApiTags("Integration Config")
@ApiSecurity(ADMIN_SESSION_COOKIE_SECURITY)
@ApiSecurity(ADMIN_API_KEY_SECURITY)
@ApiUnauthorizedResponse({ description: "Admin session cookie or API key required." })
export class AdminController {
  constructor(
    @Inject(IntegrationConfigsService)
    private readonly integrationConfigs: IntegrationConfigsService,
    @Inject(TenantsService)
    private readonly tenants: TenantsService,
    @Inject(ApiKeysService)
    private readonly apiKeys: ApiKeysService,
    @Inject(ConnectionsService)
    private readonly connections: ConnectionsService,
    @Inject(OAuthWebhookService)
    private readonly oauthWebhooks: OAuthWebhookService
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

  @Post("/v1/admin/tenants")
  @RequireAdminRole("EDITOR")
  @ApiOperation({ summary: "Create a tenant from the admin dashboard" })
  @ApiBody({ type: AdminCreateTenantRequestDto })
  @ApiCreatedResponse({ type: TenantResponseDto })
  @ApiBadRequestResponse({ description: "Tenant status is invalid." })
  async createAdminTenant(
    @Req() request: AdminAuthenticatedRequest,
    @Body() body: AdminCreateTenantRequestDto
  ) {
    return this.tenants.createTenant({
      name: body?.name,
      status: body?.status,
      actor: adminAuditActor(request.adminAuth)
    });
  }

  @Get("/v1/admin/connections")
  @ApiOperation({ summary: "List connections across tenants for the admin dashboard" })
  @ApiQuery({ name: "tenantId", required: false, format: "uuid" })
  @ApiQuery({ name: "integrationKey", required: false, example: "google-gmail" })
  @ApiQuery({ name: "providerKey", required: false, example: "google" })
  @ApiQuery({ name: "status", required: false, enum: CONNECTION_STATUSES })
  @ApiOkResponse({ type: ListAdminConnectionsResponseDto })
  @ApiBadRequestResponse({ description: "Connection status is invalid." })
  async listAdminConnections(
    @Query("tenantId") tenantId?: string,
    @Query("integrationKey") integrationKey?: string,
    @Query("providerKey") providerKey?: string,
    @Query("status") status?: string
  ) {
    return this.connections.listAdminConnections({
      tenantId,
      integrationKey,
      providerKey,
      status
    });
  }

  @Get("/v1/admin/api-keys")
  @ApiOperation({
    summary: "List API key metadata across tenants",
    description: "Raw API key secrets and hashes are never returned."
  })
  @ApiQuery({ name: "tenantId", required: false, format: "uuid" })
  @ApiOkResponse({ type: ListAdminApiKeysResponseDto })
  async listAdminApiKeys(@Query("tenantId") tenantId?: string) {
    return this.apiKeys.listAdminApiKeys({ tenantId });
  }

  @Get("/v1/admin/tenants/:tenantId")
  @ApiOperation({ summary: "Get tenant dashboard detail" })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiOkResponse({ type: TenantDetailResponseDto })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  async getTenant(@Param("tenantId") tenantId: string) {
    return this.tenants.getTenant({ tenantId });
  }

  @Put("/v1/admin/tenants/:tenantId")
  @RequireAdminRole("EDITOR")
  @ApiOperation({ summary: "Update tenant dashboard metadata" })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiBody({ type: UpdateTenantRequestDto })
  @ApiOkResponse({ type: TenantDetailResponseDto })
  @ApiBadRequestResponse({ description: "Tenant update input is invalid." })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  async updateTenant(
    @Req() request: AdminAuthenticatedRequest,
    @Param("tenantId") tenantId: string,
    @Body() body: UpdateTenantRequestDto
  ) {
    return this.tenants.updateTenant({
      tenantId,
      name: body?.name,
      actor: adminAuditActor(request.adminAuth)
    });
  }

  @Put("/v1/admin/tenants/:tenantId/status")
  @RequireAdminRole("EDITOR")
  @ApiOperation({ summary: "Update tenant status" })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiBody({ type: UpdateTenantStatusRequestDto })
  @ApiOkResponse({ type: TenantDetailResponseDto })
  @ApiBadRequestResponse({ description: "Tenant status is invalid." })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  async updateTenantStatus(
    @Req() request: AdminAuthenticatedRequest,
    @Param("tenantId") tenantId: string,
    @Body() body: UpdateTenantStatusRequestDto
  ) {
    return this.tenants.updateTenantStatus({
      tenantId,
      status: body?.status,
      actor: adminAuditActor(request.adminAuth)
    });
  }

  @Delete("/v1/admin/tenants/:tenantId")
  @RequireAdminRole("ADMIN")
  @ApiOperation({ summary: "Delete a tenant" })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiOkResponse({ type: DeleteTenantResponseDto })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  async deleteTenant(
    @Req() request: AdminAuthenticatedRequest,
    @Param("tenantId") tenantId: string
  ) {
    return this.tenants.deleteTenant({
      tenantId,
      actor: adminAuditActor(request.adminAuth)
    });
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
  @ApiQuery({ name: "integrationKey", required: false, example: "google-gmail" })
  @ApiQuery({ name: "providerKey", required: false, example: "google" })
  @ApiOkResponse({ type: ListConnectionsResponseDto })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  async listConnections(
    @Param("tenantId") tenantId: string,
    @Query("userId") userId?: string,
    @Query("integrationKey") integrationKey?: string,
    @Query("providerKey") providerKey?: string
  ) {
    await this.tenants.requireTenant(tenantId);
    return this.connections.listConnections({
      tenantId,
      userId,
      integrationKey,
      providerKey
    });
  }

  @Delete("/v1/admin/tenants/:tenantId/connections/:connectionId")
  @RequireAdminRole("EDITOR")
  @ApiOperation({ summary: "Revoke a tenant connection as an admin" })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiParam({ name: "connectionId", format: "uuid" })
  @ApiOkResponse({ type: ConnectionResponseDto })
  @ApiNotFoundResponse({ description: "Connection not found." })
  async revokeAdminConnection(
    @Req() request: AdminAuthenticatedRequest,
    @Param("tenantId") tenantId: string,
    @Param("connectionId") connectionId: string
  ) {
    return this.connections.revokeConnection({
      tenantId,
      connectionId,
      actor: adminAuditActor(request.adminAuth)
    });
  }

  @Get("/v1/admin/integrations")
  @ApiOperation({ summary: "List supported integrations" })
  @ApiOkResponse({ type: ListIntegrationsResponseDto })
  listIntegrations() {
    return this.integrationConfigs.listIntegrations();
  }

  @Get("/v1/admin/integrations/:integrationKey/scopes")
  @ApiOperation({ summary: "List supported integration scopes" })
  @ApiParam({ name: "integrationKey", example: "google-gmail" })
  @ApiOkResponse({ type: IntegrationScopesResponseDto })
  getIntegrationScopes(@Param("integrationKey") integrationKey: string) {
    return this.integrationConfigs.getIntegrationScopes(integrationKey);
  }

  @Get("/v1/admin/tenants/:tenantId/integration-configs/:integrationKey")
  @ApiOperation({ summary: "Get a tenant integration config" })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiParam({ name: "integrationKey", example: "google-gmail" })
  @ApiOkResponse({ type: IntegrationConfigResponseDto })
  @ApiBadRequestResponse({ description: "tenantId or integrationKey is invalid." })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  async getIntegrationConfig(
    @Param("tenantId") tenantId: string,
    @Param("integrationKey") integrationKey: string
  ) {
    const config = await this.integrationConfigs.getIntegrationConfig({
      tenantId,
      integrationKey
    });
    return {
      tenantId: config.tenantId,
      integrationKey: config.integrationKey,
      providerKey: config.providerKey,
      scopes: config.scopes
    };
  }

  @Put("/v1/admin/tenants/:tenantId/integration-configs/:integrationKey")
  @RequireAdminRole("EDITOR")
  @ApiOperation({
    summary: "Update a tenant integration config",
    description:
      "Scopes are validated against the integration scope list. Newly requested scopes mark existing active connections for reconnect when needed."
  })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiParam({ name: "integrationKey", example: "slack" })
  @ApiBody({ type: UpdateIntegrationConfigRequestDto })
  @ApiOkResponse({ type: IntegrationConfigResponseDto })
  @ApiBadRequestResponse({ description: "tenantId, integrationKey, or scopes are invalid." })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  async updateIntegrationConfig(
    @Req() request: AdminAuthenticatedRequest,
    @Param("tenantId") tenantId: string,
    @Param("integrationKey") integrationKey: string,
    @Body() body: UpdateIntegrationConfigRequestDto
  ) {
    const config = await this.integrationConfigs.updateIntegrationConfig({
      tenantId,
      integrationKey,
      scopes: body.scopes,
      actor: adminAuditActor(request.adminAuth)
    });
    return {
      tenantId: config.tenantId,
      integrationKey: config.integrationKey,
      providerKey: config.providerKey,
      scopes: config.scopes
    };
  }

  @Get("/v1/admin/tenants/:tenantId/oauth-webhook")
  @ApiOperation({ summary: "Get a tenant OAuth completion webhook config" })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiOkResponse({ type: OAuthWebhookConfigResponseDto })
  @ApiNotFoundResponse({ description: "Tenant or OAuth webhook config not found." })
  async getOAuthWebhookConfig(@Param("tenantId") tenantId: string) {
    return this.oauthWebhooks.getConfig({ tenantId });
  }

  @Put("/v1/admin/tenants/:tenantId/oauth-webhook")
  @RequireAdminRole("EDITOR")
  @ApiOperation({
    summary: "Create or update a tenant OAuth completion webhook config",
    description:
      "The signing secret is generated by OAuth Vault and returned only when the config is first created."
  })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiBody({ type: UpdateOAuthWebhookConfigRequestDto })
  @ApiOkResponse({ type: OAuthWebhookConfigResponseDto })
  @ApiBadRequestResponse({ description: "Webhook URL is invalid." })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  async updateOAuthWebhookConfig(
    @Req() request: AdminAuthenticatedRequest,
    @Param("tenantId") tenantId: string,
    @Body() body: UpdateOAuthWebhookConfigRequestDto
  ) {
    return this.oauthWebhooks.upsertConfig({
      tenantId,
      url: body.url,
      enabled: body.enabled,
      actor: adminAuditActor(request.adminAuth)
    });
  }

  @Post("/v1/admin/tenants/:tenantId/oauth-webhook/rotate-secret")
  @RequireAdminRole("EDITOR")
  @ApiOperation({
    summary: "Rotate a tenant OAuth completion webhook signing secret",
    description: "Returns the new signing secret once. Existing secrets are not returned."
  })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiOkResponse({ type: OAuthWebhookConfigResponseDto })
  @ApiNotFoundResponse({ description: "OAuth webhook config not found." })
  async rotateOAuthWebhookSecret(
    @Req() request: AdminAuthenticatedRequest,
    @Param("tenantId") tenantId: string
  ) {
    return this.oauthWebhooks.rotateSecret({
      tenantId,
      actor: adminAuditActor(request.adminAuth)
    });
  }

  @Delete("/v1/admin/tenants/:tenantId/oauth-webhook")
  @RequireAdminRole("EDITOR")
  @ApiOperation({ summary: "Disable a tenant OAuth completion webhook config" })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiOkResponse({ type: OAuthWebhookConfigResponseDto })
  @ApiNotFoundResponse({ description: "OAuth webhook config not found." })
  async disableOAuthWebhookConfig(
    @Req() request: AdminAuthenticatedRequest,
    @Param("tenantId") tenantId: string
  ) {
    return this.oauthWebhooks.disableConfig({
      tenantId,
      actor: adminAuditActor(request.adminAuth)
    });
  }

  @Get("/v1/admin/tenants/:tenantId/oauth-webhook/deliveries")
  @ApiOperation({ summary: "List recent OAuth webhook deliveries for a tenant" })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiQuery({ name: "status", required: false, enum: WEBHOOK_DELIVERY_STATUSES })
  @ApiQuery({ name: "limit", required: false, example: 25 })
  @ApiOkResponse({ type: ListWebhookDeliveriesResponseDto })
  @ApiBadRequestResponse({ description: "Webhook delivery status or limit is invalid." })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  async listOAuthWebhookDeliveries(
    @Param("tenantId") tenantId: string,
    @Query("status") status?: string,
    @Query("limit") limit?: string
  ) {
    return this.oauthWebhooks.listDeliveries({
      tenantId,
      status,
      limit: parseOptionalInteger(limit)
    });
  }

  @Post("/v1/admin/tenants/:tenantId/oauth-webhook/test")
  @RequireAdminRole("EDITOR")
  @ApiOperation({ summary: "Enqueue or send a test OAuth webhook event" })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiBody({ type: TestOAuthWebhookRequestDto })
  @ApiCreatedResponse({ type: WebhookDeliveryActionResponseDto })
  @ApiBadRequestResponse({ description: "OAuth webhook config is disabled or missing." })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  async enqueueOAuthWebhookTestEvent(
    @Req() request: AdminAuthenticatedRequest,
    @Param("tenantId") tenantId: string,
    @Body() body: TestOAuthWebhookRequestDto
  ) {
    return this.oauthWebhooks.enqueueTestEvent({
      tenantId,
      sendNow: body?.sendNow,
      actor: adminAuditActor(request.adminAuth)
    });
  }

  @Post("/v1/admin/tenants/:tenantId/oauth-webhook/deliveries/:deliveryId/retry")
  @RequireAdminRole("EDITOR")
  @ApiOperation({ summary: "Retry a failed OAuth webhook delivery" })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiParam({ name: "deliveryId", format: "uuid" })
  @ApiBody({ type: TestOAuthWebhookRequestDto })
  @ApiOkResponse({ type: WebhookDeliveryActionResponseDto })
  @ApiBadRequestResponse({ description: "Only failed webhook deliveries can be retried." })
  @ApiNotFoundResponse({ description: "Tenant or webhook delivery not found." })
  async retryOAuthWebhookDelivery(
    @Req() request: AdminAuthenticatedRequest,
    @Param("tenantId") tenantId: string,
    @Param("deliveryId") deliveryId: string,
    @Body() body: TestOAuthWebhookRequestDto
  ) {
    return this.oauthWebhooks.retryFailedDelivery({
      tenantId,
      deliveryId,
      sendNow: body?.sendNow,
      actor: adminAuditActor(request.adminAuth)
    });
  }
}

function parseOptionalInteger(value: string | undefined): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  return Number(value);
}
