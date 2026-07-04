import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual
} from "node:crypto";

export const TOKEN_ENCRYPTION_ALGORITHM = "aes-256-gcm";
export const LOCAL_ENVELOPE_KEY_PROVIDER = "local-static";
export const LOCAL_KEY_WRAP_ALGORITHM = "local-aes-256-gcm";
export const ENVELOPE_ENCRYPTION_FORMAT_VERSION = 1;

export interface TokenAadContext {
  tenantId: string;
  connectionId: string;
  integrationKey: string;
  providerKey: string;
  tokenVersion: number;
}

export interface EncryptedTokenPayload {
  algorithm: typeof TOKEN_ENCRYPTION_ALGORITHM;
  ciphertext: string;
  nonce: string;
  authTag: string;
  aad: string;
}

export interface EncryptedDataKey {
  keyProvider: string;
  keyId: string;
  keyAlgorithm: string;
  ciphertext: string;
  nonce?: string;
  authTag?: string;
  aad: string;
}

export interface GeneratedDataKey {
  plaintextKey: Buffer;
  encryptedDataKey: EncryptedDataKey;
}

type MaybePromise<T> = T | Promise<T>;

export interface EnvelopeKeyProvider {
  provider: string;
  keyId: string;
  generateDataKey(aad: string): MaybePromise<GeneratedDataKey>;
  decryptDataKey(encryptedDataKey: EncryptedDataKey, aad: string): MaybePromise<Buffer>;
}

export interface EncryptedTokenEnvelopePayload extends EncryptedTokenPayload {
  formatVersion: typeof ENVELOPE_ENCRYPTION_FORMAT_VERSION;
  encryptedDataKey: EncryptedDataKey;
}

export interface SecretAadContext {
  tenantId: string;
  purpose: string;
  subjectId: string;
}

export interface EncryptedSecretPayload {
  algorithm: typeof TOKEN_ENCRYPTION_ALGORITHM;
  ciphertext: string;
  nonce: string;
  authTag: string;
  aad: string;
}

export interface EncryptedSecretEnvelopePayload extends EncryptedSecretPayload {
  formatVersion: typeof ENVELOPE_ENCRYPTION_FORMAT_VERSION;
  encryptedDataKey: EncryptedDataKey;
}

export interface OAuthTokenPayload {
  accessToken: string;
  refreshToken?: string;
  tokenType?: string;
  expiresAt?: string;
  grantedScopes: string[];
  providerAccountId?: string;
  providerMetadata?: Record<string, unknown>;
}

export function buildTokenAad(context: TokenAadContext): string {
  return [
    `tenant=${context.tenantId}`,
    `connection=${context.connectionId}`,
    `integration=${context.integrationKey}`,
    `provider=${context.providerKey}`,
    `version=${context.tokenVersion}`
  ].join("|");
}

export function buildSecretAad(context: SecretAadContext): string {
  return [
    `tenant=${context.tenantId}`,
    `purpose=${context.purpose}`,
    `subject=${context.subjectId}`
  ].join("|");
}

export function buildDataKeyAad(payloadAad: string): string {
  return `data_key|${payloadAad}`;
}

export function normalizeAes256Key(input?: string): Buffer {
  const trimmed = input?.trim();
  if (!trimmed) {
    return createHash("sha256")
      .update("oauth-token-broker-local-development-key")
      .digest();
  }

  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }

  try {
    const decoded = Buffer.from(trimmed, "base64");
    if (decoded.length === 32) {
      return decoded;
    }
  } catch {
    // Fall through to hashed passphrase mode.
  }

  return createHash("sha256").update(trimmed).digest();
}

export function encryptTokenPayload(
  payload: OAuthTokenPayload,
  key: Buffer,
  context: TokenAadContext
): EncryptedTokenPayload {
  assertAesKey(key);
  const nonce = randomBytes(12);
  const aad = buildTokenAad(context);
  const cipher = createCipheriv(TOKEN_ENCRYPTION_ALGORITHM, key, nonce);
  cipher.setAAD(Buffer.from(aad, "utf8"));

  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    algorithm: TOKEN_ENCRYPTION_ALGORITHM,
    ciphertext: ciphertext.toString("base64"),
    nonce: nonce.toString("base64"),
    authTag: authTag.toString("base64"),
    aad
  };
}

