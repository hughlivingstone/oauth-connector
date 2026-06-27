import { createHash, randomBytes } from "node:crypto";

export class UnknownProviderScopeError extends Error {
  public readonly unknownScopes: string[];

  constructor(unknownScopes: string[], providerName = "provider") {
    super(`Unsupported ${providerName} scopes: ${unknownScopes.join(", ")}`);
    this.name = "UnknownProviderScopeError";
    this.unknownScopes = unknownScopes;
  }
}

export interface PkcePair {
  verifier: string;
  challenge: string;
}

export interface ExchangeCodeInput {
  code: string;
  codeVerifier: string;
  redirectUri: string;
}

export interface RefreshTokenInput {
  refreshToken: string;
  scopes?: string[];
}

export function createPkcePair(): PkcePair {
  const verifier = base64Url(randomBytes(32));
  const challenge = base64Url(createHash("sha256").update(verifier).digest());
  return { verifier, challenge };
}

export function splitScopeString(scope?: string): string[] {
  if (!scope) {
    return [];
  }
  return unique(scope.split(/\s+/).filter(Boolean));
}

export function splitCommaScopeString(scope?: string): string[] {
  if (!scope) {
    return [];
  }
  return unique(scope.split(",").map((value) => value.trim()).filter(Boolean));
}

export function unique(values: readonly string[]): string[] {
  return Array.from(new Set(values));
}

export function base64Url(bytes: Buffer): string {
  return bytes
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export async function parseJson(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text();
  if (!text) {
    return {};
  }
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function parseExpiresAt(expiresIn: unknown, defaultSeconds = 3600): {
  expiresIn: number;
  expiresAt: Date;
} {
  const parsed =
    typeof expiresIn === "number"
      ? expiresIn
      : Number.parseInt(String(expiresIn ?? defaultSeconds), 10);
  const normalized = Number.isFinite(parsed) && parsed > 0 ? parsed : defaultSeconds;
  return {
    expiresIn: normalized,
    expiresAt: new Date(Date.now() + normalized * 1000)
  };
}
