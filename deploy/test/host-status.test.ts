import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "bun";
import type { CommandProps, Gauge, Point, Received, RunResult } from "./host-status.test.types.ts";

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
  writeFileSync(join(dir, "stat"), "cpu  1 2 3 4\nbtime 1798100119\nprocesses 12345\n");
  containers([]);
  command({
    name: "docker",
    script: [
      `[[ "$DOCKER_HOST" == "unix:///run/user/$(id -u)/docker.sock" ]] || exit 7`,
      `[[ -f "${dir}/docker-down" ]] && exit 1`,
      `if [[ "$1" == ps ]]; then cut -d' ' -f4 "${dir}/containers" | cut -c1-12; exit 0; fi`,
      `[[ "$1" == inspect ]] || exit 9`,
      `cat "${dir}/containers"`,
    ].join("\n"),
  });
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

/** The stack's containers as `docker inspect` describes them: service, running, restarts, id. */
function containers(lines: string[]): void {
  writeFileSync(join(dir, "containers"), lines.length > 0 ? `${lines.join("\n")}\n` : "");
}

/** A container id of 64 hex digits, from a short one. */
function containerId(short: string): string {
  return short.padEnd(64, "0");
}

/** Run with --with-secrets (as bws would) and return the gauges and counters that were sent. */
async function sentAfterRun(): Promise<Record<string, Gauge>> {
  const before = received.length;
  const result = await run();
  expect(result.code).toBe(0);
  expect(received).toHaveLength(before + 1);
  return metricsOf(received.at(-1)?.body ?? "{}");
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
      TRANSIT_STAT_FILE: join(dir, "stat"),
      TRANSIT_STATE_DIR: join(dir, "state"),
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

/** True for one metric of the body (a gauge or a counter), as far as these tests look into it. */
function isMetric(value: unknown): value is Gauge {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    ("gauge" in value || "sum" in value)
  );
}

/** The metrics in an OTLP body, by name. */
function metricsOf(body: string): Record<string, Gauge> {
  const parsed: unknown = JSON.parse(body);
  const found: Gauge[] = [];
  JSON.stringify(parsed, (_key, value: unknown) => {
    if (isMetric(value)) {
      found.push(value);
    }
    return value;
  });
  return Object.fromEntries(found.map((metric) => [metric.name, metric]));
}

/** A metric's points. */
function pointsOf(metric: Gauge | undefined): Point[] {
  return metric?.gauge?.dataPoints ?? metric?.sum?.dataPoints ?? [];
}

/** The values of a metric's points. */
function values(metric: Gauge | undefined): number[] {
  return pointsOf(metric).map((point) => point.asDouble);
}

/** A metric's values by its `service` attribute. */
function byService(metric: Gauge | undefined): Record<string, number> {
  return Object.fromEntries(
    pointsOf(metric).map((point) => [point.attributes[0]?.value.stringValue ?? "", point.asDouble]),
  );
}

test("host-status counts security and other updates, and reports an up-to-date kernel", async () => {
  const result = await run("--print");
  expect(result.code).toBe(0);
  const reported = metricsOf(result.output);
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
  const reported = metricsOf((await run("--print")).output);
  expect(values(reported["host.reboot.required"])).toEqual([1]);
  expect(values(reported["host.kernel.outdated"])).toEqual([1]);
});

test("host-status reports no updates when apt has none", async () => {
  command({ name: "apt-get", script: "echo 'NOTE: This is only a simulation!'" });
  const reported = metricsOf((await run("--print")).output);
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
  expect(values(metricsOf(received[0]?.body ?? "{}")["host.updates.pending"])).toEqual([2, 1]);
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

test("host-status reports when the server booted, to the minute", async () => {
  const reported = metricsOf((await run("--print")).output);
  expect(values(reported["host.boot.time"])).toEqual([1798100100]);
  expect(reported["host.boot.time"]?.unit).toBe("s");
});

test("host-status reports which services run and counts only the restarts Docker did", async () => {
  containers([
    `mcp-server true 0 ${containerId("aaaa")}`,
    `website true 2 ${containerId("bbbb")}`,
    `curlbus-relay false 0 ${containerId("cccc")}`,
  ]);
  let sent = await sentAfterRun();
  expect(byService(sent["container.running"])).toEqual({
    "mcp-server": 1,
    website: 1,
    "curlbus-relay": 0,
  });
  expect(byService(sent["container.crash.restarts"])).toEqual({
    "mcp-server": 0,
    website: 2,
    "curlbus-relay": 0,
  });
  expect(sent["container.crash.restarts"]?.sum?.isMonotonic).toBe(true);

  // The website crashed once more; mcp-server was deployed (a new container);
  // the old curlbus-relay container is gone and a new one runs.
  containers([
    `mcp-server true 0 ${containerId("dddd")}`,
    `website true 3 ${containerId("bbbb")}`,
    `curlbus-relay true 0 ${containerId("eeee")}`,
  ]);
  sent = await sentAfterRun();
  expect(byService(sent["container.crash.restarts"])).toEqual({
    "mcp-server": 0,
    website: 3,
    "curlbus-relay": 0,
  });
  expect(byService(sent["container.running"])["curlbus-relay"]).toBe(1);

  // Counting starts once: every point carries the same start time.
  const starts = new Set(
    pointsOf(sent["container.crash.restarts"]).map((point) => point.startTimeUnixNano),
  );
  expect(starts.size).toBe(1);
});

test("host-status counts a crash restart once, however often it runs", async () => {
  containers([`website true 1 ${containerId("bbbb")}`]);
  await sentAfterRun();
  await sentAfterRun();
  const sent = await sentAfterRun();
  expect(byService(sent["container.crash.restarts"])).toEqual({ website: 1 });
});

test("host-status --print changes nothing, and sends no counter it hasn't saved", async () => {
  containers([`website true 4 ${containerId("bbbb")}`]);
  const printed = metricsOf((await run("--print")).output);
  expect(printed["container.crash.restarts"]).toBeUndefined();
  expect(byService(printed["container.running"])).toEqual({ website: 1 });
  const sent = await sentAfterRun();
  expect(byService(sent["container.crash.restarts"])).toEqual({ website: 4 });
});

test("host-status skips labels that aren't compose service names", async () => {
  containers([`Bad_Name! true 1 ${containerId("bbbb")}`, `website true 0 not-an-id`]);
  const sent = await sentAfterRun();
  expect(sent["container.running"]).toBeUndefined();
  expect(sent["container.crash.restarts"]).toBeUndefined();
});

test("host-status still sends the server's state when Docker can't be asked", async () => {
  writeFileSync(join(dir, "docker-down"), "");
  const result = await run();
  expect(result.code).toBe(0);
  expect(result.output).toContain("could not list the containers");
  const sent = metricsOf(received.at(-1)?.body ?? "{}");
  expect(values(sent["host.reboot.required"])).toEqual([0]);
  expect(sent["container.running"]).toBeUndefined();
});
