import { SetMetadata } from "@nestjs/common";

export const ADMIN_ROLES = ["ADMIN", "EDITOR", "VIEWER"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ADMIN_USER_STATUSES = ["ACTIVE", "DISABLED"] as const;
export type AdminUserStatus = (typeof ADMIN_USER_STATUSES)[number];

export const ADMIN_INVITE_STATUSES = [
  "ACTIVE",
  "ACCEPTED",
  "EXPIRED",
  "REVOKED"
] as const;
export type AdminInviteStatus = (typeof ADMIN_INVITE_STATUSES)[number];

export interface AdminUserSummary {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
  status: AdminUserStatus;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type AdminAuthContext =
  | {
      type: "session";
      role: AdminRole;
      adminUser: AdminUserSummary;
      sessionId: string;
    }
  | {
      type: "admin_key";
      role: "ADMIN";
    };

export interface AdminAuthenticatedRequest {
  adminAuth: AdminAuthContext;
  headers: Record<string, string | string[] | undefined>;
  cookies?: Record<string, string | undefined>;
  ip?: string;
  socket?: {
    remoteAddress?: string;
  };
}

export interface AdminAuditActor {
  actorType: "admin_user" | "admin_key";
  actorId?: string;
}

export const ADMIN_MIN_ROLE_METADATA = "oauth-vault:admin-min-role";

export function RequireAdminRole(role: AdminRole) {
  return SetMetadata(ADMIN_MIN_ROLE_METADATA, role);
}

export function hasAdminRole(actual: AdminRole, required: AdminRole): boolean {
  return roleRank(actual) >= roleRank(required);
}

export function adminAuditActor(auth: AdminAuthContext): AdminAuditActor {
  if (auth.type === "session") {
    return {
      actorType: "admin_user",
      actorId: auth.adminUser.id
    };
  }
  return {
    actorType: "admin_key"
  };
}

function roleRank(role: AdminRole): number {
  switch (role) {
    case "ADMIN":
      return 3;
    case "EDITOR":
      return 2;
    case "VIEWER":
      return 1;
  }
}
