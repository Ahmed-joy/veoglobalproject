// Verified Test Centers seed + operator import (2026-12-13).
//
// Live problem: Railway redeploy wipes the learned exam_sessions DB,
// the scanner sees only load-balancer placeholders (0 named), and the
// probe/payment reveal is refused while reservation credit exists —
// so Verified Test Centers showed 0. The operator supplied his own
// Pacco verified-centers response to seed from, and can paste a fresh
// one any time the DB wipes. Rows are marked source='verified_import'
// and expire naturally via the usual future-date filter. Nothing here
// calls Qiwa, creates a reservation, or spends credit.

import { eq } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import * as schema from "./schema";

type Db = BunSQLiteDatabase<typeof schema>;

export type VerifiedImportRow = {
  numericSessionId: string;
  centerName: string;
  address: string | null;
  city: string;
  date: string;
  time: string | null;
  categoryId: number;
  occupationId: string | null;
  seats: number | null;
};

export type VerifiedImportRejection = { index: number; reason: string };

// Operator-supplied verified-centers response, 2026-12-13 22:27 +06
// (Load and Unload Worker, category 159, Dhaka). Seeded on server
// start if absent so cards show immediately after a deploy; the
// 22/24 Dec dates expire naturally through the future-date filter.
export const VERIFIED_SEED_SESSIONS: VerifiedImportRow[] = [
  {
    numericSessionId: "2368997",
    centerName: "Bangladesh German TTC",
    address: "Mirpur -2, Dhaka 1216, Bangladesh",
    city: "Dhaka",
    date: "2026-12-22",
    time: "02:00 PM",
    categoryId: 159,
    occupationId: null,
    seats: null,
  },
  {
    numericSessionId: "2401915",
    centerName: "Arkan Al-Taameer for professional classification - Dhaka",
    address:
      "Mohammad Ibrahim Bhuiya Tower, Kawla Bazar Road, Khilkhet, Dakhin Khan, Dhaka-1229",
    city: "Dhaka",
    date: "2026-12-24",
    time: "03:00 PM",
    categoryId: 159,
    occupationId: null,
    seats: null,
  },
];

const INVALID_CENTRE_NAMES = [
  "no name found",
  "unknown",
  "pending auto-reserve",
  "n/a",
  "test center unknown",
  "",
];

function validCentreName(name: string): boolean {
  return !INVALID_CENTRE_NAMES.includes(name.trim().toLowerCase());
}

function isRealIsoDate(s: string): boolean {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return (
    !Number.isNaN(d.getTime()) &&
    d.getUTCFullYear() === Number(m[1]) &&
    d.getUTCMonth() + 1 === Number(m[2]) &&
    d.getUTCDate() === Number(m[3])
  );
}

function str(v: unknown): string | null {
  if (typeof v === "string" && v.trim() !== "") return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}

function intOrNull(v: unknown): number | null {
  if (typeof v === "number" && Number.isInteger(v)) return v;
  if (typeof v === "string" && /^-?\d+$/.test(v.trim()))
    return Number(v.trim());
  return null;
}

