-- t2hub-like centre collect queue (2026-12-14): scanner walks
-- occupation x city x date combos slowly; each run live-resolves
-- centre/time/seats into exam_sessions (updated_at = collect
-- time) so Fix Search can answer instantly from DB.
CREATE TABLE centre_collect_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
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
  created_at INTEGER,
  updated_at INTEGER
);
--> statement-breakpoint
CREATE UNIQUE INDEX centre_collect_queue_combo_idx ON centre_collect_queue(veo_user_id, occupation_id, city, exam_date);
--> statement-breakpoint
CREATE INDEX centre_collect_queue_status_idx ON centre_collect_queue(veo_user_id, status, next_run_at);
