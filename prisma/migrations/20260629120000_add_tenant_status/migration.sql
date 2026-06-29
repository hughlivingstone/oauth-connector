CREATE TYPE "TenantStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

ALTER TABLE "tenants"
  ADD COLUMN "status" "TenantStatus" NOT NULL DEFAULT 'ACTIVE';

CREATE INDEX "tenants_status_idx" ON "tenants"("status");
