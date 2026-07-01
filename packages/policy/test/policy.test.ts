import { describe, expect, it } from "vitest";
import {
  MICROSOFT_SEND_MAIL_SCOPE,
  evaluateBrokerTokenPolicy,
  evaluateProxyPolicy,
  stripCallerAuthHeaders
} from "../src";

const connection = {
  id: "connection-1",
  tenantId: "tenant-1",
  integrationKey: "microsoft-outlook",
  providerKey: "microsoft",
  status: "ACTIVE",
  grantedScopes: [MICROSOFT_SEND_MAIL_SCOPE]
};

const microsoftProxyRules = [
  {
    method: "POST",
    origin: "https://graph.microsoft.com",
    path: "/v1.0/me/sendMail",
    requiredScopes: [MICROSOFT_SEND_MAIL_SCOPE]
  }
];

describe("broker token policy", () => {
  it("allows matching tenant active connections with required scopes", () => {
    expect(
      evaluateBrokerTokenPolicy({
        tenantId: "tenant-1",
        connection,
        integrationKey: "microsoft-outlook",
        requiredScopes: [MICROSOFT_SEND_MAIL_SCOPE]
      })
    ).toEqual({ allowed: true });
  });

  it("denies missing scopes and tenant mismatches", () => {
    expect(
      evaluateBrokerTokenPolicy({
        tenantId: "tenant-2",
        connection,
        integrationKey: "microsoft-outlook",
        requiredScopes: [MICROSOFT_SEND_MAIL_SCOPE]
      }).reason
    ).toBe("tenant_mismatch");

    expect(
      evaluateBrokerTokenPolicy({
        tenantId: "tenant-1",
        connection: { ...connection, grantedScopes: [] },
        integrationKey: "microsoft-outlook",
        requiredScopes: [MICROSOFT_SEND_MAIL_SCOPE]
      }).reason
    ).toBe(`missing_required_scope:${MICROSOFT_SEND_MAIL_SCOPE}`);
  });
});

describe("proxy policy", () => {
  it("only allows Microsoft Graph sendMail POST", () => {
    expect(
      evaluateProxyPolicy({
        tenantId: "tenant-1",
        connection,
        method: "POST",
        url: "https://graph.microsoft.com/v1.0/me/sendMail",
        proxyRules: microsoftProxyRules
      })
    ).toEqual({ allowed: true });

    expect(
      evaluateProxyPolicy({
        tenantId: "tenant-1",
        connection,
        method: "GET",
        url: "https://graph.microsoft.com/v1.0/me/sendMail",
        proxyRules: microsoftProxyRules
      }).reason
    ).toBe("proxy_method_not_allowed");

    expect(
      evaluateProxyPolicy({
        tenantId: "tenant-1",
        connection,
        method: "POST",
        url: "https://graph.microsoft.com/v1.0/me/messages",
        proxyRules: microsoftProxyRules
      }).reason
    ).toBe("proxy_url_not_allowed");
  });

  it("supports wildcard proxy paths and alternate scope rules", () => {
    const rules = [
      {
        method: "GET",
        origin: "https://api.github.com",
        path: "/repos/*/issues",
        requiredScopes: ["public_repo"]
      },
      {
        method: "GET",
        origin: "https://api.github.com",
        path: "/repos/*/issues",
        requiredScopes: ["repo"]
      }
    ];

    expect(
      evaluateProxyPolicy({
        tenantId: "tenant-1",
        connection: {
          ...connection,
          integrationKey: "github",
          providerKey: "github",
          grantedScopes: ["repo"]
        },
        method: "GET",
        url: "https://api.github.com/repos/openai/codex/issues",
        proxyRules: rules
      })
    ).toEqual({ allowed: true });

    expect(
      evaluateProxyPolicy({
        tenantId: "tenant-1",
        connection: {
          ...connection,
          integrationKey: "github",
          providerKey: "github",
          grantedScopes: []
        },
        method: "GET",
        url: "https://api.github.com/repos/openai/codex/issues",
        proxyRules: rules
      }).reason
    ).toBe("missing_required_scope:public_repo,repo");
  });

  it("returns a stable denial for integrations without proxy support", () => {
    expect(
      evaluateProxyPolicy({
        tenantId: "tenant-1",
        connection: {
          ...connection,
          integrationKey: "unknown",
          providerKey: "unknown"
        },
        method: "POST",
        url: "https://api.example.com/send"
      }).reason
    ).toBe("unsupported_integration_proxy");
  });

  it("strips caller supplied auth material", () => {
    expect(
      stripCallerAuthHeaders({
        authorization: "Bearer caller",
        cookie: "session=secret",
        "content-type": "application/json"
      })
    ).toEqual({ "content-type": "application/json" });
  });
});
