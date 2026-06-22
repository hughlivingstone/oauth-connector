import { Body, Controller, Post } from "@nestjs/common";
import { TenantsService } from "./tenants.service";

@Controller()
export class TenantsController {
  constructor(private readonly tenants: TenantsService) {}

  @Post("/v1/tenants")
  async createTenant(@Body() body: { name?: string }) {
    return this.tenants.createTenant({ name: body?.name });
  }
}
