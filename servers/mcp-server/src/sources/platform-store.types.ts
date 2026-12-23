import type { Database } from "bun:sqlite";

/** Where the platform store keeps its database and its backup copy. */
export type OpenProps = {
  /** Database file, or ":memory:" (tests). */
  path: string;
  /** Backup file written by `backup()`. */
  backupPath?: string;
  /** Create the database when it does not exist yet; otherwise open only an existing one. */
  create: boolean;
};

/** An S3-compatible bucket (Cloudflare R2, Backblaze B2, AWS S3) that receives the backup. */
export type BackupTarget = {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
};

export type PlatformKeyProps = { train: string; stopCode: string };

export type RecordProps = {
  train: string;
  stopCode: string;
  platform: string;
  seenAt?: Date;
};

export type BackupProps = { target?: BackupTarget; now?: Date };

/** What the store keeps once its database is open. */
export type PlatformStoreProps = { database: Database; backupPath?: string };
