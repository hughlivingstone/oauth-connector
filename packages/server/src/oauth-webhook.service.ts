import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  EncryptedSecretEnvelopePayload,
  EnvelopeKeyProvider,
  decryptSecretValueEnvelope,
  encryptSecretValueEnvelope
} from "@oauth-vault/crypto";
import { OAuthWebhookConfig, Prisma, WebhookDelivery } from "@prisma/client";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { AuditService } from "./audit.service";
import { createEnvelopeKeyProvider } from "./envelope-key-provider";
import { PrismaService } from "./prisma.service";

export const OAUTH_WEBHOOK_SIGNING_PURPOSE = "oauth_webhook_signing_secret";
export const OAUTH_WEBHOOK_SUCCESS_EVENT = "oauth.connection.succeeded";
export const OAUTH_WEBHOOK_FAILURE_EVENT = "oauth.connection.failed";
export const OAUTH_WEBHOOK_TEST_EVENT = "oauth.webhook.test";

const WEBHOOK_DELIVERY_STATUSES = [
  "PENDING",
  "DELIVERING",
  "DELIVERED",
  "FAILED",
  "DISABLED"
] as const;
type WebhookDeliveryStatusValue = (typeof WEBHOOK_DELIVERY_STATUSES)[number];

export interface AuditActorInput {
  actorType?: string;
  actorId?: string;
}

export interface OAuthWebhookConfigResponse {
  id: string;
  tenantId: string;
  url: string;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
  signingSecret?: string;
}

export interface OAuthWebhookDeliveryResult {
  claimed: boolean;
  delivered?: boolean;
  retryScheduled?: boolean;
  terminal?: boolean;
  disabled?: boolean;
}

export interface OAuthWebhookDeliveryResponse {
  id: string;
  tenantId: string;
  type: string;
  payload: unknown;
  status: string;
  attemptCount: number;
  nextAttemptAt: Date;
  lockedUntil: Date | null;
  lastError: string | null;
  deliveredAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface OAuthWebhookDashboardDeliveryResponse {
  delivery: OAuthWebhookDeliveryResponse;
  deliveryResult?: OAuthWebhookDeliveryResult;
}

interface FetchLikeResponse {
  status: number;
  ok: boolean;
  text(): Promise<string>;
}

type FetchLike = (
  input: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
  }
) => Promise<FetchLikeResponse>;

@Injectable()
export class OAuthWebhookService {
  private readonly keyProvider: EnvelopeKeyProvider;
  private readonly fetchImpl: FetchLike;

  constructor(
    @Inject(ConfigService)
    private readonly config: ConfigService,
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
    @Inject(AuditService)
    private readonly audit: AuditService
  ) {
    this.keyProvider = createEnvelopeKeyProvider(config);
    this.fetchImpl = globalThis.fetch as FetchLike;
  }

  async getConfig(input: { tenantId: string }): Promise<OAuthWebhookConfigResponse> {
    const config = await this.prisma.oAuthWebhookConfig.findUnique({
      where: { tenantId: input.tenantId }
    });
    if (!config) {
      throw new NotFoundException("OAuth webhook config not found");
    }
    return formatConfig(config);
  }

