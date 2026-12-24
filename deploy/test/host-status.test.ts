import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "bun";
import type { CommandProps, Gauge, Received, RunResult } from "./host-status.test.types.ts";

// deploy/host-status.sh with a fake `apt-get` (its simulated upgrade plan), a
// fake `uname`, a fake `bws` that runs its command with the Bitwarden project's
// variables, and a local server in place of Grafana. curl and gzip are real.

const SCRIPT = join(import.meta.dir, "..", "host-status.sh");

const PLAN = [
  "NOTE: This is only a simulation!",
  "Inst libssl3t64 [3.5.0-1] (3.5.0-1ubuntu0.1 Ubuntu:26.04/resolute-security [amd64])",
  "Inst openssh-server [1:10.0-1] (1:10.0-1ubuntu0.2 Ubuntu:26.04/resolute-updates, Ubuntu:26.04/resolute-security [amd64])",
  "Inst tzdata [2026a-1] (2026b-0ubuntu1 Ubuntu:26.04/resolute-updates [all])",
  "Conf libssl3t64 (3.5.0-1ubuntu0.1 Ubuntu:26.04/resolute-security [amd64])",
].join("\n");

let dir = "";
let bin = "";
let grafana: Server<undefined>;
let received: Received[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "host-status-test-"));
  bin = join(dir, "bin");
  mkdirSync(bin);
  mkdirSync(join(dir, "boot"));
  writeFileSync(join(dir, "uptime"), "266400.53 500000.10\n");
  writeFileSync(join(dir, "bws.token"), "test-token\n", { mode: 0o600 });
  command({ name: "apt-get", script: `cat <<'PLAN'\n${PLAN}\nPLAN` });
  command({ name: "uname", script: "echo 7.0.0-10-generic" });
  kernels(["7.0.0-10-generic"]);
  command({
    name: "bws",
    script: [
      `[[ "$1 $2" == "run --" && "$BWS_ACCESS_TOKEN" == test-token ]] || exit 9`,
      "shift 2",
      "unset BWS_ACCESS_TOKEN",
      `set -a; source "${dir}/bitwarden"; set +a`,
      `exec sh -c "$*"`,
    ].join("\n"),
  });
  received = [];
  grafana = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (request) => {
      received.push({
        path: new URL(request.url).pathname,
        authorization: request.headers.get("authorization"),
        body: Buffer.from(Bun.gunzipSync(await request.arrayBuffer())).toString(),
      });
      return Response.json({});
    },
  });
  bitwarden({
    GRAFANA_OTLP_URL: `${grafana.url.origin}/otlp/`,
    GRAFANA_INSTANCE_ID: "42",
    GRAFANA_TOKEN: "secret-token",
  });
});

afterEach(async () => {
  await grafana.stop(true);
  rmSync(dir, { recursive: true, force: true });
});

