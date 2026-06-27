import { ConfigService } from "@nestjs/config";
import { GoogleOAuthClient } from "@oauth-vault/providers";

export const GOOGLE_CLIENT = Symbol("GOOGLE_CLIENT");

export const googleClientProvider = {
  provide: GOOGLE_CLIENT,
  inject: [ConfigService],
  useFactory: (config: ConfigService) =>
    new GoogleOAuthClient({
      clientId: config.getOrThrow<string>("GOOGLE_CLIENT_ID"),
      clientSecret: config.getOrThrow<string>("GOOGLE_CLIENT_SECRET")
    })
};
