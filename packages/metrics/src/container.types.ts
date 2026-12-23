/** Reads a file as text; undefined when it can't be read. */
export type FileReader = (path: string) => Promise<string | undefined>;

/** What the kernel accounts to this container. A value it doesn't report is undefined. */
export type ContainerUsage = {
  /** CPU time used since the container started, in seconds. */
  cpuSeconds?: number;
  /** Memory in use, in bytes, without file cache the kernel can drop (as `docker stats` shows it). */
  memoryBytes?: number;
  /** The container's memory limit in bytes; undefined when it has none. */
  memoryLimitBytes?: number;
};

export type StatValueOptions = { text: string | undefined; name: string };
