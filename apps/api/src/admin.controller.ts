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
  BASELINE_MICROSOFT_SCOPES,
  MICROSOFT_OUTLOOK_MAIL_SCOPES,
  MICROSOFT_PROVIDER_KEY
} from "@oauth-vault/providers";
import { AdminGuard } from "./admin.guard";
import { ProviderConfigsService } from "./provider-configs.service";

@Controller()
@UseGuards(AdminGuard)
export class AdminController {
  constructor(
    @Inject(ProviderConfigsService)
    private readonly providerConfigs: ProviderConfigsService
  ) {}

  @Get("/v1/admin/providers/microsoft/scopes")
  getMicrosoftScopes() {
    return {
      providerKey: MICROSOFT_PROVIDER_KEY,
      baselineScopes: [...BASELINE_MICROSOFT_SCOPES],
      scopes: [...MICROSOFT_OUTLOOK_MAIL_SCOPES]
    };
  }

  @Get("/v1/admin/tenants/:tenantId/provider-configs/microsoft")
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
  async updateMicrosoftConfig(
    @Param("tenantId") tenantId: string,
    @Body() body: { scopes: string[] }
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
