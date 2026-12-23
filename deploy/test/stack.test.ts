import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CommandProps } from "./stack.test.types.ts";

// deploy/stack.sh with a fake `bws` (which, like the real one, runs its command
// through `sh -c` with the project's variables in the environment) and a fake
// `docker` that records its arguments and environment.

const REPO = join(import.meta.dir, "..", "..");

let app = "";
let bin = "";

beforeEach(() => {
  app = mkdtempSync(join(tmpdir(), "stack-test-"));
  bin = join(app, "bin");
  mkdirSync(bin);
  symlinkSync(REPO, join(app, "repo"));
  writeFileSync(join(app, "bws.token"), "test-token\n", { mode: 0o600 });
  command({
    name: "bws",
    script: [
      `printf '%s|' "$BWS_ACCESS_TOKEN" "$@" >"${app}/bws.log"`,
      `[[ "$1 $2" == "run --" ]] || exit 9`,
      "shift 2",
      "unset BWS_ACCESS_TOKEN",
      `set -a; source "${app}/bitwarden"; set +a`,
      `exec sh -c "$*"`,
    ].join("\n"),
  });
  command({
    name: "docker",
    script: `printf '%s\\n' "$*" >>"${app}/docker.log"\nenv >"${app}/docker.env"`,
  });
  bitwarden({});
});

afterEach(() => {
  rmSync(app, { recursive: true, force: true });
});

/** Put an executable bash script on the PATH. */
function command({ name, script }: CommandProps): void {
  writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${script}\n`);
  chmodSync(join(bin, name), 0o755);
}

/** Set the variables the Bitwarden project holds. */
function bitwarden(variables: Record<string, string>): void {
  const lines = Object.entries(variables).map(([name, value]) => `${name}='${value}'`);
  writeFileSync(join(app, "bitwarden"), `${lines.join("\n")}\n`);
}

/** Write the transit.env of a server set up before everything moved to Bitwarden. */
function oldEnvFile(lines: string[]): void {
  writeFileSync(join(app, "transit.env"), `${lines.join("\n")}\n`);
}

/** Run stack.sh; returns its exit code and output. */
function stack(...args: string[]): { code: number; output: string } {
  const result = Bun.spawnSync(["bash", join(REPO, "deploy", "stack.sh"), ...args], {
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: app, TRANSIT_APP_DIR: app },
  });
  return { code: result.exitCode, output: result.stdout.toString() + result.stderr.toString() };
}

/** True when compose was run at all. */
function composeRan(): boolean {
  return existsSync(join(app, "docker.log"));
}

test("stack runs compose with every variable from Bitwarden, and no project id", () => {
  bitwarden({ MOT_SIRI_API_KEY: "key", ALLOWED_HOSTS: "localhost,transit.example" });

  expect(stack("ps", "--format", "a b")).toEqual({ code: 0, output: "" });

  expect(readFileSync(join(app, "bws.log"), "utf8")).toStartWith("test-token|run|--|");
  const env = readFileSync(join(app, "docker.env"), "utf8");
  expect(env).toContain("MOT_SIRI_API_KEY=key\n");
  expect(env).toContain("ALLOWED_HOSTS=localhost,transit.example\n");
  expect(env).not.toContain("test-token");
  expect(readFileSync(join(app, "docker.log"), "utf8")).toEndWith("ps --format a b\n");
});

test("stack starts the tunnel only when Bitwarden has its token", () => {
  stack("ps");
  expect(readFileSync(join(app, "docker.env"), "utf8")).toContain("COMPOSE_PROFILES=\n");
  bitwarden({ CLOUDFLARE_TUNNEL_TOKEN: "tunnel" });
  stack("ps");
  expect(readFileSync(join(app, "docker.env"), "utf8")).toContain("COMPOSE_PROFILES=tunnel\n");
});

test("stack refuses to run without the Bitwarden token", () => {
  rmSync(join(app, "bws.token"));
  const { code, output } = stack("ps");
  expect(code).toBe(1);
  expect(output).toContain("bws.token is missing");
  expect(composeRan()).toBe(false);
});

test("stack refuses a Bitwarden token that others can read", () => {
  chmodSync(join(app, "bws.token"), 0o644);
  const { code, output } = stack("ps");
  expect(code).toBe(1);
  expect(output).toContain("mode 600");
  expect(composeRan()).toBe(false);
});

test("stack names the old transit.env settings that Bitwarden lacks, without their values", () => {
  bitwarden({ MOT_ALERTS_URL: "https://other.example" });
  oldEnvFile([
    "# comment",
    "BWS_PROJECT_ID=1b2c3d4e-0000-0000-0000-000000000000",
    "LOG_LEVEL=info",
    "BACKUP_S3_ENDPOINT=",
    "# BACKUP_S3_BUCKET=commented",
    "ALLOWED_HOSTS=localhost,transit.example",
    "MOT_ALERTS_URL=https://alerts.example",
  ]);
  const { code, output } = stack("ps");
  expect(code).toBe(1);
  expect(output).toContain("with the same value: ALLOWED_HOSTS MOT_ALERTS_URL.");
  expect(output).not.toContain(".example");
  expect(composeRan()).toBe(false);
});

test("stack runs, and says the old transit.env can go, once Bitwarden has all of it", () => {
  bitwarden({ ALLOWED_HOSTS: "localhost,transit.example" });
  oldEnvFile([
    "LOG_LEVEL=info",
    "TRANSIT_REALTIME_PROVIDER=auto",
    'ALLOWED_HOSTS="localhost,transit.example"',
  ]);
  const { code, output } = stack("ps");
  expect(code).toBe(0);
  expect(output).toContain("you can delete it");
  expect(composeRan()).toBe(true);
});

test("stack sends an EU-cloud server address left in transit.env to bws's own config", () => {
  oldEnvFile(["BWS_SERVER_URL=https://vault.bitwarden.eu"]);
  const { code, output } = stack("ps");
  expect(code).toBe(1);
  expect(output).toContain("bws config server-base");
  expect(composeRan()).toBe(false);
});
