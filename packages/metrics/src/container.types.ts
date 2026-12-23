/** Reads a file as text; undefined when it can't be read. */
export type FileReader = (path: string) => Promise<string | undefined>;

/** Traffic since the container started, in bytes, with the packets' headers. */
export type NetworkBytes = { received: number; sent: number };

/** What the kernel accounts to this container. A value it doesn't report is undefined. */
export type ContainerUsage = {
  /** CPU time used since the container started, in seconds. */
  cpuSeconds?: number;
  /** Memory in use, in bytes, without file cache the kernel can drop (as `docker stats` shows it). */
  memoryBytes?: number;
  /** The container's memory limit in bytes; undefined when it has none. */
  memoryLimitBytes?: number;
  /** Traffic with everything outside the container: other containers and the internet. */
  network?: NetworkBytes;
};

export type StatValueProps = { text: string | undefined; name: string };
