import { RETRYABLE_REFRESH_STATUS } from "@oauth-vault/server";
import { describe, expect, it, vi } from "vitest";
import {
  REFRESH_CONNECTION_QUEUE,
  RefreshWorkerService,
  WEBHOOK_DELIVERY_QUEUE
} from "../src/refresh-worker.service";

describe("RefreshWorkerService", () => {
  it("enqueues due active and retryable refreshable-integration connections and respects batch size", async () => {
    const now = new Date("2026-06-22T10:00:00.000Z");
    const { service, boss, prisma } = createWorkerFixture({
      connections: [
        dueConnection("active-1", "ACTIVE", now),
        dueConnection("retryable-1", RETRYABLE_REFRESH_STATUS, now),
        dueConnection("revoked-1", "REVOKED", now),
        dueConnection("future-1", "ACTIVE", new Date("2026-06-22T10:01:00.000Z")),
        dueConnection("github-1", "ACTIVE", now, "github", "github")
      ],
      config: {
        WORKER_REFRESH_BATCH_SIZE: 2
      }
    });
    (service as any).boss = boss;

    await expect(service.scanDueConnections(now)).resolves.toBe(2);

    expect(prisma.connection.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          integrationKey: { in: ["microsoft-outlook", "google-gmail", "slack", "linear"] },
          status: { in: ["ACTIVE", RETRYABLE_REFRESH_STATUS] },
          refreshAfter: { lte: now }
        }),
        take: 2
      })
    );
    expect(boss.send).toHaveBeenCalledTimes(2);
    expect(boss.send).toHaveBeenCalledWith(
      REFRESH_CONNECTION_QUEUE,
      { connectionId: "active-1" },
      expect.objectContaining({ singletonKey: "active-1" })
    );
    expect(boss.send).toHaveBeenCalledWith(
      REFRESH_CONNECTION_QUEUE,
      { connectionId: "retryable-1" },
      expect.objectContaining({ singletonKey: "retryable-1" })
    );
  });

  it("no-ops refresh jobs when the connection is inactive or no longer due", async () => {
    const future = new Date(Date.now() + 60_000);
    const inactive = createWorkerFixture({
      connections: [dueConnection("connection-1", "REVOKED", new Date())]
    });
    await inactive.service.handleRefreshJob({ connectionId: "connection-1" });
    expect(inactive.refresh.ensureFreshToken).not.toHaveBeenCalled();

    const notDue = createWorkerFixture({
      connections: [dueConnection("connection-2", "ACTIVE", future)]
    });
    await notDue.service.handleRefreshJob({ connectionId: "connection-2" });
    expect(notDue.refresh.ensureFreshToken).not.toHaveBeenCalled();
  });

  it("refreshes due jobs through the shared token refresh service", async () => {
    const due = new Date(Date.now() - 60_000);
    const { service, refresh } = createWorkerFixture({
      connections: [dueConnection("connection-1", "ACTIVE", due)]
    });

    await service.handleRefreshJob({ connectionId: "connection-1" });

    expect(refresh.ensureFreshToken).toHaveBeenCalledWith("connection-1", {
      forceRefresh: true,
      actorType: "worker"
    });
  });

  it("enqueues due webhook deliveries and delivers webhook jobs", async () => {
    const now = new Date("2026-06-22T10:00:00.000Z");
    const { service, boss, webhooks } = createWorkerFixture({
      webhookDeliveryIds: ["delivery-1", "delivery-2"]
    });
    (service as any).boss = boss;

    await expect(service.scanDueWebhookDeliveries(now)).resolves.toBe(2);

    expect(webhooks.findDueDeliveryIds).toHaveBeenCalledWith(now, 100);
    expect(boss.send).toHaveBeenCalledWith(
      WEBHOOK_DELIVERY_QUEUE,
      { deliveryId: "delivery-1" },
      expect.objectContaining({ singletonKey: "delivery-1" })
    );

    await service.handleWebhookDeliveryJob({ deliveryId: "delivery-1" });
    expect(webhooks.deliver).toHaveBeenCalledWith("delivery-1");
  });
});

function createWorkerFixture(input: {
  connections?: Array<{
    id: string;
    integrationKey: string;
    providerKey: string;
    status: string;
    refreshAfter: Date | null;
  }>;
  config?: Record<string, number | string>;
  webhookDeliveryIds?: string[];
} = {}) {
  const configValues = {
    DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/oauth_vault",
    PG_BOSS_SCHEMA: "pgboss",
    WORKER_SCAN_INTERVAL_SECONDS: 60,
    WORKER_REFRESH_BATCH_SIZE: 100,
    WORKER_REFRESH_CONCURRENCY: 5,
    WORKER_REFRESH_MAX_ATTEMPTS: 5,
    WORKER_REFRESH_RETRY_BASE_SECONDS: 60,
    WORKER_REFRESH_RETRY_MAX_SECONDS: 3600,
    WORKER_WEBHOOK_BATCH_SIZE: 100,
    WORKER_WEBHOOK_CONCURRENCY: 5,
    ...input.config
  };
  const config = {
    get: vi.fn((key: string) => configValues[key as keyof typeof configValues]),
    getOrThrow: vi.fn((key: string) => {
      const value = configValues[key as keyof typeof configValues];
      if (value === undefined) {
        throw new Error(`Missing ${key}`);
      }
      return value;
    })
  };
  const connections = input.connections ?? [];
  const prisma = {
    connection: {
      findMany: vi.fn(async ({ where, take }: any) =>
        connections
          .filter(
            (connection) =>
              where.integrationKey.in.includes(connection.integrationKey) &&
              where.status.in.includes(connection.status) &&
              connection.refreshAfter &&
              connection.refreshAfter <= where.refreshAfter.lte
          )
          .slice(0, take)
          .map(({ id }) => ({ id }))
      ),
      findUnique: vi.fn(async ({ where }: any) =>
        connections.find((connection) => connection.id === where.id) ?? null
      )
    }
  };
  const refresh = {
    ensureFreshToken: vi.fn(async () => undefined)
  };
  const webhooks = {
    findDueDeliveryIds: vi.fn(async () => input.webhookDeliveryIds ?? []),
    deliver: vi.fn(async () => undefined)
  };
  const integrations = {
    refreshableIntegrationKeys: ["microsoft-outlook", "google-gmail", "slack", "linear"],
    get: vi.fn((integrationKey: string) =>
      ["microsoft-outlook", "google-gmail", "slack", "linear"].includes(integrationKey)
        ? { integrationKey }
        : undefined
    )
  };
  const boss = {
    start: vi.fn(async () => undefined),
    stop: vi.fn(async () => undefined),
    createQueue: vi.fn(async () => undefined),
    send: vi.fn(
      async (_name: string, data: any) => `job-${data.connectionId ?? data.deliveryId}`
    ),
    work: vi.fn(async () => "worker-1"),
    on: vi.fn()
  };
  const service = new RefreshWorkerService(
    config as any,
    prisma as any,
    refresh as any,
    webhooks as any,
    integrations as any,
    () => boss as any
  );
  return { service, boss, prisma, refresh, webhooks, integrations };
}

function dueConnection(
  id: string,
  status: string,
  refreshAfter: Date | null,
  providerKey = "microsoft",
  integrationKey = "microsoft-outlook"
) {
  return {
    id,
    integrationKey,
    providerKey,
    status,
    refreshAfter
  };
}
