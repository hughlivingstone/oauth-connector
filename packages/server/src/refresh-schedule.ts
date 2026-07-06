export const BROKER_REFRESH_SKEW_MS = 2 * 60 * 1000;
export const DEFAULT_TOKEN_REFRESH_LEAD_SECONDS = 15 * 60;

export function computeRefreshAfter(
  expiresAt: Date,
  leadSeconds = DEFAULT_TOKEN_REFRESH_LEAD_SECONDS
): Date {
  const leadMs = Math.max(0, leadSeconds) * 1000;
  return new Date(Math.max(Date.now(), expiresAt.getTime() - leadMs));
}

export function isNearExpiry(expiresAt?: Date | null): boolean {
  if (!expiresAt) {
    return false;
  }
  return expiresAt.getTime() <= Date.now() + BROKER_REFRESH_SKEW_MS;
}

export function computeRetryRefreshAfter(input: {
  failureCount: number;
  baseSeconds: number;
  maxSeconds: number;
  now?: Date;
}): Date {
  const now = input.now ?? new Date();
  const normalizedFailureCount = Math.max(1, input.failureCount);
  const baseSeconds = Math.max(0, input.baseSeconds);
  const maxSeconds = Math.max(baseSeconds, input.maxSeconds);
  const delaySeconds = Math.min(
    maxSeconds,
    baseSeconds * 2 ** (normalizedFailureCount - 1)
  );
  return new Date(now.getTime() + delaySeconds * 1000);
}
