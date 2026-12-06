-- Pacco Qiwa credentials (Pacco Flow A + B): saved Qiwa labour accounts
-- with their Bearer token and AES-GCM-encrypted password, so an expired
-- token can be rebooted (fresh OTP, same saved password) without asking
-- the operator for the password again. Passwords and tokens are never
-- returned to the client.
CREATE TABLE qiwa_credentials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  email TEXT NOT NULL,
  password_enc TEXT NOT NULL,
  token TEXT,
  status TEXT NOT NULL DEFAULT 'Active',
  name TEXT NOT NULL DEFAULT '',
  passport_no TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  token_expires_at INTEGER,
  last_login_at INTEGER,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX qiwa_credentials_user_email ON qiwa_credentials(user_id, email);
--> statement-breakpoint
-- Pending Pacco login: one per VEO user, holding the encrypted password
-- between POST /sessions/login (OTP sent) and POST /sessions/otp
-- (code verified). Cleared as soon as the code is verified, the session
-- expires (120s), or the operator signs out — same pattern as
-- qiwa_real_sessions.
CREATE TABLE pacco_pending_logins (
  user_id INTEGER PRIMARY KEY,
  email TEXT NOT NULL,
  password_enc TEXT NOT NULL,
  expires_at INTEGER,
  created_at INTEGER NOT NULL
);
