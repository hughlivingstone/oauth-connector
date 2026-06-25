import { type INestApplication } from "@nestjs/common";
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from "@nestjs/swagger";

export const OPENAPI_DOCS_PATH = "docs";
export const OPENAPI_JSON_PATH = "docs-json";
export const TENANT_API_KEY_SECURITY = "tenantApiKey";
export const ADMIN_API_KEY_SECURITY = "adminApiKey";

export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle("OAuth Vault API")
    .setDescription(
      "Deployment-owned OAuth token broker API. Tenant routes use bearer API keys; admin/bootstrap routes use a deployment admin key or are explicitly unauthenticated in the current prototype."
    )
    .setVersion("0.1.0")
    .addServer("/", "Current API host")
    .addBearerAuth(
      {
        type: "http",
        scheme: "bearer",
        bearerFormat: "Tenant API key",
        description:
          "Tenant API key in the Authorization header: Bearer vault_<prefix>_<secret>."
      },
      TENANT_API_KEY_SECURITY
    )
    .addApiKey(
      {
        type: "apiKey",
        in: "header",
        name: "x-admin-key",
        description: "Deployment admin key from ADMIN_API_KEY."
      },
      ADMIN_API_KEY_SECURITY
    )
    .build();

  return SwaggerModule.createDocument(app, config, {
    operationIdFactory: (_controllerKey, methodKey) => methodKey
  });
}

export function setupOpenApi(app: INestApplication): OpenAPIObject {
  const document = createOpenApiDocument(app);
  SwaggerModule.setup(OPENAPI_DOCS_PATH, app, () => document, {
    jsonDocumentUrl: OPENAPI_JSON_PATH,
    customSiteTitle: "OAuth Vault API Docs",
    swaggerOptions: {
      persistAuthorization: true
    }
  });
  return document;
}
