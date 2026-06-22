import { Body, Controller, Inject, Post } from "@nestjs/common";
import { TenantsService } from "./tenants.service";

@Controller()
export class TenantsController {
  constructor(@Inject(TenantsService) private readonly tenants: TenantsService) {}

  @Post("/v1/tenants")
  async createTenant(@Body() body: { name?: string }) {
    return this.tenants.createTenant({ name: body?.name });
  }
}