export async function encryptTokenPayloadEnvelope(
  payload: OAuthTokenPayload,
  keyProvider: EnvelopeKeyProvider,
  context: TokenAadContext
): Promise<EncryptedTokenEnvelopePayload> {
  const payloadAad = buildTokenAad(context);
  const generated = await keyProvider.generateDataKey(buildDataKeyAad(payloadAad));
  try {
    const encryptedPayload = encryptTokenPayload(payload, generated.plaintextKey, context);
    return {
      ...encryptedPayload,
      formatVersion: ENVELOPE_ENCRYPTION_FORMAT_VERSION,
      encryptedDataKey: generated.encryptedDataKey
    };
  } finally {
    generated.plaintextKey.fill(0);
  }
}

export function encryptSecretValue(
  value: string,
  key: Buffer,
  context: SecretAadContext
): EncryptedSecretPayload {
  assertAesKey(key);
  const nonce = randomBytes(12);
  const aad = buildSecretAad(context);
  const cipher = createCipheriv(TOKEN_ENCRYPTION_ALGORITHM, key, nonce);
  cipher.setAAD(Buffer.from(aad, "utf8"));

  const ciphertext = Buffer.concat([
    cipher.update(Buffer.from(value, "utf8")),
    cipher.final()
  ]);
  const authTag = cipher.getAuthTag();

  return {
    algorithm: TOKEN_ENCRYPTION_ALGORITHM,
    ciphertext: ciphertext.toString("base64"),
    nonce: nonce.toString("base64"),
    authTag: authTag.toString("base64"),
    aad
  };
}

export async function encryptSecretValueEnvelope(
  value: string,
  keyProvider: EnvelopeKeyProvider,
  context: SecretAadContext
): Promise<EncryptedSecretEnvelopePayload> {
  const payloadAad = buildSecretAad(context);
  const generated = await keyProvider.generateDataKey(buildDataKeyAad(payloadAad));
  try {
    const encryptedPayload = encryptSecretValue(value, generated.plaintextKey, context);
    return {
      ...encryptedPayload,
      formatVersion: ENVELOPE_ENCRYPTION_FORMAT_VERSION,
      encryptedDataKey: generated.encryptedDataKey
    };
  } finally {
    generated.plaintextKey.fill(0);
  }
}

export function decryptTokenPayload(
  encrypted: EncryptedTokenPayload,
  key: Buffer,
  context: TokenAadContext
): OAuthTokenPayload {
  assertAesKey(key);
  if (encrypted.algorithm !== TOKEN_ENCRYPTION_ALGORITHM) {
    throw new Error(`Unsupported token encryption algorithm: ${encrypted.algorithm}`);
  }

  const aad = buildTokenAad(context);
  assertSameBytes(Buffer.from(encrypted.aad, "utf8"), Buffer.from(aad, "utf8"));

  const decipher = createDecipheriv(
    TOKEN_ENCRYPTION_ALGORITHM,
    key,
    Buffer.from(encrypted.nonce, "base64")
  );
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(encrypted.authTag, "base64"));

  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(encrypted.ciphertext, "base64")),
    decipher.final()
  ]);

  return JSON.parse(plaintext.toString("utf8")) as OAuthTokenPayload;
}

export async function decryptTokenPayloadEnvelope(
  encrypted: EncryptedTokenEnvelopePayload,
  keyProvider: EnvelopeKeyProvider,
  context: TokenAadContext
): Promise<OAuthTokenPayload> {
  assertEnvelopeFormatVersion(encrypted.formatVersion);
  const payloadAad = buildTokenAad(context);
  const plaintextKey = await keyProvider.decryptDataKey(
    encrypted.encryptedDataKey,
    buildDataKeyAad(payloadAad)
  );
  try {
    return decryptTokenPayload(encrypted, plaintextKey, context);
  } finally {
    plaintextKey.fill(0);
  }
}

export function decryptSecretValue(
  encrypted: EncryptedSecretPayload,
  key: Buffer,
  context: SecretAadContext
): string {
  assertAesKey(key);
  if (encrypted.algorithm !== TOKEN_ENCRYPTION_ALGORITHM) {
    throw new Error(`Unsupported secret encryption algorithm: ${encrypted.algorithm}`);
  }

  const aad = buildSecretAad(context);
  assertSameBytes(Buffer.from(encrypted.aad, "utf8"), Buffer.from(aad, "utf8"));

  const decipher = createDecipheriv(
    TOKEN_ENCRYPTION_ALGORITHM,
    key,
    Buffer.from(encrypted.nonce, "base64")
  );
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(encrypted.authTag, "base64"));

  return Buffer.concat([
    decipher.update(Buffer.from(encrypted.ciphertext, "base64")),
    decipher.final()
  ]).toString("utf8");
}

