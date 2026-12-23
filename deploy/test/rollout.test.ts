import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// deploy/rollout.sh against deploy/test/fake-docker.sh, which plays `docker`
// over a state directory. The end-to-end run with real Docker is
// deploy/test/rollout-e2e.sh (CI job "Rollout").

const ROLLOUT = join(import.meta.dir, "..", "rollout.sh");
const FAKE_DOCKER = join(import.meta.dir, "fake-docker.sh");

type Container = {
  service: string;
  hash: string;
  image?: string;
  state?: string;
  health?: string;
  /** Sortable creation time; newer is larger. */
  created?: number;
};

let state = "";
let bin = "";

beforeEach(() => {
  state = mkdtempSync(join(tmpdir(), "rollout-test-"));
  bin = join(state, "bin");
  mkdirSync(join(state, "containers"));
  mkdirSync(join(state, "images"));
  mkdirSync(join(state, "want"));
  mkdirSync(bin);
  writeFileSync(join(bin, "docker"), `#!/usr/bin/env bash\nexec bash ${FAKE_DOCKER} "$@"\n`);
  chmodSync(join(bin, "docker"), 0o755);
  // Never sleep for real between health polls.
  writeFileSync(join(bin, "sleep"), "#!/usr/bin/env bash\nexit 0\n");
  chmodSync(join(bin, "sleep"), 0o755);
  writeFileSync(join(state, "services"), "curlbus-relay\nmcp-server\nloopback\n");
  writeFileSync(join(state, "log"), "");
});

afterEach(() => {
  rmSync(state, { recursive: true, force: true });
});

/** Set the service's current config hash and its image, as compose would compute them now. */
function want({
  service,
  hash,
  image = `img-${service}`,
}: {
  service: string;
  hash: string;
  image?: string;
}): void {
  writeFileSync(join(state, "want", service), hash);
  writeFileSync(join(state, "images", `ref-${service}`), image);
}

/** Add an existing container. */
function container({ id, ...spec }: Container & { id: string }): void {
  const line = [
    spec.service,
    spec.hash,
    spec.image ?? `img-${spec.service}`,
    `ref-${spec.service}`,
    spec.state ?? "running",
    spec.health ?? "healthy",
    String(spec.created ?? 1000),
  ].join(" ");
  writeFileSync(join(state, "containers", id), `${line}\n`);
}

/** Run rollout.sh for these services; returns its exit code and output. */
function rollout({ services, env = {} }: { services: string[]; env?: Record<string, string> }): {
  code: number;
  output: string;
} {
  const result = Bun.spawnSync(
    ["bash", ROLLOUT, ...services, "--", "docker", "compose", "--file", "compose.yaml"],
    {
      env: {
        ...process.env,
        PATH: `${bin}:${process.env.PATH}`,
        FAKE_STATE: state,
        ROLLOUT_TIMEOUT: "0",
        ...env,
      },
    },
  );
  return { code: result.exitCode, output: result.stdout.toString() + result.stderr.toString() };
}

/** Ids of the containers that exist now. */
function containerIds(): string[] {
  return readdirSync(join(state, "containers")).toSorted();
}

/** The docker commands rollout.sh ran, in order. */
function commands(): string[] {
  return readFileSync(join(state, "log"), "utf8").trim().split("\n");
}

/** Index of the first command that starts with this text (-1 if none). */
function indexOf(prefix: string): number {
  return commands().findIndex((line) => line.startsWith(prefix));
}

