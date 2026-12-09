-- Full Qiwa registration run (Takamol model) on the SVP Registration list.
--
-- The list entry now carries the whole registration payload (name parts,
-- date of birth, sex, passport expiry, phone, education, residence) and
-- the run state: run_state tracks the Make Registration run (idle, ready,
-- validating, blocked, awaiting_otp, success, failed), run_detail carries
-- the plain-words reason when a run is blocked or failed, current_step is
-- the 1-7 Takamol step the run reached, and password_enc holds the
-- candidate's Qiwa password AES-GCM encrypted with the same server key
-- as the saved Qiwa credentials (never returned to the client).
-- registration_events is the run board: one row per step event.
ALTER TABLE registrations ADD COLUMN first_name TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE registrations ADD COLUMN last_name TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE registrations ADD COLUMN dob TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE registrations ADD COLUMN sex TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE registrations ADD COLUMN passport_expiry TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE registrations ADD COLUMN phone TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE registrations ADD COLUMN education TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE registrations ADD COLUMN residence TEXT NOT NULL DEFAULT 'Bangladesh';
--> statement-breakpoint
ALTER TABLE registrations ADD COLUMN password_enc TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE registrations ADD COLUMN run_state TEXT NOT NULL DEFAULT 'idle';
--> statement-breakpoint
ALTER TABLE registrations ADD COLUMN run_detail TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE registrations ADD COLUMN current_step INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE registrations ADD COLUMN takamol_entry_created INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE registrations ADD COLUMN nid TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE registrations ADD COLUMN mobile TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE registration_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  registration_id INTEGER NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
  step INTEGER NOT NULL DEFAULT 0,
  event TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMP
);
--> statement-breakpoint
CREATE INDEX registration_events_reg_idx ON registration_events(registration_id);
