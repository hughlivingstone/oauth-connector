import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  ADMIN_INVITE_STATUSES,
  ADMIN_ROLES,
  ADMIN_USER_STATUSES
} from "./admin-auth.types";

export const CONNECTION_STATUSES = [
  "ACTIVE",
  "REFRESH_FAILED_RETRYABLE",
  "RECONNECT_REQUIRED",
  "REVOKED",
  "DELETED"
] as const;

export const TENANT_STATUSES = ["ACTIVE", "SUSPENDED"] as const;
export const API_KEY_STATUSES = ["ACTIVE", "REVOKED"] as const;
export const WEBHOOK_DELIVERY_STATUSES = [
  "PENDING",
  "DELIVERING",
  "DELIVERED",
  "FAILED",
  "DISABLED"
] as const;
export const PROVIDER_CAPABILITIES = ["oauth", "refresh", "proxy"] as const;
export const PROVIDER_REFRESH_MODES = [
  "stable_refresh",
  "rotating_refresh",
  "none"
] as const;

export class AdminLoginRequestDto {
  @ApiProperty({ type: String, example: "admin@example.com" })
  email!: string;

  @ApiProperty({ type: String, example: "correct horse battery staple" })
  password!: string;
}

export class AdminUserResponseDto {
  @ApiProperty({ type: String, format: "uuid" })
  id!: string;

  @ApiProperty({ type: String, example: "admin@example.com" })
  email!: string;

  @ApiProperty({ type: String, example: "Admin User" })
  name!: string;

  @ApiProperty({ enum: ADMIN_ROLES, example: "ADMIN" })
  role!: string;

  @ApiProperty({ enum: ADMIN_USER_STATUSES, example: "ACTIVE" })
  status!: string;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  lastLoginAt!: string | null;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: String, format: "date-time" })
  updatedAt!: string;
}

export class AdminLoginResponseDto {
  @ApiProperty({ type: AdminUserResponseDto })
  user!: AdminUserResponseDto;
}

export class AdminLogoutResponseDto {
  @ApiProperty({ type: Boolean, example: true })
  loggedOut!: boolean;
}

export class CurrentAdminSessionResponseDto {
  @ApiProperty({ enum: ["session", "admin_key"], example: "session" })
  authType!: string;

  @ApiProperty({ enum: ADMIN_ROLES, example: "ADMIN" })
  role!: string;

  @ApiProperty({ type: AdminUserResponseDto, nullable: true })
  user!: AdminUserResponseDto | null;
}

export class ListAdminUsersResponseDto {
  @ApiProperty({ type: [AdminUserResponseDto] })
  users!: AdminUserResponseDto[];
}

export class DisableAdminUserResponseDto {
  @ApiProperty({ type: Boolean, example: true })
  disabled!: boolean;

  @ApiProperty({ type: AdminUserResponseDto })
  user!: AdminUserResponseDto;
}

export class UpdateAdminUserRoleRequestDto {
  @ApiProperty({ enum: ADMIN_ROLES, example: "EDITOR" })
  role!: string;
}

export class CreateAdminInviteRequestDto {
  @ApiProperty({ enum: ADMIN_ROLES, example: "EDITOR" })
  role!: string;
}

export class AdminInviteResponseDto {
  @ApiProperty({ type: String, format: "uuid" })
  id!: string;

  @ApiProperty({ enum: ADMIN_ROLES, example: "EDITOR" })
  role!: string;

  @ApiProperty({ enum: ADMIN_INVITE_STATUSES, example: "ACTIVE" })
  status!: string;

  @ApiProperty({ type: String, format: "uuid", nullable: true })
  createdByAdminUserId!: string | null;

  @ApiProperty({ type: String, format: "uuid", nullable: true })
  acceptedByAdminUserId!: string | null;

  @ApiProperty({ type: String, format: "date-time" })
  expiresAt!: string;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  acceptedAt!: string | null;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  revokedAt!: string | null;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;
}

export class CreateAdminInviteResponseDto {
  @ApiProperty({ type: AdminInviteResponseDto })
  invite!: AdminInviteResponseDto;

