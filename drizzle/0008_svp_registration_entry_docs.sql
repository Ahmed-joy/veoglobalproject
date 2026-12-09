-- SVP Registration list columns (Takamol-style list page).
--
-- The list shows, per registration, how the entry was made (Entry),
-- whether the passport doc and picture doc are attached, and the OCR
-- result (Status: Success / Failed). Existing rows default to OCR
-- entries with a successful OCR result and no docs attached yet.
ALTER TABLE registrations ADD COLUMN entry_source TEXT NOT NULL DEFAULT 'OCR';
--> statement-breakpoint
ALTER TABLE registrations ADD COLUMN passport_doc_url TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE registrations ADD COLUMN picture_doc_url TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE registrations ADD COLUMN ocr_status TEXT NOT NULL DEFAULT 'success';
