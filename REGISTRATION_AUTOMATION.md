# Qiwa SVP Registration Automation — VEO GLOBAL (staging, NOT pushed)

Built 2026-12-09 in `~/workspace/veo-global-publish`. Live head is still
**4a6c68eb** — nothing in this file has been pushed to GitHub and nothing
has been submitted to Qiwa. All test data below is fake
(passport A00000000 etc). No real candidate's data was used.

## 1. Real Qiwa registration — endpoint findings

- Register page (user-facing): `https://svp-international.qiwa.sa/auth/register?role=labor`
- Login API base (proven live, used by VEO login + booking):
  `https://svp-international-api.pacc.sa/api/v1`, header
  `x-tenant-name: svp-international` on every call, never send
  `Content-Type: application/json` on a GET (PACC answers HTTP 529).
- **The registration POST endpoint is NOT confirmed.** Checked 2026-12-09:
  browser fetch of qiwa.sa/home timed out; the register page fetched but
  is a JS SPA with no extractable text; the API base is reachable (404 at
  root, expected); web search finds no API docs; Pacco's source has no
  registration call (it only logs in accounts that already exist); no saved
  Qiwa JS bundles remain on disk (`/tmp/qiwa-js*` gone).
- User-facing flow (from the Nov 29 system + the real site): Sign Up as
  Applicant → email + mobile → profile (name, DOB, passport exactly as
  printed, photo, ID number, education level, password) → confirm OTP by
  email/SMS → Start Verification. The old run design notes a reCAPTCHA
  pause, so the register page **probably needs a captcha like login** —
  and login's captcha is bound to Qiwa's own domain (Google sitekey
  `6Ld_AwktAAAAAKAPK-1BGolix7oeSFA7ibXEhYQy`), which is why VEO can
  never send an OTP itself.
