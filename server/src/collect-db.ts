// Separate centre collect database (user 2026-12-14: "sob collect
// kore akta alada database banai rakhba").
//
// File: centre-collect.db NEXT TO the main DB — so on Railway with a
// Volume mounted at /data it is /data/centre-collect.db and survives
// redeploys / a main-DB wipe; locally ./data/centre-collect.db.
// Override with $CENTRE_COLLECT_DB_PATH.
//
// Tables:
//   collected_sessions — every live-learned centre/time/seats row
//     (auto collect + any live reveal learning). Live-learned only:
//     imported_database / verified_import sources are refused here
//     too, so old/imported data can never re-enter through backup.
//   collect_queue — mirror of the main centre_collect_queue so the
//     collect progress survives even if the main DB is wiped.
//   collect_meta — schema version / last export stamp.
//
// Fix Search reads THIS database first; the main exam_sessions table
// is only a fallback/backfill source. JSON export/import is the
// operator backup path (download, keep, re-import after a wipe).

import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { resolveDbPath } from "./db";

export const COLLECT_DB_FILE = "centre-collect.db";
export const COLLECT_BACKUP_KIND = "veo-centre-collect-backup";
export const COLLECT_BACKUP_VERSION = 1;

export function resolveCollectDbPath(
  env: Record<string, string | undefined> = process.env,
  mainDbPath: string = resolveDbPath(env),
): string {
  if (env.CENTRE_COLLECT_DB_PATH) return env.CENTRE_COLLECT_DB_PATH;
  return join(dirname(mainDbPath), COLLECT_DB_FILE);
}

export type CollectedSessionRow = {
  sessionId: string;
  token: string | null;
  centreName: string;
  centreAddress: string | null;
  centreCity: string | null;
  occupationId: string | null;
  categoryId: number | null;
  city: string | null;
  date: string | null;
  time: string | null;
  language: string | null;
  availableSeats: number | null;
  source: string | null;
  updatedAt: number | null;
};

export type CollectQueueMirrorRow = {
  veoUserId: number;
  occupationId: string;
  occupationName: string;
  categoryId: number;
  city: string;
  examDate: string;
  status: string;
  attempts: number;
  collectedCount: number;
  lastError: string | null;
  lastCollectedAt: number | null;
  nextRunAt: number | null;
  updatedAt: number | null;
};

const REFUSED_SOURCES = new Set(["imported_database", "verified_import"]);

export function isCollectableSession(r: {
  sessionId?: unknown;
  centreName?: unknown;
  source?: unknown;
}): boolean {
  if (typeof r.sessionId !== "string" || !r.sessionId.trim()) return false;
  if (typeof r.centreName !== "string" || !r.centreName.trim()) return false;
  if (typeof r.source === "string" && REFUSED_SOURCES.has(r.source)) return false;
  return true;
}

export class CollectDb {
  readonly path: string;
  private sqlite: Database;

