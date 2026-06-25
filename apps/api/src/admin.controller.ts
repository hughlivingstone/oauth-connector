import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Put,
  UseGuards
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse
} from "@nestjs/swagger";
import {
  BASELINE_MICROSOFT_SCOPES,
  MICROSOFT_OUTLOOK_MAIL_SCOPES,
  MICROSOFT_PROVIDER_KEY
} from "@oauth-vault/providers";
import { AdminGuard } from "./admin.guard";
import {
  ProviderConfigResponseDto,
  ProviderScopesResponseDto,
  UpdateMicrosoftProviderConfigRequestDto
} from "./api-docs.dto";
import { ADMIN_API_KEY_SECURITY } from "./openapi";
import { ProviderConfigsService } from "./provider-configs.service";

@Controller()
@UseGuards(AdminGuard)
@ApiTags("Provider Config")
@ApiSecurity(ADMIN_API_KEY_SECURITY)
@ApiUnauthorizedResponse({ description: "Admin API key required." })
export class AdminController {
  constructor(
    @Inject(ProviderConfigsService)
    private readonly providerConfigs: ProviderConfigsService
  ) {}

  @Get("/v1/admin/providers/microsoft/scopes")
  @ApiOperation({ summary: "List supported Microsoft provider scopes" })
  @ApiOkResponse({ type: ProviderScopesResponseDto })
  getMicrosoftScopes() {
    return {
      providerKey: MICROSOFT_PROVIDER_KEY,
      baselineScopes: [...BASELINE_MICROSOFT_SCOPES],
      scopes: [...MICROSOFT_OUTLOOK_MAIL_SCOPES]
    };
  }

  @Get("/v1/admin/tenants/:tenantId/provider-configs/microsoft")
  @ApiOperation({ summary: "Get a tenant Microsoft provider config" })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiOkResponse({ type: ProviderConfigResponseDto })
  @ApiBadRequestResponse({ description: "tenantId is required." })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  async getMicrosoftConfig(@Param("tenantId") tenantId: string) {
    if (!tenantId) {
      throw new BadRequestException("tenantId is required");
    }
    const config = await this.providerConfigs.getMicrosoftConfig(tenantId);
    return {
      tenantId: config.tenantId,
      providerKey: config.providerKey,
      scopes: config.scopes
    };
  }

  @Put("/v1/admin/tenants/:tenantId/provider-configs/microsoft")
  @ApiOperation({
    summary: "Update a tenant Microsoft provider config",
    description:
      "Scopes are validated against the supported Microsoft Outlook/Mail scope list. Newly requested scopes mark existing active connections for reconnect when needed."
  })
  @ApiParam({ name: "tenantId", format: "uuid" })
  @ApiBody({ type: UpdateMicrosoftProviderConfigRequestDto })
  @ApiOkResponse({ type: ProviderConfigResponseDto })
  @ApiBadRequestResponse({ description: "tenantId is required or scopes are invalid." })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  async updateMicrosoftConfig(
    @Param("tenantId") tenantId: string,
    @Body() body: UpdateMicrosoftProviderConfigRequestDto
  ) {
    if (!tenantId) {
      throw new BadRequestException("tenantId is required");
    }
    const config = await this.providerConfigs.updateMicrosoftConfig({
      tenantId,
      scopes: body.scopes
    });
    return {
      tenantId: config.tenantId,
      providerKey: config.providerKey,
      scopes: config.scopes
    };
  }
}