test("rollout starts the new container and waits for it before stopping the old one", () => {
  want({ service: "mcp-server", hash: "new-hash" });
  container({ id: "old1", service: "mcp-server", hash: "old-hash" });

  const { code, output } = rollout({ services: ["mcp-server"] });

  expect(code).toBe(0);
  const created = readFileSync(join(state, "created"), "utf8").trim();
  expect(containerIds()).toEqual([created]);
  const up = indexOf(
    "compose --file compose.yaml up --detach --no-deps --no-recreate --scale mcp-server=2 mcp-server",
  );
  const healthPoll = commands().findIndex(
    (line) => line.startsWith("inspect") && line.includes("Health") && line.endsWith(created),
  );
  const stop = indexOf("stop old1");
  expect(up).toBeGreaterThanOrEqual(0);
  expect(healthPoll).toBeGreaterThan(up);
  expect(stop).toBeGreaterThan(healthPoll);
  expect(indexOf("rm old1")).toBeGreaterThan(stop);
  expect(output).toContain("mcp-server: now on");
});

test("rollout rolls services one at a time, in the order given", () => {
  want({ service: "curlbus-relay", hash: "relay-new" });
  want({ service: "mcp-server", hash: "server-new" });
  container({ id: "relay-old", service: "curlbus-relay", hash: "relay-old" });
  container({ id: "server-old", service: "mcp-server", hash: "server-old" });

  expect(rollout({ services: ["curlbus-relay", "mcp-server"] }).code).toBe(0);

  const ups = commands()
    .map((line, index) => (line.includes(" up --detach ") ? index : -1))
    .filter((index) => index >= 0);
  expect(ups.length).toBe(2);
  expect(ups[0]).toBe(
    indexOf(
      "compose --file compose.yaml up --detach --no-deps --no-recreate --scale curlbus-relay=2",
    ),
  );
  // The relay is done (old one removed) before mcp-server's new container starts.
  expect(indexOf("rm relay-old")).toBeLessThan(ups[1] ?? -1);
  expect(ups[1]).toBeLessThan(indexOf("stop server-old"));
});

test("rollout keeps the old container and removes the new one when it never turns healthy", () => {
  want({ service: "mcp-server", hash: "new-hash" });
  container({ id: "old1", service: "mcp-server", hash: "old-hash" });
  writeFileSync(join(state, "new-health"), "starting");

  const { code, output } = rollout({ services: ["mcp-server"] });

  expect(code).toBe(1);
  expect(containerIds()).toEqual(["old1"]);
  expect(indexOf("stop old1")).toBe(-1);
  expect(output).toContain("the new container is not healthy");
  expect(output).toContain("fake logs");
});

test("rollout fails at once when the new container is unhealthy", () => {
  want({ service: "mcp-server", hash: "new-hash" });
  container({ id: "old1", service: "mcp-server", hash: "old-hash" });
  writeFileSync(join(state, "new-health"), "unhealthy");

  const { code, output } = rollout({ services: ["mcp-server"], env: { ROLLOUT_TIMEOUT: "600" } });

  expect(code).toBe(1);
  expect(output).toContain("is unhealthy");
  expect(containerIds()).toEqual(["old1"]);
});

test("rollout stops at the first service that fails and leaves the later ones alone", () => {
  want({ service: "curlbus-relay", hash: "relay-new" });
  want({ service: "mcp-server", hash: "server-new" });
  container({ id: "relay-old", service: "curlbus-relay", hash: "relay-old" });
  container({ id: "server-old", service: "mcp-server", hash: "server-old" });
  writeFileSync(join(state, "new-health"), "unhealthy");

  expect(rollout({ services: ["curlbus-relay", "mcp-server"] }).code).toBe(1);

  expect(containerIds()).toEqual(["relay-old", "server-old"]);
  expect(commands().filter((line) => line.includes(" up --detach ")).length).toBe(1);
});

test("rollout does nothing when the container is already current", () => {
  want({ service: "mcp-server", hash: "same-hash" });
  container({ id: "cur1", service: "mcp-server", hash: "same-hash" });

  const { code, output } = rollout({ services: ["mcp-server"] });

  expect(code).toBe(0);
  expect(output).toContain("mcp-server is up to date");
  expect(containerIds()).toEqual(["cur1"]);
  expect(commands().some((line) => / up --detach | stop | rm /.test(` ${line} `))).toBe(false);
});

