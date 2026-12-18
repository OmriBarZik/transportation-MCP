import { z } from "zod";

const emptyToUndefined = (value: unknown) => (value === "" ? undefined : value);

const envSchema = z.object({
  TRANSIT_TRANSPORT: z.preprocess(emptyToUndefined, z.enum(["stdio", "http"]).default("stdio")),
  HOST: z.preprocess(emptyToUndefined, z.string().default("127.0.0.1")),
  PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(65_535).default(3000)),
  GTFS_URL: z.preprocess(
    emptyToUndefined,
    z.url().default("https://gtfs.mot.gov.il/gtfsfiles/israel-public-transportation.zip"),
  ),
  GTFS_MAX_AGE_HOURS: z.preprocess(emptyToUndefined, z.coerce.number().positive().default(24)),
  TRANSIT_REALTIME_PROVIDER: z.preprocess(
    (value) => (typeof value === "string" && value !== "" ? value.toLowerCase() : undefined),
    z.enum(["auto", "siri", "curlbus"]).default("auto"),
  ),
  MOT_SIRI_URL: z.preprocess(
    emptyToUndefined,
    z.url().default("http://moran.mot.gov.il:110/Channels/HTTPChannel/SmQuery/2.8/json"),
  ),
  MOT_SIRI_API_KEY: z.preprocess(emptyToUndefined, z.string().optional()),
  CURLBUS_RELAY_URL: z.preprocess(emptyToUndefined, z.url().default("http://127.0.0.1:3001")),
  STRIDE_URL: z.preprocess(
    emptyToUndefined,
    z.url().default("https://open-bus-stride-api.hasadna.org.il"),
  ),
  REALTIME_CACHE_SECONDS: z.preprocess(
    emptyToUndefined,
    z.coerce.number().nonnegative().default(20),
  ),
  STRIDE_DEBUG: z.preprocess(emptyToUndefined, z.stringbool().default(false)),
});

/** Every environment variable the server reads, already validated and typed. */
export type Env = z.infer<typeof envSchema>;

/**
 * The only place in the code base that reads `process.env`. Validates every
 * variable against `envSchema` and throws one readable error listing all the
 * invalid ones, so a misconfiguration fails at startup and not mid-request.
 */
export function readEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
