export const MICROSOFT_SEND_MAIL_SCOPE = "https://graph.microsoft.com/Mail.Send";
export const MICROSOFT_SEND_MAIL_URL =
  "https://graph.microsoft.com/v1.0/me/sendMail";

export interface PolicyConnection {
  id: string;
  tenantId: string;
  providerKey: string;
  status: string;
  grantedScopes: string[];
}

export interface PolicyResult {
  allowed: boolean;
  reason?: string;
}

export interface BrokerTokenPolicyInput {
  tenantId: string;
  connection?: PolicyConnection | null;
  providerKey: string;
  requiredScopes: string[];
}

export interface ProxyPolicyInput {
  tenantId: string;
  connection?: PolicyConnection | null;
  method: string;
  url: string;
}

export function evaluateBrokerTokenPolicy(input: BrokerTokenPolicyInput): PolicyResult {
  const base = evaluateConnectionPolicy(input.tenantId, input.connection, input.providerKey);
  if (!base.allowed) {
    return base;
  }

  const missingScopes = getMissingScopes(
    input.connection?.grantedScopes ?? [],
    input.requiredScopes
  );
  if (missingScopes.length > 0) {
    return {
      allowed: false,
      reason: `missing_required_scope:${missingScopes.join(",")}`
    };
  }

  return { allowed: true };
}

export function evaluateProxyPolicy(input: ProxyPolicyInput): PolicyResult {
  const base = evaluateConnectionPolicy(
    input.tenantId,
    input.connection,
    input.connection?.providerKey ?? ""
  );
  if (!base.allowed) {
    return base;
  }

  if (input.connection?.providerKey !== "microsoft") {
    return { allowed: false, reason: "unsupported_provider_proxy" };
  }

  return evaluateMicrosoftProxyPolicy(input);
}

function evaluateMicrosoftProxyPolicy(input: ProxyPolicyInput): PolicyResult {
  if (input.method.toUpperCase() !== "POST") {
    return { allowed: false, reason: "proxy_method_not_allowed" };
  }

  let parsed: URL;
  try {
    parsed = new URL(input.url);
  } catch {
    return { allowed: false, reason: "proxy_url_invalid" };
  }

  if (
    parsed.protocol !== "https:" ||
    parsed.hostname !== "graph.microsoft.com" ||
    parsed.pathname !== "/v1.0/me/sendMail"
  ) {
    return { allowed: false, reason: "proxy_url_not_allowed" };
  }

  const missingScopes = getMissingScopes(input.connection?.grantedScopes ?? [], [
    MICROSOFT_SEND_MAIL_SCOPE
  ]);
  if (missingScopes.length > 0) {
    return {
      allowed: false,
      reason: `missing_required_scope:${missingScopes.join(",")}`
    };
  }

  return { allowed: true };
}

export function getMissingScopes(grantedScopes: string[], requiredScopes: string[]): string[] {
  const granted = new Set(grantedScopes);
  return Array.from(new Set(requiredScopes)).filter((scope) => !granted.has(scope));
}

export function stripCallerAuthHeaders(
  headers: Record<string, string | string[] | undefined> = {}
): Record<string, string> {
  const sanitized: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const normalized = key.toLowerCase();
    if (
      normalized === "authorization" ||
      normalized === "proxy-authorization" ||
      normalized === "cookie" ||
      normalized === "set-cookie"
    ) {
      continue;
    }
    if (Array.isArray(value)) {
      sanitized[key] = value.join(", ");
    } else if (typeof value === "string") {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

function evaluateConnectionPolicy(
  tenantId: string,
  connection: PolicyConnection | null | undefined,
  providerKey: string
): PolicyResult {
  if (!connection) {
    return { allowed: false, reason: "connection_not_found" };
  }
  if (connection.tenantId !== tenantId) {
    return { allowed: false, reason: "tenant_mismatch" };
  }
  if (connection.status !== "ACTIVE") {
    return { allowed: false, reason: "connection_not_active" };
  }
  if (connection.providerKey !== providerKey) {
    return { allowed: false, reason: "provider_mismatch" };
  }
  return { allowed: true };
}