  async upsertConfig(input: {
    tenantId: string;
    url: string;
    enabled?: boolean;
    actor?: AuditActorInput;
  }): Promise<OAuthWebhookConfigResponse> {
    const url = normalizeWebhookUrl(input.url);
    await this.requireTenant(input.tenantId);

    const existing = await this.prisma.oAuthWebhookConfig.findUnique({
      where: { tenantId: input.tenantId }
    });
    if (existing) {
      const updated = await this.prisma.oAuthWebhookConfig.update({
        where: { id: existing.id },
        data: {
          url,
          enabled: input.enabled ?? true
        }
      });
      await this.audit.write({
        tenantId: input.tenantId,
        actorType: input.actor?.actorType ?? "system",
        actorId: input.actor?.actorId,
        eventType: "oauth_webhook_config.updated",
        metadata: { enabled: updated.enabled }
      });
      return formatConfig(updated);
    }

    const id = randomUUID();
    const signingSecret = base64Url(randomBytes(32));
    const encrypted = await this.encryptSigningSecret(signingSecret, {
      tenantId: input.tenantId,
      configId: id
    });
    const created = await this.prisma.oAuthWebhookConfig.create({
      data: {
        id,
        tenantId: input.tenantId,
        url,
        enabled: input.enabled ?? true,
        secretAlgorithm: encrypted.algorithm,
        secretCiphertext: encrypted.ciphertext,
        secretNonce: encrypted.nonce,
        secretAuthTag: encrypted.authTag,
        secretAad: encrypted.aad,
        secretEncryptionFormatVersion: encrypted.formatVersion,
        secretKeyProvider: encrypted.encryptedDataKey.keyProvider,
        secretKeyId: encrypted.encryptedDataKey.keyId,
        secretKeyAlgorithm: encrypted.encryptedDataKey.keyAlgorithm,
        secretEncryptedDataKey: encrypted.encryptedDataKey.ciphertext,
        secretEncryptedDataKeyNonce: encrypted.encryptedDataKey.nonce,
        secretEncryptedDataKeyAuthTag: encrypted.encryptedDataKey.authTag,
        secretKeyAad: encrypted.encryptedDataKey.aad
      }
    });
    await this.audit.write({
      tenantId: input.tenantId,
      actorType: input.actor?.actorType ?? "system",
      actorId: input.actor?.actorId,
      eventType: "oauth_webhook_config.created",
      metadata: { enabled: created.enabled }
    });
    return { ...formatConfig(created), signingSecret };
  }

  async rotateSecret(input: {
    tenantId: string;
    actor?: AuditActorInput;
  }): Promise<OAuthWebhookConfigResponse> {
    const config = await this.prisma.oAuthWebhookConfig.findUnique({
      where: { tenantId: input.tenantId }
    });
    if (!config) {
      throw new NotFoundException("OAuth webhook config not found");
    }

    const signingSecret = base64Url(randomBytes(32));
    const encrypted = await this.encryptSigningSecret(signingSecret, {
      tenantId: input.tenantId,
      configId: config.id
    });
    const updated = await this.prisma.oAuthWebhookConfig.update({
      where: { id: config.id },
      data: {
        secretAlgorithm: encrypted.algorithm,
        secretCiphertext: encrypted.ciphertext,
        secretNonce: encrypted.nonce,
        secretAuthTag: encrypted.authTag,
        secretAad: encrypted.aad,
        secretEncryptionFormatVersion: encrypted.formatVersion,
        secretKeyProvider: encrypted.encryptedDataKey.keyProvider,
        secretKeyId: encrypted.encryptedDataKey.keyId,
        secretKeyAlgorithm: encrypted.encryptedDataKey.keyAlgorithm,
        secretEncryptedDataKey: encrypted.encryptedDataKey.ciphertext,
        secretEncryptedDataKeyNonce: encrypted.encryptedDataKey.nonce,
        secretEncryptedDataKeyAuthTag: encrypted.encryptedDataKey.authTag,
        secretKeyAad: encrypted.encryptedDataKey.aad
      }
    });
    await this.audit.write({
      tenantId: input.tenantId,
      actorType: input.actor?.actorType ?? "system",
      actorId: input.actor?.actorId,
      eventType: "oauth_webhook_config.secret_rotated",
      metadata: {}
    });
    return { ...formatConfig(updated), signingSecret };
  }

  async disableConfig(input: {
    tenantId: string;
    actor?: AuditActorInput;
  }): Promise<OAuthWebhookConfigResponse> {
    const config = await this.prisma.oAuthWebhookConfig.findUnique({
      where: { tenantId: input.tenantId }
    });
    if (!config) {
      throw new NotFoundException("OAuth webhook config not found");
    }
    const updated = await this.prisma.oAuthWebhookConfig.update({
      where: { id: config.id },
      data: { enabled: false }
    });
    await this.audit.write({
      tenantId: input.tenantId,
      actorType: input.actor?.actorType ?? "system",
      actorId: input.actor?.actorId,
      eventType: "oauth_webhook_config.disabled",
      metadata: {}
    });
    return formatConfig(updated);
  }

  async listDeliveries(input: {
    tenantId: string;
    status?: string;
    limit?: number;
  }): Promise<{ deliveries: OAuthWebhookDeliveryResponse[] }> {
    await this.requireTenant(input.tenantId);
    const status = input.status ? normalizeDeliveryStatus(input.status) : undefined;
    const deliveries = await this.prisma.webhookDelivery.findMany({
      where: {
        tenantId: input.tenantId,
        status
      },
      orderBy: {
        createdAt: "desc"
      },
      take: normalizeDeliveryLimit(input.limit)
    });

    return {
      deliveries: deliveries.map(formatDelivery)
    };
  }

