import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
    PORT: z.coerce.number().int().positive().default(3004),
    NODE_ENV: z.enum([
        "development",
        "test",
        "production"
    ]).default("development"),
    DATABASE_URL: z.string().min(1),
    JWT_SECRET: z.string().min(32),
    CATALOG_SERVICE_URL: z.string().url(),
    DEFAULT_CURRENCY: z.string().length(3).default("USD"),
    INTERNAL_HTTP_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
    LOG_LEVEL: z.enum([
        "fatal",
        "error",
        "warn",
        "info",
        "debug",
        "trace",
        "silent"
    ]).default("info")
});

const result = envSchema.safeParse(process.env);

if (!result.success) {
    console.error("Invalid environment configuration:");
    console.error(result.error.flatten());
    process.exit(1);
}

export const env = result.data;