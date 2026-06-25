import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AuditService, PrismaService, type AppEnv } from "@oauth-vault/server";
import {
  createHash,
  randomBytes,
  scrypt,
  timingSafeEqual,
  type ScryptOptions
} from "node:crypto";
import {
  ADMIN_ROLES,
  type AdminAuditActor,
  type AdminAuthContext,
  type AdminInviteStatus,
  type AdminRole,
  type AdminUserStatus,
  type AdminUserSummary
} from "./admin-auth.types";

const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_OPTIONS: ScryptOptions = {
  N: 16384,
  r: 8,
  p: 1,
  maxmem: 64 * 1024 * 1024
};
const PASSWORD_HASH_PREFIX = "scrypt:v1";

export interface CookieResponse {
  setHeader(name: string, value: string | string[]): void;
  getHeader?(name: string): number | string | string[] | undefined;
}

export interface AdminRequestMetadata {
  userAgent?: string;
  ipAddress?: string;
}

export interface AdminLoginResult {
  adminUser: AdminUserSummary;
  token: string;
  expiresAt: Date;
  sessionCookie: string;
}

export interface AdminInviteResult {
  invite: AdminInviteSummary;
  token: string;
  inviteLink: string;
}

export interface AdminInviteSummary {
  id: string;
  role: AdminRole;
  status: AdminInviteStatus;
  createdByAdminUserId: string | null;
  acceptedByAdminUserId: string | null;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

@Injectable()
export class AdminAuthService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(ConfigService)
    private readonly config: ConfigService<AppEnv, true>,
    @Inject(AuditService)
    private readonly audit: AuditService
  ) {}

  async bootstrapDefaultAdminIfNeeded(): Promise<AdminUserSummary | null> {
    const count = await this.prisma.adminUser.count();
    if (count > 0) {
      return null;
    }

    const email = normalizeEmail(this.config.get("ADMIN_DEFAULT_EMAIL"));
    const password = this.config.get("ADMIN_DEFAULT_PASSWORD");
    if (!email || !password) {
      return null;
    }

    const created = await this.prisma.adminUser.create({
      data: {
        email,
        name: defaultNameForEmail(email),
        passwordHash: await hashPassword(password),
        role: "ADMIN",
        status: "ACTIVE"
      }
    });

    await this.audit.write({
      actorType: "system",
      eventType: "admin_user.bootstrapped",
      actorId: created.id,
      metadata: { email }
    });

    return formatAdminUser(created);
  }

  async login(
    input: { email?: string; password?: string },
    metadata: AdminRequestMetadata = {}
  ): Promise<AdminLoginResult> {
    await this.bootstrapDefaultAdminIfNeeded();

    const email = normalizeEmail(input.email);
    if (!email || !input.password) {
      await this.auditLoginFailure({ email, reason: "missing_credentials" });
      throw new UnauthorizedException("Invalid admin credentials");
    }

    const adminUser = await this.prisma.adminUser.findUnique({
      where: { email }
    });
    if (!adminUser || adminUser.status !== "ACTIVE") {
      await this.auditLoginFailure({
        email,
        adminUserId: adminUser?.id,
        reason: adminUser ? "disabled" : "not_found"
      });
      throw new UnauthorizedException("Invalid admin credentials");
    }

    const passwordMatches = await verifyPassword(input.password, adminUser.passwordHash);
    if (!passwordMatches) {
      await this.auditLoginFailure({
        email,
        adminUserId: adminUser.id,
        reason: "bad_password"
      });
      throw new UnauthorizedException("Invalid admin credentials");
    }

    const now = new Date();
    const token = generateOpaqueToken();
    const expiresAt = addHours(now, this.config.get("ADMIN_SESSION_TTL_HOURS"));
    const session = await this.prisma.adminSession.create({
      data: {
        tokenHash: hashOpaqueToken(token),
        adminUserId: adminUser.id,
        expiresAt,
        userAgent: metadata.userAgent,
        ipAddress: metadata.ipAddress
      }
    });
    const updatedUser = await this.prisma.adminUser.update({
      where: { id: adminUser.id },
      data: { lastLoginAt: now }
    });

    await this.audit.write({
      actorType: "admin_user",
      actorId: adminUser.id,
      eventType: "admin.auth.login_succeeded",
      metadata: {
        sessionId: session.id,
        email,
        userAgent: metadata.userAgent,
        ipAddress: metadata.ipAddress
      }
    });

    return {
      adminUser: formatAdminUser(updatedUser),
      token,
      expiresAt,
      sessionCookie: this.buildSessionCookie(token, expiresAt)
    };
  }

  async authenticateSessionToken(token?: string): Promise<AdminAuthContext | null> {
    if (!token) {
      return null;
    }

    const session = await this.prisma.adminSession.findUnique({
      where: { tokenHash: hashOpaqueToken(token) },
      include: { adminUser: true }
    });
    if (!session || session.revokedAt || session.expiresAt <= new Date()) {
      return null;
    }
    if (session.adminUser.status !== "ACTIVE") {
      return null;
    }

    return {
      type: "session",
      role: session.adminUser.role as AdminRole,
      sessionId: session.id,
      adminUser: formatAdminUser(session.adminUser)
    };
  }

  async logout(token?: string): Promise<{ loggedOut: boolean; clearCookie: string }> {
    let loggedOut = false;
    if (token) {
      const tokenHash = hashOpaqueToken(token);
      const session = await this.prisma.adminSession.findUnique({
        where: { tokenHash },
        include: { adminUser: true }
      });
      if (session && !session.revokedAt) {
        await this.prisma.adminSession.update({
          where: { id: session.id },
          data: { revokedAt: new Date() }
        });
        loggedOut = true;
        await this.audit.write({
          actorType: "admin_user",
          actorId: session.adminUserId,
          eventType: "admin.auth.logout",
          metadata: {
            sessionId: session.id,
            email: session.adminUser.email
          }
        });
      }
    }

    return {
      loggedOut,
      clearCookie: this.buildClearSessionCookie()
    };
  }

  async listUsers(): Promise<{ users: AdminUserSummary[] }> {
    const users = await this.prisma.adminUser.findMany({
      orderBy: { createdAt: "desc" }
    });
    return {
      users: users.map(formatAdminUser)
    };
  }

  async disableUser(input: {
    adminUserId: string;
    actor: AdminAuditActor;
  }): Promise<AdminUserSummary> {
    const existing = await this.prisma.adminUser.findUnique({
      where: { id: input.adminUserId }
    });
    if (!existing) {
      throw new NotFoundException("Admin user not found");
    }

    const disabled = await this.prisma.adminUser.update({
      where: { id: input.adminUserId },
      data: { status: "DISABLED" }
    });
    await this.prisma.adminSession.updateMany({
      where: {
        adminUserId: input.adminUserId,
        revokedAt: null
      },
      data: { revokedAt: new Date() }
    });
    await this.audit.write({
      actorType: input.actor.actorType,
      actorId: input.actor.actorId,
      eventType: "admin_user.disabled",
      metadata: {
        adminUserId: input.adminUserId,
        email: existing.email
      }
    });

    return formatAdminUser(disabled);
  }

  async updateUserRole(input: {
    adminUserId: string;
    role?: string;
    actor: AdminAuditActor;
  }): Promise<AdminUserSummary> {
    const role = parseAdminRole(input.role);
    const existing = await this.prisma.adminUser.findUnique({
      where: { id: input.adminUserId }
    });
    if (!existing) {
      throw new NotFoundException("Admin user not found");
    }

    const updated = await this.prisma.adminUser.update({
      where: { id: input.adminUserId },
      data: { role }
    });
    await this.audit.write({
      actorType: input.actor.actorType,
      actorId: input.actor.actorId,
      eventType: "admin_user.role_changed",
      metadata: {
        adminUserId: input.adminUserId,
        email: existing.email,
        oldRole: existing.role,
        newRole: role
      }
    });

    return formatAdminUser(updated);
  }

  async createInvite(input: {
    role?: string;
    actor: AdminAuditActor;
  }): Promise<AdminInviteResult> {
    const role = parseAdminRole(input.role);
    const token = generateOpaqueToken();
    const expiresAt = addHours(new Date(), this.config.get("ADMIN_INVITE_TTL_HOURS"));
    const invite = await this.prisma.adminInvite.create({
      data: {
        tokenHash: hashOpaqueToken(token),
        role,
        createdByAdminUserId:
          input.actor.actorType === "admin_user" ? input.actor.actorId : undefined,
        expiresAt
      }
    });

    await this.audit.write({
      actorType: input.actor.actorType,
      actorId: input.actor.actorId,
      eventType: "admin.invite.created",
      metadata: {
        inviteId: invite.id,
        role,
        expiresAt
      }
    });

    return {
      invite: formatInvite(invite),
      token,
      inviteLink: this.buildInviteLink(token)
    };
  }

  async listInvites(): Promise<{ invites: AdminInviteSummary[] }> {
    const invites = await this.prisma.adminInvite.findMany({
      orderBy: { createdAt: "desc" }
    });
    return {
      invites: invites.map(formatInvite)
    };
  }

  async revokeInvite(input: {
    inviteId: string;
    actor: AdminAuditActor;
  }): Promise<AdminInviteSummary> {
    const invite = await this.prisma.adminInvite.findUnique({
      where: { id: input.inviteId }
    });
    if (!invite) {
      throw new NotFoundException("Admin invite not found");
    }

    const revoked = await this.prisma.adminInvite.update({
      where: { id: invite.id },
      data: {
        revokedAt: invite.revokedAt ?? new Date()
      }
    });
    await this.audit.write({
      actorType: input.actor.actorType,
      actorId: input.actor.actorId,
      eventType: "admin.invite.revoked",
      metadata: {
        inviteId: invite.id,
        role: invite.role
      }
    });

    return formatInvite(revoked);
  }

  async acceptInvite(
    input: {
      token?: string;
      email?: string;
      name?: string;
      password?: string;
    },
    metadata: AdminRequestMetadata = {}
  ): Promise<AdminLoginResult> {
    const token = input.token?.trim();
    const email = normalizeEmail(input.email);
    const name = input.name?.trim();
    if (!token || !email || !name || !input.password) {
      throw new BadRequestException("Invite token, email, name, and password are required");
    }
    const password = input.password;

    const now = new Date();
    const sessionToken = generateOpaqueToken();
    const sessionExpiresAt = addHours(now, this.config.get("ADMIN_SESSION_TTL_HOURS"));
    const result = await this.prisma.$transaction(async (tx) => {
      const invite = await tx.adminInvite.findUnique({
        where: { tokenHash: hashOpaqueToken(token) }
      });
      if (!invite || !isInviteAcceptable(invite, now)) {
        throw new BadRequestException("Invite is invalid or expired");
      }

      const existingUser = await tx.adminUser.findUnique({
        where: { email }
      });
      if (existingUser) {
        throw new ConflictException("Admin user already exists");
      }

      const adminUser = await tx.adminUser.create({
        data: {
          email,
          name,
          passwordHash: await hashPassword(password),
          role: invite.role,
          status: "ACTIVE",
          lastLoginAt: now
        }
      });
      const accepted = await tx.adminInvite.updateMany({
        where: {
          id: invite.id,
          acceptedAt: null,
          revokedAt: null,
          expiresAt: { gt: now }
        },
        data: {
          acceptedAt: now,
          acceptedByAdminUserId: adminUser.id
        }
      });
      if (accepted.count !== 1) {
        throw new BadRequestException("Invite is invalid or expired");
      }

      const session = await tx.adminSession.create({
        data: {
          tokenHash: hashOpaqueToken(sessionToken),
          adminUserId: adminUser.id,
          expiresAt: sessionExpiresAt,
          userAgent: metadata.userAgent,
          ipAddress: metadata.ipAddress
        }
      });

      return { adminUser, invite, session };
    });

    await this.audit.write({
      actorType: "admin_user",
      actorId: result.adminUser.id,
      eventType: "admin.invite.accepted",
      metadata: {
        inviteId: result.invite.id,
        role: result.invite.role,
        sessionId: result.session.id,
        email,
        userAgent: metadata.userAgent,
        ipAddress: metadata.ipAddress
      }
    });

    return {
      adminUser: formatAdminUser(result.adminUser),
      token: sessionToken,
      expiresAt: sessionExpiresAt,
      sessionCookie: this.buildSessionCookie(sessionToken, sessionExpiresAt)
    };
  }

  getSessionTokenFromRequest(request: {
    headers: Record<string, string | string[] | undefined>;
    cookies?: Record<string, string | undefined>;
  }): string | undefined {
    const cookieName = this.cookieName();
    const parsed = request.cookies?.[cookieName];
    if (parsed) {
      return parsed;
    }
    const cookieHeader = firstHeaderValue(request.headers.cookie);
    return parseCookieHeader(cookieHeader)[cookieName];
  }

  setCookie(response: CookieResponse, cookie: string): void {
    const existing = response.getHeader?.("Set-Cookie");
    const current = Array.isArray(existing)
      ? existing.map(String)
      : existing
        ? [String(existing)]
        : [];
    response.setHeader("Set-Cookie", [...current, cookie]);
  }

  buildSessionCookie(token: string, expiresAt: Date): string {
    const maxAgeSeconds = Math.max(
      0,
      Math.floor((expiresAt.getTime() - Date.now()) / 1000)
    );
    return serializeCookie(this.cookieName(), token, {
      httpOnly: true,
      sameSite: "Lax",
      secure: this.config.get("ADMIN_COOKIE_SECURE"),
      path: "/",
      maxAge: maxAgeSeconds,
      expires: expiresAt
    });
  }

  buildClearSessionCookie(): string {
    return serializeCookie(this.cookieName(), "", {
      httpOnly: true,
      sameSite: "Lax",
      secure: this.config.get("ADMIN_COOKIE_SECURE"),
      path: "/",
      maxAge: 0,
      expires: new Date(0)
    });
  }

  private buildInviteLink(token: string): string {
    const baseUrl = this.config.get("PUBLIC_API_URL").replace(/\/+$/g, "");
    return `${baseUrl}/v1/admin/invites/${encodeURIComponent(token)}/accept`;
  }

  private cookieName(): string {
    return this.config.get("ADMIN_COOKIE_NAME");
  }

  private async auditLoginFailure(input: {
    email?: string;
    adminUserId?: string;
    reason: string;
  }): Promise<void> {
    await this.audit.write({
      actorType: "admin_user",
      actorId: input.adminUserId,
      eventType: "admin.auth.login_failed",
      metadata: {
        email: input.email,
        reason: input.reason
      }
    });
  }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("base64url");
  const derived = await deriveScrypt(password, salt);
  return `${PASSWORD_HASH_PREFIX}:${salt}:${derived.toString("base64url")}`;
}

