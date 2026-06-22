import { ConfigService } from "@nestjs/config";
import { MicrosoftOAuthClient } from "@oauth-vault/providers";

export const MICROSOFT_CLIENT = Symbol("MICROSOFT_CLIENT");

export const microsoftClientProvider = {
  provide: MICROSOFT_CLIENT,
  inject: [ConfigService],
  useFactory: (config: ConfigService) =>
    new MicrosoftOAuthClient({
      clientId: config.getOrThrow<string>("MICROSOFT_CLIENT_ID"),
      clientSecret: config.getOrThrow<string>("MICROSOFT_CLIENT_SECRET")
    })
};
