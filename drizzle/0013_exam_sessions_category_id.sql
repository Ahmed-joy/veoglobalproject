-- Pacco's shared exam_sessions database carries category_id alongside
-- occupation_id; verified-centre lookup matches either one. VEO's
-- rebuilt centre/session core learns and reuses rows the same way.
ALTER TABLE exam_sessions ADD COLUMN category_id INTEGER;
--> statement-breakpoint
CREATE INDEX exam_sessions_category_id ON exam_sessions(category_id);
--> statement-breakpoint
CREATE INDEX exam_sessions_category_city_date ON exam_sessions(category_id, city, date);
