import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { AuditService } from "./audit.service";
import { validateEnv } from "./config";
import { GITHUB_CLIENT, githubClientProvider } from "./github.provider";
import { GOOGLE_CLIENT, googleClientProvider } from "./google.provider";
import { LINEAR_CLIENT, linearClientProvider } from "./linear.provider";
import { MICROSOFT_CLIENT, microsoftClientProvider } from "./microsoft.provider";
import { NOTION_CLIENT, notionClientProvider } from "./notion.provider";
import {
  OAUTH_INTEGRATIONS,
  OAuthIntegrationRegistry,
  oauthIntegrationsProvider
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
    OAuthIntegrationRegistry,
    TokenRefreshService,
    OAuthWebhookService,
    oauthIntegrationsProvider,
    microsoftClientProvider,
    googleClientProvider,
    githubClientProvider,
    notionClientProvider,
    linearClientProvider,
    slackClientProvider
  ],
  exports: [
    ConfigModule,
    PrismaService,
    AuditService,
    TokenVaultService,
    OAuthIntegrationRegistry,
    TokenRefreshService,
    OAuthWebhookService,
    OAUTH_INTEGRATIONS,
    MICROSOFT_CLIENT,
    GOOGLE_CLIENT,
    GITHUB_CLIENT,
    NOTION_CLIENT,
    LINEAR_CLIENT,
    SLACK_CLIENT
  ]
})
export class ServerCoreModule {}