  async enqueueTestEvent(input: {
    tenantId: string;
    actor?: AuditActorInput;
    sendNow?: boolean;
  }): Promise<OAuthWebhookDashboardDeliveryResponse> {
    await this.requireTenant(input.tenantId);
    const delivery = await this.enqueueOAuthEvent({
      tenantId: input.tenantId,
      type: OAUTH_WEBHOOK_TEST_EVENT,
      payload: {
        test: true,
        requestedByActorType: input.actor?.actorType
      }
    });
    if (!delivery) {
      throw new BadRequestException("OAuth webhook config is disabled or missing");
    }

    await this.audit.write({
      tenantId: input.tenantId,
      actorType: input.actor?.actorType ?? "system",
      actorId: input.actor?.actorId,
      eventType: "oauth_webhook.test_enqueued",
      metadata: {
        eventId: delivery.id,
        sendNow: input.sendNow ?? false
      }
    });

    if (!input.sendNow) {
      return { delivery: formatDelivery(delivery) };
    }

    const deliveryResult = await this.deliver(delivery.id);
    const latest = await this.prisma.webhookDelivery.findUnique({
      where: { id: delivery.id }
    });
    return {
      delivery: formatDelivery(latest ?? delivery),
      deliveryResult
    };
  }

  async retryFailedDelivery(input: {
    tenantId: string;
    deliveryId: string;
    actor?: AuditActorInput;
    sendNow?: boolean;
  }): Promise<OAuthWebhookDashboardDeliveryResponse> {
    await this.requireTenant(input.tenantId);
    const delivery = await this.prisma.webhookDelivery.findFirst({
      where: {
        id: input.deliveryId,
        tenantId: input.tenantId
      }
    });
    if (!delivery) {
      throw new NotFoundException("Webhook delivery not found");
    }
    if (delivery.status !== "FAILED") {
      throw new BadRequestException("Only failed webhook deliveries can be retried");
    }

    const now = new Date();
    const updated = await this.prisma.webhookDelivery.update({
      where: { id: delivery.id },
      data: {
        status: "PENDING",
        nextAttemptAt: now,
        lockedUntil: null,
        lastError: null
      }
    });
    await this.audit.write({
      tenantId: input.tenantId,
      actorType: input.actor?.actorType ?? "system",
      actorId: input.actor?.actorId,
      eventType: "oauth_webhook.retry_requested",
      metadata: {
        eventId: delivery.id,
        sendNow: input.sendNow ?? false
      }
    });

    if (!input.sendNow) {
      return { delivery: formatDelivery(updated) };
    }

    const deliveryResult = await this.deliver(delivery.id);
    const latest = await this.prisma.webhookDelivery.findUnique({
      where: { id: delivery.id }
    });
    return {
      delivery: formatDelivery(latest ?? updated),
      deliveryResult
    };
  }

  async enqueueOAuthSuccess(input: {
    tenantId: string;
    userId: string;
    integrationKey: string;
    providerKey: string;
    connectionId: string;
    grantedScopes: string[];
    occurredAt?: Date;
  }): Promise<WebhookDelivery | null> {
    return this.enqueueOAuthEvent({
      tenantId: input.tenantId,
      type: OAUTH_WEBHOOK_SUCCESS_EVENT,
      payload: {
        userId: input.userId,
        integrationKey: input.integrationKey,
        providerKey: input.providerKey,
        connectionId: input.connectionId,
        grantedScopes: input.grantedScopes
      },
      occurredAt: input.occurredAt
    });
  }

  async enqueueOAuthSuccessTx(
    tx: Prisma.TransactionClient,
    input: {
      tenantId: string;
      userId: string;
      integrationKey: string;
      providerKey: string;
      connectionId: string;
      grantedScopes: string[];
      occurredAt?: Date;
    }
  ): Promise<WebhookDelivery | null> {
    return this.enqueueOAuthEventWithClient(tx, {
      tenantId: input.tenantId,
      type: OAUTH_WEBHOOK_SUCCESS_EVENT,
      payload: {
        userId: input.userId,
        integrationKey: input.integrationKey,
        providerKey: input.providerKey,
        connectionId: input.connectionId,
        grantedScopes: input.grantedScopes
      },
      occurredAt: input.occurredAt
    });
  }

