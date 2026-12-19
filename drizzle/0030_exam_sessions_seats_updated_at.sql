-- Seat-count observation time, separate from exam_sessions.updated_at.
-- A centre/mapping re-learn bumps updated_at; without this column it
-- also made an old available_seats count look fresh, so loaded rows
-- kept showing the load-time seat count after seats dropped on Qiwa.
-- Backfill from updated_at (best known observation time); display
-- hides seat counts older than 30 minutes as stale/unknown.
ALTER TABLE exam_sessions ADD COLUMN seats_updated_at INTEGER;
--> statement-breakpoint
UPDATE exam_sessions SET seats_updated_at = updated_at WHERE available_seats IS NOT NULL;
