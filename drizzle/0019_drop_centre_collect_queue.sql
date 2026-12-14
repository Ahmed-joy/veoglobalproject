-- Collect system removed (2026-12-14, user direction): drop the
-- centre collect queue table created by migration 0018.
DROP TABLE IF EXISTS centre_collect_queue;
