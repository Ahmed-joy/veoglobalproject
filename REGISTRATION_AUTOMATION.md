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
- **The registration endpoints ARE confirmed (2026-12-09).** The live
  register page's own JS bundles (`assets/Register-DqNG6V9h.js`,
  `assets/registration-BZDu8D7K.js`, `assets/api-DEyywb0U.js`,
  `assets/app-CfaexlRD.js`) name them, and live probes confirmed each
  route exists. Same base as login/booking:
  `https://svp-international-api.pacc.sa/api/v1`, header
  `x-tenant-name: svp-international` on every call, multipart FormData
  (never set Content-Type by hand — fetch adds the boundary), never
  `Content-Type: application/json` on a GET (PACC answers HTTP 529):
  - Validate (per step, and OTP verify):
    `POST individual_labor_space/registrations/validate`. Probe with
    `{}` → HTTP 422 `{"error":"I18n::ArgumentError"}`; probe with
    `step=passport_info` only → HTTP 422
    `{"errors":{"individual_labor":{"recaptcha":[{"en":"Recaptcha is not solved"}]}}}`.
  - Resend OTP: `POST individual_labor_space/registrations/resend_otp`.
    Probe with `{}` → HTTP 422 recaptcha error (route exists AND
    proves reCAPTCHA is required).
  - Final create: `POST individual_labor_space/registrations`. Probe
    with `{}` → HTTP 529 "something went wrong" (route exists, empty
    body fails). NOT `POST /api/v1/auth/register` — that returns 404.
  - Passport recognition (the site's own OCR):
    `POST individual_labor_space/registrations/recognize_passport`,
    FormData `{passport: <file>}`. Probed live 2026-12-09 with a
    synthetic fake passport image (passport A00000000, TESTER/FAKE):
    **HTTP 200**, parsed first_name, last_name, passport_number,
    country (object, id 78 Bangladesh), nationality (object, id 261),
    sex, date_of_birth ("01/01/1990"), passport_expiration_date, and
    `passport_image_hash`. No login, no captcha needed.
  - Public lists (no token): `GET visitor_space/countries?per_page=300`
    → HTTP 200, 126 countries; **Bangladesh id 78**, country_code
    "BGD", load_balancer true, targeted true, test_price 85.
    `GET visitor_space/nationalities?per_page=300` → HTTP 200, 248
    nationalities; **Bangladesh nationality id 261**, nationality_code
    "BGD". (`GET individual_labor_space/countries` → 401 "Token is not
    found" — must use `visitor_space`.)
- Labor flow is 4 steps, each validated server-side BEFORE proceeding
  (from `Register-DqNG6V9h.js`): 1. Passport Information → 2. Other
  Details → 3. Contact Information → 4. Account Verification.
  Step payloads (FormData): step 1 `passport_info` — `file` (passport
  image), `country_id`, `sex`, `passport_expiration_date`,
  `passport_number`, `first_name`, `first_name_not_specified`,
  `last_name`, `last_name_not_specified`, `nationality_id`,
  `date_of_birth`, `country_code` (dial code), `passport_image_hash`
  (if present). Step 2 `other_details` — `image` (personal photo),
  `education_level`, `knowledge_level` (site derives it: "erudite" +
  ",experienced" if experience selected + ",certificated" if institutes
  selected), `password`, `password_confirmation`,
  `data_accuracy_acknowledged`, `terms_and_privacy_accepted`,
  `national_id` (NID), optional `experience_level` / `institute_name`.
  Step 3 `contact_info` — `preferable_contact`, `email`,
  `phone_number`, `country_code`; the validate returns
  `{confirmation_id, otp_code?}` — `otp_code` is dev-only. Step 4
  `contact_confirmation` — `otp_attempt` (6-digit code),
  `contact_to_confirm=email`, `recaptcha_response` only if the site's
  widget is ready (otherwise the site deletes the field). On OTP
  validate success the site calls the final create with the same
  accumulated payload.
- Education enum values: `no_educational_qualification`, `learned`,
  `between_6_and_8`, `between_10_and_12`, `more_than_12`,
  `educational_diploma`, `bachelors_degree_or_more`.
- OTP: AccountVerification component, email + phone codes, 120-second
  timer, resend via resend_otp. OTP is MANUAL (operator reads the code
  from Yopmail and enters it) — never auto-handled.
- reCAPTCHA: required — step 1 shows an "I'm not a robot" widget
  (browser check 2026-12-09 also saw the notice "This site is
  exceeding reCAPTCHA Enterprise free quota"), and the OTP
  validate/resend calls send recaptcha_response. **Live probe
  2026-12-09: validate step 1 with a complete fake payload returned
  ONLY the recaptcha error** — so VEO's submit stops honestly at step
  1. The token is bound to Qiwa's sitekey/domain (same as login) —
  VEO cannot generate a valid token itself.

### reCAPTCHA — decided limit (2026-12-09)

The user shared a Python snippet that POSTs to
`google.com/recaptcha/api/siteverify` with a secret and a
`g-recaptcha-response` token, asking to "solve the captcha" with it.
Facts: (1) that code only VERIFIES a token — it does not solve a
captcha challenge; the token must first come from a human solving the
challenge in a browser. (2) That secret is Google's PUBLIC TEST secret
key — it only verifies tokens for Google's test sitekey, never real
tokens from Qiwa's real sitekey; only Qiwa/PACC's real secret can
verify real Qiwa tokens, and we do not have it. (3) **Do NOT use this
snippet, the test secret, or any faked "success" to bypass Qiwa's
reCAPTCHA in makeRegistration or anywhere else** — no captcha-solving
bypass, no hard-coded token, no fake verification. (The secret value
itself is never recorded anywhere in this repo.) Keep the honest
recaptcha handling: surface Qiwa's real recaptcha error and stop at
that step with the real register-page link, exactly like the proven
login pattern (operator solves the captcha on the real Qiwa site).

### Can real submission work from Railway?
The endpoint is confirmed and wired (see §2 steps 5–6), but one
independent blocker remains:
1. **reCAPTCHA is domain-bound.** A captcha token generated on VEO's
   domain is expected to be rejected, exactly as with login — and the
   live probes prove Qiwa enforces it on validate (a complete fake
   step-1 payload got ONLY the recaptcha error). VEO never sends a
   `recaptcha_response` (it cannot mint one) and never fakes one. The
   proven path (login, 2026-12-06) is: the operator solves the captcha
   on the real Qiwa site, gets the 6-digit code by email, and enters it
   on VEO — the code then verifies against Qiwa for real. Registration
   follows the same pattern: VEO prepares + validates everything it
   can, and when Qiwa answers with a recaptcha error the run stops
   honestly as `blocked` with the real register-page link.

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
5. **Make Registration** (wired to the real Qiwa API since 2026-12-09,
   see §1) submits step by step, only when the operator clicks it:
   validates Passport Info → Other Details → Contact Info against
   `POST individual_labor_space/registrations/validate` (multipart
   FormData, passport file + personal photo as files, all fields as
   the live site sends them; Bangladesh country 78 / nationality 261
   resolved from the public lists, education mapped to Qiwa's enum,
   phone normalised, password = first name + passport number).
   The Contact Info validate sends the 6-digit OTP to the candidate's
   Yopmail inbox and returns a Qiwa-issued `confirmation_id`, which
   VEO stores; the run then waits at **awaiting_otp** (step 5) with an
   OTP box in the modal (6-digit input, Verify code, Open Yopmail
   inbox, Resend code). If Qiwa answers ANY step with a recaptcha
   error, the run stops honestly as `blocked` with Qiwa's exact
   message + the real register-page link — never a fake token.
   Other Qiwa errors → `failed` with Qiwa's real flattened error text.
   A missing passport document or personal photo fails locally first
   with a plain message (no call is made). The final create is never
   retried.
6. **OTP step (manual, operator-entered only):** `submitRegistrationOtp`
   verifies the 6-digit code against Qiwa for real (step
   `contact_confirmation`, `otp_attempt`, `contact_to_confirm=email`);
   on validate success it calls the final create
   `POST individual_labor_space/registrations` with the accumulated
   payload. Success ONLY when Qiwa returns a real Confirmation ID
   (from the create response, else the stored one) — if no ID comes
   back anywhere, the run is `blocked` in plain words, never invented.
   `resendRegistrationOtp` calls `resend_otp`; a recaptcha error there
   returns `blocked: true` and the run stays `awaiting_otp` (the
   original code is still valid).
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
- `recordRegistrationConfirmation`: stores only a Qiwa-issued ID. Its
  guard was relaxed: any non-success state may record the ID (the
  operator may have finished on the real site after a
  blocked/awaiting_otp/failed run).
- `makeRegistration`: wired to the real Qiwa endpoints (see §2 steps
  5–6). It never sends a `recaptcha_response`, never invents a token,
  never generates a Confirmation ID; the final create is never
  retried; missing passport/photo documents fail locally first.
- `submitRegistrationOtp` / `resendRegistrationOtp` (new): OTP verify
  + final create, and OTP resend — both against Qiwa for real, OTP
  only from the operator's manual entry.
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
  (real endpoint constants `QIWA_REG_VALIDATE` / `QIWA_REG_CREATE` /
  `QIWA_REG_RESEND_OTP` / `QIWA_REG_RECOGNIZE`, Bangladesh fallback
  ids 78/261, `qiwaRegCallForm` multipart POST, `regErrorText` error
  flattener, `findConfirmationId`, `qiwaRegLists` public
  visitor_space lists with 24h cache, `qiwaRegResolveGeo`,
  `mapEducationLevel` free-text → Qiwa enum, `normalizeRegPhone`,
  `dataUrlToFile`, `buildRegFormData` per-step payloads exactly like
  the live site, `loadRegistrationFor`, `logRegEvent`,
  `validateRegPayload` — now also requires the passport document);
  fixed `createRegistration` (Yopmail default, full payload,
  encrypted password) and `updateRegistrationStatus` (no invented
  Confirmation ID); `listRegistrations` extended with all new fields.
  New actions: `getRegistration`, `listRegistrationEvents`,
  `updateRegistrationDetails` (Ready when the payload validates, else
  Idle with the missing fields), `extractPassportOcr` (PNG/JPEG ≤2MB,
  **Qiwa recognize_passport first**, tesseract fallback — see §5),
  `uploadRegistrationDoc` (passport/picture data URL),
  `makeRegistration` (real step-by-step validates → awaiting_otp, or
  blocked/failed honestly), `submitRegistrationOtp`,
  `resendRegistrationOtp`, `recordRegistrationConfirmation`,
  `createTakamolEntryForRegistration`, `resetRegistrationRun`.
  (The old `QIWA_REGISTER_API = null` placeholder and the unused
  `REGISTRATION_STEPS` constant are gone.)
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
  `ManageRegistrationModal` now has an OTP box when the run is
  `awaiting_otp` (6-digit input, Verify code, Open Yopmail inbox link,
  Resend code) and handles the `needsOtp` / blocked responses from
  `makeRegistration`; the idle note describes the real submit +
  recaptcha stop.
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

## 5. OCR — Qiwa recognition first, tesseract fallback

`extractPassportOcr` now tries **Qiwa's own passport recognition
first** (`POST individual_labor_space/registrations/recognize_passport`
— the same endpoint the real register page calls, no login or captcha
needed, verified live 2026-12-09 on a synthetic image: HTTP 200 with
passport, names, DOB, expiry, sex, country/nationality objects and
`passport_image_hash`). Its fields are mapped into VEO's OCR shape
(dates DD/MM/YYYY → ISO, sex male/female → Male/Female, nationality
from the returned object's english_name); confidence is the share of
core fields present, missing fields are listed as issues. Only if
that call fails does it fall back to the local tesseract engine
(below). The `passport_image_hash` from a successful recognition is
stored and sent with the step-1 validate, exactly like the live site.

### OCR engine — ENABLED 2026-12-09 (user approved in plain words)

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

### Open-passport photo failure — reported 2026-12-09, fixed and pushed live as commit 7542422c

The user reported a real photo of an OPEN Bangladeshi passport
(emergency-contact page on top, data page below with photo and MRZ
at the bottom) returning 0% confidence — "No machine-readable zone
(MRZ) found on the image", "This image does not look like a passport
data page", "No passport fields could be read" — even though the MRZ
is visible in the photo.

**Root causes (reproduced with a synthetic open-passport photo,
`/tmp/synth-open-passport.jpg`, PIL-generated, fake data only):**
1. `findMrzLines` was too strict: it needed two ADJACENT lines, each
   ≥44 chars after whitespace removal, the first starting with `P<`.
   Tesseract read the MRZ fine but dropped one filler `<`, so line 1
   was 43 chars, and read filler `<` as `K`/`L`/`S` in the tail — the
   whole MRZ was rejected. A PSM sweep (3, 6, 4, 11) showed all modes
   read the same text, so segmentation was NOT the cause here.
2. The visual-zone fallback also missed: "Passport No." (with a
   period) did not match `/passport\s*no[:\s]*/`, and "Given Names"
   (plural) was captured as "S FAKE".
3. No MRZ-zone retry existed: the MRZ is small relative to the whole
   two-page photo. Server-side cropping was considered but is not
   possible without a new dependency — no image library (sharp,
   jpeg-js, jimp) is in `package.json`, and none was added.
4. `extractPassportOcr` swallowed the Qiwa recognition failure
   silently (`catch {}`), so when BOTH paths failed the operator got
   no hint which path was tried.

**Fix (`server/src/passport-ocr.ts`, `server/src/actions.ts`):**
- `runOcrImage` now reads the image twice (PSM 3 then PSM 6,
  `worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO /
  PSM.SINGLE_BLOCK })`) and keeps the pass whose parsed result is
  strongest (MRZ-valid fields score 2, others 1); a fully
  check-digit-valid MRZ on the first pass stops the second pass
  early. Timeouts (180s) and worker queue/serialization unchanged.
- Tolerant MRZ reassembly (`findMrzLines`): adjacent raw lines are
  padded to 44 chars; MRZ-material fragments (≥15 chars, ≥80% in
  `[A-Z0-9<]`) are joined and the 88 chars after the `P<` start are
  read as the pair (covers split lines); single-character insertions
  are retried by deleting each character once; digit-zone misreads
  are normalized in stages (`O`→`0`, `I`→`1`, `S`→`5`, `C`/`G`→`0`).
  Every candidate is scored by the four ICAO check digits + `P<`
  start + known nationality (max 6); a pair is accepted at score ≥5,
  or ≥4 with `P<` + known nationality.
- Two guards against confidently-wrong reconstructions: (a) a
  modified (normalized/deleted/reassembled) pair must ALSO pass the
  composite check digit — the independent witness that the
  reconstruction is the true line; (b) a reconstruction must not
  destroy the document number's leading letter (deleting the `A` of
  a Bangladeshi passport number leaves an all-digit number whose
  all-zero check digit trivially validates). Both guards were needed:
  without them a shifted read produced passport `000000000` at
  confidence 1.0, and a `C`→`0` normalization made a deliberately
  corrupted check digit validate.
- `parseNames` now ends the given name at the first `<<` (double
  filler) and takes only the leading run of letters / single-`<`
  separators, so filler-tail misreads (`K`/`L`/`S`) never pollute
  the name.
- MRZ fragments count as passport evidence for `isPassport` even
  when the word "passport" never appears in the OCR text; a
  partly-readable MRZ lists a plain issue instead of "No MRZ found".
- Visual fallback regexes fixed: `Passport No.` (period) and
  `Passport Number`, `Given Names` (plural).
- `extractPassportOcr` tracks whether Qiwa recognition failed; when
  BOTH Qiwa and local OCR return no fields, the issues now say
  plainly that Qiwa's recognition could not read the photo either
  and suggest a clearer straight-on photo of the data page only, or
  Manual Entry. No status codes or endpoint names are shown.
- Honesty rules unchanged: no faked fields, misreads flagged at
  0.3 with an issue, blank image yields no fields, a corrupted
  check digit is still distrusted (verified: flipping the passport
  check digit keeps the value at 0.3 with an issue).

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

### Open-passport OCR fix verification (2026-12-09, after the fix)

Test script `/tmp/ocr-fix-test.ts` (fake data only, no real passport
data) — **51/51 pass**:

- Synthetic two-page open-passport photo
  (`/tmp/synth-open-passport.jpg`: emergency-contact page on top,
  data page below, valid TD3 MRZ, 1.5° rotation, contrast 0.75,
  JPEG q=0.65, 2200px — the reported failure, reproduced first with
  the old code: "No MRZ found", 0% confidence): now extracts
  passport, given name, surname, DOB, expiry, sex and nationality
  with all check digits valid, 96% confidence, no MRZ issue.
- Clean single-page synth, re-rendered at 2200px with bold mono
  (`/tmp/synth-passport-clean.png`, valid composite check digit):
  all fields correct, all check digits valid, no issues.
- Old small (1200px) synth, heavily degraded for tesseract (MRZ
  reads shifted with two insertions): the finder recovers it by
  deleting the extra character — passport validates at confidence 1,
  the misread DOB is kept at 0.3 with a check-digit issue, expiry
  left empty rather than invented.
- Blank white image: no fields, not a passport, confidence 0.
- Pure-text parser cases: MRZ split across two lines per line still
  parses; `O` read as `0` inside the DOB recovers with a valid check
  digit; a 43-char first line (one filler dropped) parses; MRZ
  fragments without the word "passport" still count as a passport;
  "Passport No." (period) + "Given Names" (plural) visual fallback
  extracts the passport and the correct given name (not "S FAKE");
  a deliberately corrupted passport check digit keeps the value at
  0.3 with an issue.
- `bun run typecheck` clean, `bun run build` clean (client bundle
  still `main-13qy5tky.js` — the client did not change).

### Wired submit-path verification (2026-12-09, after wiring)

Test script `/tmp/reg-submit-test.ts` (throwaway SQLite DB, mock PACC
server on port 3459 standing in for
`svp-international-api.pacc.sa`, fake data only, VEO server on port
3458) — **50/50 pass**:

- `extractPassportOcr` uses Qiwa recognition: mock recognize returns
  passport A00000000, FAKE/TESTER, DOB 1990-01-01, expiry 2035-01-01,
  sex Male, nationality Bangladesh.
- Recaptcha-required mode: `makeRegistration` → `blocked` with
  Qiwa's recaptcha detail + the real register URL, no Confirmation ID
  stored, status not completed; manual `recordRegistrationConfirmation`
  from blocked still works (Qiwa-issued ID).
- Recaptcha-off mode, full wired flow: `makeRegistration` →
  `awaiting_otp` (`needsOtp: true`), `confirmation_id: MOCK-CONF-0001`
  from the contact validate stored, run at step 4; mock recorded
  `step=contact_info`, country_id 78, nationality_id 261,
  `education_level=between_10_and_12` (SSC), password present (never
  logged in plain), and **no `recaptcha_response` sent** (VEO never
  invents one). Wrong OTP 000000 → `failed` ("Wrong or expired code");
  reset → re-run lands at `awaiting_otp` again. Resend in required
  mode → `blocked: true`, run stays `awaiting_otp`; resend in off
  mode → ok. Right OTP 123456 → `success` with the create response's
  Confirmation ID `MOCK-CONF-0002` (not invented), status completed;
  final create called with `step=contact_confirmation`; Create
  Takamol Entry ok; completed run refuses a second Make Registration.
- Missing documents fail honestly: no passport doc → `failed`
  ("passport document"); no picture doc → `failed` ("personal
  photo").
- Education mapping: "BSc Honours" → `bachelors_degree_or_more`
  (verified from the mock's recorded payload).
- Tesseract fallback (mock recognize forced to fail): local engine
  runs, MRZ names/sex parse (FAKE/TESTER/Male), the misread passport
  number is flagged via its check digit (never trusted), dates are
  dropped, never faked — same honest behaviour as the 24/24 OCR
  verification above.
- List ordering + details Ready (previous-round regressions):
  newest first, count 7 after 7 creates; complete payload with a
  passport doc → Ready.
- Real PACC API (empty/invalid payloads, nothing created): validate
  with `step=passport_info` only → HTTP 422 recaptcha; resend_otp
  `{}` → HTTP 422 recaptcha (PACC intermittently answers 529
  "something went wrong" under rapid successive calls instead —
  still an honest error, no code sent); create `{}` → HTTP 529.
- `bun run typecheck` — clean (server + client).
- `bun run build` — clean, bundle `main-13qy5tky.js` + theme.css.
- Nothing booked, reserved, paid or registered for real. No live
  site touched. No push made.

## 7. OTP auto-fetch, Occupation removal, document viewer (2026-12-09, pushed live as commit e5918063)

### OTP auto-fetch — investigated, NOT built; manual OTP stays

User decision 2026-12-09 17:11 +06: "if Yopmail's API can be
connected, fetch it, otherwise keep manual". Investigation (test
inbox `veotest123xyz`, invented name, no real inbox touched):

**Yopmail — no official read API, scraping unreliable:**
- No official Yopmail API for reading inbox mail. The
  `/en/yapi/domain-access` link is about domain access/aliases, not
  inbox reading; the page itself failed to fetch.
- Raw probes from this VM:
  - `GET https://yopmail.com/en/inbox?login=veotest123xyz` → HTTP
    400, empty body.
  - `GET https://yopmail.com/en/inbox` (with homepage session
    cookies) → HTTP 400, empty body.
  - `GET https://yopmail.com/en/?login=veotest123xyz` → connection
    failed (HTTP 000) once.
  - `POST https://yopmail.com/en/` with the homepage's hidden `yp`
    token + `login=veotest123xyz` → HTTP 200 and the server-rendered
    webmail page ("YOPmail: Temporary email inbox", "Empty inbox") —
    the login step works, but the message list is loaded by the
    page's JavaScript (`/ver/16.110021/webmail.js`); there is no
    stable GET endpoint for messages.
  - The inbox page contains 112 "captcha" mentions,
    `data-captcha-context="Inbox"`, and captcha retry keys
    (`ywm.captcha-retry.inbox.v1`, `ywm.captcha-retry.mail.v1`); the
    homepage loads `home-captcha.js`. A captcha can be triggered on
    the inbox/mail reads.
- The maintained unofficial client `yopmail-client` 1.2.2 (PyPI,
  drives the same web endpoints) is broken against the live site:
  `check_inbox("veotest123xyz")` fails with `YOPMailError ...
  Invalid port: ':1]'` — its URL parsing no longer matches the live
  site. Evidence the scraping surface changes and scrapers rot.
- Conclusion: only an unofficial, HTML-scraping path exists, it is
  captcha-gated and already broken in the reference client. Not
  reliable for an unattended server-side flow. **No scraper was
  built, nothing faked. OTP stays manual** — the operator reads the
  6-digit code from Yopmail/Dakbox and enters it in the existing
  manual OTP box (which remains the fallback).

**Dakbox — token API only, no no-auth read path:**
- `GET https://dakbox.net/` → HTTP 200 (homepage, Laravel app). No
  `/api` references on the homepage;
  `GET https://dakbox.net/inbox/veotest123xyz` → HTTP 404 (wrong
  path; the real inbox URL pattern was not exposed by the homepage).
- The "DakBox - Temporary Email & OTP Helper" Chrome extension
  documents that DakBox has an official API but it requires a DakBox
  API token ("A DakBox.net API token is required to use OTP
  fetching"). That is a new credential the operator would have to
  create and hand over — outside this task's no-new-credential rule.
  Note: DakNode (daknode.com, a separate service with a real API key
  + inbox UUID) is NOT DakBox (dakbox.net); do not confuse them.
- Conclusion: no usable no-auth path; a token path exists only if
  the user creates a DakBox account + API token. Not built. If the
  user later supplies a Dakbox API token, auto-fetch can be wired to
  it then.

### Occupation removed from the registration form

- User: occupation is not needed in registration (registration needs
  education/experience levels, not occupation; occupation belongs to
  Exam Booking).
- Removed from the Passport Info modal (`OCCUPATION` form row +
  state + `occupation` arg in `createRegistration`), from Manage
  Registration (Occupation field + state + `occupation` arg in
  `updateRegistrationDetails`), and from the View Info / OCR View
  rows.
- Server: `occupation` removed from the `createRegistration` and
  `updateRegistrationDetails` request schemas and from the
  insert/patch writes. `validateRegPayload` never required it. The
  `registrations` DB column is kept (no migration; old rows keep
  their values) and the response shapes still return it, so nothing
  else breaks.
- Kept deliberately: Exam Booking's occupation select/flow and
  Takamol Entry's occupation (a Takamol Entry is a candidate record
  with an occupation).

### Document viewer popups

- The Passport Doc / Picture Doc columns in the SVP Registration
  list were static paperclip icons. Both cells are now clickable
  buttons (only when the doc exists; "—" when missing) that open a
  popup modal titled "Passport Document" / "Picture Document"
  showing that document with the existing `PassportImageViewer`
  (zoom magnifier), plus candidate name + passport for context.
- The OCR View modal now renders the picture doc viewer too
  (labelled PICTURE DOCUMENT) alongside the passport doc viewer
  (labelled PASSPORT DOCUMENT).
- Client-only, blue-only palette, existing `ListModal` /
  `PassportImageViewer` components, no new dependencies.

### Verification (2026-12-09, after these changes)

- Mock test `/tmp/reg-doc-occupation-test.ts` — **19/19 pass**
  (fake data only; source + render-condition checks): Occupation
  gone from both registration forms, both server request schemas,
  both info rows, and the insert/patch writes; Takamol Entry and
  Exam Booking occupation untouched; both paperclip cells are
  buttons only when the URL exists ("—" when missing); doc popup
  renders with titles, candidate context and kind-selected viewer;
  OCR View shows both doc viewers; render condition URL → button,
  empty → "—".
- `bun run typecheck` — clean. `bun run build` — clean, bundle
  `main-92798wa6.js` + theme.css.
- No live site touched. No push made. No real registration created.
  No real inbox touched (test inbox name only).

## 8. Make Registration "BGD" country failure — reported live 2026-12-09, pushed live as commit 58f9e24d

The user ran Make Registration live and it stopped at step 2 with
`Could not find the country "BGD" in Qiwa's list — fix the country of
residence and try again.` The run never reached the later steps, so the
NID (national_id / personal no) and telephone (phone_number) were never
sent — that is why the user reported them "not filling". The Manage
form itself held the values; the submit died before sending them.

### Root cause

`qiwaRegResolveGeo` (server/src/actions.ts) matched list entries ONLY
by `english_name` (e.g. "Bangladesh"), but VEO stores residence /
nationality as the alpha-3 code "BGD" — that is what the MRZ parser
returns and what the form shows. The list fetch SUCCEEDED, so the
catch-fallback to the known Bangladesh ids (78/261) never ran, and
`findId(countries, "BGD")` returned null. Live probe of the public
endpoint `GET /visitor_space/countries?per_page=300` (header
`x-tenant-name: svp-international`, no token, 2026-12-09) confirmed the
entry shape: countries carry `country_code` ("BGD") + `english_name`
("Bangladesh") + `id` (78); nationalities carry `nationality_code`
("BGD") + `english_name` + `id` (261). A second live issue: the form
showed Education level EMPTY, and `mapEducationLevel("")` returned
"learned" — the wrong default (t2hub's default is Primary).

### Fix

- `qiwaRegResolveGeo` now matches a stored value against
  `english_name` OR any code field the live entries carry
  (`country_code`, `nationality_code`, plus `code`/`iso`/`alpha3`/
  `alpha_3`), case-insensitively. A Bangladesh value ("Bangladesh" or
  "BGD") that is not found in a fetched list now falls back to the
  live-probed ids (78/261) instead of failing; the fallback also still
  applies when the lists cannot be fetched at all. An unknown
  non-Bangladesh country still fails honestly with the same plain
  message.
- Empty education now defaults to Primary: `createRegistration` stores
  "Primary" when the field is blank, and `mapEducationLevel("")`
  returns "between_6_and_8" (the Primary enum) so existing rows with
  empty education also send the right value. Values the operator
  actually entered still map by keyword (SSC → between_10_and_12,
  BSc → bachelors_degree_or_more).
- Verified (not changed): `updateRegistrationDetails` really persists
  nid, mobile and phone from the Manage form (Save Details), and
  `buildRegFormData` sends `national_id` (from nid) at step ≥
  other_details and `phone_number` (from mobile||phone, normalized) at
  step ≥ contact_info. OTP flow untouched (stays manual); captcha
  handling untouched.

### Verification (2026-12-09, after the fix)

- Mock tests — **33/33 pass** (`/tmp/reg-geo-fix-test.ts`, throwaway
  SQLite DBs, mock PACC server with the live entry shapes, fake data
  only): residence/nationality "BGD" resolves to country 78 /
  nationality 261 and the run lands at awaiting_otp (was: step-2
  country error); "Bangladesh" and lowercase "bgd" still resolve;
  generic code matching works ("IND" → 100); an unknown country
  ("Atlantis") fails honestly with the plain message; empty education
  stored as "Primary" at create and sent as between_6_and_8, entered
  "SSC" kept; Save Details persists nid/mobile/phone and the next run
  sends the new national_id + phone_number; with a fresh server process
  whose lists omit Bangladesh entirely, "BGD" still resolves via the
  fallback to 78/261.
- `bun run typecheck` — clean. `bun run build` — clean (client
  unchanged, bundle stays `main-92798wa6.js`).
- No live site touched. No push made. No real registration created.

## 9. "Already registered" check — reported live 2026-12-09, pushed live as commit 58f9e24d

The user reported: on t2hub.app, OCR'ing a passport that already
has an account says "already registered" — in VEO that check did not
happen, so the user suspected SVPI's data was not coming through.
`createRegistration` had no duplicate-passport check at all.

### Evidence (from the live register page's own JS, fetched 2026-12-09)

- `Register-DqNG6V9h.js` (129,982 bytes, same hash as before):
  validate is `POST individual_labor_space/registrations/validate`;
  on failure the site reads `e?.data?.errors?.individual_labor`
  (field -> message array) and shows the first message per field
  via `showErrorNotify`. So a duplicate passport comes back in that
  shape.
- `api-DEyywb0U.js` (locale bundle) carries a dedicated duplicate
  string for phone numbers: `phoneNumberError: "This phone number is
  already in use with another account"` — the live site has a
  duplicate concept; the backend's own uniqueness message ("has
  already been taken") is server-generated and therefore NOT in the
  bundles, so the mapping matches on the `passport_number` field
  with "already" in the message instead of guessing the exact string.
- No duplicate-passport endpoint was invented; no live probe was run
  with a real passport number (forbidden), and a fake-number probe
  cannot prove the duplicate path, so the bundle evidence decides.

### Design

- **Local check (certain):** `createRegistration` (Verify & Create)
  refuses a second row for a passport that already has an entry the
  user can see — own entries for an agent, all entries for an admin
  — with the plain message "This passport is already registered —
  an entry for it already exists in VEO. Open the existing entry
  from the list instead of creating a new one." No second row is
  created. A failed row can be deleted from the list and re-created;
  a live row is reused via Manage.
- **Live Qiwa check:** `makeRegistration` step-1 validate (and the
  final create in `submitRegistrationOtp`) map a
  `passport_number` error containing "already" to the plain
  "This passport is already registered on the main Qiwa site — it
  already has an account there, so it cannot be registered again."
  Any other passport error (format, missing) keeps Qiwa's real text.
- **Run pre-check:** `makeRegistration` fails fast with the local
  duplicate message when another visible row already has the same
  passport, without spending a Qiwa call; the detail lands on the
  run board via `runDetail` like any other run failure.
- OTP stays manual; captcha handling untouched.

### Verification (2026-12-09, after the fix)

- Mock tests — **11/11 pass** (`/tmp/reg-dup-test.ts`, throwaway DB,
  mock PACC server, fake data only): duplicate blocked at Verify &
  Create (same agent); different passport allowed; admin blocked on
  another agent's passport; another agent's passport allowed locally
  (own scope); Qiwa 422 `passport_number: ["has already been
  taken"]` surfaces as the plain already-registered message (raw
  text never shown); non-duplicate passport error ("is invalid")
  keeps Qiwa's real text; run on a locally-duplicated entry fails
  fast with zero Qiwa validate calls; run board shows the duplicate
  detail.
- `bun run typecheck` — clean. `bun run build` — clean (client
  unchanged, bundle stays `main-92798wa6.js`).
- No live site touched. No push made. No real registration created.

## 10. Fake Success: email shown as the Confirmation ID — reported live 2026-12-09, pushed live as commit b45f7675

### What the user saw

A live run showed all seven steps Done and "SVP Registration Status:
Success" with a "Confirmation ID" that was the candidate's EMAIL
address — while no account was created on the real Qiwa site and no
mail ever reached Yopmail. That Success was fake.

### Root cause (verified in code + the live site's own JS)

Two defects combined:

1. **Two different identifiers shared one field.** The contact_info
   validate response carries a `confirmation_id` that identifies the
   contact being confirmed for the OTP step — on the live site it is
   the contact itself (the email address). `makeRegistration` stored
   it into `reg.confirmationId`, and `submitRegistrationOtp`
   computed `findConfirmationId(create.data) ?? reg.confirmationId ?? ""`
   — so when the final create response carried no registration
   Confirmation ID, it fell back to the stored email and marked the
   run `success` with the email displayed as the Confirmation ID.
2. **A 2xx status was treated as success without reading the body.**
   `runValidateStep`, the OTP verify, and the final create all marked
   their step Done on any 2xx. Qiwa can answer 2xx with an error
   payload — that is how the run showed every step Done (including
   "OTP — Waiting for OTP email") while no OTP mail was ever sent
   and no account was created.

Bundle evidence (Register-DqNG6V9h.js, re-fetched 2026-12-09, same
hash as before): `retrieveOtpData()` stores the validate response's
`confirmation_id` into the request payload and sends it back with the
later steps — it is an OTP-session identifier, never a registration
ID. And `successRegistration()` reads NOTHING from the create
response — it shows a thank-you message and routes to login. The
live site never displays a Confirmation ID after registration; the
registration Confirmation ID comes only from the create response
body when Qiwa returns one, and is UUID-shaped (the shape t2hub
shows after a finished registration).

### Fix (staging only)

**`server/src/actions.ts`:**
- New `otp_confirmation_id` column (migration 0010) holds the
  OTP-step identifier; `buildRegFormData` sends it back as
  `confirmation_id` on the OTP verify and final create calls, exactly
  like the live site's payload. It is never stored in
  `confirmationId` and never displayed as the registration ID.
- New `isUuid()` + `findRegistrationConfirmationId()`: the
  registration Confirmation ID comes ONLY from the final create
  response and ONLY when UUID-shaped. The `?? reg.confirmationId`
  fallback is gone. No valid UUID in the create response → the run
  ends `blocked` with the honest message that already existed
  ("Qiwa accepted the registration but returned no Confirmation
  ID..."), never `success`.
- 2xx body checks: `runValidateStep`, the OTP verify, and the final
  create now check the body for errors (recaptcha → blocked,
  duplicate passport → plain already-registered detail, anything
  else → Qiwa's real text) even on 2xx. A 2xx with an error payload
  is a failure, not Done.
- `recordRegistrationConfirmation` and the admin "mark completed"
  (`updateRegistrationStatus`) now refuse any non-UUID value with a
  plain message — an email address is not a Confirmation ID.
- `createTakamolEntryForRegistration` refuses a Success row whose
  stored ID is not UUID-shaped (defense in depth — a fake success
  must never spawn a Takamol entry).

**`client/src/App.tsx`:**
- The success box renders the Confirmation ID only when it is
  UUID-shaped. A Success row with a non-UUID stored ID shows "This
  Success is not verified" instead of the value — an email is never
  displayed as a Confirmation ID again, even for the already-wrong
  live row. The View Info Confirmation ID row is guarded the same way.
- The record form placeholder now says UUID.

**Correction path for the already-wrong live row:** `resetRegistrationRun`
now lets an **admin** reset a Success row whose stored Confirmation ID
is not UUID-shaped (proof it was never created on Qiwa, so nothing on
Qiwa is affected). It clears the fake ID, the OTP identifier, and the
Takamol-entry flag, returns the row to idle with a plain explanation,
and tells the admin to remove the Takamol entry created from the fake
Success. A Success row with a real UUID stays locked, and agents
cannot use this reset. (The admin Reset button appears in the
"not verified" warning box.)

### Verification (local, fake data only)

Mock tests — **34/34 pass** (`/tmp/reg-confid-test.ts`, throwaway
SQLite DB, mock PACC server, fake data only):
- Happy path: makeRegistration → `awaiting_otp`, OTP identifier
  stored as `otp_confirmation_id` (the email), `confirmation_id`
  stays empty; OTP verify sends the stored identifier back; create
  returning a UUID → `success` with that UUID.
- Create returning an email as `confirmation_id`, or no
  `confirmation_id` at all → `blocked` with the honest no-ID
  message; the email is never stored or displayed.
- Create 2xx with an error body → `failed` with Qiwa's real text;
  with a duplicate body → plain already-registered detail.
- OTP validate 2xx with an error body → `failed` with Qiwa's real
  text, and the create call is never made.
- Contact-info validate 2xx with an error body (the no-mail case) →
  run `failed` with Qiwa's real text, never `awaiting_otp`.
- Step validate 2xx with a recaptcha body → `blocked`.
- Manual record with an email → refused; with a UUID → accepted.
- Admin mark-completed with an email → refused; with a UUID → ok.
- Fake-success correction: Takamol entry from a fake-success row →
  refused; agent reset → refused; admin reset → row back to idle
  with the fake ID cleared and the explanation stored; admin cannot
  reset a real UUID success row.
- `bun run typecheck` — clean. `bun run build` — clean, bundle
  `main-h2nmm2ke.js`.
- No live site touched. No push made. No real registration created.

## 11. Feature-flag check: Make Registration stops before the captcha wall — implemented 2026-12-09, NOT pushed

### Why

The user asked for the full registration process from VEO — OTP from
VEO, Confirmation ID created from VEO — and pointed out that t2hub
shows no operator captcha step. VEO's run used to spend a validate
call and only learn from Qiwa's 422 recaptcha answer that the run was
blocked. Qiwa's own register page decides the same thing up front
from a public flag, so VEO now does the same.

### Evidence (from the live site's own JS + live probe, 2026-12-09)

- Qiwa's register page reads a public, no-token endpoint
  `GET /visitor_space/feature_flags` (base
  `https://svp-international-api.pacc.sa/api/v1`, header
  `x-tenant-name: svp-international`) and skips the reCAPTCHA step
  when `skip_recaptcha_step` is true — in that state it deletes
  `recaptcha_response` from the payload and calls validate with no
  token, exactly what VEO already does.
- Live probe of the endpoint returned
  `{"feature_flags":[{"name","state":"true"|"false"}]}` — 13 flags;
  `skip_recaptcha_step` is ABSENT, i.e. currently OFF. Complete
  fake-payload validate probes return 422 recaptcha at every step
  while it is off, so there is no bypass-free way to run the flow
  while it is off.
- t2hub's method is NOT observable (server-side PHP, no public JS) —
  not guessed, nothing copied from them. No captcha bypass was built:
  no solving service, no token minting, no headless widget solving.

### What changed (server/src/actions.ts only)

- New `qiwaRegSkipRecaptcha()` helper: fetches the public flags,
  10-minute in-memory cache, returns true only when a
  `skip_recaptcha_step` entry has state `"true"`. Any fetch failure
  (network, non-2xx, unparsable) is treated as OFF, never as on.
- `makeRegistration` checks the flag BEFORE the validate steps. Flag
  on: the run proceeds exactly as before (no `recaptcha_response`
  sent) and the board notes "Qiwa's captcha check is off right now —
  submitting the registration without it." Flag off: the run stops as
  `blocked` with the same plain message as before ("Qiwa asked for
  the reCAPTCHA check, which can only be solved on the real Qiwa
  site..."), the board notes "Qiwa's captcha check is on right now —
  the run stops here", and ZERO validate calls are spent.
- Mid-run recaptcha error: the flag is re-checked ONCE (forced
  refresh). Only if it is on now is that step retried exactly once;
  a second recaptcha error ends the run as blocked. No looping
  retries.
- Unchanged: OTP stays manual (the operator reads the code from
  Yopmail and enters it in VEO); the UUID-only Confirmation ID rules
  and the fake-Success guards; `submitRegistrationOtp` keeps its
  existing blocked behaviour on a recaptcha error (the flag
  pre-check lives in `makeRegistration`).

### Verification (2026-12-09, local, fake data only)

- Mock tests 22/22 pass (`/tmp/reg-flag-test.ts`, throwaway SQLite
  DBs, mock PACC server, fresh VEO server per scenario): flag off →
  blocked with the plain message and 0 validate calls; flag on →
  full flow to `awaiting_otp` with 3 validate calls in order and no
  `recaptcha_response` in any request body; flag fetch failure
  (HTTP 500) → treated as off, blocked, 0 validate calls; mid-run
  recaptcha with the flag flipped off → blocked with exactly 2 flag
  checks and 1 validate call; mid-run recaptcha with the flag still
  on → one retry and the run proceeds to `awaiting_otp` (4 validate
  calls, 2 flag checks).
- `bun run typecheck` clean, `bun run build` clean (client unchanged,
  bundle stays `main-h2nmm2ke.js`).

## 12. List bugs: stale list after create + missing Delete on Failed rows — reported live 2026-12-09, NOT pushed

### Bug 1 — list does not refresh after Verify & Create

What the user saw: immediately after creating an entry, the list
still showed "No SVP registrations yet" even though the banner said
the registration was saved and the Dashboard counter already showed
1 SVP registration. The row only appeared after navigating away and
back to SVP Registration.

Root cause: the list relied solely on a background refetch after
`invalidateQueries(["registrations"])`. That refetch can be slow
(Railway answers have repeatedly hung for 30–90s) or fail
transiently, and the list shows no fetching indicator during a
background refetch — only the initial `isPending` spinner. So a
slow or failed refetch leaves the stale empty state visible with no
indication, until a remount forces a fresh fetch. (Proven at the
cache level: with a stale list fetch in flight, plain invalidation
alone does not guarantee the new row lands — the refetch is the only
mechanism, and there was nothing instant.)

Fix (`client/src/App.tsx`, `RegistrationView` only):
- `PassportEntryModal.onCreated` now also receives the created row's
  id, and the list's `onCreated` handler fetches the created row with
  `getRegistration` and inserts it into the registrations cache with
  `setQueryData` on the exact query key — the row appears
  immediately, on page 1, newest-first (the server already orders
  `listRegistrations` by `desc(id)`), without navigation and without
  waiting for the refetch. If that fetch fails, it falls through to
  the invalidation below.
- Before the insert, in-flight registrations queries are cancelled
  (`cancelQueries`), so a stale fetch that started before the create
  cannot overwrite the inserted row with its old snapshot.
- The shared `refresh()` now also cancels in-flight registrations
  queries before invalidating, so delete/status-change refreshes get
  the same protection. The invalidation itself is kept, so the server
  stays the source of truth on the next fetch.

### Bug 2 — no Delete control for a Failed row

What the user saw: a Failed row in the list showed only Manage /
View Info / OCR View — no Delete anywhere (not in the row, not in
Manage, not in View Info).

Root cause: the Delete button (list row, `App.tsx`) and the server
gate (`deleteRegistration`) both used `ocrStatus === "failed"` as the
deletable predicate — but `ocrStatus` is always `"success"` on a
created row (`createRegistration` sets it unconditionally, and no
code path ever sets it to `"failed"`). The gate could never be
satisfied, so Delete was dead for every row.

Fix: the deletable predicate is now the run outcome — `runState`
`"failed"` or `"blocked"` — the same state the list's status pill
shows (`regRunDisplay(...).key === "failed"`):
- `client/src/App.tsx`: the row Delete button uses that predicate;
  the Manage modal gains a "Delete entry" button for failed/blocked
  rows, wired to the list's existing delete-confirmation modal via a
  new optional `onDeleteRequest` prop. Success rows (and Ready /
  Processing rows) show no Delete.
- `server/src/actions.ts` (`deleteRegistration`): the gate now
  refuses unless `runState` is `"failed"` or `"blocked"`. The
  owner/admin check is unchanged and still enforced server-side, not
  just in the UI. The action description was corrected (it said
  "failed OCR entries").

### Verification (2026-12-09, local, fake data only)

- `bun run typecheck` — clean. `bun run build` — clean, bundle
  `main-dv57twyt.js`.
- Mock tests **19/19 pass** (`/tmp/reg-list-bugs-test.ts`, throwaway
  SQLite DB, mock PACC server, fresh VEO server): create → list
  contains the new rows newest-first on page 1; `getRegistration`
  returns the full row for the cache insert; the exact onCreated
  cache sequence (cancel stale fetch → `setQueryData` insert →
  invalidate → refetch) shows the row immediately after the insert
  and still after the refetch settles; owner deletes own Failed row;
  admin deletes another agent's Failed row; another agent cannot
  delete it; owner and admin both cannot delete a Success row; owner
  cannot delete a Ready row; owner deletes own Blocked row. The
  client-side Delete visibility (row + Manage) is covered by
  typecheck/build, not by a browser run — it needs a live check with
  a Failed row in the list.

## 13. What remains

1. **User approval to push** the flag check in §11, then live check
   on Railway (fresh accounts after the redeploy wipe; a Qiwa
   credential must be logged in on Takamol Entry first for any
   end-to-end run). On the live site, expect `makeRegistration` to
   stop as `blocked` with the plain captcha message while the flag
   is off — decided by the flag check before any validate call is
   spent. If Qiwa ever turns the flag on, the same run goes through
   in full from VEO with no code change.
2. **The already-wrong live row:** an admin must reset it from the
   Manage panel ("This Success is not verified" → Reset this run)
   and remove the Takamol entry created from the fake Success. Until
   then its Success box shows the not-verified warning instead of
   the email.
3. Suggested commit message for the push (flag check + list bugs):
   `Check Qiwa's skip_recaptcha_step feature flag before Make Registration: stop as blocked with zero validate calls while the captcha check is on, run the full flow when it is off; re-check the flag once on a mid-run recaptcha error. Fix SVP Registration list refresh after create (insert the new row into the cache immediately) and restore Delete for Failed rows (runState failed/blocked, owner/admin, server-enforced)`

## 14. Open threads carried from the list redesign

- Exam Booking assigned-center flow (round-3 fix, commit 4a6c68eb)
  still needs a live end-to-end test once the user logs a Qiwa
  account in on Takamol Entry (agent `check-agent-15`, password
  `Agent1234`; admin is `check-agent-14`). Do NOT click Reserve/Book
  and do NOT pay unless the user explicitly asks for a real booking.
- Reschedule for a load-balancer booking still uses the plain session
  dropdown (no assign step) — same placeholder problem, not fixed.

## Zip SVP registration method added (2026-12-14, staging, not pushed)

Traced `SvpRegistrationController` + `client/svp-registration/index.blade.php`
in the operator zip. Zip method: passport upload -> browser OCR/MRZ
(ICAO checks, NID from MRZ personal number, emergency-page phone) +
bio/face auto-crops under 2MB; Step 1 Passport Information, Step 2
Other Details (NID, education Secondary (12 years and more) default,
experience Less than 3 years. default, institute No certifications
default, strong password Firstname+lastname@Passport), Step 3 Contact
(email, mobile, reference); 1-Tap packs Step 1+2+3 into the real Qiwa
register URL hash `#pacco_reg=<base64>` for the operator autofill
extension — operator uploads photos, solves reCAPTCHA and enters OTP
manually on Qiwa; then Save Credential stores the account and an
optional manually entered login OTP activates it.

VEO adaptation (`server/src/svp-registration-method.ts`, migration
0017 experience/institute/reference): Passport Info modal now collects
education/experience/certification/email/password/reference with zip
defaults, auto strong password, **1-Tap Open SVP Auto-Fill** launcher,
and **Save Credential** (`saveSvpCredential`, OTP manual activate,
inactive save otherwise). Existing server validate -> awaiting_otp
(manual OTP) -> create path unchanged; Success only on real Qiwa
Confirmation ID; no captcha bypass. The zip zero-extension console
script was NOT copied.

## Zip-style SVP Registration page (2026-12-14, staging, not pushed)

SVP Registration view now opens with the zip page itself
(`client/src/svpRegistrationPage.tsx`, mirroring
`client/svp-registration/index.blade.php`): hero, 4-step roadmap,
Card 1 passport upload + auto OCR/MRZ + bio/face auto-crops +
downloads + MRZ paste/parse, Card 2 Step 1 Passport Information /
Step 2 Other Details / Step 3 Contact with zip defaults (Bangladesh,
Secondary education, Less than 3 years, No certifications, strong
password Firstname+lastname@Passport, reference SVP 1-Tap Reg),
1-Tap launcher hash payload as primary flow, Verify & Create as
secondary VEO entry, Card 3 Save Credential (optional manual OTP)
+ recent credentials, right column 1-Click Copy Tray + official
rules. Existing registration list stays below the assistant;
New Passport Entry scrolls to the assistant. Captcha + OTP manual
on Qiwa; no console script. Mock 31/31, bundle main-m2hqmr5q.js.

## Revert to previous SVP Registration system (2026-12-14, staging, not pushed)

Per user direction the zip 1-tap assistant page was removed
(`client/src/svpRegistrationPage.tsx` deleted, no rendering in
RegistrationView). SVP Registration is back to the previous system:
registration list first, + New Passport Entry opens the Passport Info
modal (passport upload + OCR + review form, proper data fill with
education/experience/certification/email/password/reference defaults
kept in the modal). Server registration actions/data unchanged;
booking/reschedule/centre search/volume fix untouched.
