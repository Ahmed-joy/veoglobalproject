-- All-session backend collect queue (2026-12-16): every
-- occupation/city/date Qiwa available-dates proves, small phase
-- first then all. Live rows land in exam_sessions with
-- source=admin_centre_store, search_city, language, seats and
-- updated_at provenance. Queue counters expose expected/saved/
-- missing so incomplete combos retry instead of disappearing.
CREATE TABLE session_collect_queue (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  occupation_id text NOT NULL,
  occupation_name text NOT NULL,
  category_id integer NOT NULL,
  city text NOT NULL,
  exam_date text NOT NULL,
  phase integer NOT NULL DEFAULT 2,
  priority integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  expected_count integer NOT NULL DEFAULT 0,
  saved_count integer NOT NULL DEFAULT 0,
  missing_count integer NOT NULL DEFAULT 0,
  last_error text NOT NULL DEFAULT '',
  next_run_at integer,
  collected_at integer,
  created_at integer NOT NULL,
  updated_at integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX session_collect_queue_combo_idx ON session_collect_queue (occupation_id, city, exam_date);
--> statement-breakpoint
CREATE INDEX session_collect_queue_due_idx ON session_collect_queue (status, phase, priority, next_run_at);
--> statement-breakpoint
CREATE INDEX session_collect_queue_search_idx ON session_collect_queue (occupation_id, city, exam_date);
