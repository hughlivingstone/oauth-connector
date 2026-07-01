import { ConfigService } from "@nestjs/config";
import { LinearOAuthClient } from "@oauth-vault/providers";

export const LINEAR_CLIENT = Symbol("LINEAR_CLIENT");

export const linearClientProvider = {
  provide: LINEAR_CLIENT,
  inject: [ConfigService],
  useFactory: (config: ConfigService) =>
    new LinearOAuthClient({
      clientId: config.getOrThrow<string>("LINEAR_CLIENT_ID"),
      clientSecret: config.getOrThrow<string>("LINEAR_CLIENT_SECRET")
    })
};
