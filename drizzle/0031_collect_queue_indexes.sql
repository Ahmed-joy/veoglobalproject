CREATE INDEX IF NOT EXISTS idx_session_collect_queue_claim ON session_collect_queue (phase, priority, exam_date);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_session_collect_queue_due ON session_collect_queue (status, next_run_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_exam_sessions_source_date ON exam_sessions (source, date);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_exam_sessions_session ON exam_sessions (session);