export async function verifyPassword(
  password: string,
  passwordHash: string
): Promise<boolean> {
  const [algorithm, version, salt, key] = passwordHash.split(":");
  if (`${algorithm}:${version}` !== PASSWORD_HASH_PREFIX || !salt || !key) {
    return false;
  }

  const expected = Buffer.from(key, "base64url");
  const actual = await deriveScrypt(password, salt);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function deriveScrypt(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, SCRYPT_KEY_LENGTH, SCRYPT_OPTIONS, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(derivedKey);
    });
  });
}

export function hashOpaqueToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function parseAdminRole(value?: string): AdminRole {
  if (ADMIN_ROLES.includes(value as AdminRole)) {
    return value as AdminRole;
  }
  throw new BadRequestException("Unsupported admin role");
}

export function formatAdminUser(user: {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): AdminUserSummary {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role as AdminRole,
    status: user.status as AdminUserStatus,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt
  };
}

function formatInvite(invite: {
  id: string;
  role: string;
  createdByAdminUserId: string | null;
  acceptedByAdminUserId: string | null;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}): AdminInviteSummary {
  return {
    id: invite.id,
    role: invite.role as AdminRole,
    status: inviteStatus(invite),
    createdByAdminUserId: invite.createdByAdminUserId,
    acceptedByAdminUserId: invite.acceptedByAdminUserId,
    expiresAt: invite.expiresAt,
    acceptedAt: invite.acceptedAt,
    revokedAt: invite.revokedAt,
    createdAt: invite.createdAt
  };
}

