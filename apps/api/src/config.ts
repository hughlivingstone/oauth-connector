import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1)
    .default("postgresql://postgres:postgres@localhost:5432/oauth_vault?schema=public"),
  PUBLIC_API_URL: z.string().url().default("http://localhost:3000"),
  ADMIN_API_KEY: z.string().min(1).default("dev-admin-key-change-me"),
  MICROSOFT_CLIENT_ID: z.string().min(1).default("local-client-id"),
  MICROSOFT_CLIENT_SECRET: z.string().min(1).default("local-client-secret"),
  TOKEN_ENCRYPTION_KEY: z
    .string()
    .optional()
    .transform((value) => (value && value.trim().length > 0 ? value : undefined)),
  PORT: z.coerce.number().int().positive().default(3000)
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
