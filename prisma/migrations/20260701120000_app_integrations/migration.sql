-- Destructive app-integration migration. This project is not live, so legacy
-- provider-scoped config rows and credentials are discarded instead of preserved.

DROP TABLE IF EXISTS "provider_configs";

DELETE FROM "token_versions";
DELETE FROM "connections";
DELETE FROM "oauth_states";

CREATE TABLE "integration_configs" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "integration_key" TEXT NOT NULL,
    "provider_key" TEXT NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "integration_configs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "integration_configs_tenant_id_integration_key_key" ON "integration_configs"("tenant_id", "integration_key");
CREATE INDEX "integration_configs_tenant_id_provider_key_idx" ON "integration_configs"("tenant_id", "provider_key");

ALTER TABLE "integration_configs" ADD CONSTRAINT "integration_configs_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "integration_configs" (
    "id",
    "tenant_id",
    "integration_key",
    "provider_key",
    "scopes",
    "updated_at"
)
SELECT md5("tenants"."id"::TEXT || ':google-gmail')::UUID,
       "tenants"."id",
       'google-gmail',
       'google',
       ARRAY['https://www.googleapis.com/auth/gmail.send']::TEXT[],
       CURRENT_TIMESTAMP
FROM "tenants"
UNION ALL
SELECT md5("tenants"."id"::TEXT || ':google-calendar')::UUID,
       "tenants"."id",
       'google-calendar',
       'google',
       ARRAY['https://www.googleapis.com/auth/calendar.events']::TEXT[],
       CURRENT_TIMESTAMP
FROM "tenants"
UNION ALL
SELECT md5("tenants"."id"::TEXT || ':google-drive')::UUID,
       "tenants"."id",
       'google-drive',
       'google',
       ARRAY['https://www.googleapis.com/auth/drive.file']::TEXT[],
       CURRENT_TIMESTAMP
FROM "tenants"
UNION ALL
SELECT md5("tenants"."id"::TEXT || ':microsoft-outlook')::UUID,
       "tenants"."id",
       'microsoft-outlook',
       'microsoft',
       ARRAY['https://graph.microsoft.com/Mail.Send']::TEXT[],
       CURRENT_TIMESTAMP
FROM "tenants"
UNION ALL
SELECT md5("tenants"."id"::TEXT || ':microsoft-calendar')::UUID,
       "tenants"."id",
       'microsoft-calendar',
       'microsoft',
       ARRAY['https://graph.microsoft.com/Calendars.ReadWrite']::TEXT[],
       CURRENT_TIMESTAMP
FROM "tenants"
UNION ALL
SELECT md5("tenants"."id"::TEXT || ':microsoft-onedrive')::UUID,
       "tenants"."id",
       'microsoft-onedrive',
       'microsoft',
       ARRAY['https://graph.microsoft.com/Files.ReadWrite']::TEXT[],
       CURRENT_TIMESTAMP
FROM "tenants"
UNION ALL
SELECT md5("tenants"."id"::TEXT || ':github')::UUID,
       "tenants"."id",
       'github',
       'github',
       ARRAY['read:user', 'user:email']::TEXT[],
       CURRENT_TIMESTAMP
FROM "tenants"
UNION ALL
SELECT md5("tenants"."id"::TEXT || ':slack')::UUID,
       "tenants"."id",
       'slack',
       'slack',
       ARRAY['bot:chat:write']::TEXT[],
       CURRENT_TIMESTAMP
FROM "tenants"
UNION ALL
SELECT md5("tenants"."id"::TEXT || ':notion')::UUID,
       "tenants"."id",
       'notion',
       'notion',
       ARRAY['content:read']::TEXT[],
       CURRENT_TIMESTAMP
FROM "tenants";

ALTER TABLE "oauth_states" ADD COLUMN "integration_key" TEXT;
ALTER TABLE "oauth_states" ALTER COLUMN "integration_key" SET NOT NULL;
CREATE INDEX "oauth_states_tenant_id_integration_key_idx" ON "oauth_states"("tenant_id", "integration_key");

ALTER TABLE "connections" DROP CONSTRAINT IF EXISTS "connections_tenant_id_user_id_provider_key_key";
DROP INDEX IF EXISTS "connections_tenant_id_user_id_provider_key_key";
ALTER TABLE "connections" ADD COLUMN "integration_key" TEXT;
ALTER TABLE "connections" ALTER COLUMN "integration_key" SET NOT NULL;
CREATE UNIQUE INDEX "connections_tenant_id_user_id_integration_key_key" ON "connections"("tenant_id", "user_id", "integration_key");
CREATE INDEX "connections_tenant_id_integration_key_idx" ON "connections"("tenant_id", "integration_key");

ALTER TABLE "token_versions" ADD COLUMN "integration_key" TEXT;
ALTER TABLE "token_versions" ALTER COLUMN "integration_key" SET NOT NULL;
CREATE INDEX "token_versions_tenant_id_integration_key_idx" ON "token_versions"("tenant_id", "integration_key");
