CREATE TABLE qiwa_real_sessions (
  user_id INTEGER PRIMARY KEY,
  login_email TEXT,
  login_password TEXT,
  token TEXT,
  role TEXT NOT NULL DEFAULT 'labor',
  expires_at INTEGER,
  updated_at INTEGER NOT NULL
);
