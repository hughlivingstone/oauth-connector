import { Body, Controller, Inject, Post } from "@nestjs/common";
import {
  ApiBody,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags
} from "@nestjs/swagger";
import { CreateTenantRequestDto, TenantResponseDto } from "./api-docs.dto";
import { TenantsService } from "./tenants.service";

@Controller()
@ApiTags("Tenants")
export class TenantsController {
  constructor(@Inject(TenantsService) private readonly tenants: TenantsService) {}

  @Post("/v1/tenants")
  @ApiOperation({
    summary: "Create a tenant",
    description:
      "Unauthenticated bootstrap endpoint in the current prototype. Deployments should gate this route or disable it if public tenant creation is not intended."
  })
  @ApiBody({ type: CreateTenantRequestDto })
  @ApiCreatedResponse({ type: TenantResponseDto })
  async createTenant(@Body() body: CreateTenantRequestDto) {
    return this.tenants.createTenant({ name: body?.name });
  }
}
