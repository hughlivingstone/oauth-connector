import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AdminController } from "./admin.controller";
import { AdminGuard } from "./admin.guard";
import { ApiKeysController } from "./api-keys.controller";
import { ApiKeysService } from "./api-keys.service";
import { AppEnv, validateEnv } from "./config";
import { AuditService } from "./audit.service";
import { BrokerController } from "./broker.controller";
import { BrokerService } from "./broker.service";
import { ConnectionsController } from "./connections.controller";
import { ConnectionsService } from "./connections.service";
import { HealthController } from "./health.controller";
import { microsoftClientProvider } from "./microsoft.provider";
import { OAuthController } from "./oauth.controller";
import { OAuthService } from "./oauth.service";
import { PrismaService } from "./prisma.service";
import { ProviderConfigsService } from "./provider-configs.service";
import { TenantAuthGuard } from "./tenant-auth.guard";
import { TenantsController } from "./tenants.controller";
import { TenantsService } from "./tenants.service";
import { TokenRefreshService } from "./token-refresh.service";
import { TokenVaultService } from "./token-vault.service";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv
    })
  ],
  controllers: [
    HealthController,
    TenantsController,
    ApiKeysController,
    AdminController,
    OAuthController,
    ConnectionsController,
    BrokerController
  ],
  providers: [
    PrismaService,
    AuditService,
    AdminGuard,
    TenantAuthGuard,
    ApiKeysService,
    TenantsService,
    ProviderConfigsService,
    OAuthService,
    TokenVaultService,
    TokenRefreshService,
    BrokerService,
    microsoftClientProvider
  ]
})
export class AppModule {}

export type { AppEnv };
