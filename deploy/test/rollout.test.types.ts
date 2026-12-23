export type WantProps = {
  service: string;
  hash: string;
  image?: string;
};

export type ContainerProps = {
  id: string;
  service: string;
  hash: string;
  image?: string;
  state?: string;
  health?: string;
  /** Sortable creation time; newer is larger. */
  created?: number;
};

export type RolloutProps = { services: string[]; env?: Record<string, string> };