// Parse a pasted verified-centers response. Accepts the exact Pacco
// shape {success, single_center_city, verified_sessions:[...]} or a
// bare array of the same rows. Every row is validated on its own:
// numeric session id, valid centre name, real future date, positive
// category_id, city present. Junk is rejected with a reason, never
// silently learned.
export function parseVerifiedCentersImport(
  input: unknown,
  today: string,
): { rows: VerifiedImportRow[]; rejected: VerifiedImportRejection[] } {
  let parsed: unknown = input;
  if (typeof input === "string") {
    try {
      parsed = JSON.parse(input);
    } catch {
      return {
        rows: [],
        rejected: [{ index: -1, reason: "not valid JSON" }],
      };
    }
  }
  const list: unknown[] | null = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object"
      ? (() => {
          const o = parsed as Record<string, unknown>;
          if (Array.isArray(o.verified_sessions)) return o.verified_sessions;
          if (Array.isArray(o.verifiedSessions)) return o.verifiedSessions;
          if (Array.isArray(o.centers)) return o.centers;
          return null;
        })()
      : null;
  if (!list) {
    return {
      rows: [],
      rejected: [
        {
          index: -1,
          reason:
            "no verified_sessions array found — paste the full verified-centers response",
        },
      ],
    };
  }
  const rows: VerifiedImportRow[] = [];
  const rejected: VerifiedImportRejection[] = [];
  list.forEach((item, index) => {
    if (!item || typeof item !== "object") {
      rejected.push({ index, reason: "row is not an object" });
      return;
    }
    const o = item as Record<string, unknown>;
    const numericSessionId =
      str(o.numeric_session_id) ??
      str(o.numericSessionId) ??
      str(o.sessionId) ??
      str(o.session_id) ??
      str(o.session);
    if (!numericSessionId || !/^\d+$/.test(numericSessionId)) {
      rejected.push({ index, reason: "numeric_session_id missing or not numeric" });
      return;
    }
    const centerName =
      str(o.test_center_name) ?? str(o.centerName) ?? str(o.center_name) ?? str(o.name);
    if (!centerName || !validCentreName(centerName)) {
      rejected.push({ index, reason: "test_center_name missing or not a real centre" });
      return;
    }
    const date = str(o.date);
    if (!date || !isRealIsoDate(date)) {
      rejected.push({ index, reason: "date missing or not YYYY-MM-DD" });
      return;
    }
    if (date < today) {
      rejected.push({ index, reason: `date ${date} is in the past` });
      return;
    }
    const categoryId = intOrNull(o.category_id ?? o.categoryId);
    if (categoryId === null || categoryId <= 0) {
      rejected.push({ index, reason: "category_id missing or not a positive number" });
      return;
    }
    const city = str(o.city) ?? str(o.centerCity) ?? str(o.center_city);
    if (!city) {
      rejected.push({ index, reason: "city missing" });
      return;
    }
    const seatsRaw = intOrNull(o.available_seats ?? o.availableSeats ?? o.seats);
    rows.push({
      numericSessionId,
      centerName,
      address: str(o.address) ?? str(o.centerAddress) ?? str(o.center_address),
      city,
      date,
      time: str(o.time),
      categoryId,
      occupationId: str(o.occupation_id) ?? str(o.occupationId),
      seats: seatsRaw !== null && seatsRaw > 0 ? seatsRaw : null,
    });
  });
  return { rows, rejected };
}

// Learn verified rows into the shared DB (test_centers by name+city,
// exam_sessions keyed by numeric session id, source verified_import).
// Synchronous (bun:sqlite) so server start can seed before listening.
// onlyIfAbsent (seed): never overwrite a fresher learned row.
export function learnVerifiedSessions(
  db: Db,
  rows: VerifiedImportRow[],
  opts: { onlyIfAbsent?: boolean } = {},
): number {
  let learned = 0;
  for (const row of rows) {
    const existingSession = db
      .select()
      .from(schema.examSessions)
      .where(eq(schema.examSessions.session, row.numericSessionId))
      .all()[0];
    if (existingSession && opts.onlyIfAbsent) continue;

    const centres = db
      .select()
      .from(schema.testCenters)
      .where(eq(schema.testCenters.name, row.centerName))
      .all();
    const centre =
      centres.find(
        (c) =>
          !c.city || c.city.trim().toLowerCase() === row.city.toLowerCase(),
      ) ?? centres[0];
    let testCenterId: number | null = centre?.id ?? null;
    if (centre) {
      db.update(schema.testCenters)
        .set({
          address: row.address ?? centre.address,
          city: centre.city || row.city,
        })
        .where(eq(schema.testCenters.id, centre.id))
        .run();
    } else {
      const inserted = db
        .insert(schema.testCenters)
        .values({
          centerId: null,
          name: row.centerName,
          address: row.address ?? "",
          city: row.city,
        })
        .returning()
        .all();
      testCenterId = inserted[0]?.id ?? null;
    }

    const values = {
      session: row.numericSessionId,
      testCenterId,
      testCenterName: row.centerName,
      occupationId: row.occupationId ?? existingSession?.occupationId ?? null,
      categoryId: row.categoryId,
      city: row.city,
      date: row.date,
      time: row.time ?? existingSession?.time ?? null,
      availableSeats: row.seats ?? existingSession?.availableSeats ?? null,
      source: "verified_import",
    };
    if (existingSession) {
      db.update(schema.examSessions)
        .set(values)
        .where(eq(schema.examSessions.id, existingSession.id))
        .run();
    } else {
      db.insert(schema.examSessions).values(values).run();
    }
    learned++;
  }
  return learned;
}

// Seed on server start: idempotent, keyed by numeric session id.
export function seedVerifiedSessions(db: Db): number {
  return learnVerifiedSessions(db, VERIFIED_SEED_SESSIONS, {
    onlyIfAbsent: true,
  });
}
