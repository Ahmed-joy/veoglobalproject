# Credential fix — Qiwa accounts were not being saved

## Root cause (confirmed from the code)

The Pacco login path was the ONLY path that saved a credential
(`paccoQiwaOtp` → `paccoSaveCredential` → `qiwa_credentials` row). The
other two ways of signing in never saved anything, and the manual path
never even called the server:

1. **Manual path — the one the user hits (main bug).**
   `client/src/App.tsx`, `QiwaLoginPanel.verifyOtp` (~L2003 before the
   fix): `if (manualOtp) { onLoginSuccess?.(...); setStep("dashboard"); }`
   — it accepted ANY 6-digit code locally, with zero server call, and
   showed the dashboard as if signed in. The account went only to
   browser localStorage (`veo-labor-accounts`) as a "Manual" entry — no
   `qiwa_credentials` row, no token. The SVP Registration clone did the
   same (`QiwaHomeClone.verifyOtp`, ~L3279, via
   `saveLaborAccountLocal`). This is the normal journey: Pacco login
   fails (401 / reCAPTCHA demanded) → the operator clicks "I already
   have the code" → fake success → Labor Listing server section stays
   empty → Exam Booking step 1 says "No Qiwa account saved yet".
2. **Real-Qiwa-API path.** `server/src/actions.ts`, `qiwaRealOtp`:
   verified the code for real and stored the Bearer token in
   `qiwa_real_sessions` only — never created a `qiwa_credentials` row.
   The client then saved only a localStorage manual entry.
3. **SVP-panel path.** `qiwaSvpOtp`: same — token in `svp_sessions`
   only, no credential row. (Left as-is on purpose: the SVP token is
   NOT a PACC token, so saving it as a credential would hand booking a
   token that fails every PACC call.)

## What changed

### Server — `server/src/actions.ts`
- **NEW `paccoQiwaManualOtp`** (~L2561): verifies a code the operator
  got from the real Qiwa site against Qiwa for real — `POST
  /sessions/otp`. Attempt 1 uses Pacco's plain body
  `{user:{login, password, otp_attempt}}`; if refused, attempt 2
  retries once with `fe_app:"legislator"` (the way the real site
  issues codes). On success it encrypts the password, syncs the
  profile, and saves the credential via `paccoSaveCredential` — exactly
  like `paccoQiwaOtp`. On failure it returns Qiwa's real error and
  saves nothing. Password is used once, never logged, never returned.
- **`qiwaRealOtp`**: on success it now also saves the credential
  (encrypt password → profile → `paccoSaveCredential`) BEFORE the
  pending password is cleared, and returns `credentialId` / `name` /
  `passport`. A save failure leaves the pending login intact so the
  operator can retry the same code.

### Client — `client/src/App.tsx`
- **Takamol Entry panel (`QiwaLoginPanel.verifyOtp`, ~L2010):** the
  manual branch now calls `paccoQiwaManualOtp`; on success it saves
  (`savedOnServer: true`), refreshes the Labor Listing immediately
  (`onCredentialsChanged`), and opens the dashboard. A wrong code
  stays on the OTP step with Qiwa's real error. The real-Qiwa branch
  now also marks the login saved and refreshes the listing.
- **SVP Registration clone (`QiwaHomeClone.verifyOtp`, ~L3359):** same
  manual-verify fix; on success the credential is saved server-side.
- **"Continue without saving"** (both panels, manual mode only): an
  explicit opt-in ghost button that views the dashboard WITHOUT
  verifying the code or saving anything. It is never the default, and
  the dashboard says plainly the account was not verified and is not
  saved and cannot be used for booking.
- OTP-step and dashboard texts updated everywhere to say the code is
  checked against Qiwa and the account is saved on success; the old
  "This code is not verified" wording is gone except for the explicit
  unsaved view.

## What did NOT change
- Login order is untouched: Pacco first, then real Qiwa API, then SVP
  panel, then the manual buttons (always visible).
- Passwords are never logged or returned; pending passwords live
  server-side only and are cleared after verify/logout.
- `paccoQiwaLogin` / `paccoQiwaOtp` / `paccoQiwaReboot` / list /
  delete / token-check are untouched.

## Verification (throwaway DB, no real credentials)
- `bun run build` clean, `bun run typecheck` clean; client bundle
  `main-dv5tsb1j.js`.
- Live server test on a throwaway DB (test server stopped, DB deleted):
  - `paccoQiwaLogin` wrong credentials → real PACC 401, no row.
  - `paccoQiwaOtp` with no pending login → honest 400, no row.
  - NEW `paccoQiwaManualOtp` with dummy email/password/code → real
    PACC 401 "Wrong or expired code", no row (proves the manual path
    now really calls Qiwa and rejects bad codes instead of accepting
    anything).
  - `qiwaRealOtp` with no pending login → honest 400, with the new
    `credentialId`/`name`/`passport` fields present.
  - `paccoQiwaList` → empty; DB check: 0 rows in `qiwa_credentials`,
    0 pending rows.

## Still needs a real-account test (live site, after push)
A full success path — real Qiwa email + password + real 6-digit code
through the manual button, then the Labor Listing showing the account
Active — needs the user's own Qiwa account. That test also settles
which `/sessions/otp` body Qiwa expects for a site-issued code
(Pacco-plain vs `fe_app`); the code tries plain first, then `fe_app`,
so either should work, but it is unproven until a real code is tried.
