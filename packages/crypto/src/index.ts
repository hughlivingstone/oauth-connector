import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual
} from "node:crypto";

export const TOKEN_ENCRYPTION_ALGORITHM = "aes-256-gcm";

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
