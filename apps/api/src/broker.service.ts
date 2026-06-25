import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException
} from "@nestjs/common";
import {
  MICROSOFT_PROVIDER_KEY,
  MICROSOFT_GRAPH_ORIGIN
} from "@oauth-vault/providers";
import {
  evaluateBrokerTokenPolicy,
  evaluateProxyPolicy,
  stripCallerAuthHeaders
} from "@oauth-vault/policy";
import {
  AuditService,
  OAuthProviderRegistry,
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
    @Inject(OAuthProviderRegistry)
    private readonly providers: OAuthProviderRegistry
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
    const provider = connection ? this.providers.get(connection.providerKey) : undefined;
    const policy = evaluateBrokerTokenPolicy({
      tenantId: auth.tenantId,
      connection,
      providerKey: connection?.providerKey ?? "",
      requiredScopes: body.requiredScopes
    });
    if (!policy.allowed) {
      await this.auditDenied(auth, connection?.id, policy.reason);
      throw new ForbiddenException(policy.reason);
    }
    if (!provider) {
      await this.auditDenied(auth, connection?.id, "unsupported_provider");
      throw new ForbiddenException("unsupported_provider");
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
        providerKey: provider?.key ?? connection?.providerKey ?? MICROSOFT_PROVIDER_KEY,
        requiredScopes: body.requiredScopes,
        tokenVersion: token.tokenVersion.version
      }
    });

    return {
      accessToken: token.accessToken,
      expiresAt: token.expiresAt,
      providerKey: connection?.providerKey ?? MICROSOFT_PROVIDER_KEY,
      connectionId,
      grantedScopes: connection?.grantedScopes ?? []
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
    const policy = evaluateProxyPolicy({
      tenantId: auth.tenantId,
      connection,
      method: body.method,
      url: body.url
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
    const responseBody = await parseGraphResponse(response);

    await this.audit.write({
      tenantId: auth.tenantId,
      actorType: "api_key",
      actorId: auth.apiKeyId,
      eventType: "broker.proxy_request",
      connectionId,
      apiKeyId: auth.apiKeyId,
      metadata: {
        providerKey: connection?.providerKey ?? MICROSOFT_PROVIDER_KEY,
        method: body.method.toUpperCase(),
        url: MICROSOFT_GRAPH_ORIGIN + "/v1.0/me/sendMail",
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

async function parseGraphResponse(response: Response): Promise<unknown> {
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
