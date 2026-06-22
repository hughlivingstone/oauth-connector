# Agent OAuth Token Vault Plan

## Summary

Build an open-source OAuth token vault and broker for AI agents. The system stores user OAuth credentials securely, refreshes them safely, and gives agents short-lived, policy-scoped access to act on behalf of users without exposing refresh tokens.

This should not be a full Nango clone. Nango already provides open-source integration infrastructure, OAuth handling, token refresh, credential storage, functions, and MCP/tool support. The stronger open-source opportunity is an agent-first credential vault focused on secure delegation, policy, auditability, and self-hostable KMS-backed storage.

## Product Positioning

One sentence:

> An open-source OAuth token vault for AI agents, with encrypted token storage, automatic refresh, short-lived agent grants, policy controls, and full audit trails.

Core differentiators:

- Agent-first access model rather than integration-runtime-first.
- Refresh tokens are never exposed to agents.
- Agents receive short-lived grants or use a proxy, not raw long-lived credentials.
- Strong cloud key management support from day one.
- Postgres-backed, self-hostable, and framework-friendly.
- Built-in policy and audit model for actions taken on behalf of users.

## Primary Users

- Agent framework developers who need secure access to user OAuth tokens.
- SaaS teams embedding agents that act in user accounts.
- Security-conscious teams that want self-hosted OAuth credential storage.
- Developers who want a lighter vault/broker instead of a full integration platform.

## Core Use Cases

1. A user connects GitHub, Google, Slack, or another provider through OAuth.
2. The vault stores access and refresh tokens encrypted in Postgres.
3. A background worker refreshes tokens before expiry.
4. An agent requests permission to perform a specific action for a user.
5. The vault checks policy, user consent, scopes, expiry, and agent identity.
6. The agent either receives a short-lived access-token lease or calls through the vault proxy.
7. Every credential access, refresh, grant, revoke, and proxied action is audited.

## Non-Goals For MVP

- Do not build a full Nango-style integration runtime.
- Do not build sync engines, webhook processing, or workflow execution in v1.
- Do not build a large provider catalog immediately.
- Do not expose refresh tokens to agents.
- Do not rely on database encryption alone for token security.

## Technical Stack

- Language: TypeScript.
- Framework: NestJS.
- Database: Postgres.
- ORM: Prisma, unless there is a strong reason to choose Drizzle later.
- Queue: pg-boss on Postgres for v1. BullMQ with Redis can be added later as an optional high-throughput queue adapter.
- Crypto: AES-256-GCM for token payload encryption.
- Key management: envelope encryption with pluggable key providers: local/static keys for development and self-hosting simplicity, KMS-backed keys for production.
- API docs: OpenAPI generated from NestJS.
- SDK: Node SDK first.
- Agent interface: HTTP API first, MCP server after the broker API is stable.

## Repository Structure

```text
apps/
  api/                NestJS HTTP API
  worker/             refresh jobs, cleanup jobs, webhooks

packages/
  crypto/             KMS abstraction and envelope encryption
  providers/          OAuth provider registry
  sdk-node/           Node SDK for apps and agents
  mcp-server/         MCP bridge for agent clients
  policy/             policy evaluation helpers

prisma/
  schema.prisma
  migrations/

docs/
  architecture.md
  threat-model.md
  provider-guide.md
  self-hosting.md
  security.md

examples/
  github-agent/
  google-agent/

docker-compose.yml
README.md
PLAN.md
```

## High-Level Architecture

Use a modular NestJS codebase first. Run API and worker as separate production processes, but keep the domain modules in one repo and avoid splitting into separate deployable services until scale or isolation requires it.

Modules:

- `AuthProvidersModule`: provider definitions, auth URL generation, OAuth callback handling.
- `ConnectionsModule`: user/provider/account connections.
- `TokenVaultModule`: encrypted token persistence, decrypt-on-use, token versioning.
- `RefreshModule`: refresh scheduling, locking, retry, reconnect states.
- `CryptoModule`: envelope encryption abstraction.
- `GrantsModule`: short-lived agent grants and token leases.
- `PolicyModule`: scope, tool, provider, user, tenant, and risk policy checks.
- `BrokerModule`: token lease and proxy paths for agent runtimes.
- `AuditModule`: append-only event trail.
- `McpModule`: optional MCP server exposing safe broker tools.
- `AdminApiModule`: tenants, apps, providers, policies, keys, and audit search.