export async function decryptSecretValueEnvelope(
  encrypted: EncryptedSecretEnvelopePayload,
  keyProvider: EnvelopeKeyProvider,
  context: SecretAadContext
): Promise<string> {
  assertEnvelopeFormatVersion(encrypted.formatVersion);
  const payloadAad = buildSecretAad(context);
  const plaintextKey = await keyProvider.decryptDataKey(
    encrypted.encryptedDataKey,
    buildDataKeyAad(payloadAad)
  );
  try {
    return decryptSecretValue(encrypted, plaintextKey, context);
  } finally {
    plaintextKey.fill(0);
  }
}

export function createLocalEnvelopeKeyProvider(options: {
  key: Buffer;
  keyId?: string;
}): EnvelopeKeyProvider {
  assertAesKey(options.key);
  const key = Buffer.from(options.key);
  const keyId = options.keyId ?? LOCAL_ENVELOPE_KEY_PROVIDER;

  return {
    provider: LOCAL_ENVELOPE_KEY_PROVIDER,
    keyId,
    generateDataKey(aad: string): GeneratedDataKey {
      const plaintextKey = randomBytes(32);
      const nonce = randomBytes(12);
      const cipher = createCipheriv(TOKEN_ENCRYPTION_ALGORITHM, key, nonce);
      cipher.setAAD(Buffer.from(aad, "utf8"));
      const ciphertext = Buffer.concat([
        cipher.update(plaintextKey),
        cipher.final()
      ]);
      const authTag = cipher.getAuthTag();

      return {
        plaintextKey,
        encryptedDataKey: {
          keyProvider: LOCAL_ENVELOPE_KEY_PROVIDER,
          keyId,
          keyAlgorithm: LOCAL_KEY_WRAP_ALGORITHM,
          ciphertext: ciphertext.toString("base64"),
          nonce: nonce.toString("base64"),
          authTag: authTag.toString("base64"),
          aad
        }
      };
    },
    decryptDataKey(
      encryptedDataKey: EncryptedDataKey,
      aad: string
    ): Buffer {
      if (encryptedDataKey.keyProvider !== LOCAL_ENVELOPE_KEY_PROVIDER) {
        throw new Error(
          `Unsupported envelope key provider: ${encryptedDataKey.keyProvider}`
        );
      }
      if (encryptedDataKey.keyId !== keyId) {
        throw new Error(`Unsupported local envelope key id: ${encryptedDataKey.keyId}`);
      }
      if (encryptedDataKey.keyAlgorithm !== LOCAL_KEY_WRAP_ALGORITHM) {
        throw new Error(
          `Unsupported local key wrap algorithm: ${encryptedDataKey.keyAlgorithm}`
        );
      }
      if (!encryptedDataKey.nonce || !encryptedDataKey.authTag) {
        throw new Error("Local encrypted data keys require nonce and auth tag");
      }

      assertSameBytes(
        Buffer.from(encryptedDataKey.aad, "utf8"),
        Buffer.from(aad, "utf8")
      );

      const decipher = createDecipheriv(
        TOKEN_ENCRYPTION_ALGORITHM,
        key,
        Buffer.from(encryptedDataKey.nonce, "base64")
      );
      decipher.setAAD(Buffer.from(aad, "utf8"));
      decipher.setAuthTag(Buffer.from(encryptedDataKey.authTag, "base64"));

      return Buffer.concat([
        decipher.update(Buffer.from(encryptedDataKey.ciphertext, "base64")),
        decipher.final()
      ]);
    }
  };
}

export function redactSensitive<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((entry) => redactSensitive(entry)) as T;
  }

  if (value && typeof value === "object") {
    const output: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      output[key] = isSensitiveKey(key) ? "[REDACTED]" : redactSensitive(entry);
    }
    return output as T;
  }

  return value;
}

function assertAesKey(key: Buffer): void {
  if (key.length !== 32) {
    throw new Error("AES-256-GCM token encryption requires a 32-byte key");
  }
}

function assertEnvelopeFormatVersion(
  formatVersion: typeof ENVELOPE_ENCRYPTION_FORMAT_VERSION
): void {
  if (formatVersion !== ENVELOPE_ENCRYPTION_FORMAT_VERSION) {
    throw new Error(`Unsupported envelope encryption format: ${formatVersion}`);
  }
}

function assertSameBytes(left: Buffer, right: Buffer): void {
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    throw new Error("Token AAD mismatch");
  }
}

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase();
  return [
    "access_token",
    "accesstoken",
    "refresh_token",
    "refreshtoken",
    "authorization",
    "auth",
    "code",
    "client_secret",
    "clientsecret",
    "secret",
    "token",
    "body",
    "content",
    "ciphertext"
  ].includes(normalized);
}
