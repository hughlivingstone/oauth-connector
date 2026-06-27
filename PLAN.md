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

## Next Provider Expansion: Slack And Google

Goal:

Add Slack and Google without creating second-class provider paths. OAuth start/callback,
token vault writes, refresh, reconnect, broker token issuance, provider config, OpenAPI,
and SDK responses should continue to call provider-agnostic interfaces. Provider-specific
logic should live in the provider package and server registry wiring.

### Current Abstraction Fit

The current provider shape is already close:

- `OAuthProvider` owns provider key, display name, config keys, capabilities, baseline
  scopes, supported scopes, defaults, scope metadata, scope validation, authorization URL
  building, code exchange, refresh, identity lookup, granted-scope normalization, and
  refresh-failure classification.
- `ProviderConfig.scopes`, `OAuthState.requestedScopes`, and `Connection.grantedScopes`
  are provider-normalized string arrays. Keep that model.
- `OAuthService`, `TokenRefreshService`, `ProviderConfigsService`, and `BrokerService`
  should not gain `if provider === "google"` or `if provider === "slack"` branches.

The main abstraction gap is proxy policy. `packages/policy` currently has a
Microsoft-specific proxy branch. Before adding Slack and Google proxy support, move
allowed proxy routes into provider definitions and make the policy package evaluate
generic route rules.

### Phase 1: Provider Contract Hardening

1. Split provider code by provider.
   - Move Microsoft-specific constants, scope helpers, URL builders, and client code out of
     `packages/providers/src/index.ts` into provider-specific modules.
   - Keep `index.ts` as the public export barrel so existing imports continue to work.
   - Keep PKCE helpers shared.

2. Add provider-owned proxy rules.
   - Add a generic `ProviderProxyRule` type with method, origin, path matcher, required
     scopes, and optional content-type handling.
   - Add `proxyRules` to `OAuthProvider`.
   - Change `BrokerService.proxy` to fetch the provider and pass its rules into
     `evaluateProxyPolicy`.
   - Keep `packages/policy` generic: connection state, tenant match, provider match,
     route allowlist, and required-scope checks.

3. Add refresh-mode metadata.
   - Add a provider-level refresh mode such as `stable_refresh`, `rotating_refresh`, or
     `none`.
   - Allow `ProviderTokenResult.expiresAt` to be optional so providers with non-expiring
     tokens can still be represented correctly.
   - Schedule refresh only when a token has `expiresAt`, a refresh token, and the provider
     advertises refresh support.
   - On OAuth callback for an existing connection, preserve the previous refresh token if a
     provider legitimately omits a new one.

4. Keep scope storage flat, but provider-normalized.
   - Google scopes remain raw OAuth scopes, for example
     `https://www.googleapis.com/auth/gmail.send`.
   - Slack scopes use prefixed IDs so bot and user scopes can share one string array:
     `bot:chat:write`, `user:search:read`.
   - Provider metadata should expose labels, descriptions, and an optional group such as
     `bot`, `user`, `gmail`, or `calendar` for dashboard/API consumers.

5. Extend encrypted token payload metadata.
   - Add optional `providerMetadata` to `OAuthTokenPayload`.
   - Store non-secret provider facts there when useful, such as Slack `team_id`,
     `enterprise_id`, token subject, or Google account email.
   - Continue to store queryable values needed for listing in `connections`.

### Phase 2: Google Provider

Ship Google first because it is the closest match to the existing Microsoft flow.

Provider details:

- Key: `google`
- Config: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- Capabilities: `oauth`, `refresh`, `proxy`
- Baseline scopes: `openid`, `email`, `profile`
- Initial supported scopes:
  - `https://www.googleapis.com/auth/gmail.send`
  - `https://www.googleapis.com/auth/gmail.compose`
  - `https://www.googleapis.com/auth/gmail.modify`
  - `https://www.googleapis.com/auth/gmail.readonly`
  - `https://www.googleapis.com/auth/drive.file`
  - `https://www.googleapis.com/auth/calendar.events`
  - `https://www.googleapis.com/auth/calendar.readonly`
- Default scopes: start narrow with `https://www.googleapis.com/auth/gmail.send`

OAuth behavior:

- Build authorization URLs at `https://accounts.google.com/o/oauth2/v2/auth`.
- Include `response_type=code`, `access_type=offline`,
  `include_granted_scopes=true`, state, redirect URI, scopes, and PKCE parameters.
- Use `prompt=consent` for v1 so new connections reliably receive a refresh token; later
  make this conditional when callback refresh-token preservation is in place.
- Exchange and refresh at `https://oauth2.googleapis.com/token`.
- Normalize granted scopes from the token response `scope` field. If absent, fall back to
  requested or previously granted scopes.
- Fetch identity from Google userinfo and store `sub` as `providerAccountId`, with email
  or name as the display name.
- Classify `invalid_grant` as reconnect-required; classify network, 429, and 5xx failures
  as retryable.

Google proxy rules for v1:

- Gmail send:
  - Method: `POST`
  - URL: `https://gmail.googleapis.com/gmail/v1/users/me/messages/send`
  - Required scope: `https://www.googleapis.com/auth/gmail.send`
- Add Drive and Calendar proxy rules only after the policy model supports resource-level
  constraints such as file IDs, calendar IDs, and read/write separation.

Tests:

- Provider URL builder includes offline access, incremental auth, PKCE, and baseline scopes.
- Token exchange and refresh parse `access_token`, `refresh_token`, `expires_in`,
  `token_type`, and granted scopes.
