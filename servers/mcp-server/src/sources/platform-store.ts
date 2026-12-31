import { Database } from "bun:sqlite";
import { S3Client } from "bun";
import { timed } from "@transit/metrics";
import { upstreamRecorder } from "../util/upstream.ts";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import type {
  PlatformStoreProps,
  OpenProps,
  PlatformKeyProps,
  RecordProps,
  BackupProps,
} from "./platform-store.types.ts";

/** Key of one train at one station in the in-memory index. */
function platformKey({ train, stopCode }: PlatformKeyProps): string {
  return `${train}:${stopCode}`;
}

/**
 * Train platforms learned from live data. The MOT GTFS feed does not say which
 * platform a train uses, but SIRI reports it (ArrivalPlatformName) for trains
 * it monitors. A train keeps its platform at a station from day to day, so a
 * platform seen once is shown for that train's planned calls until a different
 * one is seen. Everything is held in memory (a few thousand rows); SQLite only
 * keeps it across restarts.
 */
export class PlatformStore {
  private readonly database: Database;
  private readonly platforms = new Map<string, string>();
  private readonly backupPath?: string;
  private changes = 0;

  /** Use `PlatformStore.open`. */
  private constructor({ database, backupPath }: PlatformStoreProps) {
    this.database = database;
    this.backupPath = backupPath;
    database.run("PRAGMA journal_mode = WAL");
    database.run(
      `CREATE TABLE IF NOT EXISTS train_platforms (
        train TEXT NOT NULL,
        stop_code TEXT NOT NULL,
        platform TEXT NOT NULL,
        seen_at TEXT NOT NULL,
        PRIMARY KEY (train, stop_code)
      ) WITHOUT ROWID`,
    );
    const rows = database
      .query<{ train: string; stop_code: string; platform: string }, []>(
        "SELECT train, stop_code, platform FROM train_platforms",
      )
      .all();
    for (const row of rows) {
      this.platforms.set(platformKey({ train: row.train, stopCode: row.stop_code }), row.platform);
    }
  }

  /**
   * Open the store. Without `create` (no live source that reports platforms)
   * only an existing database is opened, so the server stays idle and writes
   * nothing until there is something to learn.
   */
  static open(options: OpenProps): PlatformStore | undefined {
    const inMemory = options.path === ":memory:";
    if (!inMemory && !options.create && !existsSync(options.path)) {
      return undefined;
    }
    if (!inMemory) {
      mkdirSync(dirname(options.path), { recursive: true });
    }
    return new PlatformStore({
      database: new Database(options.path, { create: true }),
      backupPath: options.backupPath,
    });
  }

  /** Number of (train, station) platforms known. */
  get size(): number {
    return this.platforms.size;
  }

  /** Grows with every new or changed platform, so cached results that show platforms can expire. */
  get version(): number {
    return this.changes;
  }

  /** The platform a train uses at a station, when one has been seen. */
  lookup({ train, stopCode }: PlatformKeyProps): string | undefined {
    return this.platforms.get(platformKey({ train, stopCode }));
  }

  /** Record a platform seen in live data; writes only when it is new or changed. */
  record({ train, stopCode, platform, seenAt = new Date() }: RecordProps): void {
    const key = platformKey({ train, stopCode });
    if (this.platforms.get(key) === platform) {
      return;
    }
    this.platforms.set(key, platform);
    this.changes++;
    this.database
      .query(
        `INSERT INTO train_platforms (train, stop_code, platform, seen_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (train, stop_code) DO UPDATE SET platform = excluded.platform, seen_at = excluded.seen_at`,
      )
      .run(train, stopCode, platform, seenAt.toISOString());
  }

  /**
   * Write a consistent copy of the database to the backup file (VACUUM INTO,
   * safe while the server writes), then upload it when a target is given.
   * Returns the backup file's path.
   */
  async backup({ target, now = new Date() }: BackupProps): Promise<string> {
    if (!this.backupPath) {
      throw new Error("this platform store has no backup path");
    }
    const partial = `${this.backupPath}.partial`;
    rmSync(partial, { force: true });
    this.database.query("VACUUM INTO ?").run(partial);
    renameSync(partial, this.backupPath);
    if (target) {
      const client = new S3Client({
        endpoint: target.endpoint,
        bucket: target.bucket,
        accessKeyId: target.accessKeyId,
        secretAccessKey: target.secretAccessKey,
        region: target.region,
      });
      const day = now.toISOString().slice(0, 10);
      // One object per day (kept or expired by the bucket's lifecycle rule), plus "latest".
      const file = Bun.file(this.backupPath);
      for (const key of [`platforms/platforms-${day}.sqlite`, "platforms/latest.sqlite"]) {
        await timed({
          recorder: upstreamRecorder(),
          target: { service: "backup-bucket", endpoint: "PUT object" },
          // eslint-disable-next-line closures/no-closure-per-row -- two uploads, once a day
          run: async () => await client.write(key, file),
        });
      }
    }
    return this.backupPath;
  }

  /** Close the database (tests, shutdown). */
  close(): void {
    this.database.close();
  }
}
