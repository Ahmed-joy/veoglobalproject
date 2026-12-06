-- Exam booking tables, translated from the Pacco MySQL schema
-- (workspace/pacco-project/pacco-schema.sql) into SQLite.
--
-- MySQL -> SQLite mapping:
--   BIGINT UNSIGNED AUTO_INCREMENT -> INTEGER PRIMARY KEY AUTOINCREMENT
--   DECIMAL(10,2) / DECIMAL(10,7) -> REAL (amount, latitude, longitude)
--   ENUM('...')                    -> TEXT (allowed values kept in comments
--                                     and in the drizzle schema)
--   DATE                           -> TEXT, ISO 'YYYY-MM-DD'
--   TIMESTAMP                      -> INTEGER (epoch ms, drizzle timestamp_ms)
--   ENGINE / CHARSET               -> dropped
-- Foreign keys are adapted to VEO: exam_bookings.veo_user_id and
-- reschedule_pending.veo_user_id reference VEO's users(id) (Pacco's
-- user_id), credential_id references qiwa_credentials(id) from 0006.
-- card_id is a plain nullable INTEGER with no foreign key: VEO has no
-- Pacco-style card system yet (its cards table holds label/last4 only).
-- exam_sessions.test_center_id is likewise plain (Pacco's own schema has
-- no FK on it either). Credit / reseller / notification / announcement
-- tables are deliberately NOT created here — exam booking tables only.
CREATE TABLE occupations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pacc_id TEXT,
  name TEXT NOT NULL,
  category_id INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX occupations_pacc_id ON occupations(pacc_id);
--> statement-breakpoint
CREATE TABLE occupation_cities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  occupation_id INTEGER NOT NULL REFERENCES occupations(id),
  city TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX occupation_cities_occupation_id ON occupation_cities(occupation_id);
--> statement-breakpoint
CREATE TABLE occupation_languages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL,
  prometric_code TEXT,
  language_name TEXT,
  language_code TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX occupation_languages_category_id ON occupation_languages(category_id);
--> statement-breakpoint
CREATE TABLE test_centers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  center_id TEXT,
  name TEXT NOT NULL,
  address TEXT,
  city TEXT,
  country_code TEXT NOT NULL DEFAULT 'BD',
  phone TEXT,
  email TEXT,
  latitude REAL,
  longitude REAL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX test_centers_center_id ON test_centers(center_id);
--> statement-breakpoint
CREATE INDEX test_centers_city ON test_centers(city);
--> statement-breakpoint
CREATE INDEX test_centers_name ON test_centers(name);
--> statement-breakpoint
CREATE TABLE exam_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session TEXT NOT NULL,
  token TEXT,
  test_center_id INTEGER,
  test_center_name TEXT,
  occupation_id TEXT,
  city TEXT,
  date TEXT,
  time TEXT,
  language TEXT,
  available_seats INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX exam_sessions_session ON exam_sessions(session);
--> statement-breakpoint
CREATE INDEX exam_sessions_token ON exam_sessions(token);
--> statement-breakpoint
CREATE INDEX exam_sessions_date ON exam_sessions(date);
--> statement-breakpoint
CREATE INDEX exam_sessions_test_center_id ON exam_sessions(test_center_id);
--> statement-breakpoint
-- exam_bookings: booking_id is the reservation id on the PACC side.
-- payment_status: pending | paid | failed | cancelled.
CREATE TABLE exam_bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  veo_user_id INTEGER NOT NULL REFERENCES users(id),
  credential_id INTEGER REFERENCES qiwa_credentials(id) ON DELETE SET NULL,
  booking_id TEXT,
  checkout_id TEXT,
  occupation TEXT,
  city TEXT,
  available_date TEXT,
  exam_language TEXT,
  exam_session TEXT,
  test_center_id TEXT,
  test_center_name TEXT,
  test_center_address TEXT,
  test_center_city TEXT,
  exam_time TEXT,
  available_seats INTEGER,
  verification_code TEXT,
  card_id INTEGER,
  payment_status TEXT NOT NULL DEFAULT 'pending',
  amount REAL,
  notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX exam_bookings_veo_user_id ON exam_bookings(veo_user_id);
--> statement-breakpoint
CREATE INDEX exam_bookings_credential_id ON exam_bookings(credential_id);
--> statement-breakpoint
CREATE INDEX exam_bookings_booking_id ON exam_bookings(booking_id);
--> statement-breakpoint
CREATE INDEX exam_bookings_payment_status ON exam_bookings(payment_status);
--> statement-breakpoint
CREATE INDEX exam_bookings_available_date ON exam_bookings(available_date);
--> statement-breakpoint
-- reschedule_pending: status pending | confirmed.
CREATE TABLE reschedule_pending (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  veo_user_id INTEGER NOT NULL REFERENCES users(id),
  reservation_id TEXT NOT NULL,
  old_session_id TEXT,
  new_session_id TEXT,
  language_code TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX reschedule_pending_user_reservation ON reschedule_pending(veo_user_id, reservation_id);
