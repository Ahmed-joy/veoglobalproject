-- SVP Reservation fee is 150 BDT (user live test 2026-12-17:
-- agent balance 100 still opened Booking because the old catalogue
-- value was 100). Update only the old catalogue-priced row; an
-- admin-custom price (anything other than 100) is preserved.
UPDATE price_items
SET price = 150
WHERE price = 100
  AND lower(replace(replace(trim(service), '-', ' '), '_', ' ')) = 'svp reservation';
