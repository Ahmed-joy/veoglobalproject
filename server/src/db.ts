// Standalone SQLite database for the VEO GLOBAL Dashboard.
//
// Uses Bun's built-in SQLite (`bun:sqlite`) through drizzle-orm. The file
// lives at `./data/app.db` by default, or at `$DATABASE_PATH` when set.
// On startup the `drizzle/*.sql` migrations are applied in filename order,
// tracked in a `__migrations` table so a restart never re-runs them
// (the raw SQL uses plain CREATE TABLE, so re-running would fail).

import { Database } from "bun:sqlite";
import { drizzle, type BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as schema from "./schema";
import { seedVerifiedSessions } from "./verified-import";

export type AppDb = BunSQLiteDatabase<typeof schema>;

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
  const dbPath =
    process.env.DATABASE_PATH ?? join(process.cwd(), "data", "app.db");
  mkdirSync(dirname(dbPath), { recursive: true });
  const sqlite = new Database(dbPath);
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
  // Seed operator-verified centres (2026-12-13) so Verified Test
  // Centers shows cards immediately after a deploy even though the
  // redeploy wiped the learned DB. Idempotent, keyed by numeric
  // session id; rows expire via the future-date filter.
  try {
    const seeded = seedVerifiedSessions(db);
    if (seeded > 0) console.log(`[db] seeded ${seeded} verified centre session(s)`);
  } catch (err) {
    console.log(`[db] verified-centre seed skipped: ${err instanceof Error ? err.message : String(err)}`);
  }
  return db;
}
