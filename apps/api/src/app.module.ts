import { Module } from "@nestjs/common";
import { ServerCoreModule, type AppEnv } from "@oauth-vault/server";
import { AdminAuthController } from "./admin-auth.controller";
import { AdminAuthService } from "./admin-auth.service";
import { AdminController } from "./admin.controller";
import { AdminGuard } from "./admin.guard";
import { ApiKeysController } from "./api-keys.controller";
import { ApiKeysService } from "./api-keys.service";
import { BrokerController } from "./broker.controller";
import { BrokerService } from "./broker.service";
import { ConnectionsController } from "./connections.controller";
import { ConnectionsService } from "./connections.service";
import { HealthController } from "./health.controller";
import { IntegrationConfigsService } from "./integration-configs.service";
import { OAuthController } from "./oauth.controller";
import { OAuthService } from "./oauth.service";
import { TenantAuthGuard } from "./tenant-auth.guard";
import { TenantsController } from "./tenants.controller";
import { TenantsService } from "./tenants.service";

@Module({
  imports: [ServerCoreModule],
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
    AdminGuard,
    AdminAuthService,
    TenantAuthGuard,
    ApiKeysService,
    TenantsService,
    IntegrationConfigsService,
    ConnectionsService,
    OAuthService,
    BrokerService
  ]
})
export class AppModule {}

export type { AppEnv };
