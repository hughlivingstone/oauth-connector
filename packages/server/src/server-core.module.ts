import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AuditService } from "./audit.service";
import { validateEnv } from "./config";
import { MICROSOFT_CLIENT, microsoftClientProvider } from "./microsoft.provider";
import {
  OAUTH_PROVIDERS,
  OAuthProviderRegistry,
  oauthProvidersProvider
} from "./oauth-provider.registry";
import { PrismaService } from "./prisma.service";
import { TokenRefreshService } from "./token-refresh.service";
import { TokenVaultService } from "./token-vault.service";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv
    })
  ],
  providers: [
    PrismaService,
    AuditService,
    TokenVaultService,
    OAuthProviderRegistry,
    TokenRefreshService,
    oauthProvidersProvider,
    microsoftClientProvider
  ],
  exports: [
    ConfigModule,
    PrismaService,
    AuditService,
    TokenVaultService,
    OAuthProviderRegistry,
    TokenRefreshService,
    OAUTH_PROVIDERS,
    MICROSOFT_CLIENT
  ]
})
export class ServerCoreModule {}
