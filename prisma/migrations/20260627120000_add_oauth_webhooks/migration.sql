CREATE TYPE "WebhookDeliveryStatus" AS ENUM ('PENDING', 'DELIVERING', 'DELIVERED', 'FAILED', 'DISABLED');

CREATE TABLE "oauth_webhook_configs" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "url" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "secret_algorithm" TEXT NOT NULL,
  "secret_ciphertext" TEXT NOT NULL,
  "secret_nonce" TEXT NOT NULL,
  "secret_auth_tag" TEXT NOT NULL,
  "secret_aad" TEXT NOT NULL,
  "secret_encryption_format_version" INTEGER NOT NULL DEFAULT 1,
  "secret_key_provider" TEXT NOT NULL,
  "secret_key_id" TEXT NOT NULL,
  "secret_key_algorithm" TEXT NOT NULL,
  "secret_encrypted_data_key" TEXT NOT NULL,
  "secret_encrypted_data_key_nonce" TEXT,
  "secret_encrypted_data_key_auth_tag" TEXT,
  "secret_key_aad" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "oauth_webhook_configs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "webhook_deliveries" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "type" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" "WebhookDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "attempt_count" INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "locked_until" TIMESTAMP(3),
  "last_error" TEXT,
  "delivered_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "webhook_deliveries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "oauth_webhook_configs_tenant_id_key" ON "oauth_webhook_configs"("tenant_id");
CREATE INDEX "webhook_deliveries_tenant_id_status_idx" ON "webhook_deliveries"("tenant_id", "status");
CREATE INDEX "webhook_deliveries_status_next_attempt_at_idx" ON "webhook_deliveries"("status", "next_attempt_at");

ALTER TABLE "oauth_webhook_configs"
  ADD CONSTRAINT "oauth_webhook_configs_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "webhook_deliveries"
  ADD CONSTRAINT "webhook_deliveries_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
