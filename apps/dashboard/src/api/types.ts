export type AdminRole = "ADMIN" | "EDITOR" | "VIEWER";
export type AdminAuthType = "session" | "admin_key";
export type AdminUserStatus = "ACTIVE" | "DISABLED";
export type AdminInviteStatus = "ACTIVE" | "ACCEPTED" | "EXPIRED" | "REVOKED";
export type ConnectionStatus =
  | "ACTIVE"
  | "REFRESH_FAILED_RETRYABLE"
  | "RECONNECT_REQUIRED"
  | "REVOKED"
  | "DELETED";
export type ApiKeyStatus = "ACTIVE" | "REVOKED";
export type TenantStatus = "ACTIVE" | "SUSPENDED";
export type WebhookDeliveryStatus =
  | "PENDING"
  | "DELIVERING"
  | "DELIVERED"
  | "FAILED"
  | "DISABLED";
export type ProviderRefreshMode = "stable_refresh" | "rotating_refresh" | "none";

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: AdminRole;
  status: AdminUserStatus;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CurrentAdminSession {
  authType: AdminAuthType;
  role: AdminRole;
  user: AdminUser | null;
}

export interface TenantSummary {
  id: string;
  name?: string | null;
  status: TenantStatus;
  apiKeyCount: number;
  connectionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface IntegrationConfig {
  tenantId: string;
  integrationKey: string;
  providerKey: string;
  scopes: string[];
}

export interface TenantDetail extends TenantSummary {
  integrationConfigs: IntegrationConfig[];
}

export interface IntegrationMetadata {
  integrationKey: string;
  providerKey: string;
  displayName: string;
  providerDisplayName: string;
  baselineScopes: string[];
  defaultScopes: string[];
  supportedScopes: string[];
  capabilities: string[];
  refreshMode: ProviderRefreshMode;
}

export interface ProviderScopeMetadata {
  scope: string;
  label: string;
  description?: string;
  group?: string;
}

export interface IntegrationScopes extends IntegrationMetadata {
  scopeMetadata: ProviderScopeMetadata[];
}

export interface Connection {
  id: string;
  tenantId: string;
  userId: string;
  integrationKey: string;
  providerKey: string;
  providerAccountId: string | null;
  displayName: string | null;
  grantedScopes: string[];
  status: ConnectionStatus;
  scopeUpdateAvailable: boolean;
  expiresAt: string | null;
  refreshAfter: string | null;
  reconnectRequiredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminConnection extends Connection {
  tenantName: string | null;
}

export interface ApiKeyMetadata {
  id: string;
  tenantId: string;
  name: string | null;
  prefix: string;
  status: ApiKeyStatus;
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface AdminApiKeyMetadata extends ApiKeyMetadata {
  tenantName: string | null;
}

export interface CreatedApiKey {
  id: string;
  tenantId: string;
  prefix: string;
  apiKey: string;
}

export interface OAuthWebhookConfig {
  id: string;
  tenantId: string;
  url: string;
  enabled: boolean;
  signingSecret?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookDelivery {
  id: string;
  tenantId: string;
  type: string;
  payload: unknown;
  status: WebhookDeliveryStatus;
  attemptCount: number;
  nextAttemptAt: string;
  lockedUntil: string | null;
  lastError: string | null;
  deliveredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookDeliveryAction {
  delivery: WebhookDelivery;
  deliveryResult?: {
    claimed: boolean;
    delivered?: boolean;
    retryScheduled?: boolean;
    terminal?: boolean;
    disabled?: boolean;
  };
}

export interface AdminInvite {
  id: string;
  role: AdminRole;
  status: AdminInviteStatus;
  createdByAdminUserId: string | null;
  acceptedByAdminUserId: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface CreatedAdminInvite {
  invite: AdminInvite;
  token: string;
  inviteLink: string;
}

export interface Permissions {
  canReadAdmin: boolean;
  canEditConfig: boolean;
  canManageAdmin: boolean;
}

export interface ListConnectionsFilters {
  [key: string]: string | undefined;
  userId?: string;
  integrationKey?: string;
  providerKey?: string;
  tenantId?: string;
  status?: string;
}
