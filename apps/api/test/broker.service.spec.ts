import { ForbiddenException } from "@nestjs/common";
import { MICROSOFT_SEND_MAIL_SCOPE } from "@oauth-vault/policy";
import { describe, expect, it, vi, afterEach } from "vitest";
import { BrokerService } from "../src/broker.service";

const auth = {
  tenantId: "tenant-1",
  apiKeyId: "api-key-1",
  prefix: "prefix"
};

const microsoftProxyRules = [
  {
    method: "POST",
    origin: "https://graph.microsoft.com",
    path: "/v1.0/me/sendMail",
    requiredScopes: [MICROSOFT_SEND_MAIL_SCOPE]
  }
];

describe("BrokerService", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("issues access tokens only when tenant, integration, status, and required scopes match", async () => {
    const { service, refresh } = createBrokerFixture();

    const result = await service.issueToken(auth, "connection-1", {
      requiredScopes: [MICROSOFT_SEND_MAIL_SCOPE]
    });

    expect(result).toEqual({
      accessToken: "fresh-access-token",
      expiresAt: new Date("2026-06-17T12:00:00.000Z"),
      integrationKey: "microsoft-outlook",
      providerKey: "microsoft",
      connectionId: "connection-1",
      grantedScopes: [MICROSOFT_SEND_MAIL_SCOPE]
    });
    expect(refresh.ensureFreshToken).toHaveBeenCalledWith("connection-1");
  });

  it("denies token requests for wrong tenants or missing required scopes", async () => {
    const { service, audit } = createBrokerFixture({ tenantId: "tenant-2" });

    await expect(
      service.issueToken(auth, "connection-1", {
        requiredScopes: [MICROSOFT_SEND_MAIL_SCOPE]
      })
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "policy.denied",
        metadata: { reason: "tenant_mismatch" }
      })
    );

    const missingScope = createBrokerFixture({ grantedScopes: [] });
    await expect(
      missingScope.service.issueToken(auth, "connection-1", {
        requiredScopes: [MICROSOFT_SEND_MAIL_SCOPE]
      })
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("proxies only Graph sendMail and strips caller auth headers", async () => {
    let outboundInit: RequestInit | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        outboundInit = init;
        return new Response("", { status: 202 });
      })
    );
    const { service, audit } = createBrokerFixture();

    const response = await service.proxy(auth, "connection-1", {
      method: "POST",
      url: "https://graph.microsoft.com/v1.0/me/sendMail",
      headers: {
        authorization: "Bearer caller-token",
        "content-type": "application/json"
      },
      body: {
        message: {
          body: {
            content: "email body"
          }
        }
      }
    });

    expect(response).toEqual({ status: 202, body: null });
    expect((outboundInit?.headers as Record<string, string>).authorization).toBe(
      "Bearer fresh-access-token"
    );
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "broker.proxy_request",
        metadata: expect.objectContaining({
          providerKey: "microsoft",
          integrationKey: "microsoft-outlook",
          url: "https://graph.microsoft.com/v1.0/me/sendMail",
          responseStatus: 202
        })
      })
    );
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.not.objectContaining({
          body: expect.anything()
        })
      })
    );
  });

  it("denies proxy calls outside Graph sendMail", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { service } = createBrokerFixture();

    await expect(
      service.proxy(auth, "connection-1", {
        method: "POST",
        url: "https://graph.microsoft.com/v1.0/me/messages"
      })
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("denies proxy calls for integrations without proxy support", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { service, audit } = createBrokerFixture({
      integrationKey: "unknown",
      providerKey: "unknown"
    });

    await expect(
      service.proxy(auth, "connection-1", {
        method: "POST",
        url: "https://api.example.com/send"
      })
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(audit.write).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "policy.denied",
        metadata: { reason: "unsupported_integration_proxy" }
      })
    );
  });
});

function createBrokerFixture(connectionOverrides: Record<string, unknown> = {}) {
  const connection = {
    id: "connection-1",
    tenantId: "tenant-1",
    integrationKey: "microsoft-outlook",
    providerKey: "microsoft",
    status: "ACTIVE",
    grantedScopes: [MICROSOFT_SEND_MAIL_SCOPE],
    ...connectionOverrides
  };
  const prisma = {
    connection: {
      findUnique: vi.fn(async () => connection)
    }
  };
  const refresh = {
    ensureFreshToken: vi.fn(async () => ({
      accessToken: "fresh-access-token",
      expiresAt: new Date("2026-06-17T12:00:00.000Z"),
      tokenVersion: {
        version: 1
      },
      refreshed: false
    }))
  };
  const audit = {
    write: vi.fn(async () => undefined)
  };
  const providers = {
    get: vi.fn((integrationKey: string) =>
      integrationKey === "microsoft-outlook"
        ? {
            integrationKey,
            providerKey: "microsoft",
            proxyRules: microsoftProxyRules
          }
        : undefined
    )
  };
  return {
    service: new BrokerService(prisma as any, refresh as any, audit as any, providers as any),
    refresh,
    audit,
    providers
  };
}
