# Pacco Qiwa Login System — implemented in VEO GLOBAL

Pacco's own Qiwa login system (from `~/workspace/pacco-project/`, the
Laravel project the user sent) is now built into the Railway staging
copy, server-side, in the Takamol Entry Qiwa login panel. The existing
real-Qiwa (`qiwaRealLogin`) and SVP-panel (`qiwaSvpLogin`) logins are
untouched and still work as fallback. **Nothing was pushed to GitHub —
implementation and local verification only.**

## What Pacco's system is (from the real code)

- **Flow A — add a credential:** `POST /api/v1/sessions/login`
  `{user:{login, password, otp_method:"email"}}` sends the OTP,
  `POST /api/v1/sessions/otp` `{user:{login, password, otp_attempt}}`
  verifies it and returns the Bearer token (`access` /
  `access_payload.access` / `token`). The token + password are saved on
  a credential row; the profile (name / passport / phone) is synced
  from `GET /api/v1/individual_labor_space/profile`.
- **Flow B — reboot:** the saved password is decrypted and
  `POST /sessions/login` is called again for a fresh OTP.
- **Flow C — DakBox auto-OTP:** for `@dakbox.net` mailboxes the code is
  read from the inbox (`POST dakbox.net/get_messages`, CSRF `_token`
  scraped from the DakBox homepage) instead of typed.
- Pacco sends **no `fe_app`, no `recaptcha_response`**, and it **does**
  send `x-tenant-name: svp-international`. There is no `/auth/refresh`
  and no `/sessions/resend_otp` in Pacco — a dead token is renewed by a
  full re-login, and "resend" is a fresh `/sessions/login`.

## What was added

### Database — `drizzle/0006_add_qiwa_credentials.sql` (+ journal entry)
- `qiwa_credentials`: `id, user_id, email, password_enc (AES-GCM),
  token, status (Active/Expired), name, passport_no, phone,
  token_expires_at (from the token's JWT exp), last_login_at,
  created_at`. Unique per `(user_id, email)`.
- `pacco_pending_logins`: one row per VEO user holding the encrypted
  password between login and OTP verify. Cleared on verify, expiry
  (120 s), or sign-out — same pattern as `qiwa_real_sessions`.
- Schema in `server/src/schema.ts`: `qiwaCredentials`,
  `paccoPendingLogins`.

