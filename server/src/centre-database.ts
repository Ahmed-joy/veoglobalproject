// Imported centre database (2026-12-14).
//
// Learned centre rows from the operator's other-server SQL export
// (exam_sessions + test_centers tables only; no credential/user
// tables were read). Committed as centre-database-import.json and
// upserted idempotently on every server start, so learned centres
// survive Railway redeploys even before a Volume is attached.
// Rows are labelled source='imported_database' honestly; live
// reveals learned later keep their own source and are never
// overwritten with older imported data for the same session.

import data from "./centre-database-import.json";

export type ImportedCentre = {
  centerId: string | null;
  name: string;
  address: string | null;
  city: string | null;
  countryCode: string;
  latitude: string | null;
  longitude: string | null;
};

export type ImportedSession = {
  session: string;
  token: string | null;
  occupationId: string | null;
  categoryId: number | null;
  city: string | null;
  testCenterName: string;
  date: string | null;
  time: string | null;
};

export const IMPORTED_CENTRES = data.testCenters as ImportedCentre[];
export const IMPORTED_SESSIONS = data.examSessions as ImportedSession[];

// Minimal raw-sqlite surface (bun:sqlite Database) so this module
// stays testable without drizzle.
export type RawSqlite = {
  query: (sql: string) => {
    get: (...args: unknown[]) => unknown;
    all: (...args: unknown[]) => unknown[];
  };
  prepare: (sql: string) => { run: (...args: unknown[]) => unknown };
};

export function importCentreDatabase(sqlite: RawSqlite): {
  centres: number;
  sessions: number;
} {
  let centres = 0;
  for (const c of IMPORTED_CENTRES) {
    if (!c.name) continue;
    const existing = sqlite
      .query(
        "SELECT id FROM test_centers WHERE lower(name)=lower(?) AND lower(coalesce(city,''))=lower(coalesce(?,'') )",
      )
      .get(c.name, c.city) as { id: number } | null;
    if (existing) continue;
    sqlite
      .prepare(
        "INSERT INTO test_centers (center_id,name,address,city,country_code,latitude,longitude) VALUES (?,?,?,?,?,?,?)",
      )
      .run(
        c.centerId,
        c.name,
        c.address,
        c.city,
        c.countryCode || "BD",
        c.latitude ? Number(c.latitude) : null,
        c.longitude ? Number(c.longitude) : null,
      );
    centres++;
  }

  let sessions = 0;
  for (const s of IMPORTED_SESSIONS) {
    if (!s.session || !s.testCenterName) continue;
    // Dedup by session+date+centre; never overwrite a row learned
    // live in VEO (source null / verified_import / reveal).
    const existing = sqlite
      .query(
        "SELECT id, source FROM exam_sessions WHERE session=? AND coalesce(date,'')=coalesce(?,'') AND lower(coalesce(test_center_name,''))=lower(?)",
      )
      .get(s.session, s.date, s.testCenterName) as {
      id: number;
      source: string | null;
    } | null;
    if (existing) continue;
    const centre = sqlite
      .query(
        "SELECT id FROM test_centers WHERE lower(name)=lower(?) ORDER BY CASE WHEN lower(coalesce(city,''))=lower(coalesce(?,'') ) THEN 0 ELSE 1 END LIMIT 1",
      )
      .get(s.testCenterName, s.city) as { id: number } | null;
    sqlite
      .prepare(
        "INSERT INTO exam_sessions (session,token,test_center_id,test_center_name,occupation_id,category_id,city,date,time,source) VALUES (?,?,?,?,?,?,?,?,?,'imported_database')",
      )
      .run(
        s.session,
        s.token,
        centre?.id ?? null,
        s.testCenterName,
        s.occupationId,
        s.categoryId,
        s.city,
        s.date,
        s.time,
      );
    sessions++;
  }
  return { centres, sessions };
}