  async enqueueOAuthFailure(input: {
    tenantId: string;
    userId?: string;
    integrationKey?: string;
    providerKey?: string;
    error: string;
    occurredAt?: Date;
  }): Promise<WebhookDelivery | null> {
    return this.enqueueOAuthEvent({
      tenantId: input.tenantId,
      type: OAUTH_WEBHOOK_FAILURE_EVENT,
      payload: {
        userId: input.userId,
        integrationKey: input.integrationKey,
        providerKey: input.providerKey,
        error: input.error
      },
      occurredAt: input.occurredAt
    });
  }

  async enqueueOAuthFailureTx(
    tx: Prisma.TransactionClient,
    input: {
      tenantId: string;
      userId?: string;
      integrationKey?: string;
      providerKey?: string;
      error: string;
      occurredAt?: Date;
    }
  ): Promise<WebhookDelivery | null> {
    return this.enqueueOAuthEventWithClient(tx, {
      tenantId: input.tenantId,
      type: OAUTH_WEBHOOK_FAILURE_EVENT,
      payload: {
        userId: input.userId,
        integrationKey: input.integrationKey,
        providerKey: input.providerKey,
        error: input.error
      },
      occurredAt: input.occurredAt
    });
  }

  async findDueDeliveryIds(now = new Date(), limit = this.batchSize): Promise<string[]> {
    const deliveries = await this.prisma.webhookDelivery.findMany({
      where: {
        OR: [
          {
            status: "PENDING",
            nextAttemptAt: { lte: now }
          },
          {
            status: "DELIVERING",
            lockedUntil: { lt: now }
          }
        ]
      },
      select: { id: true },
      orderBy: { nextAttemptAt: "asc" },
      take: limit
    });
    return deliveries.map((delivery) => delivery.id);
  }

