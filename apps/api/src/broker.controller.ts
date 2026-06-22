import { Body, Controller, Inject, Param, Post, Req, UseGuards } from "@nestjs/common";
import { BrokerService } from "./broker.service";
import { TenantAuthGuard, TenantAuthenticatedRequest } from "./tenant-auth.guard";

@Controller()
export class BrokerController {
  constructor(@Inject(BrokerService) private readonly broker: BrokerService) {}

  @Post("/v1/connections/:connectionId/token")
  @UseGuards(TenantAuthGuard)
  async token(
    @Param("connectionId") connectionId: string,
    @Req() request: TenantAuthenticatedRequest,
    @Body()
    body: {
      requiredScopes: string[];
    }
  ) {
    return this.broker.issueToken(request.tenantAuth, connectionId, body);
  }

  @Post("/v1/connections/:connectionId/proxy")
  @UseGuards(TenantAuthGuard)
  async proxy(
    @Param("connectionId") connectionId: string,
    @Req() request: TenantAuthenticatedRequest,
    @Body()
    body: {
      method: string;
      url: string;
      headers?: Record<string, string | string[] | undefined>;
      body?: unknown;
    }
  ) {
    return this.broker.proxy(request.tenantAuth, connectionId, body);
  }
}