  @ApiProperty({
    type: String,
    example: "xqV7lGwl5mLK7u3aZ-w16DshKzi2CE3D_6l1kq6mF6U",
    description: "Returned once at invite creation. Only a hash is stored."
  })
  token!: string;

  @ApiProperty({
    type: String,
    example:
      "http://localhost:3000/v1/admin/invites/xqV7lGwl5mLK7u3aZ-w16DshKzi2CE3D_6l1kq6mF6U/accept"
  })
  inviteLink!: string;
}

export class ListAdminInvitesResponseDto {
  @ApiProperty({ type: [AdminInviteResponseDto] })
  invites!: AdminInviteResponseDto[];
}

export class RevokeAdminInviteResponseDto {
  @ApiProperty({ type: Boolean, example: true })
  revoked!: boolean;

  @ApiProperty({ type: AdminInviteResponseDto })
  invite!: AdminInviteResponseDto;
}

export class AcceptAdminInviteRequestDto {
  @ApiProperty({ type: String, example: "new.admin@example.com" })
  email!: string;

  @ApiProperty({ type: String, example: "New Admin" })
  name!: string;

  @ApiProperty({ type: String, example: "correct horse battery staple" })
  password!: string;
}

export class HealthResponseDto {
  @ApiProperty({ type: Boolean, example: true })
  ok!: boolean;
}

export class CreateTenantRequestDto {
  @ApiPropertyOptional({ type: String, example: "Acme Inc." })
  name?: string;
}

export class AdminCreateTenantRequestDto {
  @ApiPropertyOptional({ type: String, example: "Acme Inc." })
  name?: string;

  @ApiPropertyOptional({ enum: TENANT_STATUSES, example: "ACTIVE" })
  status?: string;
}

export class UpdateTenantRequestDto {
  @ApiPropertyOptional({ type: String, nullable: true, example: "Acme Inc." })
  name?: string | null;
}

export class UpdateTenantStatusRequestDto {
  @ApiProperty({ enum: TENANT_STATUSES, example: "SUSPENDED" })
  status!: string;
}

export class DeleteTenantResponseDto {
  @ApiProperty({ type: Boolean, example: true })
  deleted!: boolean;

  @ApiProperty({ type: String, format: "uuid" })
  tenantId!: string;
}

export class ProviderScopeMetadataResponseDto {
  @ApiProperty({ type: String, example: "https://www.googleapis.com/auth/gmail.send" })
  scope!: string;

  @ApiProperty({ type: String, example: "gmail.send" })
  label!: string;

  @ApiPropertyOptional({ type: String, example: "Send mail as the signed-in user." })
  description?: string;

  @ApiPropertyOptional({ type: String, example: "gmail" })
  group?: string;
}

export class IntegrationMetadataResponseDto {
  @ApiProperty({ type: String, example: "google-gmail" })
  integrationKey!: string;

  @ApiProperty({ type: String, example: "google" })
  providerKey!: string;

  @ApiProperty({ type: String, example: "Gmail" })
  displayName!: string;

  @ApiProperty({ type: String, example: "Google" })
  providerDisplayName!: string;

  @ApiProperty({
    type: [String],
    example: ["openid", "profile", "email", "offline_access"]
  })
  baselineScopes!: string[];

  @ApiProperty({
    type: [String],
    example: ["https://www.googleapis.com/auth/gmail.send"]
  })
  defaultScopes!: string[];

  @ApiProperty({
    type: [String],
    example: [
      "https://www.googleapis.com/auth/gmail.send",
      "https://www.googleapis.com/auth/drive.file"
    ]
  })
  supportedScopes!: string[];

  @ApiProperty({
    enum: PROVIDER_CAPABILITIES,
    isArray: true,
    example: ["oauth", "refresh", "proxy"]
  })
  capabilities!: string[];

  @ApiProperty({ enum: PROVIDER_REFRESH_MODES, example: "stable_refresh" })
  refreshMode!: string;
}

export class ListIntegrationsResponseDto {
  @ApiProperty({ type: [IntegrationMetadataResponseDto] })
  integrations!: IntegrationMetadataResponseDto[];
}

export class IntegrationScopesResponseDto extends IntegrationMetadataResponseDto {
  @ApiProperty({ type: [ProviderScopeMetadataResponseDto] })
  scopeMetadata!: ProviderScopeMetadataResponseDto[];
}

