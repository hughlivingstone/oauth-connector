export const MICROSOFT_SEND_MAIL_SCOPE = "https://graph.microsoft.com/Mail.Send";
export const MICROSOFT_SEND_MAIL_URL =
  "https://graph.microsoft.com/v1.0/me/sendMail";

export interface PolicyConnection {
  id: string;
  tenantId: string;
  integrationKey: string;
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
  integrationKey: string;
  requiredScopes: string[];
}

export interface ProxyPolicyInput {
  tenantId: string;
  connection?: PolicyConnection | null;
  integrationKey?: string;
  method: string;
  url: string;
  proxyRules?: readonly ProxyPolicyRule[];
}

export interface ProxyPolicyRule {
  method: string;
  origin: string;
  path: string;
  requiredScopes: readonly string[];
}

export function evaluateBrokerTokenPolicy(input: BrokerTokenPolicyInput): PolicyResult {
  const base = evaluateConnectionPolicy(input.tenantId, input.connection, input.integrationKey);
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
    input.integrationKey ?? input.connection?.integrationKey ?? ""
  );
  if (!base.allowed) {
    return base;
  }

  const rules = input.proxyRules ?? [];
  if (rules.length === 0) {
    return { allowed: false, reason: "unsupported_integration_proxy" };
  }

  let parsed: URL;
  try {
    parsed = new URL(input.url);
  } catch {
    return { allowed: false, reason: "proxy_url_invalid" };
  }

  if (parsed.protocol !== "https:") {
    return { allowed: false, reason: "proxy_url_not_allowed" };
  }

  const urlRules = rules.filter(
    (rule) => rule.origin === parsed.origin && pathMatches(rule.path, parsed.pathname)
  );
  if (urlRules.length === 0) {
    return { allowed: false, reason: "proxy_url_not_allowed" };
  }

  const methodRules = urlRules.filter(
    (rule) => rule.method.toUpperCase() === input.method.toUpperCase()
  );
  if (methodRules.length === 0) {
    return { allowed: false, reason: "proxy_method_not_allowed" };
  }

  const grantedScopes = input.connection?.grantedScopes ?? [];
  if (
    methodRules.some(
      (rule) => getMissingScopes(grantedScopes, rule.requiredScopes).length === 0
    )
  ) {
    return { allowed: true };
  }

  const missingScopes = unique(
    methodRules.flatMap((rule) => getMissingScopes(grantedScopes, rule.requiredScopes))
  );
  if (missingScopes.length > 0) {
    return {
      allowed: false,
      reason: `missing_required_scope:${missingScopes.join(",")}`
    };
  }

  return { allowed: true };
}

export function getMissingScopes(
  grantedScopes: readonly string[],
  requiredScopes: readonly string[]
): string[] {
  const granted = new Set(grantedScopes);
  return Array.from(new Set(requiredScopes)).filter((scope) => !granted.has(scope));
}

function pathMatches(pattern: string, path: string): boolean {
  if (pattern === path) {
    return true;
  }
  if (!pattern.includes("*")) {
    return false;
  }
  const regex = new RegExp(
    `^${pattern.split("*").map(escapeRegex).join("[^?]*")}$`
  );
  return regex.test(path);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function unique(values: readonly string[]): string[] {
  return Array.from(new Set(values));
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
  integrationKey: string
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
  if (connection.integrationKey !== integrationKey) {
    return { allowed: false, reason: "integration_mismatch" };
  }
  return { allowed: true };
}
