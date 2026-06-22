import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException
} from "@nestjs/common";
import { ApiKeysService, type AuthenticatedApiKey } from "./api-keys.service";

export interface TenantAuthenticatedRequest {
  tenantAuth: AuthenticatedApiKey;
  headers: Record<string, string | string[] | undefined>;
}

@Injectable()
export class TenantAuthGuard implements CanActivate {
  constructor(@Inject(ApiKeysService) private readonly apiKeys: ApiKeysService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<TenantAuthenticatedRequest>();
    const authorization = request.headers.authorization;
    const value = Array.isArray(authorization) ? authorization[0] : authorization;
    const match = /^Bearer\s+(.+)$/i.exec(value ?? "");
    if (!match) {
      throw new UnauthorizedException("Tenant API key required");
    }

    const auth = await this.apiKeys.authenticate(match[1]);
    if (!auth) {
      throw new UnauthorizedException("Invalid tenant API key");
    }

    request.tenantAuth = auth;
    return true;
  }
}