### Server — `server/src/actions.ts` (new helpers + 8 actions)
- `paccoCallApi`: PACC calls with `x-tenant-name`, 120 s timeout,
  3× retry on connection failure only (like Pacco's `retry(3, 1000)`).
- `paccoCredKey` / `paccoEncryptPassword` / `paccoDecryptPassword`:
  AES-GCM-256. Key comes from env `QIWA_CRED_KEY` (base64, 32 bytes)
  when set; otherwise one is generated once and kept in the `settings`
  table (see caveat below).
- `paccoTokenExp`: token expiry from the JWT `exp` claim (base64url
  aware), like Pacco's `Credential::isTokenExpired`.
- `paccoDakBoxToken` / `paccoDakBoxOtp`: Flow C, up to 12 tries 5 s
  apart, PACC mail only (from `pacc.sa` / subject Two-Factor /
  verification), 6-digit code.
- Actions: `paccoQiwaLogin`, `paccoQiwaOtp`, `paccoQiwaReboot`,
  `paccoQiwaLogout` (clears the saved token, no PACC call — Pacco has
  no logout endpoint), `paccoQiwaList` (never returns password/token),
  `paccoQiwaDelete`, `paccoQiwaTokenValid` (live probe
  `GET /individual_labor_space/occupations?per_page=1`), and
  `paccoQiwaMasterRefresh` (Flow C, `@dakbox.net` only).
- Passwords are never logged (server log redacts token/password/otp
  keys) and never returned to the client.

### Client — `client/src/App.tsx` (Takamol Entry only)
- `QiwaLoginPanel`: Sign in now tries **Pacco first**, then the real
  Qiwa API, then the SVP panel API. A Pacco 401 stops the chain (wrong
  credentials — Pacco knows real Qiwa labor accounts, so no point
  burning attempts on the other APIs); 429 / unreachable / 5xx falls
  through. OTP step verifies with `paccoQiwaOtp`; on success the real
  name + passport from Qiwa's profile replace the values guessed from
  the email, and the dashboard shows the existing logged-in state
  (Log out, Start Booking, Status row ID + Active badge, name +
  passport on one line). Resend in Pacco mode is a fresh
  `/sessions/login` (Pacco has no resend endpoint). The manual fallback
  buttons ("Send OTP via Qiwa" / "I already have the code" /
  "Open Yopmail inbox") are always visible, unchanged.
- Panel Log out does **not** clear the saved credential — the token
  stays in the Labor Listing for reuse. Clearing a saved token is the
  listing's own "Log out" button (`paccoQiwaLogout`).
- `LaborListing`: now server-backed. Each saved credential shows name,
  email, passport, last login, **Active/Expired** status, and buttons:
  Use this account, **Reboot** (expired — opens the panel's OTP step
  with a fresh code), **Auto-refresh** (expired `@dakbox.net` only —
  Flow C), **Check token** (live probe), **Log out**, **Delete**.
  Manual logins (code entered after a real Qiwa login, never verified
  by a server) still show underneath as "Manual" with only "Use this
  account" — they have no token to reboot.
- `GhostButton` gained a `disabled` prop (used while a row action runs).

## Deliberately skipped / left untouched
- **SVP Registration Qiwa home clone** (`QiwaHomeClone`): not rewired.
  It keeps the existing real-Qiwa → SVP-panel flow. Only the Takamol
  Entry panel was changed, as asked.
- **No DakBox credentials were needed or used**: the `_token` is
  scraped from the DakBox homepage at call time, exactly like Pacco —
  nothing secret is stored for it.
- `qiwaRealLogin` / `qiwaSvpLogin` / `qiwaRealOtp` / `qiwaRealResend` /
  `qiwaRealLogout` / `qiwaSvpLogout`: untouched, still the fallback.

## Caveats
- **Redeploy wipes the encryption key and the credentials** unless a
  Railway Volume is attached with `DATABASE_PATH` set — same as all
  SQLite data today. After a wipe, saved credentials must be re-added
  (their passwords can't be decrypted with the new key). Setting env
  `QIWA_CRED_KEY` (base64, 32 random bytes) on Railway keeps the key
  stable across redeploys, but the rows themselves still live in
  SQLite and still need the Volume.
- **A real-account login + OTP has not been driven yet.** Only the
  wrong-credentials path was tested live (below). The first real login
  must be tried by the user with his own Qiwa account.
- Flow C (DakBox auto-refresh) is implemented faithfully from Pacco's
  code but **not tested live** — it needs a real `@dakbox.net`
  credential with a real OTP mail, which was not available to test
  with. It is best-effort; Reboot with a manually entered code is the
  proven path if it fails.

## Local verification (2026-12-06, throwaway DB, server on port 3123)
- `bun install` (fresh checkout had no `node_modules`), `bun run
  build` clean, `bun run typecheck` clean (5 errors in the new code
  were found and fixed first — `noUncheckedIndexedAccess` on array
  indexes).
- Migration `0006_add_qiwa_credentials.sql` applied on first start;
  tables `qiwa_credentials` and `pacco_pending_logins` created.
- `paccoQiwaLogin` with `test@example.com` / dummy wrong password
  returned a **real 401 from PACC's own API in ~1.6 s**:
  `{"errors":{"unauthorized":{"en":"Invalid Email or Password."}}}`,
  surfaced as "Wrong email or password — no code was sent." No code
  was sent, no rows were created, and the dummy password appears
  **nowhere** in the server log.
- `paccoQiwaList` → `{"credentials":[]}`; `paccoQiwaOtp` with no
  pending login → honest 400 "No login in progress for this email…";
  `paccoQiwaReboot` / `paccoQiwaTokenValid` with a bad id → error
  "Credential not found."
- Client bundle contains the new panel code (`paccoQiwaLogin` present
  in `client/dist/assets/main-*.js`) and the built app serves.
- Test server stopped afterwards; the throwaway DB is in
  `/tmp/veo-pacco-test/` (ephemeral, not part of the project).
- No real user password was used in any test.
