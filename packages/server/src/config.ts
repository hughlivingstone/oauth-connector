import { z } from "zod";

const optionalTrimmedString = z
  .string()
  .optional()
  .transform((value) => {
    const trimmed = value?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : undefined;
  });

const booleanFromEnv = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((value) => {
    if (typeof value === "boolean") {
      return value;
    }
    if (typeof value === "string") {
      const normalized = value.trim().toLowerCase();
      if (normalized === "true") {
        return true;
      }
      if (normalized === "false" || normalized.length === 0) {
        return false;
      }
    }
    return false;
  });

const envSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://postgres:postgres@localhost:5432/oauth_vault?schema=public"),
  PUBLIC_API_URL: z.string().url().default("http://localhost:3000"),
  ADMIN_API_KEY: z.string().min(1).default("dev-admin-key-change-me"),
  ADMIN_DEFAULT_EMAIL: optionalTrimmedString,
  ADMIN_DEFAULT_PASSWORD: optionalTrimmedString,
  ADMIN_SESSION_TTL_HOURS: z.coerce.number().int().positive().default(168),
  ADMIN_INVITE_TTL_HOURS: z.coerce.number().int().positive().default(168),
  ADMIN_COOKIE_NAME: z.string().min(1).default("oauth_vault_admin"),
  ADMIN_COOKIE_SECURE: booleanFromEnv.default(false),
  MICROSOFT_CLIENT_ID: z.string().min(1).default("local-client-id"),
  MICROSOFT_CLIENT_SECRET: z.string().min(1).default("local-client-secret"),
  GOOGLE_CLIENT_ID: z.string().min(1).default("local-google-client-id"),
  GOOGLE_CLIENT_SECRET: z.string().min(1).default("local-google-client-secret"),
  GITHUB_CLIENT_ID: z.string().min(1).default("local-github-client-id"),
  GITHUB_CLIENT_SECRET: z.string().min(1).default("local-github-client-secret"),
  NOTION_CLIENT_ID: z.string().min(1).default("local-notion-client-id"),
  NOTION_CLIENT_SECRET: z.string().min(1).default("local-notion-client-secret"),
  LINEAR_CLIENT_ID: z.string().min(1).default("local-linear-client-id"),
  LINEAR_CLIENT_SECRET: z.string().min(1).default("local-linear-client-secret"),
  SLACK_CLIENT_ID: z.string().min(1).default("local-slack-client-id"),
  SLACK_CLIENT_SECRET: z.string().min(1).default("local-slack-client-secret"),
  SLACK_TOKEN_ROTATION_MODE: z.enum(["required", "disabled"]).default("required"),
  TOKEN_ENCRYPTION_KEY: z
    .string()
    .optional()
    .transform((value) => (value && value.trim().length > 0 ? value : undefined)),
  TOKEN_ENCRYPTION_PROVIDER: z.enum(["local-static"]).default("local-static"),
  TOKEN_ENCRYPTION_KEY_ID: optionalTrimmedString.default("local-static"),
  PORT: z.coerce.number().int().positive().default(3000),
  TOKEN_REFRESH_LEAD_SECONDS: z.coerce.number().int().nonnegative().default(900),
  PG_BOSS_SCHEMA: z.string().min(1).default("pgboss"),
  WORKER_SCAN_INTERVAL_SECONDS: z.coerce.number().int().positive().default(60),
  WORKER_REFRESH_BATCH_SIZE: z.coerce.number().int().positive().default(100),
  WORKER_REFRESH_CONCURRENCY: z.coerce.number().int().positive().default(5),
  WORKER_REFRESH_MAX_ATTEMPTS: z.coerce.number().int().nonnegative().default(5),
  WORKER_REFRESH_RETRY_BASE_SECONDS: z.coerce.number().int().nonnegative().default(60),
  WORKER_REFRESH_RETRY_MAX_SECONDS: z.coerce.number().int().nonnegative().default(3600),
  WORKER_WEBHOOK_BATCH_SIZE: z.coerce.number().int().positive().default(100),
  WORKER_WEBHOOK_CONCURRENCY: z.coerce.number().int().positive().default(5),
  WORKER_WEBHOOK_MAX_ATTEMPTS: z.coerce.number().int().nonnegative().default(8),
  WORKER_WEBHOOK_RETRY_BASE_SECONDS: z.coerce.number().int().nonnegative().default(30),
  WORKER_WEBHOOK_RETRY_MAX_SECONDS: z.coerce.number().int().nonnegative().default(3600),
  WORKER_WEBHOOK_LOCK_SECONDS: z.coerce.number().int().positive().default(120),
  WORKER_WEBHOOK_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000)
});

export type AppEnv = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): AppEnv {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const messages = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${messages}`);
  }
  return parsed.data;
}
