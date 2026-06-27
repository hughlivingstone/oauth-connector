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

export const API_KEY_STATUSES = ["ACTIVE", "REVOKED"] as const;
export const PROVIDER_CAPABILITIES = ["oauth", "refresh", "proxy"] as const;
export const PROVIDER_REFRESH_MODES = [
  "stable_refresh",
  "rotating_refresh",
  "none"
] as const;

export class AdminLoginRequestDto {
  @ApiProperty({ example: "admin@example.com" })
  email!: string;

  @ApiProperty({ example: "correct horse battery staple" })
  password!: string;
}

export class AdminUserResponseDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "admin@example.com" })
  email!: string;

  @ApiProperty({ example: "Admin User" })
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
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ enum: ADMIN_ROLES, example: "EDITOR" })
  role!: string;

  @ApiProperty({ enum: ADMIN_INVITE_STATUSES, example: "ACTIVE" })
  status!: string;

  @ApiProperty({ format: "uuid", nullable: true })
  createdByAdminUserId!: string | null;

  @ApiProperty({ format: "uuid", nullable: true })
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
    example: "xqV7lGwl5mLK7u3aZ-w16DshKzi2CE3D_6l1kq6mF6U",
    description: "Returned once at invite creation. Only a hash is stored."
  })
  token!: string;

  @ApiProperty({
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
  @ApiProperty({ example: "new.admin@example.com" })
  email!: string;

  @ApiProperty({ example: "New Admin" })
  name!: string;

  @ApiProperty({ example: "correct horse battery staple" })
  password!: string;
}

export class HealthResponseDto {
  @ApiProperty({ type: Boolean, example: true })
  ok!: boolean;
}

export class CreateTenantRequestDto {
  @ApiPropertyOptional({ example: "Acme Inc." })
  name?: string;
}

export class ProviderScopeMetadataResponseDto {
  @ApiProperty({ example: "https://www.googleapis.com/auth/gmail.send" })
  scope!: string;

  @ApiProperty({ example: "gmail.send" })
  label!: string;

  @ApiPropertyOptional({ example: "Send mail as the signed-in user." })
  description?: string;

  @ApiPropertyOptional({ example: "gmail" })
  group?: string;
}

export class ProviderMetadataResponseDto {
  @ApiProperty({ example: "google" })
  providerKey!: string;

  @ApiProperty({ example: "Google" })
  displayName!: string;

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

export class ListProvidersResponseDto {
  @ApiProperty({ type: [ProviderMetadataResponseDto] })
  providers!: ProviderMetadataResponseDto[];
}

export class ProviderScopesResponseDto extends ProviderMetadataResponseDto {
  @ApiProperty({ type: [ProviderScopeMetadataResponseDto] })
  scopeMetadata!: ProviderScopeMetadataResponseDto[];
}

export class ProviderConfigResponseDto {
  @ApiProperty({ format: "uuid" })
  tenantId!: string;

  @ApiProperty({ example: "google" })
  providerKey!: string;

  @ApiProperty({
    type: [String],
    example: ["https://www.googleapis.com/auth/gmail.send"]
  })
  scopes!: string[];
}

export class UpdateProviderConfigRequestDto {
  @ApiProperty({
    type: [String],
    example: ["https://www.googleapis.com/auth/gmail.send"]
  })
  scopes!: string[];
}

export class UpdateOAuthWebhookConfigRequestDto {
  @ApiProperty({
    example: "https://app.internal.example.com/oauth-vault/webhooks",
    description: "Backend endpoint that receives signed OAuth completion webhooks."
  })
  url!: string;

  @ApiPropertyOptional({ example: true })
  enabled?: boolean;
}

export class OAuthWebhookConfigResponseDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ format: "uuid" })
  tenantId!: string;

  @ApiProperty({ example: "https://app.internal.example.com/oauth-vault/webhooks" })
  url!: string;

  @ApiProperty({ type: Boolean, example: true })
  enabled!: boolean;

  @ApiPropertyOptional({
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
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiPropertyOptional({ nullable: true, example: "Acme Inc." })
  name?: string | null;

  @ApiProperty({ type: [ProviderConfigResponseDto] })
  providerConfigs!: ProviderConfigResponseDto[];

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;
}

export class TenantSummaryResponseDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiPropertyOptional({ nullable: true, example: "Acme Inc." })
  name?: string | null;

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
  @ApiProperty({ type: () => [ProviderConfigResponseDto] })
  providerConfigs!: ProviderConfigResponseDto[];
}

export class CreateApiKeyRequestDto {
  @ApiPropertyOptional({ example: "Production broker key" })
  name?: string;
}

export class CreatedApiKeyResponseDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ format: "uuid" })
  tenantId!: string;

  @ApiProperty({ example: "abCDef123_-x" })
  prefix!: string;

  @ApiProperty({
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
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ format: "uuid" })
  tenantId!: string;

  @ApiPropertyOptional({ nullable: true, example: "Production broker key" })
  name!: string | null;

  @ApiProperty({ example: "abCDef123_-x" })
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

export class AuthorizeConnectionRequestDto {
  @ApiProperty({ example: "google" })
  providerKey!: string;

  @ApiProperty({
    example: "user-123",
    description: "Deployment-owned external user identifier."
  })
  userId!: string;

  @ApiPropertyOptional({
    example: "https://app.example.com/oauth/complete",
    description:
      "Optional browser UX URL to redirect to after the provider callback completes. Backend completion should be driven by signed OAuth webhooks."
  })
  redirectAfter?: string;
}

export class AuthorizationUrlResponseDto {
  @ApiProperty({
    example: "https://accounts.google.com/o/oauth2/v2/auth?client_id=..."
  })
  authorizationUrl!: string;
}

export class ReconnectConnectionRequestDto {
  @ApiPropertyOptional({ example: "https://app.example.com/oauth/reconnected" })
  redirectAfter?: string;
}

export class ReconnectConnectionResponseDto {
  @ApiProperty({ format: "uuid" })
  connectionId!: string;

  @ApiProperty({ example: "google" })
  providerKey!: string;

  @ApiProperty({ enum: CONNECTION_STATUSES, example: "RECONNECT_REQUIRED" })
  status!: string;

  @ApiProperty({
    example: "https://accounts.google.com/o/oauth2/v2/auth?client_id=..."
  })
  authorizationUrl!: string;
}

export class OAuthCallbackResponseDto {
  @ApiProperty({ format: "uuid" })
  connectionId!: string;
}

export class ConnectionResponseDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ format: "uuid" })
  tenantId!: string;

  @ApiProperty({ example: "user-123" })
  userId!: string;

  @ApiProperty({ example: "google" })
  providerKey!: string;

  @ApiProperty({ nullable: true, example: "provider-account-123" })
  providerAccountId!: string | null;

  @ApiProperty({ nullable: true, example: "Ada Lovelace" })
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

export class IssueTokenRequestDto {
  @ApiProperty({
    type: [String],
    example: ["https://www.googleapis.com/auth/gmail.send"]
  })
  requiredScopes!: string[];
}

export class IssueTokenResponseDto {
  @ApiProperty({
    description: "Fresh provider access token for the requested connection."
  })
  accessToken!: string;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  expiresAt!: string | null;

  @ApiProperty({ example: "google" })
  providerKey!: string;

  @ApiProperty({ format: "uuid" })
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
    nullable: true,
    description: "Parsed JSON response, response text, or null for an empty response."
  })
  body!: unknown;
}