## Data Model

Core tables:

- `tenants`
- `users`
- `oauth_apps`
- `oauth_providers`
- `connections`
- `token_secrets`
- `token_versions`
- pg-boss job tables in a dedicated schema
- `agent_clients`
- `agent_grants`
- `policies`
- `audit_events`
- `webhook_endpoints`
- `kms_keys`

Example token storage shape:

```text
token_secrets
- id
- tenant_id
- connection_id
- ciphertext
- encrypted_data_key
- encryption_provider
- key_id
- algorithm
- nonce
- auth_tag
- aad
- version
- expires_at
- last_rotated_at
- created_at
- updated_at
```

Example connection shape:

```text
connections
- id
- tenant_id
- user_id
- provider_key
- provider_account_id
- display_name
- scopes
- status
- expires_at
- refresh_after
- last_refresh_at
- reconnect_required_at
- created_at
- updated_at
```

## Encryption Plan

Use envelope encryption for production-grade deployments:

1. Generate a unique data encryption key per token secret or token version.
2. Encrypt token payloads with AES-256-GCM.
3. Wrap the data key with a configured key provider.
4. Store only ciphertext, nonce, auth tag, associated metadata, and wrapped data key in Postgres.
5. Decrypt only inside trusted server-side broker/refresh paths.

Key provider interface:

```ts
export interface KeyProvider {
  wrapKey(plaintextKey: Buffer, context: EncryptionContext): Promise<WrappedKey>;
  unwrapKey(wrappedKey: WrappedKey, context: EncryptionContext): Promise<Buffer>;
}
```

MVP providers:

- `LocalKeyProvider` for development only.
- `StaticKeyProvider` for simple self-hosted deployments where operators want a Nango-style local encryption key.
- `AwsKmsKeyProvider`.
- `AzureKeyVaultKeyProvider`.

Later providers:

- `GcpKmsKeyProvider`.
- `HashicorpVaultTransitKeyProvider`.

Security details:

- Use authenticated encryption with additional authenticated data.
- Bind encrypted payloads to tenant, connection, provider, and token version through AAD.
- Redact tokens and ciphertext-derived details from logs.
- Support key rotation by rewrapping data keys first, then full re-encryption later if needed.

### Encryption Modes And KMS Call Pattern

Support three operating modes so the project is easy to run locally but still strong in production.

Development mode:

```text
KEY_PROVIDER=local
```

- Uses a local development key provider.
- Requires no cloud account and no KMS credentials.
- Suitable for local development, tests, examples, and provider contribution work.
- Not recommended for production.

Simple self-hosted mode:

```text
KEY_PROVIDER=static
TOKEN_ENCRYPTION_KEY=...
```

- Uses a static operator-provided encryption key.
- Keeps encryption and decryption local to the app process.
- Avoids KMS latency and KMS request costs.
- Similar in operational shape to Nango-style self-hosted encryption.
- Easier to run, but key rotation and key blast-radius are weaker than KMS-backed envelope encryption.

Production KMS mode:

```text
KEY_PROVIDER=aws-kms | azure-key-vault | gcp-kms | vault-transit
```

- Uses per-token or per-token-version data encryption keys.
- Wraps those data keys with an external key provider.
- Keeps long-lived master key material outside the application and database.
- Supports rewrapping data keys during key rotation without immediately re-encrypting every OAuth token payload.

KMS should not receive OAuth access tokens or refresh tokens. It should only wrap and unwrap random data encryption keys.

KMS call points:

- Token write: generate or wrap a data key, then store ciphertext and wrapped key.
- Token read cache miss: unwrap the data key, then decrypt locally with AES-256-GCM.
- Token refresh: unwrap the old token data key, call the provider token endpoint, then wrap a new data key for the new token version.
- Key rotation: unwrap with the old KMS key and rewrap with the new KMS key. The token ciphertext can remain unchanged for the first rotation phase.

The broker/proxy path must avoid making KMS a per-provider-request bottleneck by default. Add a small process-local cache for decrypted access tokens or unwrapped data keys:

```text
TOKEN_CACHE_ENABLED=true
TOKEN_CACHE_TTL_SECONDS=30-120
```

Cache rules:

- Cache is process-local only and never persisted.
- Cache entries are keyed by tenant, connection, provider, and token version.
- Cache is invalidated when the token version changes, the connection is revoked, or policy disables caching.
- Refresh tokens are not cached by default.
- High-security deployments can set `TOKEN_CACHE_ENABLED=false` to force a KMS unwrap on every secret read.

## Agent Access Model

Agents should not receive refresh tokens. Prefer that agents also do not receive provider access tokens unless the deployment explicitly allows it.

Support two access modes.

### 1. Token Lease Mode

The agent requests a short-lived token lease.

The vault returns a provider access token only if:

- The agent is authenticated.
- The user has an active connection.
- The requested scopes are allowed.
- Tenant policy allows the action.
- The lease TTL is within policy limits.
- The connection is not revoked or reconnect-required.

This mode is useful for frameworks that must call provider SDKs directly, but it is less safe than proxy mode.

### 2. Proxy Mode

The agent sends an intended HTTP request to the vault. The vault:

- Checks policy.
- Refreshes the provider token if needed.
- Injects the access token server-side.
- Sends the request to the provider.
- Logs request metadata and result metadata.
- Returns the provider response.

Proxy mode should be the recommended default because provider credentials never leave the vault service.

## Agent Grant Flow

Example:

```text
1. User connects GitHub via OAuth.
2. App registers an agent client.
3. Agent asks to perform github.issues.create for user_123.
4. Vault checks tenant policy and connection scopes.
5. Vault issues a short-lived grant.
6. Agent calls /v1/broker/proxy with the grant.
7. Vault refreshes the access token if needed.
8. Vault executes the provider request or blocks it.
9. Audit events are written for grant creation, token access, and broker use.
```

Grant fields:

```text
agent_id
tenant_id
user_id
connection_id
provider_key
allowed_scopes
allowed_tools
allowed_http_methods
allowed_resource_patterns
max_uses
uses
expires_at
purpose
workflow_id
revoked_at
created_at
```

## API Shape

OAuth and connection APIs:

```http
POST   /v1/oauth/:provider/authorize
GET    /v1/oauth/:provider/callback
GET    /v1/connections
GET    /v1/connections/:id
DELETE /v1/connections/:id
POST   /v1/connections/:id/reconnect
```

Agent-facing APIs:

```http
POST /v1/agent-grants
GET  /v1/agent-grants/:id
POST /v1/agent-grants/:id/revoke
POST /v1/broker/token
POST /v1/broker/proxy
GET  /v1/broker/tools
```

Admin and security APIs:

```http
GET  /v1/audit-events
POST /v1/policies
GET  /v1/policies
POST /v1/kms/keys
GET  /v1/kms/keys
POST /v1/webhooks
```

## MVP Providers

Start with:

- GitHub.
- Google.

These cover common agent workflows and enough OAuth edge cases to validate the architecture.

Next providers:

- Slack.
- Microsoft Graph.
- Notion.
- Linear.

Provider definition should include:

- Authorization URL.
- Token URL.
- Refresh behavior.
- Scope mapping.
- Revoke URL if supported.
- User info endpoint.
- Provider-specific token response quirks.
- Default safe resource patterns for proxy mode.

## Refresh Strategy

Use Postgres as the canonical refresh scheduler state and pg-boss as the v1 execution queue.

The `connections.refresh_after` field is the source of truth for when a connection needs refresh. pg-boss jobs are executable work requests, not the canonical schedule. This lets the system recover cleanly if workers restart, jobs are missed, or a deploy interrupts job processing.

Requirements:

- Refresh before access token expiry.
- Support provider-specific expiry and refresh behavior.
- Use Postgres row-level locks and pg-boss singleton/debounce behavior to avoid concurrent refresh races.
- Mark connections as `reconnect_required` when refresh fails permanently.
- Emit webhook events for refresh failure.
- Keep token versions for audit/debug while ensuring deleted/revoked token material is purged by retention policy.
- Add jitter to `refresh_after` so large groups of tokens do not refresh at exactly the same time.
- Keep provider-level and tenant-level concurrency controls so refresh workers do not overwhelm provider token endpoints.

Scheduling flow:

