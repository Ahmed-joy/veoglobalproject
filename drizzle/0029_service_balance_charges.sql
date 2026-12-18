CREATE TABLE service_balance_charges (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  user_id integer NOT NULL,
  service_key text NOT NULL,
  service text NOT NULL,
  charge_key text NOT NULL,
  amount integer NOT NULL,
  balance_after integer,
  transaction_id integer,
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX service_balance_charges_unique_idx ON service_balance_charges (user_id, service_key, charge_key);
