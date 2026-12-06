# Login order fix — real SVPI login first

**Date:** 2026-12-06. **Changed file:** `client/src/App.tsx` only
(no server changes — `qiwaRealLogin`, `paccoQiwaLogin`, `qiwaSvpLogin`
and all OTP actions already supported this order).

## The problem

Takamol Entry tried the Pacco panel API first (`paccoQiwaLogin`). The
panel API only knows SVP-panel accounts, so a real SVPI labor account —
one signed up on the real site https://svp-international.qiwa.sa — got
a 401 "Wrong email or password" before the real SVPI login was ever
tried, even though the same id/pass works fine on the real site.

## The order now (both login panels)

1. **Real SVPI login first** — `qiwaRealLogin`, POST
   `/api/v1/sessions/login` on `svp-international-api.pacc.sa` with
   `{user:{login, password, otp_method:"email", fe_app:"legislator",
   recaptcha_response?}}`, exactly like the main SVPI site. Sends the
   OTP; verify with `qiwaRealOtp` (same API, same source).
2. **Pacco login** — `paccoQiwaLogin`, same endpoint Pacco's way (no
   `fe_app`, no `recaptcha_response`); verify with `paccoQiwaOtp`.
3. **SVP panel API** — `qiwaSvpLogin` (`POST /svp-login`); verify with
   `qiwaSvpOtp`.
4. **Manual fallback** — "Send OTP via Qiwa" / "I already have the
   code" / "Open Yopmail inbox", always visible; a manual code is
   verified for real with `paccoQiwaManualOtp` and the credential saved.

A 401/wrong-password from any one API **no longer stops the chain**
and no longer shows "Wrong email or password" — the error is only
shown after every path has failed, and it says which logins were
checked: "Qiwa did not accept this login — the real SVPI login, the
Pacco login and the panel login were all checked. Get the code from
the real Qiwa site, then enter it here." (Non-401 failures still show
the failing API's own message.) If the real API answers that a
captcha is required, Sign in is not blocked — the honest message
points to "Send OTP via Qiwa", as before. The OTP step always verifies
with the SAME API that sent the code (`realLogin` / `paccoLogin` /
manual flags, tracked in the pending login), and every successful
verify saves a `qiwa_credentials` row, as before.

## What was already right

The SVP Registration clone login panel already tried the real API
first (real → SVP panel). It was given the same order for consistency:
real → Pacco → SVP panel, with a `paccoLogin` state, a `paccoQiwaOtp`
verify branch, and a Pacco resend branch added (it had none before).
Its info line now reads "Qiwa's own API first, exactly like the real
SVPI site (Pacco login, then SVP panel as fallback)".

## Verification (throwaway DB, dummy credentials only)

- `bun run build` clean (bundle `main-dp1kj3nm.js`, contains the new
  combined error text), `bun run typecheck` clean.
- Live server test: `qiwaRealLogin` with wrong credentials returned a
  **real 401 from Qiwa's own API** in ~1.3s
  (`{"errors":{"unauthorized":{"en":"Invalid Email or Password."}}}`,
  `otpSent:false`, `recaptchaRequired:false`) and created no
  credential row.
- `qiwaRealOtp` with no pending login → honest 400 ("No login in
  progress for this email…").
- `paccoQiwaManualOtp` with a dummy code → real 401 "Wrong or
  expired code", nothing saved.
- `paccoQiwaList` → empty. Test server stopped, throwaway DB deleted.

## Still needs a real-account test

A full success path (real SVPI email + password + real 6-digit code
via the first path, then the Labor Listing showing the account Active)
needs the user's own Qiwa account on the live site after push.
