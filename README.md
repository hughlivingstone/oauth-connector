# OAuth Token Broker

Open-source OAuth token vault and broker prototype for AI agents. The current implementation supports Microsoft OAuth token storage, refresh, audit events, and a Postgres-backed worker queue.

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
