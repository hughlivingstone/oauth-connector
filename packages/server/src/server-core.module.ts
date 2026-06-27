import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AuditService } from "./audit.service";
import { validateEnv } from "./config";
import { GOOGLE_CLIENT, googleClientProvider } from "./google.provider";
import { MICROSOFT_CLIENT, microsoftClientProvider } from "./microsoft.provider";
import {
  OAUTH_PROVIDERS,
  OAuthProviderRegistry,
  oauthProvidersProvider
} from "./oauth-provider.registry";
import { OAuthWebhookService } from "./oauth-webhook.service";
import { PrismaService } from "./prisma.service";
import { SLACK_CLIENT, slackClientProvider } from "./slack.provider";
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
    OAuthWebhookService,
    oauthProvidersProvider,
    microsoftClientProvider,
    googleClientProvider,
    slackClientProvider
  ],
  exports: [
    ConfigModule,
    PrismaService,
    AuditService,
    TokenVaultService,
    OAuthProviderRegistry,
    TokenRefreshService,
    OAuthWebhookService,
    OAUTH_PROVIDERS,
    MICROSOFT_CLIENT,
    GOOGLE_CLIENT,
    SLACK_CLIENT
  ]
})
export class ServerCoreModule {}
