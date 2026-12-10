-- Center Finder resolved-session cache (t2hub-style).
--
-- HOW t2hub DOES IT (proven from their Find Exam Center page source,
-- 2026-12-10): categories from their PACC occupations API, cities/dates
-- from Qiwa available_dates, centres from PACC sites, and sessions with
-- seats/time from THEIR OWN DB CACHE via pacc-exam-sessions. The cache
-- is filled by "Fix Search", which runs the real session matching
-- server-side against PACC with a master token.
--
-- WHAT VEO CAN PROVE READ-ONLY (Pacco source, ExamBookingController +
-- ExamAvailabilityController + ReservedExamBookingController): the ONLY
-- mechanism that resolves a Bangladesh dated session into centre name +
-- time + seats is creating a REAL reservation (POST exam_reservations,
-- then reading test_center / exam_session from the response) or a
-- temporary seat hold (POST temporary_seats -> assigned id -> GET
-- exam_sessions/{id}). A single GET exam_sessions/{hash-placeholder-id}
-- is unproven — the hash id is only ever used as a POST input, never
-- as a GET target. VEO's Fix Search therefore NEVER posts a
-- reservation or a temp hold. It resolves only what read-only GETs can
-- prove:
--   1. the dated sessions list itself (non-load-balancer sessions
--      carry test_center + time + seats) — source "live_list";
--   2. this account's own reservations (GET exam_reservations), which
--      carry test_center + time + seats for sessions it already
--      booked — source "own_reservation", matched 1:1 by city+date
--      (ambiguous when several placeholders share a date+city);
--   3. VEO's own exam_bookings rows — source "own_booking", same 1:1
--      rule.
-- Anything else stays resolved=0 ("unresolved") — the row keeps only
-- what the dated list itself gave (nothing at all for load-balancer
-- placeholders) and never invents the missing pieces.
-- Centres for the city come from Qiwa's PUBLIC test-centers list
-- (name/address/city only, no date-wise seats) and are shown as a
-- city list, never as dated availability.
-- resolved_at is the last CHECK time for the row (t2hub's last_run);
-- rows older than 3h are stale and re-checked on the next read.
CREATE TABLE center_finder_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  veo_user_id INTEGER NOT NULL,
  credential_id INTEGER NOT NULL,
  category_id INTEGER NOT NULL,
  occupation_id TEXT,
  city TEXT NOT NULL,
  exam_date TEXT NOT NULL,
  session_id TEXT NOT NULL,
  center_id TEXT,
  center_name TEXT,
  center_address TEXT,
  center_city TEXT,
  exam_time TEXT,
  start_at TEXT,
  available_seats INTEGER,
  resolved INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'unresolved',
  reservation_id TEXT,
  resolved_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX center_finder_sessions_combo_idx ON center_finder_sessions(veo_user_id, credential_id, category_id, city, exam_date, session_id);
--> statement-breakpoint
CREATE INDEX center_finder_sessions_lookup_idx ON center_finder_sessions(veo_user_id, credential_id, category_id, city, exam_date);
