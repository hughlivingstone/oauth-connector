import { Body, Controller, Delete, Inject, Param, Post, UseGuards } from "@nestjs/common";
import {
  ApiBody,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse
} from "@nestjs/swagger";
import { AdminGuard } from "./admin.guard";
import {
  CreatedApiKeyResponseDto,
  CreateApiKeyRequestDto,
  RevokeApiKeyResponseDto
} from "./api-docs.dto";
import { ApiKeysService } from "./api-keys.service";
import { ADMIN_API_KEY_SECURITY } from "./openapi";

@Controller()
@ApiTags("API Keys")
@ApiSecurity(ADMIN_API_KEY_SECURITY)
@ApiUnauthorizedResponse({ description: "Admin API key required." })
export class ApiKeysController {
  constructor(@Inject(ApiKeysService) private readonly apiKeys: ApiKeysService) {}

  @Post("/v1/tenants/:tenantId/api-keys")
  @UseGuards(AdminGuard)
  @ApiOperation({
    summary: "Create a tenant API key",
    description:
      "Returns the bearer API key once. Store the returned apiKey and use it on tenant routes as Authorization: Bearer <apiKey>."
  })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiBody({ type: CreateApiKeyRequestDto })
  @ApiCreatedResponse({ type: CreatedApiKeyResponseDto })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  async createApiKey(
    @Param("tenantId") tenantId: string,
    @Body() body: CreateApiKeyRequestDto
  ) {
    return this.apiKeys.createApiKey({
      tenantId,
      name: body.name
    });
  }

  @Delete("/v1/tenants/:tenantId/api-keys/:id")
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: "Revoke a tenant API key" })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiParam({ name: "id", format: "uuid", description: "API key id." })
  @ApiOkResponse({ type: RevokeApiKeyResponseDto })
  @ApiNotFoundResponse({ description: "API key not found." })
  async revokeApiKey(@Param("tenantId") tenantId: string, @Param("id") apiKeyId: string) {
    await this.apiKeys.revokeApiKey({ apiKeyId, tenantId });
    return { revoked: true };
  }
}