  async deliver(deliveryId: string, now = new Date()): Promise<OAuthWebhookDeliveryResult> {
    const claimed = await this.prisma.webhookDelivery.updateMany({
      where: {
        id: deliveryId,
        OR: [
          {
            status: "PENDING",
            nextAttemptAt: { lte: now }
          },
          {
            status: "DELIVERING",
            lockedUntil: { lt: now }
          }
        ]
      },
      data: {
        status: "DELIVERING",
        lockedUntil: new Date(now.getTime() + this.lockSeconds * 1000),
        attemptCount: { increment: 1 },
        lastError: null
      }
    });
    if (claimed.count === 0) {
      return { claimed: false };
    }

    const delivery = await this.prisma.webhookDelivery.findUnique({
      where: { id: deliveryId }
    });
    if (!delivery) {
      return { claimed: true, terminal: true };
    }

    const config = await this.prisma.oAuthWebhookConfig.findUnique({
      where: { tenantId: delivery.tenantId }
    });
    if (!config || !config.enabled) {
      await this.prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: "DISABLED",
          lockedUntil: null,
          lastError: "OAuth webhook config is disabled or missing"
        }
      });
      return { claimed: true, disabled: true, terminal: true };
    }

    try {
      await this.postDelivery(delivery, config);
      await this.prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: "DELIVERED",
          lockedUntil: null,
          lastError: null,
          deliveredAt: new Date()
        }
      });
      await this.audit.write({
        tenantId: delivery.tenantId,
        actorType: "system",
        eventType: "oauth_webhook.delivered",
        metadata: {
          eventId: delivery.id,
          type: delivery.type,
          attemptCount: delivery.attemptCount
        }
      });
      return { claimed: true, delivered: true };
    } catch (error) {
      const failure = classifyDeliveryFailure(error);
      const retry = failure.retryable && delivery.attemptCount < this.maxAttempts;
      await this.prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: retry ? "PENDING" : "FAILED",
          lockedUntil: null,
          nextAttemptAt: retry
            ? new Date(
                now.getTime() +
                  retryDelayMs(delivery.attemptCount, {
                    retryBaseSeconds: this.retryBaseSeconds,
                    retryMaxSeconds: this.retryMaxSeconds
                  })
              )
            : now,
          lastError: truncateError(failure.message)
        }
      });
      await this.audit.write({
        tenantId: delivery.tenantId,
        actorType: "system",
        eventType: retry ? "oauth_webhook.retry_scheduled" : "oauth_webhook.failed",
        metadata: {
          eventId: delivery.id,
          type: delivery.type,
          attemptCount: delivery.attemptCount,
          error: failure.message
        }
      });
      return {
        claimed: true,
        retryScheduled: retry,
        terminal: !retry
      };
    }
  }

  private async enqueueOAuthEvent(input: {
    tenantId: string;
    type: string;
    payload: Record<string, unknown>;
    occurredAt?: Date;
  }): Promise<WebhookDelivery | null> {
    return this.enqueueOAuthEventWithClient(this.prisma, input);
  }

  private async enqueueOAuthEventWithClient(
    client: Prisma.TransactionClient | PrismaService,
    input: {
      tenantId: string;
      type: string;
      payload: Record<string, unknown>;
      occurredAt?: Date;
    }
  ): Promise<WebhookDelivery | null> {
    const config = await client.oAuthWebhookConfig.findUnique({
      where: { tenantId: input.tenantId }
    });
    if (!config?.enabled) {
      return null;
    }

    const eventId = randomUUID();
    const occurredAt = input.occurredAt ?? new Date();
    const payload = pruneUndefined({
      eventId,
      type: input.type,
      tenantId: input.tenantId,
      ...input.payload,
      occurredAt: occurredAt.toISOString()
    });
    return client.webhookDelivery.create({
      data: {
        id: eventId,
        tenantId: input.tenantId,
        type: input.type,
        payload: payload as Prisma.InputJsonValue
      }
    });
  }

  private async postDelivery(
    delivery: WebhookDelivery,
    config: OAuthWebhookConfig
  ): Promise<void> {
    const body = JSON.stringify(delivery.payload);
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signingSecret = await this.decryptSigningSecret(config);
    const signature = signWebhookBody({
      eventId: delivery.id,
      timestamp,
      body,
      signingSecret
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.fetchImpl(config.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": "oauth-vault-webhook/0.1",
          "x-oauth-vault-event-id": delivery.id,
          "x-oauth-vault-timestamp": timestamp,
          "x-oauth-vault-signature": signature
        },
        body,
        signal: controller.signal
      });
      if (!response.ok) {
        throw new WebhookHttpError(response.status, await response.text());
      }
    } finally {
      clearTimeout(timer);
    }
  }

  private encryptSigningSecret(
    value: string,
    input: { tenantId: string; configId: string }
  ): Promise<EncryptedSecretEnvelopePayload> {
    return encryptSecretValueEnvelope(value, this.keyProvider, {
      tenantId: input.tenantId,
      purpose: OAUTH_WEBHOOK_SIGNING_PURPOSE,
      subjectId: input.configId
    });
  }

  private decryptSigningSecret(config: OAuthWebhookConfig): Promise<string> {
    return decryptSecretValueEnvelope(
      {
        algorithm: config.secretAlgorithm as EncryptedSecretEnvelopePayload["algorithm"],
        ciphertext: config.secretCiphertext,
        nonce: config.secretNonce,
        authTag: config.secretAuthTag,
        aad: config.secretAad,
        formatVersion:
          config.secretEncryptionFormatVersion as EncryptedSecretEnvelopePayload["formatVersion"],
        encryptedDataKey: {
          keyProvider: config.secretKeyProvider,
          keyId: config.secretKeyId,
          keyAlgorithm: config.secretKeyAlgorithm,
          ciphertext: config.secretEncryptedDataKey,
          nonce: config.secretEncryptedDataKeyNonce ?? undefined,
          authTag: config.secretEncryptedDataKeyAuthTag ?? undefined,
          aad: config.secretKeyAad
        }
      },
      this.keyProvider,
      {
        tenantId: config.tenantId,
        purpose: OAUTH_WEBHOOK_SIGNING_PURPOSE,
        subjectId: config.id
      }
    );
  }

  private async requireTenant(tenantId: string): Promise<void> {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException("Tenant not found");
    }
  }

  private get batchSize(): number {
    return this.config.get<number>("WORKER_WEBHOOK_BATCH_SIZE") ?? 100;
  }

  private get maxAttempts(): number {
    return this.config.get<number>("WORKER_WEBHOOK_MAX_ATTEMPTS") ?? 8;
  }

  private get retryBaseSeconds(): number {
    return this.config.get<number>("WORKER_WEBHOOK_RETRY_BASE_SECONDS") ?? 30;
  }

  private get retryMaxSeconds(): number {
    return this.config.get<number>("WORKER_WEBHOOK_RETRY_MAX_SECONDS") ?? 3600;
  }

  private get lockSeconds(): number {
    return this.config.get<number>("WORKER_WEBHOOK_LOCK_SECONDS") ?? 120;
  }

  private get timeoutMs(): number {
    return this.config.get<number>("WORKER_WEBHOOK_TIMEOUT_MS") ?? 10_000;
  }
}

