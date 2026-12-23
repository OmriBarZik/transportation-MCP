import type {
  ContainerUsage,
  FileReader,
  NetworkBytes,
  StatValueProps,
} from "./container.types.ts";

/**
 * The container's own cgroup (v2), which Docker mounts read-only here. It
 * covers only this container, so no access to Docker or the host is needed.
 */
const CPU_STAT = "/sys/fs/cgroup/cpu.stat";
const MEMORY_CURRENT = "/sys/fs/cgroup/memory.current";
const MEMORY_STAT = "/sys/fs/cgroup/memory.stat";
const MEMORY_MAX = "/sys/fs/cgroup/memory.max";
/** The network interfaces of the container's own network namespace. */
const NETWORK_DEVICES = "/proc/net/dev";

/** Read a file as text; undefined when it doesn't exist or can't be read. */
async function readTextFile(path: string): Promise<string | undefined> {
  try {
    return await Bun.file(path).text();
  } catch {
    return undefined;
  }
}

/** A whole number, or undefined for anything else (such as `max`: no limit). */
function wholeNumber(text: string | undefined): number | undefined {
  const trimmed = text?.trim() ?? "";
  return /^\d+$/.test(trimmed) ? Number(trimmed) : undefined;
}

/** The value of `<name> <number>` in a cgroup stat file. */
function statValue({ text, name }: StatValueProps): number | undefined {
  const line = text?.split("\n").find((candidate) => candidate.startsWith(`${name} `));
  return wholeNumber(line?.slice(name.length));
}

/**
 * Bytes in and out of every interface but loopback (`lo`, which the health
 * checks use), added up. A line is `<name>: <8 receive columns> <8 transmit
 * columns>`, and bytes come first in each half.
 */
function networkBytes(text: string | undefined): NetworkBytes | undefined {
  const interfaces = (text ?? "").split("\n").flatMap((line) => {
    const [name = "", counts = ""] = line.split(":");
    const columns = counts.trim().split(/\s+/);
    const received = wholeNumber(columns[0]);
    const sent = wholeNumber(columns[8]);
    return name.trim() === "lo" || received === undefined || sent === undefined
      ? []
      : [{ received, sent }];
  });
  return interfaces.length === 0
    ? undefined
    : interfaces.reduce((total, one) => ({
        received: total.received + one.received,
        sent: total.sent + one.sent,
      }));
}

/**
 * CPU, memory and network traffic of the container this process runs in. Outside a container
 * (or on cgroup v1) the cgroup files don't exist and those values are
 * undefined; the traffic is then that of the whole machine.
 */
export async function readContainerUsage(
  readFile: FileReader = readTextFile,
): Promise<ContainerUsage> {
  const [cpuStat, memoryCurrent, memoryStat, memoryMax, networkDevices] = await Promise.all([
    readFile(CPU_STAT),
    readFile(MEMORY_CURRENT),
    readFile(MEMORY_STAT),
    readFile(MEMORY_MAX),
    readFile(NETWORK_DEVICES),
  ]);
  const cpuMicroseconds = statValue({ text: cpuStat, name: "usage_usec" });
  const memory = wholeNumber(memoryCurrent);
  const droppable = statValue({ text: memoryStat, name: "inactive_file" }) ?? 0;
  return {
    cpuSeconds: cpuMicroseconds === undefined ? undefined : cpuMicroseconds / 1e6,
    memoryBytes: memory === undefined ? undefined : Math.max(0, memory - droppable),
    memoryLimitBytes: wholeNumber(memoryMax),
    network: networkBytes(networkDevices),
  };
}