test("rollout replaces a container whose image changed under the same tag", () => {
  want({ service: "mcp-server", hash: "same-hash", image: "img-rebuilt" });
  container({ id: "old1", service: "mcp-server", hash: "same-hash", image: "img-before" });

  expect(rollout({ services: ["mcp-server"] }).code).toBe(0);

  expect(containerIds()).not.toContain("old1");
  expect(containerIds().length).toBe(1);
});

test("rollout replaces a current but stopped container", () => {
  want({ service: "mcp-server", hash: "same-hash" });
  container({ id: "old1", service: "mcp-server", hash: "same-hash", state: "exited" });

  expect(rollout({ services: ["mcp-server"] }).code).toBe(0);

  expect(indexOf("compose --file compose.yaml up")).toBeGreaterThanOrEqual(0);
  expect(containerIds()).not.toContain("old1");
});

test("rollout finishes an interrupted rollout: keeps the newest healthy container", () => {
  want({ service: "mcp-server", hash: "new-hash" });
  container({ id: "old1", service: "mcp-server", hash: "old-hash", created: 1000 });
  container({ id: "cur1", service: "mcp-server", hash: "new-hash", created: 2000 });
  container({
    id: "cur2",
    service: "mcp-server",
    hash: "new-hash",
    created: 3000,
    health: "starting",
  });

  const { code, output } = rollout({ services: ["mcp-server"] });

  expect(code).toBe(0);
  expect(containerIds()).toEqual(["cur1"]);
  expect(indexOf("compose --file compose.yaml up --detach")).toBe(-1);
  expect(output).toContain("mcp-server is up to date");
});

test("rollout replaces the kept container of an interrupted rollout if it is out of date", () => {
  want({ service: "mcp-server", hash: "new-hash" });
  container({ id: "old1", service: "mcp-server", hash: "old-hash", created: 1000 });
  container({ id: "old2", service: "mcp-server", hash: "old-hash", created: 2000 });

  expect(rollout({ services: ["mcp-server"] }).code).toBe(0);

  const created = readFileSync(join(state, "created"), "utf8").trim();
  expect(containerIds()).toEqual([created]);
  // old1 goes first (not the newest), then old2 once the new container is healthy.
  expect(indexOf("stop old1")).toBeLessThan(indexOf("compose --file compose.yaml up --detach"));
  expect(indexOf("stop old2")).toBeGreaterThan(indexOf("compose --file compose.yaml up --detach"));
});

test("rollout decides with compose's own dry run, not config --hash", () => {
  want({ service: "mcp-server", hash: "same-hash" });
  container({ id: "cur1", service: "mcp-server", hash: "same-hash" });

  expect(rollout({ services: ["mcp-server"] }).code).toBe(0);

  expect(
    indexOf("compose --file compose.yaml up --dry-run --detach --no-deps mcp-server"),
  ).toBeGreaterThan(-1);
  expect(commands().some((line) => line.includes("config --hash"))).toBe(false);
});

test("rollout leaves a service with no container to the up that follows", () => {
  want({ service: "mcp-server", hash: "new-hash" });

  const { code, output } = rollout({ services: ["mcp-server"] });

  expect(code).toBe(0);
  expect(output).toContain("mcp-server has no container yet");
  expect(indexOf("compose --file compose.yaml up")).toBe(-1);
});

test("rollout skips a service that is not enabled (cloudflared without its profile)", () => {
  const { code, output } = rollout({ services: ["cloudflared"] });

  expect(code).toBe(0);
  expect(output).toContain("cloudflared is not enabled; skipping");
  expect(commands()).toEqual(["compose --file compose.yaml config --services"]);
});

test("rollout refuses to run without services or a compose command", () => {
  for (const args of [["--", "docker", "compose"], ["mcp-server"], ["mcp-server", "--"]]) {
    const result = Bun.spawnSync(["bash", ROLLOUT, ...args]);
    expect(result.exitCode).toBe(2);
    expect(result.stderr.toString()).toContain("usage: rollout.sh");
  }
});
