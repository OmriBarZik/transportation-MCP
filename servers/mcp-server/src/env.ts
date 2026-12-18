import { type } from "arktype";

const port = type("string.integer.parse").to("1 <= number.integer <= 65535");
const positiveNumber = type("string.numeric.parse").to("number > 0");
const nonNegativeNumber = type("string.numeric.parse").to("number >= 0");
const realtimeProvider = type("string")
  .pipe((value) => value.toLowerCase())
  .to("'auto' | 'siri' | 'curlbus'");

const envSchema = type({
  // Drop every variable not declared here from the result.
  "+": "delete",
  HOST: "string = '127.0.0.1'",
  PORT: port.default("3000"),
  GTFS_URL: "string.url = 'https://gtfs.mot.gov.il/gtfsfiles/israel-public-transportation.zip'",
  GTFS_MAX_AGE_HOURS: positiveNumber.default("24"),
  TRANSIT_REALTIME_PROVIDER: realtimeProvider.default("auto"),
  MOT_SIRI_URL: "string.url = 'http://moran.mot.gov.il:110/Channels/HTTPChannel/SmQuery/2.8/json'",
  "MOT_SIRI_API_KEY?": "string",
  CURLBUS_RELAY_URL: "string.url = 'http://127.0.0.1:3001'",
  STRIDE_URL: "string.url = 'https://open-bus-stride-api.hasadna.org.il'",
  REALTIME_CACHE_SECONDS: nonNegativeNumber.default("20"),
  LOG_LEVEL: "'debug' | 'info' | 'warn' | 'error' = 'info'",
  LOG_FORMAT: "'json' | 'pretty' = 'pretty'",
});

/** Every environment variable the server reads, already validated and typed. */
export type Env = typeof envSchema.infer;

/** Drop unset and empty variables so their defaults apply. */
function withoutEmptyValues(source: Record<string, string | undefined>): Record<string, string> {
  const present: Record<string, string> = {};
  for (const [name, value] of Object.entries(source)) {
    if (value !== undefined && value !== "") {
      present[name] = value;
    }
  }
  return present;
}

/**
 * The only place in the code base that reads `process.env`. Validates every
 * variable with arktype and throws one readable error listing all the
 * invalid ones, so a misconfiguration fails at startup and not mid-request.
 */
export function readEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = envSchema(withoutEmptyValues(source));
  if (result instanceof type.errors) {
    throw new Error(`Invalid environment variables:\n${result.summary}`);
  }
  return result;
}
