-- Zip SVP registration method (2026-12-14): Step 2 experience /
-- institute + operator reference on registrations.
ALTER TABLE registrations ADD COLUMN experience TEXT NOT NULL DEFAULT '';
ALTER TABLE registrations ADD COLUMN institute TEXT NOT NULL DEFAULT '';
ALTER TABLE registrations ADD COLUMN reference TEXT NOT NULL DEFAULT '';
