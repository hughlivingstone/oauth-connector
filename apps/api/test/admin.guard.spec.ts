import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { AdminGuard } from "../src/admin.guard";
import type { AdminAuthContext } from "../src/admin-auth.types";

describe("AdminGuard", () => {
  it("prefers a valid admin session cookie and attaches admin auth", async () => {
    const auth = sessionAuth({ role: "VIEWER" });
    const { guard, adminAuth } = createGuardFixture({
      sessionAuth: auth,
      requiredRole: "VIEWER"
    });
    const request = {
      headers: { cookie: "oauth_vault_admin=session-token" }
    };

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);

    expect(adminAuth.getSessionTokenFromRequest).toHaveBeenCalledWith(request);
    expect(adminAuth.authenticateSessionToken).toHaveBeenCalledWith("session-token");
    expect(request).toHaveProperty("adminAuth", auth);
  });

  it("rejects missing, expired, or disabled sessions when no admin key is present", async () => {
    const { guard } = createGuardFixture({
      sessionAuth: null,
      requiredRole: "VIEWER"
    });

    await expect(
      guard.canActivate(createContext({ headers: { cookie: "oauth_vault_admin=bad" } }))
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("falls back to x-admin-key as ADMIN automation auth", async () => {
    const { guard } = createGuardFixture({
      sessionAuth: null,
      requiredRole: "ADMIN"
    });
    const request = {
      headers: {
        "x-admin-key": "test-admin-key"
      }
    };

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);
    expect(request).toHaveProperty("adminAuth", {
      type: "admin_key",
      role: "ADMIN"
    });
  });

  it("allows roles at or above the route requirement and blocks lower roles", async () => {
    const editor = createGuardFixture({
      sessionAuth: sessionAuth({ role: "EDITOR" }),
      requiredRole: "EDITOR"
    });
    await expect(
      editor.guard.canActivate(createContext({ headers: {} }))
    ).resolves.toBe(true);

    const viewer = createGuardFixture({
      sessionAuth: sessionAuth({ role: "VIEWER" }),
      requiredRole: "EDITOR"
    });
    await expect(
      viewer.guard.canActivate(createContext({ headers: {} }))
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

function createGuardFixture(options: {
  sessionAuth: AdminAuthContext | null;
  requiredRole: "ADMIN" | "EDITOR" | "VIEWER";
}) {
  const config = {
    getOrThrow: vi.fn(() => "test-admin-key")
  };
  const adminAuth = {
    getSessionTokenFromRequest: vi.fn(() => "session-token"),
    authenticateSessionToken: vi.fn(async () => options.sessionAuth)
  };
  const reflector = {
    getAllAndOverride: vi.fn(() => options.requiredRole)
  };

  return {
    guard: new AdminGuard(config as any, adminAuth as any, reflector as any),
    adminAuth,
    reflector
  };
}

function createContext(request: unknown) {
  return {
    switchToHttp: () => ({
      getRequest: () => request
    }),
    getHandler: () => function handler() {},
    getClass: () => class TestController {}
  } as any;
}

function sessionAuth(overrides: Partial<Extract<AdminAuthContext, { type: "session" }>>) {
  return {
    type: "session",
    role: "ADMIN",
    sessionId: "admin-session-1",
    adminUser: {
      id: "admin-user-1",
      email: "admin@example.com",
      name: "Admin User",
      role: "ADMIN",
      status: "ACTIVE",
      lastLoginAt: null,
      createdAt: new Date("2026-06-25T10:00:00.000Z"),
      updatedAt: new Date("2026-06-25T10:00:00.000Z")
    },
    ...overrides
  } as AdminAuthContext;
}
