-- Persistent per-credential probe-reservation block (2026-12-13 fix).
--
-- Live lesson: the first real probe (reservation 6577569) could not be
-- released by the bare DELETE copied from Pacco's dead
-- resolveAndSaveTestCenter function — Qiwa answered 404 and an unpaid
-- reservation may have remained on the account. Pacco's real release
-- is POST /exam_reservations/{id}/cancel; DELETE is only a fallback.
--
-- If a probe reservation cannot be CONFIRMED released (cancel 2xx, or
-- a reservations-list check showing it gone/cancelled), VEO records
-- the block here and refuses further probes for that credential —
-- in Exam Booking resolve and in Fix Search — until the operator
-- cleans it up (the "Cancel probe reservation" button, or confirming
-- they cancelled it on Qiwa), or a list check shows it gone
-- (auto-clear). One active (uncleared) block per user + credential.
-- reservation_id may be "unknown" when Qiwa never answered the probe
-- POST, so VEO cannot tell whether a reservation was created; such a
-- block never auto-clears, only the operator can clear it.
CREATE TABLE probe_reservation_blocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  veo_user_id INTEGER NOT NULL,
  credential_id INTEGER NOT NULL,
  reservation_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  cleared_at INTEGER,
  clear_reason TEXT
);
--> statement-breakpoint
CREATE UNIQUE INDEX probe_reservation_blocks_active_idx ON probe_reservation_blocks(veo_user_id, credential_id) WHERE cleared_at IS NULL;
--> statement-breakpoint
CREATE INDEX probe_reservation_blocks_lookup_idx ON probe_reservation_blocks(veo_user_id, credential_id, cleared_at);
