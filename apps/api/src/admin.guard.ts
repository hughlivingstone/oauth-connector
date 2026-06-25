import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Reflector } from "@nestjs/core";
import { timingSafeEqual } from "node:crypto";
import { AdminAuthService } from "./admin-auth.service";
import {
  ADMIN_MIN_ROLE_METADATA,
  type AdminAuthenticatedRequest,
  type AdminAuthContext,
  type AdminRole,
  hasAdminRole
} from "./admin-auth.types";

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(AdminAuthService) private readonly adminAuth: AdminAuthService,
    @Inject(Reflector) private readonly reflector: Reflector
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AdminAuthenticatedRequest>();
    const auth = await this.authenticate(request);
    if (!auth) {
      throw new UnauthorizedException("Admin session cookie or API key required");
    }

    const requiredRole =
      this.reflector.getAllAndOverride<AdminRole>(ADMIN_MIN_ROLE_METADATA, [
        context.getHandler(),
        context.getClass()
      ]) ?? "ADMIN";
    if (!hasAdminRole(auth.role, requiredRole)) {
      throw new ForbiddenException("Admin role is not permitted");
    }

    request.adminAuth = auth;
    return true;
  }

  private async authenticate(
    request: Pick<AdminAuthenticatedRequest, "headers" | "cookies">
  ): Promise<AdminAuthContext | null> {
    const token = this.adminAuth.getSessionTokenFromRequest(request);
    const sessionAuth = await this.adminAuth.authenticateSessionToken(token);
    if (sessionAuth) {
      return sessionAuth;
    }

    const header = request.headers["x-admin-key"];
    const supplied = Array.isArray(header) ? header[0] : header;
    const expected = this.config.getOrThrow<string>("ADMIN_API_KEY");
    if (supplied && safeEqual(supplied, expected)) {
      return {
        type: "admin_key",
        role: "ADMIN"
      };
    }

    return null;
  }
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, "utf8");
  const rightBuffer = Buffer.from(right, "utf8");
  return (
    leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
  );
}
