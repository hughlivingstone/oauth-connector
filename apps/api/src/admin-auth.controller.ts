import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UseGuards
} from "@nestjs/common";
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiSecurity,
  ApiTags,
  ApiUnauthorizedResponse
} from "@nestjs/swagger";
import {
  adminAuditActor,
  type AdminAuthenticatedRequest,
  RequireAdminRole
} from "./admin-auth.types";
import {
  AdminAuthService,
  type CookieResponse
} from "./admin-auth.service";
import { AdminGuard } from "./admin.guard";
import {
  AcceptAdminInviteRequestDto,
  AdminLoginRequestDto,
  AdminLoginResponseDto,
  AdminLogoutResponseDto,
  AdminUserResponseDto,
  CreateAdminInviteRequestDto,
  CreateAdminInviteResponseDto,
  CurrentAdminSessionResponseDto,
  DisableAdminUserResponseDto,
  ListAdminInvitesResponseDto,
  ListAdminUsersResponseDto,
  RevokeAdminInviteResponseDto,
  UpdateAdminUserRoleRequestDto
} from "./api-docs.dto";
import {
  ADMIN_API_KEY_SECURITY,
  ADMIN_SESSION_COOKIE_SECURITY
} from "./openapi";

@Controller()
@ApiTags("Admin Auth")
export class AdminAuthController {
  constructor(
    @Inject(AdminAuthService)
    private readonly adminAuth: AdminAuthService
  ) {}

  @Post("/v1/admin/auth/login")
  @ApiOperation({ summary: "Log in as an admin user" })
  @ApiBody({ type: AdminLoginRequestDto })
  @ApiOkResponse({ type: AdminLoginResponseDto })
  @ApiUnauthorizedResponse({ description: "Invalid admin credentials." })
  async login(
    @Body() body: AdminLoginRequestDto,
    @Req() request: AdminAuthenticatedRequest,
    @Res({ passthrough: true }) response: CookieResponse
  ) {
    const result = await this.adminAuth.login(
      {
        email: body?.email,
        password: body?.password
      },
      requestMetadata(request)
    );
    this.adminAuth.setCookie(response, result.sessionCookie);
    return {
      user: result.adminUser
    };
  }

  @Post("/v1/admin/auth/logout")
  @ApiOperation({ summary: "Log out the current admin session" })
  @ApiOkResponse({ type: AdminLogoutResponseDto })
  async logout(
    @Req() request: AdminAuthenticatedRequest,
    @Res({ passthrough: true }) response: CookieResponse
  ) {
    const result = await this.adminAuth.logout(
      this.adminAuth.getSessionTokenFromRequest(request)
    );
    this.adminAuth.setCookie(response, result.clearCookie);
    return {
      loggedOut: result.loggedOut
    };
  }

  @Get("/v1/admin/auth/me")
  @UseGuards(AdminGuard)
  @RequireAdminRole("VIEWER")
  @ApiSecurity(ADMIN_SESSION_COOKIE_SECURITY)
  @ApiSecurity(ADMIN_API_KEY_SECURITY)
  @ApiOperation({ summary: "Get the current admin auth context" })
  @ApiOkResponse({ type: CurrentAdminSessionResponseDto })
  @ApiUnauthorizedResponse({ description: "Admin session cookie or API key required." })
  me(@Req() request: AdminAuthenticatedRequest) {
    if (request.adminAuth.type === "admin_key") {
      return {
        authType: "admin_key",
        role: "ADMIN",
        user: null
      };
    }

    return {
      authType: "session",
      role: request.adminAuth.role,
      user: request.adminAuth.adminUser
    };
  }

  @Get("/v1/admin/users")
  @UseGuards(AdminGuard)
  @RequireAdminRole("ADMIN")
  @ApiSecurity(ADMIN_SESSION_COOKIE_SECURITY)
  @ApiSecurity(ADMIN_API_KEY_SECURITY)
  @ApiOperation({ summary: "List admin users" })
  @ApiOkResponse({ type: ListAdminUsersResponseDto })
  @ApiUnauthorizedResponse({ description: "Admin session cookie or API key required." })
  async listUsers() {
    return this.adminAuth.listUsers();
  }

  @Post("/v1/admin/users/:id/disable")
  @UseGuards(AdminGuard)
  @RequireAdminRole("ADMIN")
  @ApiSecurity(ADMIN_SESSION_COOKIE_SECURITY)
  @ApiSecurity(ADMIN_API_KEY_SECURITY)
  @ApiOperation({ summary: "Disable an admin user and revoke sessions" })
  @ApiParam({ name: "id", format: "uuid", description: "Admin user id." })
  @ApiOkResponse({ type: DisableAdminUserResponseDto })
  @ApiNotFoundResponse({ description: "Admin user not found." })
  async disableUser(
    @Req() request: AdminAuthenticatedRequest,
    @Param("id") adminUserId: string
  ) {
    const user = await this.adminAuth.disableUser({
      adminUserId,
      actor: adminAuditActor(request.adminAuth)
    });
    return {
      disabled: true,
      user
    };
  }

