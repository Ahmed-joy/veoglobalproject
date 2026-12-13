// Standalone SQLite database for the VEO GLOBAL Dashboard.
//
// Uses Bun's built-in SQLite (`bun:sqlite`) through drizzle-orm.
// DB path priority (so pushes/redeploys stop wiping accounts):
//   1. $DATABASE_PATH when set
//   2. /data/app.db when a Railway Volume is mounted at /data (writable)
//      — attaching the Volume alone is enough, no env var needed
//   3. ./data/app.db (local dev; wiped on Railway redeploy without Volume)
// On startup the `drizzle/*.sql` migrations are applied in filename order,
// tracked in a `__migrations` table so a restart never re-runs them
// (the raw SQL uses plain CREATE TABLE, so re-running would fail).
// Users, sessions and saved Qiwa credentials all live in this SQLite
// file — nothing account-related is kept only in memory.

import { Database } from "bun:sqlite";
import { drizzle, type BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as schema from "./schema";

export type AppDb = BunSQLiteDatabase<typeof schema>;

export function isWritableDir(dir: string): boolean {
  try {
    if (!existsSync(dir)) return false;
    accessSync(dir, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

export function resolveDbPath(
  env: Record<string, string | undefined> = process.env,
  volumeDir = "/data",
  cwd = process.cwd(),
  writable: (dir: string) => boolean = isWritableDir,
): string {
  if (env.DATABASE_PATH) return env.DATABASE_PATH;
  if (writable(volumeDir)) return join(volumeDir, "app.db");
  return join(cwd, "data", "app.db");
}

export function resolveDataDir(): string {
  return dirname(resolveDbPath());
}

function resolveMigrationsDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(process.cwd(), "drizzle"),
    join(here, "..", "drizzle"), // running from server/ source
    join(here, "..", "..", "drizzle"), // running from server/dist/ bundle
  ];
  for (const dir of candidates) {
    if (existsSync(join(dir, "0002_takamol_dashboard_tables.sql"))) return dir;
  }
  throw new Error(
    `Could not find drizzle/ migrations dir (tried: ${candidates.join(", ")})`,
  );
}

export function createDb(): AppDb {
  const dbPath = resolveDbPath();
  mkdirSync(dirname(dbPath), { recursive: true });
  const sqlite = new Database(dbPath);
  sqlite.exec("PRAGMA journal_mode = WAL");
  const db = drizzle(sqlite, { schema });

  sqlite.exec(
    "CREATE TABLE IF NOT EXISTS __migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)",
  );
  const applied = new Set(
    sqlite
      .query("SELECT name FROM __migrations")
      .all()
      .map((r) => (r as { name: string }).name),
  );
  const dir = resolveMigrationsDir();
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(join(dir, file), "utf-8");
    // Drizzle files separate statements with `--> statement-breakpoint`.
    const statements = sql
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) sqlite.exec(stmt);
    sqlite
      .prepare("INSERT INTO __migrations (name, applied_at) VALUES (?, ?)")
      .run(file, Date.now());
    console.log(`[db] applied migration ${file}`);
  }
  // Live data only (user 2026-12-14 01:38 +06): the imported
  // centre database was removed — purge any rows it inserted on
  // earlier starts so only centres learned from live Qiwa reveals
  // in this DB can show. Test-centre directory rows stay (names/
  // addresses only, no session centre claims).
  try {
    sqlite.exec(
      "DELETE FROM exam_sessions WHERE source IN ('imported_database','verified_import')",
    );
  } catch {
    // exam_sessions may not exist yet on a brand-new DB shape.
  }
  const count = (table: string): number => {
    try {
      const row = sqlite
        .query(`SELECT COUNT(*) AS n FROM ${table}`)
        .get() as { n: number } | null;
      return row?.n ?? 0;
    } catch {
      return 0;
    }
  };
  console.log(
    `[db] path=${dbPath} users=${count("users")} sessions=${count("sessions")} qiwa_credentials=${count("qiwa_credentials")}`,
  );
  return db;
}
