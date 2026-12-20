/** Where the platform store keeps its database and its backup copy. */
export type PlatformStoreOptions = {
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
