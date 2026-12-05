CREATE TABLE svp_sessions (
  user_id INTEGER PRIMARY KEY,
  pending_token TEXT,
  token TEXT,
  login_email TEXT,
  updated_at INTEGER NOT NULL
);
