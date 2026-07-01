import { Inject, Injectable, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  OAuthWebhookService,
  OAuthIntegrationRegistry,
  PrismaService,
  RETRYABLE_REFRESH_STATUS,
  TokenRefreshService
} from "@oauth-vault/server";
import { PgBoss } from "pg-boss";
import type {
  ConstructorOptions,
  Job,
  QueuePolicy,
  SendOptions,
  WorkOptions
} from "pg-boss";

export const REFRESH_CONNECTION_QUEUE = "refresh.connection";
export const WEBHOOK_DELIVERY_QUEUE = "webhook.delivery";
export const PG_BOSS_FACTORY = Symbol("PG_BOSS_FACTORY");

export interface RefreshConnectionJob {
  connectionId: string;
}

export interface WebhookDeliveryJob {
  deliveryId: string;
}

export interface PgBossLike {
  start(): Promise<unknown>;
  stop(options?: { close?: boolean; graceful?: boolean; timeout?: number }): Promise<void>;
  createQueue(
    name: string,
    options?: {
      policy?: QueuePolicy;
      retryLimit?: number;
      retryDelay?: number;
      retryBackoff?: boolean;
      retryDelayMax?: number;
      expireInSeconds?: number;
    }
  ): Promise<void>;
  send(
    name: string,
    data?: object | null,
    options?: SendOptions
  ): Promise<string | null>;
  work<ReqData>(
    name: string,
    options: WorkOptions,
    handler: (jobs: Job<ReqData>[]) => Promise<unknown>
  ): Promise<string>;
  on(event: "error", listener: (error: Error) => void): unknown;
}

export type PgBossFactory = (options: ConstructorOptions) => PgBossLike;

@Injectable()
export class RefreshWorkerService implements OnModuleDestroy {
  private boss?: PgBossLike;
  private scanTimer?: NodeJS.Timeout;

  constructor(
    @Inject(ConfigService)
    private readonly config: ConfigService,
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(TokenRefreshService)
    private readonly refresh: TokenRefreshService,
    @Inject(OAuthWebhookService)
    private readonly webhooks: OAuthWebhookService,
    @Inject(OAuthIntegrationRegistry)
    private readonly integrations: OAuthIntegrationRegistry,
    @Inject(PG_BOSS_FACTORY)
    private readonly bossFactory: PgBossFactory
  ) {}

  async start(): Promise<void> {
    const boss = this.bossFactory({
      connectionString: this.config.getOrThrow<string>("DATABASE_URL"),
      schema: this.config.getOrThrow<string>("PG_BOSS_SCHEMA")
    });
    boss.on("error", (error) => {
      console.error("pg-boss error", error);
    });

    await boss.start();
    await boss.createQueue(REFRESH_CONNECTION_QUEUE, {
      policy: "stately",
      retryLimit: this.maxAttempts,
      retryDelay: this.retryBaseSeconds,
      retryBackoff: true,
      retryDelayMax: this.retryMaxSeconds,
      expireInSeconds: 60
    });
    await boss.work<RefreshConnectionJob>(
      REFRESH_CONNECTION_QUEUE,
      {
        localConcurrency: this.concurrency,
        batchSize: this.concurrency,
        pollingIntervalSeconds: 2
      },
      async (jobs) => {
        for (const job of jobs) {
          await this.handleRefreshJob(job.data);
        }
      }
    );
    await boss.createQueue(WEBHOOK_DELIVERY_QUEUE, {
      policy: "stately",
      retryLimit: 0,
      expireInSeconds: 60
    });
    await boss.work<WebhookDeliveryJob>(
      WEBHOOK_DELIVERY_QUEUE,
      {
        localConcurrency: this.webhookConcurrency,
        batchSize: this.webhookConcurrency,
        pollingIntervalSeconds: 2
      },
      async (jobs) => {
        for (const job of jobs) {
          await this.handleWebhookDeliveryJob(job.data);
        }
      }
    );

    this.boss = boss;
    await this.scanDueWork();
    this.scanTimer = setInterval(
      () => void this.scanDueWork().catch((error) => console.error(error)),
      this.scanIntervalSeconds * 1000
    );
  }

  async onModuleDestroy(): Promise<void> {
    if (this.scanTimer) {
      clearInterval(this.scanTimer);
      this.scanTimer = undefined;
    }
    if (this.boss) {
      await this.boss.stop({ graceful: true, close: true, timeout: 30_000 });
      this.boss = undefined;
    }
  }

