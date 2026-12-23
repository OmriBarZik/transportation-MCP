import { expect, test } from "bun:test";
import { readContainerUsage } from "../src/index.ts";

const NETWORK_DEVICES = `Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 99999     100    0    0    0     0          0         0    99999     100    0    0    0     0       0          0
  eth0: 1000       10    1    2    3     4          5         6     7000      20    0    0    0     0       0          0
  eth1:200          3    0    0    0     0          0         0       50       1    0    0    0     0       0          0
`;

/** Read from these files instead of the real cgroup. */
function files(contents: Record<string, string>) {
  return async (path: string): Promise<string | undefined> =>
    await Promise.resolve(contents[path.replace("/sys/fs/cgroup/", "")]);
}

test("readContainerUsage reads CPU, memory without droppable cache, and the limit", async () => {
  const usage = await readContainerUsage(
    files({
      "cpu.stat": "usage_usec 2500000\nuser_usec 2000000\nsystem_usec 500000\n",
      "memory.current": "104857600\n",
      "memory.stat": "anon 50000000\nfile 40000000\ninactive_file 4857600\nactive_file 1\n",
      "memory.max": "805306368\n",
    }),
  );
  expect(usage).toEqual({
    cpuSeconds: 2.5,
    memoryBytes: 100_000_000,
    memoryLimitBytes: 805_306_368,
  });
});

test("readContainerUsage adds up the traffic of every interface but loopback", async () => {
  const usage = await readContainerUsage(files({ "/proc/net/dev": NETWORK_DEVICES }));
  expect(usage.network).toEqual({ received: 1200, sent: 7050 });
});

test("readContainerUsage reports no traffic when there is only loopback", async () => {
  const onlyLoopback = NETWORK_DEVICES.split("\n").slice(0, 3).join("\n");
  const usage = await readContainerUsage(files({ "/proc/net/dev": onlyLoopback }));
  expect(usage.network).toBeUndefined();
});

test("readContainerUsage has no limit when the container has none", async () => {
  const usage = await readContainerUsage(files({ "memory.max": "max\n" }));
  expect(usage.memoryLimitBytes).toBeUndefined();
});

test("readContainerUsage reports nothing outside a container", async () => {
  const usage = await readContainerUsage(files({}));
  expect(Object.values(usage).every((value) => value === undefined)).toBe(true);
});
