import { z } from "zod";

const emptyToUndefined = (value: unknown): unknown => {
  if (typeof value === "string" && value.trim() === "") {
    return undefined;
  }
  return value;
};

const optionalNonEmptyString = z.preprocess(
  emptyToUndefined,
  z.string().trim().min(1).optional()
);

const optionalEmailString = z.preprocess(
  emptyToUndefined,
  z.string().trim().email().optional()
);

const envSchema = z.object({
  DATABASE_URL: z.string().trim().min(1, "DATABASE_URL is required"),
  CACTI_BASE_URL: z
    .string()
    .trim()
    .url("CACTI_BASE_URL must be a valid URL")
    .refine((value) => {
      const parsed = new URL(value);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    }, "CACTI_BASE_URL must use http or https protocol")
    .transform((value) => value.replace(/\/+$/, "")),
  SESSION_ENCRYPTION_KEY: z
    .string()
    .trim()
    .refine((value) => {
      const isHex64 = /^[0-9a-fA-F]{64}$/.test(value);
      return isHex64 || Buffer.byteLength(value, "utf8") >= 32;
    }, "SESSION_ENCRYPTION_KEY must be at least 32 bytes (64 hex chars or 32+ UTF-8 bytes)"),
  SESSION_TTL_HOURS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().positive().default(8)
  ),
  CACTI_RRA_MAP: optionalNonEmptyString,
  CACTI_SERVICE_USERNAME: optionalNonEmptyString,
  CACTI_SERVICE_PASSWORD: optionalNonEmptyString,
  MONITOR_INTERVAL_SEC: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().positive().default(60)
  ),
  SEED_ADMIN_EMAIL: optionalEmailString,
  SEED_ADMIN_PASSWORD: optionalNonEmptyString,
});

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(
  raw: Record<string, string | undefined>
): AppEnv {
  return envSchema.parse(raw);
}

export function getEnv(): AppEnv {
  return parseEnv(process.env);
}
