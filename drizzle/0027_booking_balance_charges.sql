ALTER TABLE exam_bookings ADD COLUMN balance_flow TEXT NOT NULL DEFAULT 'booking';
--> statement-breakpoint
CREATE TABLE booking_balance_charges (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  user_id integer NOT NULL,
  reservation_id text NOT NULL,
  flow text NOT NULL,
  amount integer NOT NULL,
  balance_after integer,
  transaction_id integer,
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX booking_balance_charges_unique_idx ON booking_balance_charges (user_id, reservation_id, flow);