  constructor(path: string = resolveCollectDbPath()) {
    this.path = path;
    mkdirSync(dirname(path), { recursive: true });
    this.sqlite = new Database(path);
    this.sqlite.exec("PRAGMA journal_mode = WAL");
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS collected_sessions (
        session_id TEXT PRIMARY KEY,
        token TEXT,
        centre_name TEXT NOT NULL,
        centre_address TEXT,
        centre_city TEXT,
        occupation_id TEXT,
        category_id INTEGER,
        city TEXT,
        date TEXT,
        time TEXT,
        language TEXT,
        available_seats INTEGER,
        source TEXT,
        updated_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS collected_sessions_lookup
        ON collected_sessions (category_id, city, date);
      CREATE TABLE IF NOT EXISTS collect_queue (
        veo_user_id INTEGER NOT NULL,
        occupation_id TEXT NOT NULL,
        occupation_name TEXT NOT NULL,
        category_id INTEGER NOT NULL,
        city TEXT NOT NULL,
        exam_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0,
        collected_count INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        last_collected_at INTEGER,
        next_run_at INTEGER,
        updated_at INTEGER,
        PRIMARY KEY (veo_user_id, occupation_id, city, exam_date)
      );
      CREATE TABLE IF NOT EXISTS collect_meta (
        key TEXT PRIMARY KEY,
        value TEXT
      );
    `);
    this.sqlite
      .prepare("INSERT OR REPLACE INTO collect_meta (key, value) VALUES ('schema_version', ?)")
      .run(String(COLLECT_BACKUP_VERSION));
  }

  close(): void {
    this.sqlite.close();
  }

  upsertSessions(rows: CollectedSessionRow[]): number {
    let saved = 0;
    const stmt = this.sqlite.prepare(`
      INSERT INTO collected_sessions
        (session_id, token, centre_name, centre_address, centre_city,
         occupation_id, category_id, city, date, time, language,
         available_seats, source, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(session_id) DO UPDATE SET
        token = COALESCE(excluded.token, collected_sessions.token),
        centre_name = excluded.centre_name,
        centre_address = COALESCE(excluded.centre_address, collected_sessions.centre_address),
        centre_city = COALESCE(excluded.centre_city, collected_sessions.centre_city),
        occupation_id = COALESCE(excluded.occupation_id, collected_sessions.occupation_id),
        category_id = COALESCE(excluded.category_id, collected_sessions.category_id),
        city = COALESCE(excluded.city, collected_sessions.city),
        date = COALESCE(excluded.date, collected_sessions.date),
        time = COALESCE(excluded.time, collected_sessions.time),
        language = COALESCE(excluded.language, collected_sessions.language),
        available_seats = COALESCE(excluded.available_seats, collected_sessions.available_seats),
        source = COALESCE(excluded.source, collected_sessions.source),
        updated_at = excluded.updated_at
    `);
    for (const r of rows) {
      if (!isCollectableSession(r)) continue;
      stmt.run(
        r.sessionId, r.token, r.centreName, r.centreAddress, r.centreCity,
        r.occupationId, r.categoryId, r.city, r.date, r.time, r.language,
        r.availableSeats, r.source, r.updatedAt ?? Date.now(),
      );
      saved++;
    }
    return saved;
  }

  // Fix Search read: exact occupation/category + city + date, future
  // dates only, numeric session ids (proved centre rows), newest first.
  readFixSearch(args: {
    categoryId: number;
    occupationId: string;
    city: string;
    date: string;
    today: string;
  }): CollectedSessionRow[] {
    const rows = this.sqlite
      .query("SELECT * FROM collected_sessions WHERE date = ? AND date >= ?")
      .all(args.date, args.today) as Record<string, unknown>[];
    const city = args.city.trim().toLowerCase();
    const seen = new Set<string>();
    const out: CollectedSessionRow[] = [];
    const sorted = rows.sort(
      (a, b) => Number(b.updated_at ?? 0) - Number(a.updated_at ?? 0),
    );
    for (const raw of sorted) {
      const r = rowToSession(raw);
      if (!/^\d+$/.test(r.sessionId)) continue;
      if (r.source && REFUSED_SOURCES.has(r.source)) continue;
      const occMatch =
        r.categoryId === args.categoryId ||
        (r.occupationId !== null && r.occupationId === args.occupationId);
      if (!occMatch) continue;
      const rowCity = (r.centreCity ?? r.city ?? "").trim().toLowerCase();
      if (city && rowCity && rowCity !== city) continue;
      if (seen.has(r.sessionId)) continue;
      seen.add(r.sessionId);
      out.push(r);
      if (out.length >= 60) break;
    }
    return out.sort((a, b) =>
      a.centreName !== b.centreName
        ? a.centreName.localeCompare(b.centreName)
        : (a.time ?? "").localeCompare(b.time ?? ""),
    );
  }

  mirrorQueue(rows: CollectQueueMirrorRow[]): number {
    const stmt = this.sqlite.prepare(`
      INSERT INTO collect_queue
        (veo_user_id, occupation_id, occupation_name, category_id, city,
         exam_date, status, attempts, collected_count, last_error,
         last_collected_at, next_run_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(veo_user_id, occupation_id, city, exam_date) DO UPDATE SET
        occupation_name = excluded.occupation_name,
        category_id = excluded.category_id,
        status = excluded.status,
        attempts = excluded.attempts,
        collected_count = excluded.collected_count,
        last_error = excluded.last_error,
        last_collected_at = excluded.last_collected_at,
        next_run_at = excluded.next_run_at,
        updated_at = excluded.updated_at
    `);
    let saved = 0;
    for (const r of rows) {
      stmt.run(
        r.veoUserId, r.occupationId, r.occupationName, r.categoryId,
        r.city, r.examDate, r.status, r.attempts, r.collectedCount,
        r.lastError, r.lastCollectedAt, r.nextRunAt,
        r.updatedAt ?? Date.now(),
      );
      saved++;
    }
    return saved;
  }

  counts(): { sessions: number; queue: number; lastCollectedAt: number | null } {
    const s = this.sqlite
      .query("SELECT COUNT(*) AS n, MAX(updated_at) AS m FROM collected_sessions")
      .get() as { n: number; m: number | null };
    const q = this.sqlite
      .query("SELECT COUNT(*) AS n FROM collect_queue")
      .get() as { n: number };
    return { sessions: s.n, queue: q.n, lastCollectedAt: s.m };
  }

  exportJson(): string {
    const sessions = (
      this.sqlite.query("SELECT * FROM collected_sessions ORDER BY date, centre_name").all() as Record<string, unknown>[]
    ).map(rowToSession);
    const queue = (
      this.sqlite.query("SELECT * FROM collect_queue ORDER BY exam_date, occupation_name").all() as Record<string, unknown>[]
    ).map(rowToQueue);
    this.sqlite
      .prepare("INSERT OR REPLACE INTO collect_meta (key, value) VALUES ('last_export_at', ?)")
      .run(String(Date.now()));
    return JSON.stringify(
      {
        kind: COLLECT_BACKUP_KIND,
        version: COLLECT_BACKUP_VERSION,
        exportedAt: new Date().toISOString(),
        sessions,
        queue,
      },
      null,
      2,
    );
  }

  importJson(json: string): { sessions: number; queue: number; rejected: number } {
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      throw new Error("Backup file ta valid JSON na.");
    }
    const obj = parsed as { kind?: unknown; sessions?: unknown; queue?: unknown };
    if (!obj || obj.kind !== COLLECT_BACKUP_KIND || !Array.isArray(obj.sessions)) {
      throw new Error("Eta VEO centre collect backup file na.");
    }
    let rejected = 0;
    const sessions: CollectedSessionRow[] = [];
    for (const raw of obj.sessions as Record<string, unknown>[]) {
      const r = sanitizeSession(raw);
      if (!r) { rejected++; continue; }
      sessions.push(r);
    }
    const queue: CollectQueueMirrorRow[] = [];
    if (Array.isArray(obj.queue)) {
      for (const raw of obj.queue as Record<string, unknown>[]) {
        const r = sanitizeQueue(raw);
        if (!r) { rejected++; continue; }
        queue.push(r);
      }
    }
    return {
      sessions: this.upsertSessions(sessions),
      queue: this.mirrorQueue(queue),
      rejected,
    };
  }
}

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v : null;
}
function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function rowToSession(r: Record<string, unknown>): CollectedSessionRow {
  return {
    sessionId: String(r.session_id),
    token: str(r.token),
    centreName: String(r.centre_name),
    centreAddress: str(r.centre_address),
    centreCity: str(r.centre_city),
    occupationId: str(r.occupation_id),
    categoryId: num(r.category_id),
    city: str(r.city),
    date: str(r.date),
    time: str(r.time),
    language: str(r.language),
    availableSeats: num(r.available_seats),
    source: str(r.source),
    updatedAt: num(r.updated_at),
  };
}

function rowToQueue(r: Record<string, unknown>): CollectQueueMirrorRow {
  return {
    veoUserId: Number(r.veo_user_id),
    occupationId: String(r.occupation_id),
    occupationName: String(r.occupation_name),
    categoryId: Number(r.category_id),
    city: String(r.city),
    examDate: String(r.exam_date),
    status: String(r.status),
    attempts: Number(r.attempts ?? 0),
    collectedCount: Number(r.collected_count ?? 0),
    lastError: str(r.last_error),
    lastCollectedAt: num(r.last_collected_at),
    nextRunAt: num(r.next_run_at),
    updatedAt: num(r.updated_at),
  };
}

function sanitizeSession(r: Record<string, unknown>): CollectedSessionRow | null {
  const row: CollectedSessionRow = {
    sessionId: str(r.sessionId) ?? "",
    token: str(r.token),
    centreName: str(r.centreName) ?? "",
    centreAddress: str(r.centreAddress),
    centreCity: str(r.centreCity),
    occupationId: str(r.occupationId),
    categoryId: num(r.categoryId),
    city: str(r.city),
    date: str(r.date),
    time: str(r.time),
    language: str(r.language),
    availableSeats: num(r.availableSeats),
    source: str(r.source),
    updatedAt: num(r.updatedAt),
  };
  if (!isCollectableSession(row)) return null;
  if (row.date && !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) return null;
  return row;
}

function sanitizeQueue(r: Record<string, unknown>): CollectQueueMirrorRow | null {
  const occupationId = str(r.occupationId);
  const occupationName = str(r.occupationName);
  const city = str(r.city);
  const examDate = str(r.examDate);
  if (!occupationId || !occupationName || !city || !examDate) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(examDate)) return null;
  return {
    veoUserId: num(r.veoUserId) ?? 0,
    occupationId,
    occupationName,
    categoryId: num(r.categoryId) ?? 0,
    city,
    examDate,
    status: str(r.status) ?? "pending",
    attempts: num(r.attempts) ?? 0,
    collectedCount: num(r.collectedCount) ?? 0,
    lastError: str(r.lastError),
    lastCollectedAt: num(r.lastCollectedAt),
    nextRunAt: num(r.nextRunAt),
    updatedAt: num(r.updatedAt),
  };
}

// Process-wide singleton; failures must never break booking/search,
// so callers wrap in tryCollectDb().
let singleton: CollectDb | null = null;
export function getCollectDb(): CollectDb {
  if (!singleton) {
    singleton = new CollectDb();
    const c = singleton.counts();
    console.log(
      `[collect-db] path=${singleton.path} file=${basename(singleton.path)} sessions=${c.sessions} queue=${c.queue}`,
    );
  }
  return singleton;
}

export function tryCollectDb<T>(fn: (db: CollectDb) => T): T | null {
  try {
    return fn(getCollectDb());
  } catch (e) {
    console.log(
      `[collect-db] unavailable: ${e instanceof Error ? e.message : "unknown error"}`,
    );
    return null;
  }
}
