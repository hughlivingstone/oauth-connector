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
import { OAuthService } from "./oauth.service";
import { TenantAuthGuard, TenantAuthenticatedRequest } from "./tenant-auth.guard";

@Controller()
export class OAuthController {
  constructor(@Inject(OAuthService) private readonly oauth: OAuthService) {}

  @Post("/v1/connections/authorize")
  @UseGuards(TenantAuthGuard)
  async authorize(
    @Req() request: TenantAuthenticatedRequest,
    @Body()
    body: {
      providerKey: string;
      userId: string;
      redirectAfter?: string;
    }
  ) {
    return this.oauth.startAuthorization({
      tenantId: request.tenantAuth.tenantId,
      providerKey: body.providerKey,
      userId: body.userId,
      redirectAfter: body.redirectAfter
    });
  }

  @Post("/v1/connections/:connectionId/reconnect")
  @UseGuards(TenantAuthGuard)
  async reconnect(
    @Req() request: TenantAuthenticatedRequest,
    @Param("connectionId") connectionId: string,
    @Body()
    body: {
      redirectAfter?: string;
    }
  ) {
    return this.oauth.startReconnect({
      tenantId: request.tenantAuth.tenantId,
      connectionId,
      redirectAfter: body?.redirectAfter
    });
  }

  @Get("/v1/oauth/callback")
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
