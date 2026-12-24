export type PurgeRequest = { path: string; authorization: string | null; body: string };

export type PurgeResult = { code: number; output: string };
