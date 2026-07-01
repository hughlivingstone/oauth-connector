import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Prisma app integration schema", () => {
  it("uses integration config and integration-scoped connection uniqueness", () => {
    const schema = readFileSync("prisma/schema.prisma", "utf8");
    const connectionModel = extractModel(schema, "Connection");

    expect(schema).toMatch(/model\s+IntegrationConfig\b/);
    expect(schema).not.toMatch(/model\s+ProviderConfig\b/);
    expect(connectionModel).toContain("@@unique([tenantId, userId, integrationKey])");
    expect(connectionModel).not.toContain("@@unique([tenantId, userId, providerKey])");

    for (const model of ["OAuthState", "Connection", "TokenVersion"]) {
      expect(extractModel(schema, model)).toMatch(/\bintegrationKey\s+String\b/);
    }
  });

  it("drops legacy provider configs without backfilling provider keys as integrations", () => {
    const migration = readFileSync(
      "prisma/migrations/20260701120000_app_integrations/migration.sql",
      "utf8"
    );

    expect(migration).toContain('DROP TABLE IF EXISTS "provider_configs"');
    expect(migration).toContain('CREATE TABLE "integration_configs"');
    expect(migration).toContain('DELETE FROM "token_versions"');
    expect(migration).toContain('DELETE FROM "connections"');
    expect(migration).toContain('DELETE FROM "oauth_states"');
    expect(migration).not.toMatch(/SET\s+"integration_key"\s*=\s*"provider_key"/);
  });
});

function extractModel(schema: string, modelName: string): string {
  const match = schema.match(new RegExp(`model ${modelName} \\{[\\s\\S]*?\\n\\}`));
  if (!match) {
    throw new Error(`Model not found: ${modelName}`);
  }
  return match[0];
}
