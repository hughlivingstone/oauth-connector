import { ConfigService } from "@nestjs/config";
import {
  EnvelopeKeyProvider,
  LOCAL_ENVELOPE_KEY_PROVIDER,
  createLocalEnvelopeKeyProvider,
  normalizeAes256Key
} from "@oauth-vault/crypto";

export function createEnvelopeKeyProvider(config: ConfigService): EnvelopeKeyProvider {
  const provider =
    config.get<string>("TOKEN_ENCRYPTION_PROVIDER") ?? LOCAL_ENVELOPE_KEY_PROVIDER;

  if (provider !== LOCAL_ENVELOPE_KEY_PROVIDER) {
    throw new Error(`Unsupported token encryption provider: ${provider}`);
  }

  return createLocalEnvelopeKeyProvider({
    key: normalizeAes256Key(config.get<string>("TOKEN_ENCRYPTION_KEY")),
    keyId: config.get<string>("TOKEN_ENCRYPTION_KEY_ID")
  });
}