function inviteStatus(invite: {
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
}): AdminInviteStatus {
  if (invite.acceptedAt) {
    return "ACCEPTED";
  }
  if (invite.revokedAt) {
    return "REVOKED";
  }
  if (invite.expiresAt <= new Date()) {
    return "EXPIRED";
  }
  return "ACTIVE";
}

function isInviteAcceptable(
  invite: {
    expiresAt: Date;
    acceptedAt: Date | null;
    revokedAt: Date | null;
  },
  now: Date
): boolean {
  return !invite.acceptedAt && !invite.revokedAt && invite.expiresAt > now;
}

function generateOpaqueToken(): string {
  return randomBytes(32).toString("base64url");
}

function normalizeEmail(value?: string): string | undefined {
  const normalized = value?.trim().toLowerCase();
  return normalized && normalized.length > 0 ? normalized : undefined;
}

function defaultNameForEmail(email: string): string {
  return email.split("@")[0] || email;
}

function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * 60 * 60 * 1000);
}

function parseCookieHeader(header?: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  for (const part of header?.split(";") ?? []) {
    const separatorIndex = part.indexOf("=");
    if (separatorIndex <= 0) {
      continue;
    }
    const name = part.slice(0, separatorIndex).trim();
    const value = part.slice(separatorIndex + 1).trim();
    if (name) {
      cookies[name] = decodeURIComponent(value);
    }
  }
  return cookies;
}

function serializeCookie(
  name: string,
  value: string,
  options: {
    httpOnly: boolean;
    sameSite: "Lax";
    secure: boolean;
    path: string;
    maxAge: number;
    expires: Date;
  }
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Max-Age=${options.maxAge}`,
    `Expires=${options.expires.toUTCString()}`,
    `Path=${options.path}`,
    `SameSite=${options.sameSite}`
  ];
  if (options.httpOnly) {
    parts.push("HttpOnly");
  }
  if (options.secure) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

function firstHeaderValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}
