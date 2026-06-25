import { Body, Controller, Inject, Param, Post, Req, UseGuards } from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse
} from "@nestjs/swagger";
import {
  IssueTokenRequestDto,
  IssueTokenResponseDto,
  ProxyRequestDto,
  ProxyResponseDto
} from "./api-docs.dto";
import { BrokerService } from "./broker.service";
import { TENANT_API_KEY_SECURITY } from "./openapi";
import { TenantAuthGuard, TenantAuthenticatedRequest } from "./tenant-auth.guard";

@Controller()
@ApiTags("Broker")
@ApiBearerAuth(TENANT_API_KEY_SECURITY)
@ApiUnauthorizedResponse({ description: "Tenant API key required." })
export class BrokerController {
  constructor(@Inject(BrokerService) private readonly broker: BrokerService) {}

  @Post("/v1/connections/:connectionId/token")
  @UseGuards(TenantAuthGuard)
  @ApiOperation({
    summary: "Issue a provider access token",
    description:
      "Returns a fresh provider token only when the tenant owns the active connection and the connection has every requested scope."
  })
  @ApiParam({ name: "connectionId", format: "uuid" })
  @ApiBody({ type: IssueTokenRequestDto })
  @ApiCreatedResponse({ type: IssueTokenResponseDto })
  @ApiBadRequestResponse({ description: "connectionId or requiredScopes is invalid." })
  @ApiForbiddenResponse({ description: "Policy denied the token request." })
  async token(
    @Param("connectionId") connectionId: string,
    @Req() request: TenantAuthenticatedRequest,
    @Body() body: IssueTokenRequestDto
  ) {
    return this.broker.issueToken(request.tenantAuth, connectionId, body);
  }

  @Post("/v1/connections/:connectionId/proxy")
  @UseGuards(TenantAuthGuard)
  @ApiOperation({
    summary: "Proxy an allowed provider request",
    description:
      "Current policy only allows POST https://graph.microsoft.com/v1.0/me/sendMail for active Microsoft connections with Mail.Send."
  })
  @ApiParam({ name: "connectionId", format: "uuid" })
  @ApiBody({ type: ProxyRequestDto })
  @ApiCreatedResponse({ type: ProxyResponseDto })
  @ApiBadRequestResponse({ description: "connectionId, method, or url is invalid." })
  @ApiForbiddenResponse({ description: "Policy denied the proxy request." })
  async proxy(
    @Param("connectionId") connectionId: string,
    @Req() request: TenantAuthenticatedRequest,
    @Body() body: ProxyRequestDto
  ) {
    return this.broker.proxy(request.tenantAuth, connectionId, body);
  }
}
