import {
  BadRequestException,
  ConflictException,
  UnauthorizedException
} from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import {
  AdminAuthService,
  hashOpaqueToken,
  hashPassword,
  verifyPassword
} from "../src/admin-auth.service";

describe("AdminAuthService", () => {
  it("hashes passwords with scrypt and rejects wrong passwords", async () => {
    const passwordHash = await hashPassword("correct horse battery staple");

    expect(passwordHash).toMatch(/^scrypt:v1:/);
    expect(passwordHash).not.toContain("correct horse battery staple");
    await expect(
      verifyPassword("correct horse battery staple", passwordHash)
    ).resolves.toBe(true);
    await expect(verifyPassword("wrong password", passwordHash)).resolves.toBe(false);
  });

  it("bootstraps the first admin from env only when no admins exist", async () => {
    const { service, prisma, audit } = createAdminAuthFixture({
      config: {
        ADMIN_DEFAULT_EMAIL: "Root@Example.com",
        ADMIN_DEFAULT_PASSWORD: "root-password"
      }
    });

    const bootstrapped = await service.bootstrapDefaultAdminIfNeeded();
    const skipped = await service.bootstrapDefaultAdminIfNeeded();

    expect(bootstrapped).toMatchObject({
      email: "root@example.com",
      role: "ADMIN",
      status: "ACTIVE"
    });
    expect(skipped).toBeNull();
    expect(prisma.adminUser.create).toHaveBeenCalledTimes(1);
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "admin_user.bootstrapped",
        actorType: "system"
      })
    );
  });

  it("logs in active admins, stores only a session hash, and returns an HttpOnly cookie", async () => {
    const { service, prisma, users, sessions, audit } = createAdminAuthFixture();
    users.push(adminUser({ passwordHash: await hashPassword("let-me-in") }));

    const result = await service.login({
      email: "ADMIN@EXAMPLE.COM",
      password: "let-me-in"
    });

    expect(result.adminUser.email).toBe("admin@example.com");
    expect(result.sessionCookie).toContain("oauth_vault_admin=");
    expect(result.sessionCookie).toContain("HttpOnly");
    expect(result.sessionCookie).toContain("SameSite=Lax");
    expect(sessions[0].tokenHash).toBe(hashOpaqueToken(result.token));
    expect(sessions[0].tokenHash).not.toContain(result.token);
    expect(prisma.adminUser.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "admin-user-1" },
        data: { lastLoginAt: expect.any(Date) }
      })
    );
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "admin.auth.login_succeeded",
        actorType: "admin_user",
        actorId: "admin-user-1"
      })
    );
  });

  it("audits failed logins without creating a session", async () => {
    const { service, users, sessions, audit } = createAdminAuthFixture();
    users.push(adminUser({ passwordHash: await hashPassword("let-me-in") }));

    await expect(
      service.login({ email: "admin@example.com", password: "wrong" })
    ).rejects.toBeInstanceOf(UnauthorizedException);

    expect(sessions).toHaveLength(0);
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "admin.auth.login_failed",
        actorId: "admin-user-1",
        metadata: expect.objectContaining({ reason: "bad_password" })
      })
    );
  });

  it("logs out by revoking the current session and clearing the cookie", async () => {
    const { service, users, sessions } = createAdminAuthFixture();
    users.push(adminUser({ passwordHash: await hashPassword("let-me-in") }));
    const login = await service.login({
      email: "admin@example.com",
      password: "let-me-in"
    });

    const logout = await service.logout(login.token);

    expect(logout.loggedOut).toBe(true);
    expect(logout.clearCookie).toContain("Max-Age=0");
    expect(sessions[0].revokedAt).toBeInstanceOf(Date);
  });

  it("authenticates valid sessions and rejects expired or disabled sessions", async () => {
    const activeUser = adminUser();
    const disabledUser = adminUser({
      id: "admin-user-2",
      email: "disabled@example.com",
      status: "DISABLED"
    });
    const validToken = "valid-session-token";
    const expiredToken = "expired-session-token";
    const disabledToken = "disabled-session-token";
    const { service } = createAdminAuthFixture({
      users: [activeUser, disabledUser],
      sessions: [
        adminSession({
          tokenHash: hashOpaqueToken(validToken),
          adminUserId: activeUser.id
        }),
        adminSession({
          id: "admin-session-2",
          tokenHash: hashOpaqueToken(expiredToken),
          adminUserId: activeUser.id,
          expiresAt: new Date("2020-01-01T00:00:00.000Z")
        }),
        adminSession({
          id: "admin-session-3",
          tokenHash: hashOpaqueToken(disabledToken),
          adminUserId: disabledUser.id
        })
      ]
    });

    await expect(service.authenticateSessionToken(validToken)).resolves.toMatchObject({
      type: "session",
      role: "ADMIN",
      adminUser: { id: activeUser.id }
    });
    await expect(service.authenticateSessionToken(expiredToken)).resolves.toBeNull();
    await expect(service.authenticateSessionToken(disabledToken)).resolves.toBeNull();
  });

  it("creates a single-use invite, stores only the hash, and accepts it once", async () => {
    const { service, users, invites, sessions, audit } = createAdminAuthFixture({
      users: [adminUser()]
    });

    const created = await service.createInvite({
      role: "EDITOR",
      actor: { actorType: "admin_user", actorId: "admin-user-1" }
    });

    expect(created.token).toHaveLength(43);
    expect(created.inviteLink).toContain(`/v1/admin/invites/${created.token}/accept`);
    expect(invites[0].tokenHash).toBe(hashOpaqueToken(created.token));
    expect(invites[0].tokenHash).not.toContain(created.token);
    expect(created.invite.role).toBe("EDITOR");
    expect(created.invite.status).toBe("ACTIVE");

    const accepted = await service.acceptInvite({
      token: created.token,
      email: "editor@example.com",
      name: "Editor User",
      password: "editor-password"
    });

    expect(accepted.adminUser).toMatchObject({
      email: "editor@example.com",
      role: "EDITOR",
      status: "ACTIVE"
    });
    expect(invites[0].acceptedAt).toBeInstanceOf(Date);
    expect(invites[0].acceptedByAdminUserId).toBe(accepted.adminUser.id);
    expect(sessions.at(-1)?.tokenHash).toBe(hashOpaqueToken(accepted.token));
    await expect(
      service.acceptInvite({
        token: created.token,
        email: "second@example.com",
        name: "Second User",
        password: "second-password"
      })
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "admin.invite.accepted" })
    );
  });

  it("rejects invite acceptance for existing admin emails", async () => {
    const { service } = createAdminAuthFixture({
      users: [adminUser()]
    });
    const created = await service.createInvite({
      role: "VIEWER",
      actor: { actorType: "admin_key" }
    });

    await expect(
      service.acceptInvite({
        token: created.token,
        email: "admin@example.com",
        name: "Duplicate",
        password: "duplicate-password"
      })
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

function createAdminAuthFixture(options: {
  users?: any[];
  sessions?: any[];
  invites?: any[];
  config?: Record<string, unknown>;
} = {}) {
  const users = options.users ?? [];
  const sessions = options.sessions ?? [];
  const invites = options.invites ?? [];
  const configValues = {
    PUBLIC_API_URL: "http://localhost:3000",
    ADMIN_SESSION_TTL_HOURS: 168,
    ADMIN_INVITE_TTL_HOURS: 168,
    ADMIN_COOKIE_NAME: "oauth_vault_admin",
    ADMIN_COOKIE_SECURE: false,
    ADMIN_DEFAULT_EMAIL: undefined,
    ADMIN_DEFAULT_PASSWORD: undefined,
    ...options.config
  };
  const config = {
    get: vi.fn((key: string) => configValues[key as keyof typeof configValues])
  };
  const audit = {
    write: vi.fn(async () => undefined)
  };

  const prisma: any = {
    adminUser: {
      count: vi.fn(async () => users.length),
      create: vi.fn(async ({ data }: any) => {
        const created = adminUser({
          id: `admin-user-${users.length + 1}`,
          email: data.email,
          name: data.name,
          passwordHash: data.passwordHash,
          role: data.role,
          status: data.status,
          lastLoginAt: data.lastLoginAt ?? null
        });
        users.push(created);
        return created;
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id) {
          return users.find((user) => user.id === where.id) ?? null;
        }
        if (where.email) {
          return users.find((user) => user.email === where.email) ?? null;
        }
        return null;
      }),
      findMany: vi.fn(async () => [...users].reverse()),
      update: vi.fn(async ({ where, data }: any) => {
        const user = users.find((entry) => entry.id === where.id);
        Object.assign(user, data, { updatedAt: new Date("2026-06-25T12:00:00.000Z") });
        return user;
      })
    },
    adminSession: {
      create: vi.fn(async ({ data }: any) => {
        const created = adminSession({
          id: `admin-session-${sessions.length + 1}`,
          ...data
        });
        sessions.push(created);
        return created;
      }),
      findUnique: vi.fn(async ({ where, include }: any) => {
        const session =
          sessions.find((entry) => entry.tokenHash === where.tokenHash) ??
          sessions.find((entry) => entry.id === where.id) ??
          null;
        if (!session || !include?.adminUser) {
          return session;
        }
        return {
          ...session,
          adminUser: users.find((user) => user.id === session.adminUserId)
        };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const session = sessions.find((entry) => entry.id === where.id);
        Object.assign(session, data);
        return session;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const session of sessions) {
          if (
            session.adminUserId === where.adminUserId &&
            (where.revokedAt !== null || session.revokedAt === null)
          ) {
            Object.assign(session, data);
            count += 1;
          }
        }
        return { count };
      })
    },
    adminInvite: {
      create: vi.fn(async ({ data }: any) => {
        const created = adminInvite({
          id: `admin-invite-${invites.length + 1}`,
          ...data,
          createdByAdminUserId: data.createdByAdminUserId ?? null
        });
        invites.push(created);
        return created;
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id) {
          return invites.find((invite) => invite.id === where.id) ?? null;
        }
        if (where.tokenHash) {
          return invites.find((invite) => invite.tokenHash === where.tokenHash) ?? null;
        }
        return null;
      }),
      findMany: vi.fn(async () => [...invites].reverse()),
      update: vi.fn(async ({ where, data }: any) => {
        const invite = invites.find((entry) => entry.id === where.id);
        Object.assign(invite, data);
        return invite;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        const invite = invites.find((entry) => entry.id === where.id);
        if (
          invite &&
          invite.acceptedAt === where.acceptedAt &&
          invite.revokedAt === where.revokedAt &&
          invite.expiresAt > where.expiresAt.gt
        ) {
          Object.assign(invite, data);
          return { count: 1 };
        }
        return { count: 0 };
      })
    },
    $transaction: vi.fn(async (callback: any) => callback(prisma))
  };

  return {
    service: new AdminAuthService(prisma, config as any, audit as any),
    prisma,
    audit,
    users,
    sessions,
    invites
  };
}

function adminUser(overrides: Record<string, unknown> = {}) {
  return {
    id: "admin-user-1",
    email: "admin@example.com",
    name: "Admin User",
    passwordHash: "unused",
    role: "ADMIN",
    status: "ACTIVE",
    lastLoginAt: null,
    createdAt: new Date("2026-06-25T10:00:00.000Z"),
    updatedAt: new Date("2026-06-25T10:00:00.000Z"),
    ...overrides
  };
}

function adminSession(overrides: Record<string, unknown> = {}) {
  return {
    id: "admin-session-1",
    tokenHash: "unused",
    adminUserId: "admin-user-1",
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    revokedAt: null,
    userAgent: null,
    ipAddress: null,
    createdAt: new Date("2026-06-25T10:00:00.000Z"),
    ...overrides
  };
}

function adminInvite(overrides: Record<string, unknown> = {}) {
  return {
    id: "admin-invite-1",
    tokenHash: "unused",
    role: "VIEWER",
    createdByAdminUserId: null,
    acceptedByAdminUserId: null,
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    acceptedAt: null,
    revokedAt: null,
    createdAt: new Date("2026-06-25T10:00:00.000Z"),
    ...overrides
  };
}