- Missing refresh token on a new connection fails clearly.
- Missing refresh token on an existing connection preserves the previous one.
- Registry exposes Google metadata and capabilities.
- Broker proxy policy allows Gmail send and denies other Google URLs.

### Phase 3: Slack Provider

Slack has the most provider-specific shape, so it should validate the abstraction after
Google lands.

Provider details:

- Key: `slack`
- Config: `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`
- Capabilities:
  - With token rotation enabled: `oauth`, `refresh`, `proxy`
  - Without token rotation: `oauth`, `proxy`
- Initial supported scopes:
  - `bot:chat:write`
  - `bot:chat:write.public`
  - `bot:channels:read`
  - `bot:channels:history`
  - `bot:groups:read`
  - `bot:groups:history`
  - `user:search:read`
- Default scopes: start narrow with `bot:chat:write`

OAuth behavior:

- Build authorization URLs at `https://slack.com/oauth/v2/authorize`.
- Split configured Slack scope IDs into `scope` for bot scopes and `user_scope` for user
  scopes. Slack expects comma-separated scope lists.
- Include state and redirect URI. Omit PKCE for server-side Slack v1 unless explicitly
  configured, because Slack PKCE is an app-level setting with different token-rotation
  consequences.
- Exchange authorization codes with `oauth.v2.access`.
- If `SLACK_TOKEN_ROTATION_MODE=required`, require `expires_in` and `refresh_token` in the
  access response and fail the connection with a clear setup error if Slack app token
  rotation is not enabled.
- If `SLACK_TOKEN_ROTATION_MODE=disabled`, store the non-expiring token with no refresh
  schedule and expose no refresh capability for the deployment.
- Refresh rotating Slack tokens with `oauth.v2.access` and `grant_type=refresh_token`.
- Treat Slack refresh tokens as single-use and always store the replacement refresh token.
- Normalize granted scopes into prefixed IDs:
  - top-level `scope` -> `bot:*`
  - `authed_user.scope` -> `user:*`
- Fetch identity with `auth.test` for installation/workspace identity.
- Store Slack `team_id`, `enterprise_id`, `user_id`, and `bot_id` in provider metadata.
- Do not mix Sign in with Slack identity scopes such as `identity.basic` into this provider
  v1. Slack treats those as a separate class of scopes that can conflict with normal Slack
  app scopes. If we need Sign in with Slack later, model it as a separate provider variant
  or separate OAuth flow.

Slack proxy rules for v1:

- Post message:
  - Method: `POST`
  - URL: `https://slack.com/api/chat.postMessage`
  - Required scope: `bot:chat:write`
- Keep all other Slack Web API methods out of the default proxy allowlist until each action
  has a scope and resource policy.
- Broker should return Slack's JSON body as-is. Slack often reports application-level errors
  with HTTP 200 and `{ "ok": false, "error": "..." }`.

Tests:

- Scope validation rejects unprefixed or unknown Slack scopes.
- Authorization URL separates `bot:*` and `user:*` scopes correctly.
- Token exchange parses bot and user token shapes.
- Rotating refresh stores replacement refresh tokens.
- Slack `invalid_auth`, `token_revoked`, `token_expired`, and invalid refresh token errors
  classify as reconnect-required; rate limit and service errors classify as retryable.
- Broker proxy policy allows `chat.postMessage` and denies other Slack URLs.

### Phase 4: API, SDK, And Docs

- Add environment validation for Google and Slack credentials.
- Register Google and Slack client providers in `ServerCoreModule`.
- Update provider config tests so provider list and scope metadata are not Microsoft-only.
- Update OpenAPI examples to show provider-agnostic examples plus one Google and one Slack
  scope example.
- Update the Node SDK README with:
  - listing providers
  - selecting provider scopes
  - starting authorization for `google` and `slack`
  - broker token issuance with provider-specific required scopes
  - proxy examples for Gmail send and Slack post message
- Add provider conformance tests that every provider must pass:
  - validates default scopes
  - rejects unknown scopes
  - builds an authorization URL with state and redirect URI
  - exchanges and refreshes through its client abstraction
  - normalizes granted scopes
  - classifies reconnect vs retry failures

### Data Model Position

No database migration is required for the first Google and Slack pass if we keep one
connection per tenant user and provider. The current string-array scope columns and optional
token expiry columns are sufficient.

Known limitation:

- A single app user cannot connect multiple Google accounts or multiple Slack workspaces for
  the same tenant/provider. If that becomes a requirement, change the connection uniqueness
  from `(tenantId, userId, providerKey)` to include a provider account or provider instance
  dimension, then adjust reconnect and listing flows.

### Recommended Build Order

1. Refactor provider modules and generic proxy rules while Microsoft tests still pass.
2. Add Google provider and Gmail send proxy.
3. Add Slack provider with token rotation required by default.
4. Add optional Slack non-rotating mode only if we need to support existing Slack apps that
   cannot enable token rotation yet.
5. Expand provider docs and examples.

### Provider Documentation References

- Slack OAuth installation: https://docs.slack.dev/authentication/installing-with-oauth/
- Slack token rotation: https://docs.slack.dev/authentication/using-token-rotation/
- Slack PKCE behavior: https://docs.slack.dev/authentication/using-pkce/
- Slack auth identity test: https://docs.slack.dev/reference/methods/auth.test/
- Slack user identity: https://docs.slack.dev/reference/methods/users.identity/
- Google OAuth for web server apps: https://developers.google.com/identity/protocols/oauth2/web-server
- Google OAuth scopes: https://developers.google.com/identity/protocols/oauth2/scopes
- Gmail send API: https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send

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