  @Patch("/v1/admin/users/:id/role")
  @UseGuards(AdminGuard)
  @RequireAdminRole("ADMIN")
  @ApiSecurity(ADMIN_SESSION_COOKIE_SECURITY)
  @ApiSecurity(ADMIN_API_KEY_SECURITY)
  @ApiOperation({ summary: "Update an admin user role" })
  @ApiParam({ name: "id", format: "uuid", description: "Admin user id." })
  @ApiBody({ type: UpdateAdminUserRoleRequestDto })
  @ApiOkResponse({ type: AdminUserResponseDto })
  @ApiBadRequestResponse({ description: "Unsupported admin role." })
  @ApiNotFoundResponse({ description: "Admin user not found." })
  async updateUserRole(
    @Req() request: AdminAuthenticatedRequest,
    @Param("id") adminUserId: string,
    @Body() body: UpdateAdminUserRoleRequestDto
  ) {
    return this.adminAuth.updateUserRole({
      adminUserId,
      role: body?.role,
      actor: adminAuditActor(request.adminAuth)
    });
  }

  @Post("/v1/admin/invites")
  @UseGuards(AdminGuard)
  @RequireAdminRole("ADMIN")
  @ApiSecurity(ADMIN_SESSION_COOKIE_SECURITY)
  @ApiSecurity(ADMIN_API_KEY_SECURITY)
  @ApiOperation({
    summary: "Create a single-use admin invite link",
    description: "No email is sent. The raw token and inviteLink are returned once."
  })
  @ApiBody({ type: CreateAdminInviteRequestDto })
  @ApiCreatedResponse({ type: CreateAdminInviteResponseDto })
  @ApiBadRequestResponse({ description: "Unsupported admin role." })
  async createInvite(
    @Req() request: AdminAuthenticatedRequest,
    @Body() body: CreateAdminInviteRequestDto
  ) {
    return this.adminAuth.createInvite({
      role: body?.role,
      actor: adminAuditActor(request.adminAuth)
    });
  }

  @Get("/v1/admin/invites")
  @UseGuards(AdminGuard)
  @RequireAdminRole("ADMIN")
  @ApiSecurity(ADMIN_SESSION_COOKIE_SECURITY)
  @ApiSecurity(ADMIN_API_KEY_SECURITY)
  @ApiOperation({ summary: "List admin invites" })
  @ApiOkResponse({ type: ListAdminInvitesResponseDto })
  async listInvites() {
    return this.adminAuth.listInvites();
  }

  @Delete("/v1/admin/invites/:id")
  @UseGuards(AdminGuard)
  @RequireAdminRole("ADMIN")
  @ApiSecurity(ADMIN_SESSION_COOKIE_SECURITY)
  @ApiSecurity(ADMIN_API_KEY_SECURITY)
  @ApiOperation({ summary: "Revoke an admin invite" })
  @ApiParam({ name: "id", format: "uuid", description: "Admin invite id." })
  @ApiOkResponse({ type: RevokeAdminInviteResponseDto })
  @ApiNotFoundResponse({ description: "Admin invite not found." })
  async revokeInvite(
    @Req() request: AdminAuthenticatedRequest,
    @Param("id") inviteId: string
  ) {
    const invite = await this.adminAuth.revokeInvite({
      inviteId,
      actor: adminAuditActor(request.adminAuth)
    });
    return {
      revoked: true,
      invite
    };
  }

  @Post("/v1/admin/invites/:token/accept")
  @ApiOperation({ summary: "Accept an admin invite and create an admin user" })
  @ApiParam({ name: "token", description: "Raw invite token returned at creation." })
  @ApiBody({ type: AcceptAdminInviteRequestDto })
  @ApiOkResponse({ type: AdminLoginResponseDto })
  @ApiBadRequestResponse({ description: "Invite is invalid or expired." })
  @ApiConflictResponse({ description: "Admin user already exists." })
  async acceptInvite(
    @Param("token") token: string,
    @Body() body: AcceptAdminInviteRequestDto,
    @Req() request: AdminAuthenticatedRequest,
    @Res({ passthrough: true }) response: CookieResponse
  ) {
    const result = await this.adminAuth.acceptInvite(
      {
        token,
        email: body?.email,
        name: body?.name,
        password: body?.password
      },
      requestMetadata(request)
    );
    this.adminAuth.setCookie(response, result.sessionCookie);
    return {
      user: result.adminUser
    };
  }
}

function requestMetadata(request: AdminAuthenticatedRequest) {
  return {
    userAgent: firstHeaderValue(request.headers["user-agent"]),
    ipAddress:
      firstForwardedIp(firstHeaderValue(request.headers["x-forwarded-for"])) ??
      request.ip ??
      request.socket?.remoteAddress
  };
}

function firstHeaderValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function firstForwardedIp(value?: string): string | undefined {
  return value?.split(",")[0]?.trim() || undefined;
}