/** Put an executable bash script on the PATH. */
function command({ name, script }: CommandProps): void {
  writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${script}\n`);
  chmodSync(join(bin, name), 0o755);
}

/** The kernels installed in the fake /boot. */
function kernels(versions: string[]): void {
  for (const version of versions) {
    writeFileSync(join(dir, "boot", `vmlinuz-${version}`), "");
    writeFileSync(join(dir, "boot", `initrd.img-${version}`), "");
  }
}

/** Set the variables the Bitwarden project holds. */
function bitwarden(variables: Record<string, string>): void {
  const lines = Object.entries(variables).map(([name, value]) => `${name}='${value}'`);
  writeFileSync(join(dir, "bitwarden"), `${lines.join("\n")}\n`);
}

/** Run host-status.sh in the background (Bun.spawnSync would block the fake Grafana). */
async function run(...args: string[]): Promise<RunResult> {
  const child = Bun.spawn(["bash", SCRIPT, ...args], {
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      HOME: dir,
      TRANSIT_APP_DIR: dir,
      TRANSIT_REBOOT_FLAG: join(dir, "reboot-required"),
      TRANSIT_BOOT_DIR: join(dir, "boot"),
      TRANSIT_UPTIME_FILE: join(dir, "uptime"),
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, output: stdout + stderr };
}

/** True for one gauge of the body, as far as these tests look into it. */
function isGauge(value: unknown): value is Gauge {
  return typeof value === "object" && value !== null && "gauge" in value && "name" in value;
}

/** The gauges in an OTLP body, by name. */
function gauges(body: string): Record<string, Gauge> {
  const parsed: unknown = JSON.parse(body);
  const found: Gauge[] = [];
  JSON.stringify(parsed, (_key, value: unknown) => {
    if (isGauge(value)) {
      found.push(value);
    }
    return value;
  });
  return Object.fromEntries(found.map((gauge) => [gauge.name, gauge]));
}

/** The values of a gauge's points. */
function values(gauge: Gauge | undefined): number[] {
  return gauge?.gauge.dataPoints.map((point) => point.asDouble) ?? [];
}

test("host-status counts security and other updates, and reports an up-to-date kernel", async () => {
  const result = await run("--print");
  expect(result.code).toBe(0);
  const reported = gauges(result.output);
  expect(values(reported["host.updates.pending"])).toEqual([2, 1]);
  expect(reported["host.updates.pending"]?.gauge.dataPoints[0]?.attributes).toEqual([
    { key: "kind", value: { stringValue: "security" } },
  ]);
  expect(values(reported["host.reboot.required"])).toEqual([0]);
  expect(values(reported["host.kernel.outdated"])).toEqual([0]);
  expect(values(reported["host.uptime"])).toEqual([266400]);
  expect(reported["host.uptime"]?.unit).toBe("s");
});

test("host-status reports a reboot Ubuntu asks for and a newer kernel waiting", async () => {
  writeFileSync(join(dir, "reboot-required"), "*** System restart required ***\n");
  kernels(["7.0.0-9-generic", "7.0.0-12-generic"]);
  const reported = gauges((await run("--print")).output);
  expect(values(reported["host.reboot.required"])).toEqual([1]);
  expect(values(reported["host.kernel.outdated"])).toEqual([1]);
});

test("host-status reports no updates when apt has none", async () => {
  command({ name: "apt-get", script: "echo 'NOTE: This is only a simulation!'" });
  const reported = gauges((await run("--print")).output);
  expect(values(reported["host.updates.pending"])).toEqual([0, 0]);
});

test("host-status fails, sending nothing, when apt can't plan the upgrade", async () => {
  command({ name: "apt-get", script: "exit 100" });
  const result = await run();
  expect(result.code).not.toBe(0);
  expect(result.output).toContain("apt-get could not plan the upgrade");
  expect(received).toHaveLength(0);
});

test("host-status sends to Grafana with the settings from Bitwarden, and never prints the token", async () => {
  const result = await run();
  expect(result.code).toBe(0);
  expect(result.output).toContain("host-status: sent");
  expect(result.output).not.toContain("secret-token");
  expect(received).toHaveLength(1);
  expect(received[0]?.path).toBe("/otlp/v1/metrics");
  expect(received[0]?.authorization).toBe(`Basic ${btoa("42:secret-token")}`);
  expect(received[0]?.body).toContain('{"key":"service.name","value":{"stringValue":"host"}}');
  expect(values(gauges(received[0]?.body ?? "{}")["host.updates.pending"])).toEqual([2, 1]);
});

test("host-status sends nothing when the Grafana settings aren't in Bitwarden", async () => {
  bitwarden({});
  const result = await run();
  expect(result.code).toBe(0);
  expect(result.output).toContain("metrics are off");
  expect(received).toHaveLength(0);
});

test("host-status needs the Bitwarden token", async () => {
  rmSync(join(dir, "bws.token"));
  const result = await run();
  expect(result.code).not.toBe(0);
  expect(result.output).toContain("bws.token is missing");
});
