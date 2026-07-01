import "reflect-metadata";
import { Module, type INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { OAuthWebhookService } from "@oauth-vault/server";
import { afterEach, describe, expect, it } from "vitest";
import { AdminAuthController } from "../src/admin-auth.controller";
import { AdminAuthService } from "../src/admin-auth.service";
import { AdminController } from "../src/admin.controller";
import { AdminGuard } from "../src/admin.guard";
import { ApiKeysController } from "../src/api-keys.controller";
import { ApiKeysService } from "../src/api-keys.service";
import { BrokerController } from "../src/broker.controller";
import { BrokerService } from "../src/broker.service";
import { ConnectionsController } from "../src/connections.controller";
import { ConnectionsService } from "../src/connections.service";
import { HealthController } from "../src/health.controller";
import {
  ADMIN_API_KEY_SECURITY,
  ADMIN_SESSION_COOKIE_SECURITY,
  createOpenApiDocument,
  TENANT_API_KEY_SECURITY,
  setupOpenApi
} from "../src/openapi";
import { OAuthController } from "../src/oauth.controller";
import { OAuthService } from "../src/oauth.service";
import { IntegrationConfigsService } from "../src/integration-configs.service";
import { TenantAuthGuard } from "../src/tenant-auth.guard";
import { TenantsController } from "../src/tenants.controller";
import { TenantsService } from "../src/tenants.service";

@Module({
  controllers: [
    HealthController,
    TenantsController,
    ApiKeysController,
    AdminAuthController,
    AdminController,
    OAuthController,
    ConnectionsController,
    BrokerController
  ],
  providers: [
    { provide: TenantsService, useValue: {} },
    { provide: ApiKeysService, useValue: {} },
    { provide: AdminAuthService, useValue: {} },
    { provide: IntegrationConfigsService, useValue: {} },
    { provide: OAuthWebhookService, useValue: {} },
    { provide: OAuthService, useValue: {} },
    { provide: ConnectionsService, useValue: {} },
    { provide: BrokerService, useValue: {} },
    { provide: ConfigService, useValue: { getOrThrow: () => "test-admin-key" } },
    { provide: AdminGuard, useValue: { canActivate: () => true } },
    { provide: TenantAuthGuard, useValue: { canActivate: () => true } }
  ]
})
class OpenApiTestModule {}

describe("OpenAPI docs", () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it("generates key routes with tenant and admin auth schemes", async () => {
    app = await createTestApp();
    const document = createOpenApiDocument(app);

    expect(document.components?.securitySchemes?.[TENANT_API_KEY_SECURITY]).toMatchObject({
      type: "http",
      scheme: "bearer"
    });
    expect(document.components?.securitySchemes?.[ADMIN_API_KEY_SECURITY]).toMatchObject({
      type: "apiKey",
      in: "header",
      name: "x-admin-key"
    });
    expect(
      document.components?.securitySchemes?.[ADMIN_SESSION_COOKIE_SECURITY]
    ).toMatchObject({
      type: "apiKey",
      in: "cookie",
      name: "oauth_vault_admin"
    });

    expect(Object.keys(document.paths)).toEqual(
      expect.arrayContaining([
        "/health",
        "/v1/tenants",
        "/v1/tenants/{tenantId}/api-keys",
        "/v1/admin/auth/login",
        "/v1/admin/auth/logout",
        "/v1/admin/auth/me",
        "/v1/admin/users",
        "/v1/admin/users/{id}/disable",
        "/v1/admin/users/{id}/role",
        "/v1/admin/invites",
        "/v1/admin/invites/{id}",
        "/v1/admin/invites/{token}/accept",
        "/v1/admin/tenants",
        "/v1/admin/connections",
        "/v1/admin/api-keys",
        "/v1/admin/tenants/{tenantId}",
        "/v1/admin/tenants/{tenantId}/status",
        "/v1/admin/tenants/{tenantId}/api-keys",
        "/v1/admin/tenants/{tenantId}/connections",
        "/v1/admin/tenants/{tenantId}/connections/{connectionId}",
        "/v1/admin/integrations",
        "/v1/admin/integrations/{integrationKey}/scopes",
        "/v1/admin/tenants/{tenantId}/integration-configs/{integrationKey}",
        "/v1/admin/tenants/{tenantId}/oauth-webhook",
        "/v1/admin/tenants/{tenantId}/oauth-webhook/rotate-secret",
        "/v1/admin/tenants/{tenantId}/oauth-webhook/deliveries",
        "/v1/admin/tenants/{tenantId}/oauth-webhook/test",
        "/v1/admin/tenants/{tenantId}/oauth-webhook/deliveries/{deliveryId}/retry",
        "/v1/connections/authorize",
        "/v1/oauth/callback",
        "/v1/connections",
        "/v1/connections/{connectionId}",
        "/v1/connections/{connectionId}/reconnect",
        "/v1/connections/{connectionId}/token",
        "/v1/connections/{connectionId}/proxy"
      ])
    );

    expect(document.paths["/v1/connections"]?.get?.security).toContainEqual({
      [TENANT_API_KEY_SECURITY]: []
    });
    expect(document.paths["/v1/connections/{connectionId}/token"]?.post?.security).toContainEqual(
      {
        [TENANT_API_KEY_SECURITY]: []
      }
    );
    expect(document.paths["/v1/tenants/{tenantId}/api-keys"]?.post?.security).toContainEqual({
      [ADMIN_API_KEY_SECURITY]: []
    });
    expect(document.paths["/v1/admin/tenants"]?.get?.security).toContainEqual({
      [ADMIN_API_KEY_SECURITY]: []
    });
    expect(document.paths["/v1/admin/tenants"]?.get?.security).toContainEqual({
      [ADMIN_SESSION_COOKIE_SECURITY]: []
    });
    expect(document.paths["/v1/admin/connections"]?.get?.security).toContainEqual({
      [ADMIN_API_KEY_SECURITY]: []
    });
    expect(
      document.paths["/v1/admin/tenants/{tenantId}/api-keys"]?.get?.security
    ).toContainEqual({
      [ADMIN_API_KEY_SECURITY]: []
    });
    expect(document.paths["/v1/tenants"]?.post?.security).toBeUndefined();

    expect(document.components?.schemas).toHaveProperty("AuthorizeConnectionRequestDto");
    expect(document.components?.schemas).toHaveProperty("ConnectionResponseDto");
    expect(document.components?.schemas).toHaveProperty("AdminConnectionResponseDto");
    expect(document.components?.schemas).toHaveProperty("ListAdminConnectionsResponseDto");
    expect(document.components?.schemas).toHaveProperty("ListTenantsResponseDto");
    expect(document.components?.schemas).toHaveProperty("AdminCreateTenantRequestDto");
    expect(document.components?.schemas).toHaveProperty("UpdateTenantStatusRequestDto");
    expect(document.components?.schemas).toHaveProperty("ApiKeyMetadataResponseDto");
    expect(document.components?.schemas).toHaveProperty("AdminApiKeyMetadataResponseDto");
    expect(document.components?.schemas).toHaveProperty("ListAdminApiKeysResponseDto");
    expect(document.components?.schemas).toHaveProperty("ListIntegrationsResponseDto");
    expect(document.components?.schemas).toHaveProperty("IntegrationScopesResponseDto");
    expect(document.components?.schemas).toHaveProperty("UpdateIntegrationConfigRequestDto");
    expect(document.components?.schemas).toHaveProperty("UpdateOAuthWebhookConfigRequestDto");
    expect(document.components?.schemas).toHaveProperty("OAuthWebhookConfigResponseDto");
    expect(document.components?.schemas).toHaveProperty("WebhookDeliveryResponseDto");
    expect(document.components?.schemas).toHaveProperty("ListWebhookDeliveriesResponseDto");
    expect(document.components?.schemas).toHaveProperty("TestOAuthWebhookRequestDto");
    expect(document.components?.schemas).toHaveProperty("WebhookDeliveryActionResponseDto");
    expect(document.components?.schemas).toHaveProperty("AdminLoginRequestDto");
    expect(document.components?.schemas).toHaveProperty("AdminUserResponseDto");
    expect(document.components?.schemas).toHaveProperty("CreateAdminInviteResponseDto");
    expect(document.components?.schemas).toHaveProperty("IssueTokenRequestDto");
    expect(document.components?.schemas).toHaveProperty("ProxyRequestDto");
  });

  it("registers the Swagger UI and JSON document routes", async () => {
    app = await createTestApp();
    setupOpenApi(app);
    await app.init();

    const express = app.getHttpAdapter().getInstance() as {
      _router?: { stack?: Array<{ route?: { path?: string } }> };
      router?: { stack?: Array<{ route?: { path?: string } }> };
    };
    const routes = (express._router?.stack ?? express.router?.stack ?? [])
      .map((layer) => layer.route?.path)
      .filter(Boolean);

    expect(routes).toEqual(expect.arrayContaining(["/docs", "/docs-json"]));
  });
});

function createTestApp(): Promise<INestApplication> {
  return NestFactory.create(OpenApiTestModule, {
    abortOnError: false,
    logger: false
  });
}