- **Still needed (live browser, parent agent's job):** open the real
  register page, read its JS bundle / Network tab, confirm the endpoint +
  request body + captcha requirement. Until then `makeRegistration` must
  NOT guess the endpoint — it stops honestly as `blocked` (see §3).

### Can real submission work from Railway?
Not yet, for two independent reasons:
1. **No confirmed endpoint.** There is no registration POST to call.
   Guessing one would risk submitting garbage to a real person's account.
2. **reCAPTCHA is domain-bound.** Even if the endpoint were known, a
   captcha token generated on VEO's domain is expected to be rejected,
   exactly as with login. The proven path (login, 2026-12-06) is: the
   operator solves the captcha on the real Qiwa site, gets the 6-digit
   code by email, and enters it on VEO — the code then verifies against
   Qiwa for real. Registration will need the same pattern once the
   endpoint is known: VEO prepares + validates everything, the operator
   does the captcha/OTP step on the real site, VEO records only the
   Confirmation ID Qiwa itself issued.

## 2. Full flow (as built)

Agent panel → **SVP Registration** (Takamol-style list, newest first).

1. **+ New Passport Entry** → `PassportEntryModal` (see §4).
2. Passport photo/scan upload → **server-side OCR** (`extractPassportOcr`
   server action, never in the browser) → zoomable review/correction.
   Defaults: nationality / country of residence **Bangladesh**; email
   auto-generated from passport number, default **Yopmail**
   (`firstname + passport`, lowercased, letters/digits only,
   `@yopmail.com`); password = **first name + passport number**
   (stored AES-GCM encrypted, never returned by any action).
3. **Verify & Create** saves the entry; the list refreshes immediately,
   page resets to 1, the new entry is the **first row at the top** and
   the footer count updates (98 → 99 behaviour from the user's
   screenshot, verified in mock tests: create 3 → list order newest
   first, count 3).
4. **Manage** (per row) → `ManageRegistrationModal`: editable Passport
   Info, Documents (passport/picture with zoom viewer + attach/replace),
   7-step run board (Navigate → Passport Info → Other Details →
   Contact Info → OTP → Contact Confirmation → Final Registration),
   **Make Registration**.
5. **Make Registration** validates the payload, logs steps 1–4 as
   prepared, then — endpoint null — stops as `blocked` with the exact
   legitimate manual step: a link to the real Qiwa register page, the
   prepared email/password (copy buttons) and the Yopmail inbox link.
   It never fakes a submit, an OTP or a Confirmation ID.
6. **Manual OTP (when the endpoint exists):** operator reads the 6-digit
   code from Yopmail and enters it on VEO; the code is verified against
   Qiwa for real. Until the endpoint is confirmed there is no OTP step
   to run — the blocked box says so in plain words.
7. **On real success:** the operator records the Confirmation ID Qiwa
   issued (`recordRegistrationConfirmation`); only then the entry
   becomes **Success** (green) with the ID in a green box + Copy +
   **Create Takamol Entry** (inserts a real `takamol_entries` row).
8. **On any failure:** Qiwa's real error is shown and the entry is
   **Failed** with the reason. List Status is wired to the real run
   outcome only: Success (green) / Failed (red, incl. blocked) /
   Processing (amber, validating/awaiting_otp) / Ready (sky, idle/ready).
   Filter menu and sort use the same run outcome; the OCR result stays
   visible in OCR View / View Info.

### Honesty rules enforced in code
- `createRegistration`: email is Yopmail by default (the old
  `@dakbox.net` default was removed); password stored encrypted, never
  returned.
- `updateRegistrationStatus`: marking **completed now REQUIRES the
  Qiwa-issued Confirmation ID** — the old `SVP-XXXX` self-generated ID
  code was deleted. Without an ID the server refuses.
- `recordRegistrationConfirmation`: stores only a Qiwa-issued ID.
- `makeRegistration`: no endpoint → `blocked`, never Success.
- `resetRegistrationRun`: a completed registration is locked and
  cannot be reset.
- No action accepts "any 6-digit code" and no Confirmation ID is ever
  generated locally. (The Nov 29 standalone system's honesty gap —
  any code accepted, self-generated UUID, ~0.2s — was NOT carried over.)

## 3. What was built (files)

- `drizzle/0009_registration_run.sql` (+ journal idx 8) —
  `registrations` gains firstName, lastName, dob, sex, passportExpiry,
  phone, education, residence (default 'Bangladesh'), passwordEnc
  (AES-GCM), runState (default 'idle'), runDetail, currentStep,
  takamolEntryCreated, nid, mobile; new table `registration_events`
  (registrationId FK cascade, step, event, detail, createdAt).
- `server/src/schema.ts` — the 0009 columns/tables.
- `server/src/passport-ocr.ts` (new) — pure MRZ parser + visual-zone
  fallback + confidence. TD3 MRZ (2×44 chars), ICAO 9303 check digits
  (weights 7,3,1); a field whose check digit fails is kept at
  confidence 0.3 with an issue for the operator to correct — never
  trusted, never silently dropped. NID/mobile come from the visual zone
  only, else empty. `runOcrImage` is the engine boundary (see §5).
- `server/src/actions.ts` — helpers before `export const Actions`
  (`QIWA_REGISTER_URL`, `QIWA_REGISTER_API = null`, `REGISTRATION_STEPS`
  7-step constants, `loadRegistrationFor`, `logRegEvent`,
  `validateRegPayload`, `toIsoDate`); fixed `createRegistration`
  (Yopmail default, full payload, encrypted password) and
  `updateRegistrationStatus` (no invented Confirmation ID);
  `listRegistrations` extended with all new fields. New actions:
  `getRegistration`, `listRegistrationEvents`,
  `updateRegistrationDetails` (Ready when the payload validates, else
  Idle with the missing fields), `extractPassportOcr` (PNG/JPEG ≤2MB,
  calls the engine boundary), `uploadRegistrationDoc`
  (passport/picture data URL), `makeRegistration` (validates, logs
  steps 1–4 as prepared, then blocked with the manual path),
  `recordRegistrationConfirmation`, `createTakamolEntryForRegistration`,
  `resetRegistrationRun`.
- `client/src/App.tsx` — `PassportImageViewer` (circular magnifier lens
  following the cursor + zoom 100%–400% + reset), `PassportEntryModal`
  (two-pane per the user's screenshots: drag & drop, Crop/Change/Reset
  with a drag-select crop box, Extracting state, extracted form with
  green checks + confidence bar, Manual Entry mode, email/password
  preview, green Verify & Create; blue-only colours + screenshot
  green), `ManageRegistrationModal` (editable Passport Info, Documents
  with viewer + attach/replace, 7-step run board, Make Registration,
  blocked box with real-register-page link + prepared email/password +
  Yopmail inbox link + Record Confirmation ID form, green Success box
  with Confirmation ID + Copy + Create Takamol Entry, Reset run).
  `RegistrationView` rewired: old typed entry form removed, `+ New
  Passport Entry` opens `PassportEntryModal` (onCreated → refresh +
  page 1 + ok message), Status pill/filter/sort follow the run
  outcome, **Manage** button per row, View Info admin "Mark completed"
  now takes a Confirmation ID input (server enforces it), OCR View
  shows the passport image in the zoom viewer.
  New lucide imports (Copy, Crop, FileImage, Hourglass, Loader2,
  RefreshCw, Repeat, ScanSearch, Upload, ZoomIn, ZoomOut) and the
  `registrationDetails` group in `client/src/fields.ts`. Helpers
  `defaultRegEmail`, `defaultRegPassword`, `shrinkImageFile` (canvas,
  longest side 2200px, JPEG quality stepped to ≤2MB).
- `REGISTRATION_AUTOMATION.md` — this file.

## 4. Passport Info modal (user's 3 screenshots, design only)

- Empty state: dashed drag & drop zone ("Click or drag & drop passport
  image", JPG/PNG), blue "Upload & Extract OCR" button, top-right
  "Manual Entry (skip OCR, fill form manually)" checkbox + "Agent:
  \<name\>", right pane empty state with icon + "Upload a passport image
  to extract data, or tick Manual Entry above", green "Verify & Create"
  bottom-right.
- Uploaded state: passport preview with a **circular zoom magnifier
  following the cursor**, Crop / Change / Reset below, OCR button
  "Extracting..." + "Extracting passport data..." underneath.
- Extracted state: left the image (Crop/Change/Reset + "Upload &
  Extract OCR"), right "OCR CONFIDENCE" % + green progress bar,
  "EXTRACTED DATA — REVIEW & CORRECT", editable fields each with a
  green check: PASSPORT, GIVEN NAME (+ "I do not have a first name"),
  SURNAME (+ "I do not have a last name"), DATE OF BIRTH, PASSPORT
  EXPIRY, NID NUMBER, SEX (dropdown), MOBILE, PICTURE DOC (OPTIONAL)
  file picker. Green "Verify & Create" submits. Manual Entry ticked =
  skip OCR, same form empty for manual fill.
- Colour: only VEO navy #0b2a5b / dark sky blue #0ea5e9 for buttons and
  accents; the green Verify & Create button, green checks and green
  confidence bar stay exactly as in the screenshots; no new colours
  (no amber/yellow/red) inside this modal.
- Data source: extraction runs **server-side** (`extractPassportOcr`),
  never in the browser — as the user asked ("data live from Qiwa via
  VEO's server", like the booking system).
- Privacy: the screenshots were used for DESIGN ONLY. No name, passport
  number, DOB, NID or phone from them appears in code, tests, reports
  or memory. All tests use clearly fake data (passport A00000000).

## 5. OCR engine — ENABLED 2026-12-09 (user approved in plain words)

The user approved enabling tesseract.js on 2026-12-09 ("Ha, OCR engine
enable koro"). `bun install` confirmed the package is installed
(tesseract.js 7.0.0, no changes needed); `server/src/passport-ocr.ts`
`runOcrImage` now runs a lazily-created tesseract.js worker
(English, LSTM-only), server-side only, with the raw text passed to the
existing MRZ parser + visual-zone fallback.

- Language data: `eng.traineddata` (~5MB) downloads once from the
  jsDelivr CDN on the first OCR call and is cached under
  `./data/tessdata` (override with `$TESSDATA_CACHE`). Verified: a
  fresh cache populated in the first test run (first call ~3s
  including download + worker init). Later calls reuse the cached
  worker (~1.2–1.5s per image).
- Worker lifecycle: one worker per server lifetime, created lazily;
  recognize calls are serialized through a promise-chain queue (a
  worker handles one job at a time); on any recognize failure the
  worker is terminated and dropped so the next call starts fresh.
  Init/recognize each have a 180s timeout; on timeout/failure the
  action returns engine-unavailable with a plain reason and the modal
  falls back to Manual Entry.
- Build note: the server bundle marks tesseract.js **external**
  (`build:server` now passes `--external tesseract.js`), because
  bundling it breaks its worker-script path resolution. At runtime the
  bundled server requires it from `node_modules` — which exists on
  Railway because the deploy runs `bun install` before `bun run
  build`. Verified end-to-end through the bundled server (see §6).
- Railway caveat: the tessdata cache lives next to the SQLite file in
  `./data`, and redeploys wipe that dir (no Volume attached), so the
  first OCR after each deploy re-downloads `eng.traineddata` (~5MB
  from jsDelivr) and takes longer (tens of seconds worst case if the
  CDN is slow; the 180s init timeout covers it). Outbound internet
  from Railway is already proven (PACC API calls), so the download
  should work. Attaching a Railway Volume + `DATABASE_PATH` would
  persist both the DB and the tessdata cache across deploys.
- Accuracy fix found by testing: tesseract misreads MRZ `0` as `O`/`G`
  on the synthetic image, which shifted the nationality slice to
  "OBG" — a wrong value the parser used to trust at 0.9 confidence
  (the MRZ has no check digit over nationality). The parser now only
  accepts a real ISO 3166-1 alpha-3 country code (249 codes in
  `ISO_ALPHA3_CODES`); anything else is left empty with an issue for
  the operator to correct. Misread passport numbers were already
  handled (check digit fails → confidence 0.3 + issue, never
  trusted). The operator corrects flagged fields in the modal's
  review form using the zoom viewer.

## 6. Verification (local only, 2026-12-09)

- `bun run typecheck` — clean (server + client).
- `bun run build` — clean, bundle `main-96x8hg23.js` + theme.css.
- Mock tests — **50/50 pass** (`/tmp/reg-mock-test.ts`, throwaway
  SQLite DB, fake data only, server started on port 3457 and shut
  down after):
  - MRZ parser unit tests (18): valid TD3 MRZ parses passport,
    surname, given name, DOB, expiry, sex (Male), nationality, high
    mean confidence, no issues; check-digit helper matches an
    independent computation; a corrupted DOB check digit keeps the
    value at confidence 0.3 + lists the issue + lowers mean
    confidence; no-MRZ text → empty fields, not a passport, low
    confidence; `runOcrImage` returns engine-unavailable with the
    plain reason and no fake fields.
  - Server action tests (32): server starts on throwaway DB; register
    mock agent; create → Yopmail email `fakea00000000@yopmail.com`,
    password never returned, status starts processing / run idle;
    `extractPassportOcr` → honest engine-unavailable, fields null,
    confidence 0, non-PNG/JPEG rejected; `makeRegistration` →
    blocked (not success) with the real Qiwa register URL + prepared
    email; reset works on a blocked run, re-block after reset;
    getRegistration shows blocked, no Confirmation ID, status not
    completed; run events logged (steps 1–4 + blocked); record
    confirmation without ID refused, with a Qiwa-issued ID →
    runState success + status completed + ID stored; Create Takamol
    Entry ok; completed registration refuses reset; update details
    complete payload → Ready; mark completed without ID refused, with
    ID ok; list returns 3 entries, **newest first** (latest created is
    the first row), count 3; dummy-token PACC login returns an honest
    401 ("Wrong email or password — no code was sent"), no credential
    row created.
- The modal's newest-first client behaviour (onCreated → refresh +
  page 1) is code-verified; a headless test cannot click it.
- Nothing booked, reserved, paid or registered for real. No live site
  touched. No push made.

### OCR engine verification (2026-12-09, after enabling)

Test script `/tmp/ocr-engine-test.ts` (throwaway DB + fresh tessdata
cache, fake data only) — **24/24 pass**:

- Direct `runOcrImage` on the PIL-generated synthetic passport image
  (passport A00000000, surname TESTER, given FAKE, DOB 01-01-1990,
  expiry 01-01-2035, valid TD3 MRZ): first call ~3s including the
  cold `eng.traineddata` download (cache populated, 5,199,098 bytes);
  surname TESTER, given FAKE, DOB 1990-01-01, expiry 2035-01-01, sex
  Male all correct; isPassport true; mean confidence 60. Honest
  misread handling: tesseract read the MRZ `0`s as `O`/`G`, so the
  passport came back "AOGOOOOOO" at confidence 0.3 with the
  check-digit issue, and the shifted nationality "OBG" was rejected
  as a non-ISO code with an issue (empty, not trusted).
- Blank white image: engine ran, no fields faked, isPassport false,
  issues listed.
- Two parallel calls: both ok, same result, ~1.2s for the pair —
  worker reuse + queue serialization work.
- `extractPassportOcr` through the **bundled** server
  (`server/dist/server.js`, throwaway DB): engineAvailable true,
  isPassport true, surname/dob correct, misreads flagged the same
  way, blank image honest — the `--external tesseract.js` build
  works end-to-end.

## 7. What remains

1. **Live-browser check of the real register page** (parent agent):
   confirm the registration endpoint + request body + captcha
   requirement; then wire the guarded submit path in
   `makeRegistration` (currently `QIWA_REGISTER_API = null`).
2. **User approval to push**, then live check on Railway (fresh
   accounts after the redeploy wipe; a Qiwa credential must be logged
   in on Takamol Entry first for any end-to-end run).
3. Suggested commit message for the push:
   `Add Qiwa SVP registration automation: Passport Info modal with server OCR + zoom viewer, 7-step run board, honest blocked submit, Confirmation ID only from Qiwa; list newest first. Enable tesseract.js OCR engine (server-side, cached tessdata) + ISO country-code check on MRZ nationality`

## 8. Open threads carried from the list redesign

- Exam Booking assigned-center flow (round-3 fix, commit 4a6c68eb)
  still needs a live end-to-end test once the user logs a Qiwa
  account in on Takamol Entry (agent `check-agent-15`, password
  `Agent1234`; admin is `check-agent-14`). Do NOT click Reserve/Book
  and do NOT pay unless the user explicitly asks for a real booking.
- Reschedule for a load-balancer booking still uses the plain session
  dropdown (no assign step) — same placeholder problem, not fixed.
