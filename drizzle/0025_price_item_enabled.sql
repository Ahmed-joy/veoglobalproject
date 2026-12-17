ALTER TABLE price_items ADD COLUMN enabled INTEGER NOT NULL DEFAULT 1;
UPDATE price_items SET enabled = 0 WHERE lower(note) LIKE '%disabled%' OR lower(note) LIKE '%unavailable%' OR lower(note) LIKE '% off%' OR lower(note) = 'off';