export class IntegrationConfigResponseDto {
  @ApiProperty({ type: String, format: "uuid" })
  tenantId!: string;

  @ApiProperty({ type: String, example: "google-gmail" })
  integrationKey!: string;

  @ApiProperty({ type: String, example: "google" })
  providerKey!: string;

  @ApiProperty({
    type: [String],
    example: ["https://www.googleapis.com/auth/gmail.send"]
  })
  scopes!: string[];
}

export class UpdateIntegrationConfigRequestDto {
  @ApiProperty({
    type: [String],
    example: ["https://www.googleapis.com/auth/gmail.send"]
  })
  scopes!: string[];
}

export class UpdateOAuthWebhookConfigRequestDto {
  @ApiProperty({
    type: String,
    example: "https://app.internal.example.com/oauth-vault/webhooks",
    description: "Backend endpoint that receives signed OAuth completion webhooks."
  })
  url!: string;

  @ApiPropertyOptional({ type: Boolean, example: true })
  enabled?: boolean;
}

export class OAuthWebhookConfigResponseDto {
  @ApiProperty({ type: String, format: "uuid" })
  id!: string;

  @ApiProperty({ type: String, format: "uuid" })
  tenantId!: string;

  @ApiProperty({ type: String, example: "https://app.internal.example.com/oauth-vault/webhooks" })
  url!: string;

  @ApiProperty({ type: Boolean, example: true })
  enabled!: boolean;

  @ApiPropertyOptional({
    type: String,
    example: "0fAVVo44xHRCRs4NsjMOqlo39Hgp91oibfq69GDB7CI",
    description: "Returned only when a webhook config is created or the secret is rotated."
  })
  signingSecret?: string;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: String, format: "date-time" })
  updatedAt!: string;
}

export class TenantResponseDto {
  @ApiProperty({ type: String, format: "uuid" })
  id!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: "Acme Inc." })
  name?: string | null;

  @ApiProperty({ enum: TENANT_STATUSES, example: "ACTIVE" })
  status!: string;

  @ApiProperty({ type: [IntegrationConfigResponseDto] })
  integrationConfigs!: IntegrationConfigResponseDto[];

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: String, format: "date-time" })
  updatedAt!: string;
}

export class TenantSummaryResponseDto {
  @ApiProperty({ type: String, format: "uuid" })
  id!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: "Acme Inc." })
  name?: string | null;

  @ApiProperty({ enum: TENANT_STATUSES, example: "ACTIVE" })
  status!: string;

  @ApiProperty({ type: Number, example: 2 })
  apiKeyCount!: number;

  @ApiProperty({ type: Number, example: 12 })
  connectionCount!: number;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: String, format: "date-time" })
  updatedAt!: string;
}

export class ListTenantsResponseDto {
  @ApiProperty({ type: [TenantSummaryResponseDto] })
  tenants!: TenantSummaryResponseDto[];
}

export class TenantDetailResponseDto extends TenantSummaryResponseDto {
  @ApiProperty({ type: () => [IntegrationConfigResponseDto] })
  integrationConfigs!: IntegrationConfigResponseDto[];
}

export class CreateApiKeyRequestDto {
  @ApiPropertyOptional({ type: String, example: "Production broker key" })
  name?: string;
}

export class CreatedApiKeyResponseDto {
  @ApiProperty({ type: String, format: "uuid" })
  id!: string;

  @ApiProperty({ type: String, format: "uuid" })
  tenantId!: string;

  @ApiProperty({ type: String, example: "abCDef123_-x" })
  prefix!: string;

  @ApiProperty({
    type: String,
    example: "vault_abCDef123_-x_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
    description: "Returned once at creation time. Store it as the tenant bearer API key."
  })
  apiKey!: string;
}

export class RevokeApiKeyResponseDto {
  @ApiProperty({ type: Boolean, example: true })
  revoked!: boolean;
}

export class ApiKeyMetadataResponseDto {
  @ApiProperty({ type: String, format: "uuid" })
  id!: string;

