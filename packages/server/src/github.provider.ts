import { ConfigService } from "@nestjs/config";
import { GitHubOAuthClient } from "@oauth-vault/providers";

export const GITHUB_CLIENT = Symbol("GITHUB_CLIENT");

export const githubClientProvider = {
  provide: GITHUB_CLIENT,
  inject: [ConfigService],
  useFactory: (config: ConfigService) =>
    new GitHubOAuthClient({
      clientId: config.getOrThrow<string>("GITHUB_CLIENT_ID"),
      clientSecret: config.getOrThrow<string>("GITHUB_CLIENT_SECRET")
    })
};
