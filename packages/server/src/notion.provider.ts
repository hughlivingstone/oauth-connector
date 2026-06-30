import { ConfigService } from "@nestjs/config";
import { NotionOAuthClient } from "@oauth-vault/providers";

export const NOTION_CLIENT = Symbol("NOTION_CLIENT");

export const notionClientProvider = {
  provide: NOTION_CLIENT,
  inject: [ConfigService],
  useFactory: (config: ConfigService) =>
    new NotionOAuthClient({
      clientId: config.getOrThrow<string>("NOTION_CLIENT_ID"),
      clientSecret: config.getOrThrow<string>("NOTION_CLIENT_SECRET")
    })
};
