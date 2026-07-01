import { describe, expect, it } from "vitest";
import {
  OAuthVaultApiError,
  OAuthVaultClient,
  type FetchImplementation,
  type FetchRequestInit,
  type FetchResponse
} from "../src";

describe("OAuthVaultClient", () => {
  it("starts connection authorization with tenant API-key auth", async () => {
    const fetch = queuedFetch([
      jsonResponse({
        authorizationUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize"
      })
    ]);
    const client = new OAuthVaultClient({
      baseUrl: "https://api.example.com/",
      apiKey: "vault_prefix_secret",
      fetchImpl: fetch.fetchImpl
    });

    const result = await client.authorizeConnection({
      integrationKey: "microsoft-outlook",
      userId: "user-1",
      redirectAfter: "https://app.example.com/oauth/done"
    });

    expect(result.authorizationUrl).toContain("https://login.microsoftonline.com");
    expect(fetch.calls).toHaveLength(1);
    expect(fetch.calls[0].input).toBe(
      "https://api.example.com/v1/connections/authorize"
    );
    expect(fetch.calls[0].init).toMatchObject({
      method: "POST",
      headers: {
        accept: "application/json",
        authorization: "Bearer vault_prefix_secret",
        "content-type": "application/json"
      }
    });
    expect(JSON.parse(fetch.calls[0].init?.body ?? "")).toEqual({
      integrationKey: "microsoft-outlook",
      userId: "user-1",
      redirectAfter: "https://app.example.com/oauth/done"
    });
  });

  it("lists, gets, deletes, issues tokens, and proxies via existing routes", async () => {
    const connection = sampleConnection({ status: "ACTIVE" });
    const fetch = queuedFetch([
      jsonResponse({ connections: [connection] }),
      jsonResponse(connection),
      jsonResponse(sampleConnection({ status: "REVOKED" })),
      jsonResponse({
        accessToken: "access-token",
        expiresAt: "2026-06-17T12:00:00.000Z",
        integrationKey: "microsoft-outlook",
        providerKey: "microsoft",
        connectionId: "connection-1",
        grantedScopes: ["Mail.Send"]
      }),
      jsonResponse({
        status: 202,
        body: null
      })
    ]);
    const client = new OAuthVaultClient({
      baseUrl: "https://api.example.com/base",
      apiKey: "vault_prefix_secret",
      fetchImpl: fetch.fetchImpl
    });

    await expect(
      client.listConnections({
        userId: "user 1",
        integrationKey: "microsoft-outlook",
        providerKey: "microsoft"
      })
    ).resolves.toEqual({ connections: [connection] });
    await expect(client.getConnection("connection-1")).resolves.toEqual(connection);
    await expect(client.deleteConnection("connection-1")).resolves.toMatchObject({
      status: "REVOKED"
    });
    await expect(
      client.issueToken("connection-1", { requiredScopes: ["Mail.Send"] })
    ).resolves.toMatchObject({
      accessToken: "access-token",
      connectionId: "connection-1"
    });
    await expect(
      client.proxy("connection-1", {
        method: "POST",
        url: "https://graph.microsoft.com/v1.0/me/sendMail",
        body: { message: { subject: "Hello" } }
      })
    ).resolves.toEqual({ status: 202, body: null });

    const listUrl = new URL(fetch.calls[0].input);
    expect(listUrl.pathname).toBe("/base/v1/connections");
    expect(listUrl.searchParams.get("userId")).toBe("user 1");
    expect(listUrl.searchParams.get("integrationKey")).toBe("microsoft-outlook");
    expect(listUrl.searchParams.get("providerKey")).toBe("microsoft");
    expect(fetch.calls.map((call) => call.init?.method)).toEqual([
      "GET",
      "GET",
      "DELETE",
      "POST",
      "POST"
    ]);
    expect(new URL(fetch.calls[3].input).pathname).toBe(
      "/base/v1/connections/connection-1/token"
    );
    expect(JSON.parse(fetch.calls[4].init?.body ?? "")).toMatchObject({
      method: "POST",
      url: "https://graph.microsoft.com/v1.0/me/sendMail"
    });
  });

  it("supports exposed tenant creation without requiring an API key", async () => {
    const fetch = queuedFetch([
      jsonResponse({
        id: "tenant-1",
        name: "Local",
        integrationConfigs: [
          {
            tenantId: "tenant-1",
            integrationKey: "microsoft-outlook",
            providerKey: "microsoft",
            scopes: ["User.Read"]
          }
        ],
        createdAt: "2026-06-18T10:00:00.000Z"
      })
    ]);
    const client = new OAuthVaultClient({
      baseUrl: "https://api.example.com",
      fetchImpl: fetch.fetchImpl
    });

    await expect(client.createTenant({ name: "Local" })).resolves.toMatchObject({
      id: "tenant-1",
      integrationConfigs: [
        {
          integrationKey: "microsoft-outlook",
          providerKey: "microsoft",
          scopes: ["User.Read"]
        }
      ]
    });
    expect(fetch.calls[0].input).toBe("https://api.example.com/v1/tenants");
    expect(fetch.calls[0].init?.headers).not.toHaveProperty("authorization");
  });

  it("requires apiKey for tenant-authenticated endpoints", async () => {
    const fetch = queuedFetch([jsonResponse({ connections: [] })]);
    const client = new OAuthVaultClient({
      baseUrl: "https://api.example.com",
      fetchImpl: fetch.fetchImpl
    });

    await expect(client.listConnections()).rejects.toThrow(
      "apiKey is required for this OAuth Vault endpoint"
    );
    expect(fetch.calls).toHaveLength(0);
  });

  it("throws typed API errors for non-2xx responses", async () => {
    const fetch = queuedFetch([
      jsonResponse(
        {
          statusCode: 401,
          message: "Tenant API key required",
          error: "Unauthorized"
        },
        401
      )
    ]);
    const client = new OAuthVaultClient({
      baseUrl: "https://api.example.com",
      apiKey: "vault_prefix_secret",
      fetchImpl: fetch.fetchImpl
    });

    let caught: unknown;
    try {
      await client.listConnections();
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(OAuthVaultApiError);
    expect(caught).toMatchObject({
      name: "OAuthVaultApiError",
      status: 401,
      body: {
        message: "Tenant API key required"
      }
    });
    expect((caught as Error).message).toContain("Tenant API key required");
  });
});

interface FetchCall {
  input: string;
  init?: FetchRequestInit;
}

function queuedFetch(responses: FetchResponse[]): {
  fetchImpl: FetchImplementation;
  calls: FetchCall[];
} {
  const calls: FetchCall[] = [];
  return {
    calls,
    fetchImpl: async (input, init) => {
      calls.push({ input, init });
      const response = responses.shift();
      if (!response) {
        throw new Error(`Unexpected fetch call to ${input}`);
      }
      return response;
    }
  };
}

function jsonResponse(body: unknown, status = 200): FetchResponse {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get(name: string) {
        return name.toLowerCase() === "content-type" ? "application/json" : null;
      }
    },
    async text() {
      return JSON.stringify(body);
    }
  };
}

function sampleConnection(overrides: Partial<{ status: string }> = {}) {
  return {
    id: "connection-1",
    tenantId: "tenant-1",
    userId: "user-1",
    providerKey: "microsoft",
    integrationKey: "microsoft-outlook",
    providerAccountId: "provider-user-1",
    displayName: "User One",
    grantedScopes: ["Mail.Send"],
    status: overrides.status ?? "ACTIVE",
    scopeUpdateAvailable: false,
    expiresAt: "2026-06-18T12:00:00.000Z",
    refreshAfter: "2026-06-18T11:55:00.000Z",
    createdAt: "2026-06-18T10:00:00.000Z",
    updatedAt: "2026-06-18T10:00:00.000Z"
  };
}
