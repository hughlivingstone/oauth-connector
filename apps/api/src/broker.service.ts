import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException
} from "@nestjs/common";
import {
  evaluateBrokerTokenPolicy,
  evaluateProxyPolicy,
  stripCallerAuthHeaders
} from "@oauth-vault/policy";
import {
  AuditService,
  OAuthIntegrationRegistry,
  PrismaService,
  TokenRefreshService
} from "@oauth-vault/server";
import { AuthenticatedApiKey } from "./api-keys.service";

@Injectable()
export class BrokerService {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(TokenRefreshService)
    private readonly refresh: TokenRefreshService,
    @Inject(AuditService)
    private readonly audit: AuditService,
    @Inject(OAuthIntegrationRegistry)
    private readonly integrations: OAuthIntegrationRegistry
  ) {}

  async issueToken(
    auth: AuthenticatedApiKey,
    connectionId: string,
    body: {
      requiredScopes: string[];
    }
  ) {
    if (!connectionId) {
      throw new BadRequestException("connectionId is required");
    }
    if (!Array.isArray(body.requiredScopes) || body.requiredScopes.length === 0) {
      throw new BadRequestException("requiredScopes must be a non-empty array");
    }

    const connection = await this.prisma.connection.findUnique({
      where: { id: connectionId }
    });
    const integration = connection
      ? this.integrations.get(connection.integrationKey)
      : undefined;
    const policy = evaluateBrokerTokenPolicy({
      tenantId: auth.tenantId,
      connection,
      integrationKey: connection?.integrationKey ?? "",
      requiredScopes: body.requiredScopes
    });
    if (!policy.allowed) {
      await this.auditDenied(auth, connection?.id, policy.reason);
      throw new ForbiddenException(policy.reason);
    }
    if (!connection || !integration) {
      await this.auditDenied(auth, connection?.id, "unsupported_integration");
      throw new ForbiddenException("unsupported_integration");
    }

    const token = await this.refresh.ensureFreshToken(connectionId);
    await this.audit.write({
      tenantId: auth.tenantId,
      actorType: "api_key",
      actorId: auth.apiKeyId,
      eventType: "broker.token_issued",
      connectionId,
      apiKeyId: auth.apiKeyId,
      metadata: {
        integrationKey: integration.integrationKey,
        providerKey: integration.providerKey,
        requiredScopes: body.requiredScopes,
        tokenVersion: token.tokenVersion.version
      }
    });

    return {
      accessToken: token.accessToken,
      expiresAt: token.expiresAt ?? null,
      integrationKey: connection.integrationKey,
      providerKey: connection.providerKey,
      connectionId,
      grantedScopes: connection.grantedScopes
    };
  }

  async proxy(
    auth: AuthenticatedApiKey,
    connectionId: string,
    body: {
      method: string;
      url: string;
      headers?: Record<string, string | string[] | undefined>;
      body?: unknown;
    }
  ) {
    if (!connectionId || !body.method || !body.url) {
      throw new BadRequestException("connectionId, method, and url are required");
    }
    const connection = await this.prisma.connection.findUnique({
      where: { id: connectionId }
    });
    const integration = connection
      ? this.integrations.get(connection.integrationKey)
      : undefined;
    const policy = evaluateProxyPolicy({
      tenantId: auth.tenantId,
      connection,
      integrationKey: connection?.integrationKey ?? "",
      method: body.method,
      url: body.url,
      proxyRules: integration?.proxyRules ?? []
    });
    if (!policy.allowed) {
      await this.auditDenied(auth, connection?.id, policy.reason);
      throw new ForbiddenException(policy.reason);
    }

    const token = await this.refresh.ensureFreshToken(connectionId);
    const headers = stripCallerAuthHeaders(body.headers);
    headers.authorization = `Bearer ${token.accessToken}`;
    if (!hasHeader(headers, "content-type")) {
      headers["content-type"] = "application/json";
    }

    const response = await fetch(body.url, {
      method: body.method,
      headers,
      body: body.body === undefined ? undefined : JSON.stringify(body.body)
    });
    const responseBody = await parseProviderResponse(response);

    await this.audit.write({
      tenantId: auth.tenantId,
      actorType: "api_key",
      actorId: auth.apiKeyId,
      eventType: "broker.proxy_request",
      connectionId,
      apiKeyId: auth.apiKeyId,
      metadata: {
        integrationKey: connection?.integrationKey,
        providerKey: connection?.providerKey,
        method: body.method.toUpperCase(),
        url: body.url,
        responseStatus: response.status
      }
    });

    return {
      status: response.status,
      body: responseBody
    };
  }

  private async auditDenied(
    auth: AuthenticatedApiKey,
    connectionId?: string,
    reason?: string
  ): Promise<void> {
    await this.audit.write({
      tenantId: auth.tenantId,
      actorType: "api_key",
      actorId: auth.apiKeyId,
      eventType: "policy.denied",
      connectionId,
      apiKeyId: auth.apiKeyId,
      metadata: { reason }
    });
  }
}

async function parseProviderResponse(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) {
    return null;
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return text;
}

function hasHeader(headers: Record<string, string>, name: string): boolean {
  const normalized = name.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === normalized);
}
