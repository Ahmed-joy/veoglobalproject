ALTER TABLE users ADD COLUMN parent_agent_id integer;
--> statement-breakpoint
CREATE TABLE sub_agent_transfers (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  parent_agent_id integer NOT NULL,
  sub_agent_id integer NOT NULL,
  amount integer NOT NULL,
  note text DEFAULT '' NOT NULL,
  parent_balance_after integer NOT NULL,
  sub_agent_balance_after integer NOT NULL,
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX sub_agent_transfers_parent_idx ON sub_agent_transfers (parent_agent_id);
--> statement-breakpoint
CREATE INDEX sub_agent_transfers_sub_idx ON sub_agent_transfers (sub_agent_id);
--> statement-breakpoint
CREATE INDEX users_parent_agent_idx ON users (parent_agent_id);
