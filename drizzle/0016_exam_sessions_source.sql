-- Verified-centre seed/import (2026-12-13): mark how an exam_sessions
-- row was learned. 'verified_import' = operator-seeded/pasted
-- verified-centers rows; NULL = scanner/probe/booking learning.
ALTER TABLE exam_sessions ADD COLUMN source TEXT;
