# OAuth Token Broker

Open-source OAuth token vault and broker prototype for AI agents. The current implementation supports provider-based OAuth token storage, refresh, audit events, and a Postgres-backed worker queue. Microsoft is the first built-in provider.

## Local Smoke Run

```bash
cp .env.example .env
docker compose up -d postgres
npm install
npm run db:migrate
npm run dev
```

In a second terminal:

```bash
npm run start:dev -w @oauth-vault/worker
```

Useful checks:

```bash
curl http://localhost:3000/health
curl -X POST http://localhost:3000/v1/tenants \
  -H 'content-type: application/json' \
  -d '{"name":"Local"}'
```

## API Docs

When the API is running locally, the OpenAPI UI is available at:

```text
http://localhost:3000/docs
```

The raw OpenAPI JSON document is available at:

```text
http://localhost:3000/docs-json
```

Tenant routes use deployment-owned tenant API keys as bearer tokens:

```bash
curl http://localhost:3000/v1/connections \
  -H "authorization: Bearer vault_<prefix>_<secret>"
```

In the OpenAPI spec this is represented by the `tenantApiKey` HTTP bearer
scheme. Dashboard admin routes prefer the `adminSessionCookie` HttpOnly cookie
created by `POST /v1/admin/auth/login`; the `adminApiKey` scheme in the
`x-admin-key` header remains available as an automation/bootstrap fallback. The
current `POST /v1/tenants` endpoint remains an unauthenticated bootstrap
endpoint in this prototype; deployments should gate or disable it if public
tenant creation is not intended.

## Admin Dashboard Auth

The backend exposes local OSS admin auth for a first dashboard:

```text
POST /v1/admin/auth/login
POST /v1/admin/auth/logout
GET /v1/admin/auth/me
GET /v1/admin/users
POST /v1/admin/users/:id/disable
PATCH /v1/admin/users/:id/role
POST /v1/admin/invites
GET /v1/admin/invites
DELETE /v1/admin/invites/:id
POST /v1/admin/invites/:token/accept
GET /v1/admin/tenants
GET /v1/admin/tenants/:tenantId
GET /v1/admin/tenants/:tenantId/api-keys
GET /v1/admin/tenants/:tenantId/connections
GET /v1/admin/providers
GET /v1/admin/providers/:providerKey/scopes
GET /v1/admin/tenants/:tenantId/provider-configs/:providerKey
PUT /v1/admin/tenants/:tenantId/provider-configs/:providerKey
```

On first login, if no admin users exist and `ADMIN_DEFAULT_EMAIL` plus
`ADMIN_DEFAULT_PASSWORD` are set, the API creates an `ADMIN` user from those env
values. Successful login creates an opaque session token, stores only its hash,
and sets an HttpOnly cookie named by `ADMIN_COOKIE_NAME`.

Invite links are created by an existing `ADMIN` user with a selected role:
`ADMIN`, `EDITOR`, or `VIEWER`. No email is sent in this pass. The create
response returns the raw token and `inviteLink` once; only a hash is stored.
Invite links are single-use and expire after `ADMIN_INVITE_TTL_HOURS`, default
168 hours.

For local development, keep `ADMIN_COOKIE_SECURE=false` when serving over
HTTP. In production, set `ADMIN_COOKIE_SECURE=true` and put the dashboard behind
normal infrastructure controls such as SSO, VPN, private networking, or an
internal load balancer until SSO lands.

## Deployable Unit

Build one image and run API and worker as separate commands from that image:

```bash
docker build -t oauth-token-broker .
docker run --rm -p 3000:3000 --env-file .env oauth-token-broker npm run start:api
docker run --rm --env-file .env oauth-token-broker npm run start:worker
```

For ECS, use one task definition with two containers from the same image:

- API container command: `npm run start:api`
- Worker container command: `npm run start:worker`

Run Prisma migrations as a one-off task before deploying new application tasks:

```bash
npm run db:generate
npx prisma migrate deploy
```

## Required Runtime Environment

```text
DATABASE_URL
PUBLIC_API_URL
ADMIN_API_KEY
ADMIN_DEFAULT_EMAIL
ADMIN_DEFAULT_PASSWORD
ADMIN_SESSION_TTL_HOURS
ADMIN_INVITE_TTL_HOURS
ADMIN_COOKIE_NAME
ADMIN_COOKIE_SECURE
MICROSOFT_CLIENT_ID
MICROSOFT_CLIENT_SECRET
TOKEN_ENCRYPTION_KEY
PORT
PG_BOSS_SCHEMA
WORKER_SCAN_INTERVAL_SECONDS
WORKER_REFRESH_BATCH_SIZE
WORKER_REFRESH_CONCURRENCY
WORKER_REFRESH_MAX_ATTEMPTS
WORKER_REFRESH_RETRY_BASE_SECONDS
WORKER_REFRESH_RETRY_MAX_SECONDS
```
