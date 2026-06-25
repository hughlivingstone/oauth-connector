import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export const CONNECTION_STATUSES = [
  "ACTIVE",
  "REFRESH_FAILED_RETRYABLE",
  "RECONNECT_REQUIRED",
  "REVOKED",
  "DELETED"
] as const;

export class HealthResponseDto {
  @ApiProperty({ example: true })
  ok!: boolean;
}

export class CreateTenantRequestDto {
  @ApiPropertyOptional({ example: "Acme Inc." })
  name?: string;
}

export class TenantResponseDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiPropertyOptional({ nullable: true, example: "Acme Inc." })
  name?: string | null;

  @ApiProperty({
    type: [String],
    example: [
      "https://graph.microsoft.com/User.Read",
      "https://graph.microsoft.com/Mail.Send"
    ]
  })
  microsoftScopes!: string[];

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: string;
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
  @ApiProperty({ example: true })
  revoked!: boolean;
}

export class ProviderScopesResponseDto {
  @ApiProperty({ example: "microsoft" })
  providerKey!: string;

  @ApiProperty({
    type: [String],
    example: ["openid", "profile", "email", "offline_access"]
  })
  baselineScopes!: string[];

  @ApiProperty({
    type: [String],
    example: [
      "https://graph.microsoft.com/User.Read",
      "https://graph.microsoft.com/Mail.Send"
    ]
  })
  scopes!: string[];
}

export class ProviderConfigResponseDto {
  @ApiProperty({ format: "uuid" })
  tenantId!: string;

  @ApiProperty({ example: "microsoft" })
  providerKey!: string;

  @ApiProperty({
    type: [String],
    example: [
      "https://graph.microsoft.com/User.Read",
      "https://graph.microsoft.com/Mail.Send"
    ]
  })
  scopes!: string[];
}

export class UpdateMicrosoftProviderConfigRequestDto {
  @ApiProperty({
    type: [String],
    example: [
      "https://graph.microsoft.com/User.Read",
      "https://graph.microsoft.com/Mail.Send"
    ]
  })
  scopes!: string[];
}

export class AuthorizeConnectionRequestDto {
  @ApiProperty({ example: "microsoft" })
  providerKey!: string;

  @ApiProperty({
    example: "user-123",
    description: "Deployment-owned external user identifier."
  })
  userId!: string;

  @ApiPropertyOptional({
    example: "https://app.example.com/oauth/complete",
    description: "Optional URL to redirect to after the provider callback completes."
  })
  redirectAfter?: string;
}

export class AuthorizationUrlResponseDto {
  @ApiProperty({
    example:
      "https://login.microsoftonline.com/common/oauth2/v2.0/authorize?client_id=..."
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

  @ApiProperty({ example: "microsoft" })
  providerKey!: string;

  @ApiProperty({ enum: CONNECTION_STATUSES, example: "RECONNECT_REQUIRED" })
  status!: string;

  @ApiProperty({
    example:
      "https://login.microsoftonline.com/common/oauth2/v2.0/authorize?client_id=..."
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

  @ApiProperty({ example: "microsoft" })
  providerKey!: string;

  @ApiProperty({ nullable: true, example: "provider-account-123" })
  providerAccountId!: string | null;

  @ApiProperty({ nullable: true, example: "Ada Lovelace" })
  displayName!: string | null;

  @ApiProperty({
    type: [String],
    example: [
      "https://graph.microsoft.com/User.Read",
      "https://graph.microsoft.com/Mail.Send"
    ]
  })
  grantedScopes!: string[];

  @ApiProperty({ enum: CONNECTION_STATUSES, example: "ACTIVE" })
  status!: string;

  @ApiProperty({ example: false })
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
    example: ["https://graph.microsoft.com/Mail.Send"]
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

  @ApiProperty({ example: "microsoft" })
  providerKey!: string;

  @ApiProperty({ format: "uuid" })
  connectionId!: string;

  @ApiProperty({
    type: [String],
    example: ["https://graph.microsoft.com/Mail.Send"]
  })
  grantedScopes!: string[];
}

export class ProxyRequestDto {
  @ApiProperty({
    enum: ["POST"],
    example: "POST",
    description: "Current policy allows POST requests to Microsoft Graph sendMail."
  })
  method!: string;

  @ApiProperty({
    example: "https://graph.microsoft.com/v1.0/me/sendMail"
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
  @ApiProperty({ example: 202 })
  status!: number;

  @ApiProperty({
    nullable: true,
    description: "Parsed JSON response, response text, or null for an empty response."
  })
  body!: unknown;
}