  async scanDueConnections(now = new Date()): Promise<number> {
    const boss = this.requireBoss();
    const connectionIds = await this.findDueConnectionIds(now);
    let enqueued = 0;
    for (const connectionId of connectionIds) {
      const jobId = await boss.send(
        REFRESH_CONNECTION_QUEUE,
        { connectionId },
        this.refreshJobOptions(connectionId)
      );
      if (jobId) {
        enqueued += 1;
      }
    }
    return enqueued;
  }

  async scanDueWebhookDeliveries(now = new Date()): Promise<number> {
    const boss = this.requireBoss();
    const deliveryIds = await this.webhooks.findDueDeliveryIds(
      now,
      this.webhookBatchSize
    );
    let enqueued = 0;
    for (const deliveryId of deliveryIds) {
      const jobId = await boss.send(
        WEBHOOK_DELIVERY_QUEUE,
        { deliveryId },
        this.webhookJobOptions(deliveryId)
      );
      if (jobId) {
        enqueued += 1;
      }
    }
    return enqueued;
  }

  async findDueConnectionIds(now = new Date()): Promise<string[]> {
    const connections = await this.prisma.connection.findMany({
      where: {
        integrationKey: {
          in: this.integrations.refreshableIntegrationKeys
        },
        status: {
          in: ["ACTIVE", RETRYABLE_REFRESH_STATUS]
        },
        refreshAfter: {
          lte: now
        }
      },
      select: { id: true },
      orderBy: { refreshAfter: "asc" },
      take: this.batchSize
    });
    return connections.map((connection) => connection.id);
  }

  async handleRefreshJob(data: RefreshConnectionJob): Promise<void> {
    if (!data.connectionId) {
      return;
    }

    const connection = await this.prisma.connection.findUnique({
      where: { id: data.connectionId },
      select: {
        id: true,
        integrationKey: true,
        providerKey: true,
        status: true,
        refreshAfter: true
      }
    });
    if (!connection) {
      return;
    }
    const integration = this.integrations.get(connection.integrationKey);
    if (
      !integration ||
      !["ACTIVE", RETRYABLE_REFRESH_STATUS].includes(connection.status)
    ) {
      return;
    }
    if (!connection.refreshAfter || connection.refreshAfter > new Date()) {
      return;
    }

    await this.refresh.ensureFreshToken(connection.id, {
      forceRefresh: true,
      actorType: "worker"
    });
  }

  async handleWebhookDeliveryJob(data: WebhookDeliveryJob): Promise<void> {
    if (!data.deliveryId) {
      return;
    }
    await this.webhooks.deliver(data.deliveryId);
  }

  private refreshJobOptions(connectionId: string): SendOptions {
    return {
      singletonKey: connectionId,
      singletonSeconds: this.scanIntervalSeconds,
      retryLimit: this.maxAttempts,
      retryDelay: this.retryBaseSeconds,
      retryBackoff: true,
      retryDelayMax: this.retryMaxSeconds,
      expireInSeconds: 60
    };
  }

  private webhookJobOptions(deliveryId: string): SendOptions {
    return {
      singletonKey: deliveryId,
      singletonSeconds: this.scanIntervalSeconds,
      retryLimit: 0,
      expireInSeconds: 60
    };
  }

  private async scanDueWork(): Promise<void> {
    await this.scanDueConnections();
    await this.scanDueWebhookDeliveries();
  }

  private requireBoss(): PgBossLike {
    if (!this.boss) {
      throw new Error("Refresh worker has not been started");
    }
    return this.boss;
  }

  private get scanIntervalSeconds(): number {
    return this.config.get<number>("WORKER_SCAN_INTERVAL_SECONDS") ?? 60;
  }

  private get batchSize(): number {
    return this.config.get<number>("WORKER_REFRESH_BATCH_SIZE") ?? 100;
  }

  private get concurrency(): number {
    return this.config.get<number>("WORKER_REFRESH_CONCURRENCY") ?? 5;
  }

  private get maxAttempts(): number {
    return this.config.get<number>("WORKER_REFRESH_MAX_ATTEMPTS") ?? 5;
  }

  private get retryBaseSeconds(): number {
    return this.config.get<number>("WORKER_REFRESH_RETRY_BASE_SECONDS") ?? 60;
  }

  private get retryMaxSeconds(): number {
    return this.config.get<number>("WORKER_REFRESH_RETRY_MAX_SECONDS") ?? 3600;
  }

  private get webhookBatchSize(): number {
    return this.config.get<number>("WORKER_WEBHOOK_BATCH_SIZE") ?? 100;
  }

  private get webhookConcurrency(): number {
    return this.config.get<number>("WORKER_WEBHOOK_CONCURRENCY") ?? 5;
  }
}
