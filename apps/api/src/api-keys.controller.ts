import { Body, Controller, Delete, Inject, Param, Post, UseGuards } from "@nestjs/common";
import { AdminGuard } from "./admin.guard";
import { ApiKeysService } from "./api-keys.service";

@Controller()
export class ApiKeysController {
  constructor(@Inject(ApiKeysService) private readonly apiKeys: ApiKeysService) {}

  @Post("/v1/tenants/:tenantId/api-keys")
  @UseGuards(AdminGuard)
  async createApiKey(
    @Param("tenantId") tenantId: string,
    @Body() body: { name?: string }
  ) {
    return this.apiKeys.createApiKey({
      tenantId,
      name: body.name
    });
  }

  @Delete("/v1/tenants/:tenantId/api-keys/:id")
  @UseGuards(AdminGuard)
  async revokeApiKey(@Param("tenantId") tenantId: string, @Param("id") apiKeyId: string) {
    await this.apiKeys.revokeApiKey({ apiKeyId, tenantId });
    return { revoked: true };
  }
}