export function signWebhookBody(input: {
  eventId: string;
  timestamp: string;
  body: string;
  signingSecret: string;
}): string {
  const payload = `${input.timestamp}.${input.eventId}.${input.body}`;
  return `sha256=${createHmac("sha256", input.signingSecret).update(payload).digest("hex")}`;
}

function formatConfig(config: OAuthWebhookConfig): OAuthWebhookConfigResponse {
  return {
    id: config.id,
    tenantId: config.tenantId,
    url: config.url,
    enabled: config.enabled,
    createdAt: config.createdAt,
    updatedAt: config.updatedAt
  };
}

function formatDelivery(delivery: {
  id: string;
  tenantId: string;
  type: string;
  payload: unknown;
  status: string;
  attemptCount: number;
  nextAttemptAt: Date;
  lockedUntil: Date | null;
  lastError: string | null;
  deliveredAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): OAuthWebhookDeliveryResponse {
  return {
    id: delivery.id,
    tenantId: delivery.tenantId,
    type: delivery.type,
    payload: delivery.payload,
    status: delivery.status,
    attemptCount: delivery.attemptCount,
    nextAttemptAt: delivery.nextAttemptAt,
    lockedUntil: delivery.lockedUntil,
    lastError: delivery.lastError,
    deliveredAt: delivery.deliveredAt,
    createdAt: delivery.createdAt,
    updatedAt: delivery.updatedAt
  };
}

function normalizeWebhookUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new BadRequestException("Webhook URL must be a valid URL");
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new BadRequestException("Webhook URL must use http or https");
  }
  return url.toString();
}

function normalizeDeliveryStatus(status: string): WebhookDeliveryStatusValue {
  if ((WEBHOOK_DELIVERY_STATUSES as readonly string[]).includes(status)) {
    return status as WebhookDeliveryStatusValue;
  }
  throw new BadRequestException("Webhook delivery status is invalid");
}

function normalizeDeliveryLimit(limit: number | undefined): number {
  if (limit === undefined) {
    return 25;
  }
  if (!Number.isInteger(limit) || limit < 1) {
    throw new BadRequestException("Webhook delivery limit is invalid");
  }
  return Math.min(limit, 100);
}

class WebhookHttpError extends Error {
  constructor(
    readonly status: number,
    body: string
  ) {
    super(`Webhook returned HTTP ${status}${body ? `: ${body.slice(0, 200)}` : ""}`);
    this.name = "WebhookHttpError";
  }
}

function classifyDeliveryFailure(error: unknown): {
  message: string;
  retryable: boolean;
} {
  if (error instanceof WebhookHttpError) {
    return {
      message: error.message,
      retryable: error.status === 429 || error.status >= 500
    };
  }
  if (error instanceof Error) {
    return {
      message: error.message,
      retryable: true
    };
  }
  return {
    message: "Unknown webhook delivery error",
    retryable: true
  };
}

function retryDelayMs(
  attemptCount: number,
  config: { retryBaseSeconds: number; retryMaxSeconds: number }
): number {
  const exponent = Math.max(0, attemptCount - 1);
  const delaySeconds = Math.min(
    config.retryMaxSeconds,
    config.retryBaseSeconds * 2 ** exponent
  );
  return delaySeconds * 1000;
}

function truncateError(message: string): string {
  return message.length > 1000 ? `${message.slice(0, 997)}...` : message;
}

function pruneUndefined(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined)
  );
}

function base64Url(bytes: Buffer): string {
  return bytes
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}
