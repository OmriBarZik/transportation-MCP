import { type } from "arktype";

const port = type("string.integer.parse").to("1 <= number.integer <= 65535");
const positiveInteger = type("string.integer.parse").to("number.integer > 0");
const nonNegativeNumber = type("string.numeric.parse").to("number >= 0");

const envSchema = type({
  // Drop every variable not declared here from the result.
  "+": "delete",
  RELAY_HOST: "string = '127.0.0.1'",
  RELAY_PORT: port.default("3001"),
  CURLBUS_URL: "string.url = 'https://curlbus.app'",
  RELAY_CACHE_SECONDS: nonNegativeNumber.default("20"),
  RELAY_UPSTREAM_TIMEOUT_MS: positiveInteger.default("20000"),
  LOG_LEVEL: "'debug' | 'info' | 'warn' | 'error' = 'info'",
  LOG_FORMAT: "'json' | 'pretty' = 'pretty'",
});

/** Every environment variable the relay reads, already validated and typed. */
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
 * The only place in the relay that reads `process.env`. Validates every
 * variable with arktype and throws one readable error listing all bad ones.
 */
export function readEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = envSchema(withoutEmptyValues(source));
  if (result instanceof type.errors) {
    throw new Error(`Invalid environment variables:\n${result.summary}`);
  }
  return result;
}
