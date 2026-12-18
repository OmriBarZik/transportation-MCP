import { z } from "zod";

const emptyToUndefined = (value: unknown) => (value === "" ? undefined : value);

const envSchema = z.object({
  RELAY_HOST: z.preprocess(emptyToUndefined, z.string().default("127.0.0.1")),
  RELAY_PORT: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(65_535).default(3001),
  ),
  CURLBUS_URL: z.preprocess(emptyToUndefined, z.url().default("https://curlbus.app")),
  RELAY_CACHE_SECONDS: z.preprocess(emptyToUndefined, z.coerce.number().nonnegative().default(20)),
  RELAY_UPSTREAM_TIMEOUT_MS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().positive().default(20_000),
  ),
});

/** Every environment variable the relay reads, already validated and typed. */
export type Env = z.infer<typeof envSchema>;

/** The only place in the relay that reads `process.env`; throws one readable error on bad input. */
export function readEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