  @ApiProperty({ type: String, format: "uuid" })
  tenantId!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: "Production broker key" })
  name!: string | null;

  @ApiProperty({ type: String, example: "abCDef123_-x" })
  prefix!: string;

  @ApiProperty({ enum: API_KEY_STATUSES, example: "ACTIVE" })
  status!: string;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: String, format: "date-time" })
  updatedAt!: string;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  lastUsedAt!: string | null;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  revokedAt!: string | null;
}

export class ListApiKeysResponseDto {
  @ApiProperty({ type: [ApiKeyMetadataResponseDto] })
  apiKeys!: ApiKeyMetadataResponseDto[];
}

export class AdminApiKeyMetadataResponseDto extends ApiKeyMetadataResponseDto {
  @ApiPropertyOptional({ type: String, nullable: true, example: "Acme Inc." })
  tenantName!: string | null;
}

export class ListAdminApiKeysResponseDto {
  @ApiProperty({ type: [AdminApiKeyMetadataResponseDto] })
  apiKeys!: AdminApiKeyMetadataResponseDto[];
}

export class AuthorizeConnectionRequestDto {
  @ApiProperty({ type: String, example: "google-gmail" })
  integrationKey!: string;

  @ApiProperty({
    type: String,
    example: "user-123",
    description: "Deployment-owned external user identifier."
  })
  userId!: string;

  @ApiPropertyOptional({
    type: String,
    example: "https://app.example.com/oauth/complete",
    description:
      "Optional browser UX URL to redirect to after the provider callback completes. Backend completion should be driven by signed OAuth webhooks."
  })
  redirectAfter?: string;
}

export class AuthorizationUrlResponseDto {
  @ApiProperty({
    type: String,
    example: "https://accounts.google.com/o/oauth2/v2/auth?client_id=..."
  })
  authorizationUrl!: string;
}

export class ReconnectConnectionRequestDto {
  @ApiPropertyOptional({ type: String, example: "https://app.example.com/oauth/reconnected" })
  redirectAfter?: string;
}

export class ReconnectConnectionResponseDto {
  @ApiProperty({ type: String, format: "uuid" })
  connectionId!: string;

  @ApiProperty({ type: String, example: "google-gmail" })
  integrationKey!: string;

  @ApiProperty({ type: String, example: "google" })
  providerKey!: string;

  @ApiProperty({ enum: CONNECTION_STATUSES, example: "RECONNECT_REQUIRED" })
  status!: string;

  @ApiProperty({
    type: String,
    example: "https://accounts.google.com/o/oauth2/v2/auth?client_id=..."
  })
  authorizationUrl!: string;
}

export class OAuthCallbackResponseDto {
  @ApiProperty({ type: String, format: "uuid" })
  connectionId!: string;
}

export class ConnectionResponseDto {
  @ApiProperty({ type: String, format: "uuid" })
  id!: string;

  @ApiProperty({ type: String, format: "uuid" })
  tenantId!: string;

  @ApiProperty({ type: String, example: "user-123" })
  userId!: string;

  @ApiProperty({ type: String, example: "google-gmail" })
  integrationKey!: string;

  @ApiProperty({ type: String, example: "google" })
  providerKey!: string;

  @ApiProperty({ type: String, nullable: true, example: "provider-account-123" })
  providerAccountId!: string | null;

  @ApiProperty({ type: String, nullable: true, example: "Ada Lovelace" })
  displayName!: string | null;

  @ApiProperty({
    type: [String],
    example: ["https://www.googleapis.com/auth/gmail.send"]
  })
  grantedScopes!: string[];

  @ApiProperty({ enum: CONNECTION_STATUSES, example: "ACTIVE" })
  status!: string;

  @ApiProperty({ type: Boolean, example: false })
  scopeUpdateAvailable!: boolean;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  expiresAt!: string | null;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  refreshAfter!: string | null;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  reconnectRequiredAt!: string | null;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: String, format: "date-time" })
  updatedAt!: string;
}

export class ListConnectionsResponseDto {
  @ApiProperty({ type: [ConnectionResponseDto] })
  connections!: ConnectionResponseDto[];
}

export class AdminConnectionResponseDto extends ConnectionResponseDto {
  @ApiPropertyOptional({ type: String, nullable: true, example: "Acme Inc." })
  tenantName!: string | null;
}