```text
1. OAuth callback or successful refresh computes connections.refresh_after.
2. A pg-boss cron job runs every 30-60 seconds.
3. The scheduler scans Postgres for due connections in batches.
4. Due connections are enqueued as refresh jobs with a singleton key based on connection_id.
5. Refresh workers claim jobs, lock the connection row, and re-check whether refresh is still needed.
6. If another worker or broker request already refreshed the token, the job exits as a no-op.
7. Otherwise the worker decrypts the token payload, calls the provider token endpoint, writes a new token version, updates refresh_after, and emits audit events.
```

Broker-triggered refresh should use the same refresh service and locking path as scheduled refresh. If `/v1/broker/token` or `/v1/broker/proxy` sees a token near expiry, it can synchronously refresh under the same connection lock or wait briefly if another worker is already refreshing.

Refresh states:

```text
active
refreshing
refresh_failed_retryable
reconnect_required
revoked
deleted
```

Retry behavior:

- Retry transient provider, network, and timeout failures with exponential backoff and jitter.
- Move retryable failures to `refresh_failed_retryable` with a future `refresh_after`.
- Move permanent failures such as invalid refresh tokens to `reconnect_required`.
- Emit webhook and audit events for refresh failures and reconnect-required transitions.

BullMQ/Redis remains a possible future adapter if deployments need much higher job throughput or want to keep queue churn away from Postgres. The v1 open-source default should stay Postgres-only.

## Open Source Developer Experience

Optimize the project for a normal TypeScript/Postgres contributor workflow. Advanced cloud security should be available but should not be required to run the project locally.

Default local requirements:

```text
Node.js
Docker
Postgres
```

Local setup target:

```bash
cp .env.example .env
docker compose up
npm install
npm run db:migrate
npm run dev
```

Developer-experience decisions:

- Postgres-only local runtime by default: app tables plus pg-boss job tables.
- No Redis requirement for v1 local development.
- `LocalKeyProvider` for development and tests.
- `StaticKeyProvider` for simple self-hosted deployments.
- AWS/Azure/GCP/Vault KMS providers are production options, not local prerequisites.
- Mock OAuth provider for tests and demos so contributors do not need real GitHub or Google OAuth setup on day one.
- Docker Compose is the canonical local environment.
- Provider definitions should be easy to contribute and mostly declarative.
- Provider conformance tests should make new provider contributions straightforward.

Provider contribution flow:

```bash
npm run test:provider -- github
```

The provider test harness should validate:

- Authorization URL generation.
- Token exchange response parsing.
- Refresh behavior.
- Expiry parsing.
- Scope normalization.
- Retryable vs permanent refresh error classification.
- Secret redaction behavior.

AWS, Kubernetes, and high-security KMS deployment guides should exist, but they should be documented as production deployment paths rather than requirements for understanding or contributing to the project.

## AWS Reference Deployment

The recommended AWS v1 deployment uses two ECS services and one one-off migration task.

```text
Internet
  -> Route 53
  -> ACM TLS certificate
  -> AWS WAF
  -> Public ALB
  -> ECS service: apps/api

Private VPC
  -> ECS service: apps/worker
  -> RDS Postgres or Aurora Postgres
  -> AWS KMS
  -> Secrets Manager
  -> CloudWatch Logs and Metrics

Outbound
  -> NAT Gateway
  -> Provider OAuth APIs
```

Runtime components:

- `apps/api`: NestJS HTTP API behind an ALB.
- `apps/worker`: background worker with no public ingress. Runs pg-boss workers, refresh jobs, cleanup jobs, and webhook delivery.
- Migration task: one-off ECS task run during deploy for Prisma migrations and pg-boss schema setup.
- RDS Postgres: application data, encrypted token records, audit events, and pg-boss job tables.
- AWS KMS: production key provider for envelope encryption.
- Secrets Manager: OAuth client secrets, app secrets, static encryption keys if used, and database credentials.

Run API and worker from the same container image initially, with different commands:

```text
api task command:    npm run start:api
worker task command: npm run start:worker
```

Scale API and worker separately:

- API scales on CPU, memory, request count, and latency.
- Worker scales on pg-boss queue depth, due refresh backlog, CPU, and provider rate-limit headroom.
- Worker concurrency should be capped per provider and per tenant.

## Audit Requirements

Audit events should be append-only.

Events:

- `connection.created`
- `connection.deleted`
- `connection.revoked`
- `token.encrypted`
- `token.decrypted`
- `token.refreshed`
- `token.refresh_failed`
- `agent.registered`
- `agent_grant.created`
- `agent_grant.used`
- `agent_grant.revoked`
- `broker.token_issued`
- `broker.proxy_request`
- `policy.allowed`
- `policy.denied`
- `kms.key_added`
- `kms.key_rotated`

Do not log raw tokens, authorization codes, refresh tokens, or full provider responses by default.

## Security Requirements

MVP must include:

- AES-256-GCM token encryption.
- Pluggable key providers with local/static development modes and KMS-backed production mode.
- Refresh tokens never exposed to agents.
- Token refresh race protection.
- Tenant isolation.
- Audit log for every secret decrypt.
- Configurable broker token/data-key cache policy.
- Configurable token lease TTL.
- Scope and provider policy enforcement.
- Webhook on refresh failure or reconnect required.
- Secret redaction in logs.
- Rate limits per tenant and agent.
- Revocation of connections and derived grants.

Security backlog:

- OIDC login for dashboard/admin users.
- mTLS or DPoP-style proof-of-possession for high-security agent clients.
- Optional RFC 8693-style token exchange semantics for delegated agent credentials.
- Tamper-evident audit log chaining.
- Policy-as-code support.
- Secret scanning in CI.
- External security review before any production positioning.

## Milestones

### Milestone 1: Foundation

- Scaffold NestJS API and worker.
- Add Postgres and Prisma.
- Add pg-boss and a dedicated pg-boss schema.
- Add config validation.
- Add Docker Compose.
- Add health checks.
- Add tenant, user, OAuth app, and provider models.
- Add mock OAuth provider for local development and tests.

### Milestone 2: OAuth Vault

- Implement GitHub OAuth.
- Store encrypted token payloads with local dev key provider.
- Add static key provider for simple self-hosted deployments.
- Add connection CRUD.
- Add basic pg-boss refresh flow.
- Add reconnect-required state.

### Milestone 3: KMS

- Add AWS KMS key provider.
- Add Azure Key Vault key provider.
- Add key metadata model.
- Add rewrap operation for key rotation.
- Add configurable access-token/data-key cache policy.

### Milestone 4: Agent Broker

- Add agent client registration.
- Add short-lived agent grants.
- Add token lease endpoint.
- Add proxy endpoint.
- Enforce grant expiry, max uses, provider, scopes, and resource patterns.

### Milestone 5: Policy And Audit

- Add audit event writer.
- Add policy checks before broker use.
- Add policy deny reasons.
- Add webhook for refresh failures and revoked connections.

### Milestone 6: SDK And MCP

- Add Node SDK.
- Add MCP server bridge.
- Add example GitHub agent.
- Add example Google agent.

### Milestone 7: Hardening

- Write threat model.
- Add integration tests with mocked OAuth providers.
- Add provider conformance tests.
- Add pg-boss scheduler and worker load tests.
- Add rate limits.
- Add log redaction tests.
- Add self-hosting docs.
- Add AWS ECS/RDS/KMS reference deployment docs.

## Open Questions

- Should the product expose raw access tokens at all, or should proxy mode be mandatory by default?
- Should agent grants be opaque database-backed tokens, signed JWTs, or both?
- Should tenant policy use a simple JSON rule model first or embed a policy engine such as OPA/Cedar later?
- What is the first target agent framework: OpenAI Agents SDK, LangChain, Mastra, Vercel AI SDK, MCP clients, or all via generic HTTP?
- When should an optional BullMQ/Redis adapter be introduced for very high-throughput deployments?

## References

- pg-boss documentation: https://timgit.github.io/pg-boss/
- Nango introduction: https://nango.dev/docs/getting-started/intro-to-nango
- Nango token refresh: https://nango.dev/docs/guides/auth/token-refreshing.md
- Nango security: https://nango.dev/docs/guides/platform/security.md
- Nango tool calling and MCP: https://nango.dev/docs/guides/functions/tool-calling.md
- OAuth 2.0 Token Exchange, RFC 8693: https://www.rfc-editor.org/rfc/rfc8693
- AWS KMS key concepts: https://docs.aws.amazon.com/kms/latest/developerguide/concepts.html
- Azure Key Vault keys: https://learn.microsoft.com/en-us/azure/key-vault/keys/about-keys
