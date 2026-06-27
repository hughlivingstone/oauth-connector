import { ConfigService } from "@nestjs/config";
import {
  SlackOAuthClient,
  SLACK_TOKEN_ROTATION_MODES,
  type SlackTokenRotationMode
} from "@oauth-vault/providers";

export const SLACK_CLIENT = Symbol("SLACK_CLIENT");

export const slackClientProvider = {
  provide: SLACK_CLIENT,
  inject: [ConfigService],
  useFactory: (config: ConfigService) =>
    new SlackOAuthClient({
      clientId: config.getOrThrow<string>("SLACK_CLIENT_ID"),
      clientSecret: config.getOrThrow<string>("SLACK_CLIENT_SECRET"),
      tokenRotationMode: parseSlackTokenRotationMode(
        config.getOrThrow<string>("SLACK_TOKEN_ROTATION_MODE")
      )
    })
};

function parseSlackTokenRotationMode(value: string): SlackTokenRotationMode {
  return SLACK_TOKEN_ROTATION_MODES.includes(value as SlackTokenRotationMode)
    ? (value as SlackTokenRotationMode)
    : "required";
}
