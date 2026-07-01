import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiFoundResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnauthorizedResponse
} from "@nestjs/swagger";
import {
  AuthorizationUrlResponseDto,
  AuthorizeConnectionRequestDto,
  OAuthCallbackResponseDto,
  ReconnectConnectionRequestDto,
  ReconnectConnectionResponseDto
} from "./api-docs.dto";
import { OAuthService } from "./oauth.service";
import { TENANT_API_KEY_SECURITY } from "./openapi";
import { TenantAuthGuard, TenantAuthenticatedRequest } from "./tenant-auth.guard";

@Controller()
@ApiTags("OAuth")
export class OAuthController {
  constructor(@Inject(OAuthService) private readonly oauth: OAuthService) {}

  @Post("/v1/connections/authorize")
  @UseGuards(TenantAuthGuard)
  @ApiBearerAuth(TENANT_API_KEY_SECURITY)
  @ApiOperation({
    summary: "Start integration authorization",
    description:
      "Creates an OAuth state for a deployment-owned user id and returns the integration authorization URL."
  })
  @ApiBody({ type: AuthorizeConnectionRequestDto })
  @ApiCreatedResponse({ type: AuthorizationUrlResponseDto })
  @ApiBadRequestResponse({ description: "tenantId, userId, or provider input is invalid." })
  @ApiNotFoundResponse({ description: "Tenant not found." })
  @ApiUnauthorizedResponse({ description: "Tenant API key required." })
  async authorize(
    @Req() request: TenantAuthenticatedRequest,
    @Body() body: AuthorizeConnectionRequestDto
  ) {
    return this.oauth.startAuthorization({
      tenantId: request.tenantAuth.tenantId,
      integrationKey: body.integrationKey,
      userId: body.userId,
      redirectAfter: body.redirectAfter
    });
  }

  @Post("/v1/connections/:connectionId/reconnect")
  @UseGuards(TenantAuthGuard)
  @ApiBearerAuth(TENANT_API_KEY_SECURITY)
  @ApiOperation({
    summary: "Start integration reconnect",
    description:
      "Returns a new provider authorization URL for an integration connection that requires reconnect or has newly requested scopes."
  })
  @ApiParam({ name: "connectionId", format: "uuid" })
  @ApiBody({ type: ReconnectConnectionRequestDto })
  @ApiCreatedResponse({ type: ReconnectConnectionResponseDto })
  @ApiBadRequestResponse({ description: "Connection does not require reconnect." })
  @ApiForbiddenResponse({ description: "Connection cannot be reconnected." })
  @ApiNotFoundResponse({ description: "Connection not found." })
  @ApiUnauthorizedResponse({ description: "Tenant API key required." })
  async reconnect(
    @Req() request: TenantAuthenticatedRequest,
    @Param("connectionId") connectionId: string,
    @Body() body: ReconnectConnectionRequestDto
  ) {
    return this.oauth.startReconnect({
      tenantId: request.tenantAuth.tenantId,
      connectionId,
      redirectAfter: body?.redirectAfter
    });
  }

  @Get("/v1/oauth/callback")
  @ApiOperation({
    summary: "Handle provider OAuth callback",
    description:
      "Provider-facing callback. If the original authorization request supplied redirectAfter, this endpoint redirects there with oauth=success or oauth=error."
  })
  @ApiQuery({ name: "state", required: false })
  @ApiQuery({ name: "code", required: false })
  @ApiQuery({ name: "error", required: false })
  @ApiQuery({ name: "error_description", required: false })
  @ApiOkResponse({ type: OAuthCallbackResponseDto })
  @ApiFoundResponse({ description: "Redirects to redirectAfter when configured." })
  @ApiBadRequestResponse({ description: "Missing, invalid, or expired OAuth state." })
  async callback(
    @Query()
    query: {
      state?: string;
      code?: string;
      error?: string;
      error_description?: string;
    },
    @Res() response: { redirect: (url: string) => void; json: (body: unknown) => void }
  ) {
    const result = await this.oauth.handleCallback(query);
    if (result.redirectTo) {
      response.redirect(result.redirectTo);
      return;
    }
    response.json({ connectionId: result.connectionId });
  }
}