export class ListAdminConnectionsResponseDto {
  @ApiProperty({ type: [AdminConnectionResponseDto] })
  connections!: AdminConnectionResponseDto[];
}

export class WebhookDeliveryResponseDto {
  @ApiProperty({ type: String, format: "uuid" })
  id!: string;

  @ApiProperty({ type: String, format: "uuid" })
  tenantId!: string;

  @ApiProperty({ type: String, example: "oauth.connection.succeeded" })
  type!: string;

  @ApiProperty({ type: "object", additionalProperties: true })
  payload!: unknown;

  @ApiProperty({ enum: WEBHOOK_DELIVERY_STATUSES, example: "PENDING" })
  status!: string;

  @ApiProperty({ type: Number, example: 1 })
  attemptCount!: number;

  @ApiProperty({ type: String, format: "date-time" })
  nextAttemptAt!: string;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  lockedUntil!: string | null;

  @ApiProperty({ type: String, nullable: true, example: "Webhook returned HTTP 500" })
  lastError!: string | null;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  deliveredAt!: string | null;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;

  @ApiProperty({ type: String, format: "date-time" })
  updatedAt!: string;
}

export class ListWebhookDeliveriesResponseDto {
  @ApiProperty({ type: [WebhookDeliveryResponseDto] })
  deliveries!: WebhookDeliveryResponseDto[];
}

export class TestOAuthWebhookRequestDto {
  @ApiPropertyOptional({
    type: Boolean,
    example: false,
    description: "When true, attempts immediate delivery after enqueueing the test event."
  })
  sendNow?: boolean;
}

export class WebhookDeliveryResultResponseDto {
  @ApiProperty({ type: Boolean, example: true })
  claimed!: boolean;

  @ApiPropertyOptional({ type: Boolean, example: true })
  delivered?: boolean;

  @ApiPropertyOptional({ type: Boolean, example: true })
  retryScheduled?: boolean;

  @ApiPropertyOptional({ type: Boolean, example: true })
  terminal?: boolean;

  @ApiPropertyOptional({ type: Boolean, example: true })
  disabled?: boolean;
}

export class WebhookDeliveryActionResponseDto {
  @ApiProperty({ type: WebhookDeliveryResponseDto })
  delivery!: WebhookDeliveryResponseDto;

  @ApiPropertyOptional({ type: WebhookDeliveryResultResponseDto })
  deliveryResult?: WebhookDeliveryResultResponseDto;
}

export class IssueTokenRequestDto {
  @ApiProperty({
    type: [String],
    example: ["https://www.googleapis.com/auth/gmail.send"]
  })
  requiredScopes!: string[];
}

export class IssueTokenResponseDto {
  @ApiProperty({
    type: String,
    description: "Fresh provider access token for the requested connection."
  })
  accessToken!: string;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  expiresAt!: string | null;

  @ApiProperty({ type: String, example: "google" })
  providerKey!: string;

  @ApiProperty({ type: String, example: "google-gmail" })
  integrationKey!: string;

  @ApiProperty({ type: String, format: "uuid" })
  connectionId!: string;

  @ApiProperty({
    type: [String],
    example: ["https://www.googleapis.com/auth/gmail.send"]
  })
  grantedScopes!: string[];
}

export class ProxyRequestDto {
  @ApiProperty({
    enum: ["POST"],
    example: "POST",
    description: "Allowed methods depend on the connected provider proxy rules."
  })
  method!: string;

  @ApiProperty({
    type: String,
    example: "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
  })
  url!: string;

  @ApiPropertyOptional({
    type: "object",
    additionalProperties: true,
    example: { "content-type": "application/json" },
    description: "Caller auth, cookie, and set-cookie headers are stripped."
  })
  headers?: Record<string, string | string[] | undefined>;

  @ApiPropertyOptional({
    type: "object",
    additionalProperties: true,
    description: "JSON body forwarded to the provider request."
  })
  body?: unknown;
}

export class ProxyResponseDto {
  @ApiProperty({ type: Number, example: 202 })
  status!: number;

  @ApiProperty({
    type: "object",
    additionalProperties: true,
    nullable: true,
    description: "Parsed JSON response, response text, or null for an empty response."
  })
  body!: unknown;
}
