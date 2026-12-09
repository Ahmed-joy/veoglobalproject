# Test Center Fetch — Exam Booking (2026-12-07)

The user asked to build it and see if it works: the test center the
operator picks (e.g. **Bangladesh German TTC**) must come to VEO's
server and be selectable in Exam Booking, because the center chosen
at booking is the center on the exam slip/ticket (verified: Sumon
Mia ticket 6483053 shows Nilphamari Technical Training Center +
address + date + time).

## The call used

There is **no separate centers endpoint** on the live API. The
center names come from **inside the sessions**, exactly like Pacco
does it (`ExamBookingController::getCities` / `getAvailableDates` and
`saveTestCenterAndSessionToDatabase`):

```
GET https://svp-international-api.pacc.sa/api/v1/individual_labor_space/exam_sessions
  ?category_id=<occupation category id>
  &city=<city>
  &per_page=100&page=<n>
  &locale=en
Headers: Authorization: Bearer <saved credential token>
         x-tenant-name: svp-international
         (NO Content-Type on a GET — PACC answers HTTP 529 for that)
```

Each item in `data.exam_sessions` carries a nested
`test_center` object — `session.test_center.name` (with
`id`/`test_center_id`, `address`, `city`) — or, on some sessions,
the flat `test_center_name` / `test_center_id` fields. The names
are shown **exactly as the API gives them** (e.g.
"Bangladesh German TTC", "Arkan Al-Taameer for professional
classification - Dhaka"). Nothing is invented.

## What changed

### `server/src/actions.ts`
- **New action `paccoBookingCenters`** (after `paccoBookingCities`):
  credential + category + city → `paccoFetchSessions` (paginated,
  up to 10 pages of 100, like Pacco) → extract unique centers from
  `paccoSessionTestCenter()` (nested `test_center` first, then flat
  fields) → dedup by center id, then by name+city → upsert each
  into VEO's `test_centers` table (existing `paccoUpsertTestCenter`
  when an id exists, name+city upsert otherwise; a cache failure
  never hides the live list) → return `{centers: [{id, name,
  address, city}], error}`. Sessions with no center name are
  skipped. On API failure the real error is returned
  (e.g. 401/403 → "This Qiwa token is expired — reboot the
  credential for a fresh code."), never a fake list.
- **`paccoBookingDates`**: optional `testCenterName` — dates are
  filtered to that center (items with no center info pass through).
- **`paccoBookingSessions`**: optional `testCenterName` /
  `testCenterId` — sessions at another named center are hidden. A
  load-balancer placeholder (no time AND no center) always passes
  through (its real center only comes from the assignment step); a
  session WITH a time but no center is hidden instead of shown
  under the wrong center.
- **`paccoBookingReserve`**: optional `testCenterAddress` /
  `testCenterCity` — saved with the booking when the reservation
  response carries no center of its own (it already fell back to
  the request's `testCenterName`).

### `client/src/App.tsx` — `ExamBookingView`
- Flow is now PACC order, 8 steps: Credential → Occupation →
  City → **Test Center** → Date → Language → Session → Review.
- New **Test Center** dropdown after City, populated from
  `paccoBookingCenters` — option text is the center name plus its
  address when known. Dates load only after a center is picked;
  sessions/dates refetch when the center changes.
- If the API returns no centers for a city (or fails), a **red
  error box** shows the real reason — never a blank step.
- The chosen center shows in **Review** (fallback when the session
  itself carries no center) and is sent to Reserve, so it is saved
  with the booking (`testCenterName` / `testCenterAddress` /
  `testCenterCity`).
- No changes to the login flow, the load-balancer assign flow, or
  styling beyond the new field.

## Verification (all local; NOT pushed to GitHub)

- `bun run build` and `bun run typecheck` clean (client bundle
  `main-3yep6mk6.js`).
- **Mock PACC end-to-end** (local mock server returning live-shaped
  payloads; scripts in `/tmp/centerfetch/` — ephemeral, throwaway
  DB, fake token, **29/29 PASS**):
  - **Dhaka mode — centers 13/13:** exactly 3 centers returned —
    "Bangladesh German TTC" (id 101, "Mirpur -2, Dhaka 1216,
    Bangladesh", Dhaka), "Arkan Al-Taameer for professional
    classification - Dhaka" (full Khilkhet address), "Kishoreganj
    Technical Training Centre"; duplicates across sessions deduped
    (German TTC on 3 nested + 1 flat session = 1 center), nameless
    / center-less sessions skipped; `test_centers` table holds
    exactly 3 rows; a second call does not duplicate rows.
  - **Sessions filter — 6/6:** German TTC filter returns 4
    sessions, all at German TTC; Arkan filter returns 2; no filter
    returns 9; flow `targeted`.
  - **Paged mode — 2/2:** page 1 returns exactly 100 sessions,
    page 2 returns 1 more — pagination continues and yields 2
    centers (German + Arkan).
  - **Empty mode — 2/2:** 0 centers, no error (API answered).
  - **401 mode — 2/2:** 0 centers, honest "token is expired" error.
  - **Load-balancer mode — 2/2:** placeholders pass the center
    filter, `loadBalancer: true`.
  - **Real PACC API, dummy token — 2/2:** 0 centers, honest
    "token is expired" error, no crash, nothing saved.

## Honest limits

- **Not pushed.** The parent asks the user before pushing to
  GitHub. After push + Railway redeploy the SQLite DB wipes again,
  so the Qiwa credential must be re-added and Exam Booking re-tested
  live.
- **No live end-to-end test yet** — the mock proves the code path,
  but a real booking at German TTC still needs a live check with a
  real credential (the user picks the date/occupation).
- **Load-balancer countries (Bangladesh):** Qiwa assigns the time
  and location automatically and randomly — the chosen center is
  the operator's pick and is saved as the fallback, but the
  ASSIGNED session's center is what Review shows and what Qiwa
  puts on the slip. That is the live site's own behaviour, not a
  VEO limitation.

---

# Round 2 — date first, then the center (2026-12-07)

Live check 2026-12-07 01:20 +06 (agent check-agent-12, credential
MD RAJU AHAMED Active) found two problems with the round-1 build
(commit 28b952a5):

1. **Wrong order.** Test Center sat at step 4 (after City, before
   Date) and the Date dropdown was disabled until a center was
   picked ("Select test center first"). The user wants the
   opposite: the center comes AFTER the date is selected.
2. **Zero centers live.** Qiwa returned ZERO test centers for
   Load and Unload Worker in Dhaka, Chattogram and Sylhet — the
   dropdown showed only "Select test center" with the red error
   "Qiwa listed no test centers for Dhaka". The flow was blocked
   at step 4 regardless of order. The round-1 mock passed (29/29)
   only because it invented center-bearing sessions without a
   date filter.

## Root cause (verified against the live Qiwa JS bundles)

Re-fetched the live site's own bundles on 2026-12-07
(`BookingAppointment-Dz-JZETM.js`, `BookingDateAndSession-
CD7036mj.js`, `api-DEyywb0U.js`):

- The live site has **no test-center picker step at all**. Its
  steps are: occupation+city → language → date+session → summary.
  A center is never picked before the session/assignment.
- **Dates** come from `GET exam_sessions/available_dates`
  `{category_id, country_id, start_at_date_from: today,
  available_seats: "greater_than::0", status: "scheduled",
  per_page: 1000}` — and the items **carry `test_center`** (the
  live site filters its own dates by `test_center?.city`).
- **Sessions** come from `GET exam_sessions`
  `{reservation_id, category_id, city, exam_date}` — with
  `available_seats: "greater_than::0"` only when NOT load
  balancer. **The call sends `exam_date`.** The round-1 VEO call
  sent NO `exam_date` — it asked for the unfiltered list.
- For a load-balancer country (Bangladesh: `targeted: true` +
  `load_balancer: true`) the sessions returned are **placeholders
  (id only, no `test_center`)** — the live site shows NO session
  cards for them and the center only appears after the temporary
  reservation assigns a real session (`GET exam_sessions/{id}`).
  So the old unfiltered call could never yield a center for
  Bangladesh.
- **Category_id is NOT the bug.** VEO resolves flat
  `category_id` first, then nested `category.id` — exactly like
  the live site (`occupation.category_id` /
  `occupation.category.id`). Dates already loaded live for Load
  and Unload Worker with the same category_id, which uses the
  same value. Verified in the mock (see A0 below).
- **Why the PACC panel matched German TTC** for Offices/Dhaka/
  Dec 10 while VEO got nothing: the panel's `getSessionsList`
  sends `exam_date` + `country_id: 78` + `methodology:
  'in_person'`, AND its center display resolves from its own
  `test_centers`/`exam_sessions` tables first
  (`getTestCenterFromDatabase` — "Only verified DB centers are
  used"), i.e. centers accumulated from previous SVP runs. VEO's
  cache was empty, so there was no second source.

## The fix

### `server/src/actions.ts` — `paccoBookingCenters`
- New optional `date` (YYYY-MM-DD) + `countryId` params, and a
  new `detail` field in the response (explains an
  answered-but-empty result, e.g. how many sessions came back
  without a center).
- When a date is given, centers are derived in order:
  1. `available_dates` items for the picked date (same params
     as the dates action) — items whose city matches and whose
     date is the picked date, centers read from their nested
     `test_center`;
  2. `exam_sessions?category_id&city&exam_date=<date>` (the live
     site's `getSessions` shape);
  3. only when sessions came back but none named a center, the
     same call in Pacco's shape (+`country_id` when known,
     +`methodology: in_person`) — the panel's own session call,
     the only live evidence of a center-bearing response.
  Without a date the old unfiltered fetch is kept. Dedup (by
  center id, then name+city) and the `test_centers` upsert are
  unchanged. On total failure the real error is returned; when
  the API answered but no center was found, `error` stays null
  and `detail` says what came back.
- `paccoBookingDates` is unchanged (its `testCenterName` filter
  is simply no longer sent by the client).

### `client/src/App.tsx` — `ExamBookingView`
- Flow is now: Credential → Occupation → City → **Date** →
  Language → **Test Center** → Session → Review (stepper, step
  pills and intro text updated; the Date field is now rendered
  before Language/Test Center in the form grid too).
- **Date is never blocked on a center**: the dates query is
  enabled on city alone; picking a date clears the center (the
  center list depends on the date); picking a center no longer
  clears the date.
- **Centers load after the date is picked** (`paccoBookingCenters`
  with `date` + `countryId`).
- **Load balancer:** when the center list for a date is empty,
  the step shows the ASSIGNED center (read-only) once
  `paccoBookingAssignSession` lands — adopted as the step's
  center so Review/Reserve keep working; while assigning it
  shows "Qiwa assigns the test center automatically after the
  date is picked — assigning…".
- **Empty centers:** the red error box now keys off the picked
  date ("Qiwa listed no test centers for Dhaka on 2026-12-10 —
  try another date or city.") and shows the server's `detail`
  (or the real error) — never a blank step, never a generic
  "check the token".

## Verification (all local; NOT pushed to GitHub)

- `bun run build` and `bun run typecheck` clean (client bundle
  `main-4mm0bfav.js`).
- **Mock PACC end-to-end** (updated scripts in `/tmp/centerfetch/`,
  throwaway DB deleted per run, fake token, **48/48 PASS**):
  - **A0 — category_id 4/4:** flat `category_id` kept
    (Offices → 55); nested `category.id` used when flat is
    missing (Load and Unload Worker → 77); no category
    anywhere → null. Suspect (a) cleared.
  - **A — centers with date (dhaka) 13/13 + back-compat:** 3
    centers for Dhaka/Dec 10 (German TTC id 101 with exact
    address, Arkan, Kishoreganj); `detail` null; `test_centers`
    holds 3 rows; second call adds no duplicates; the no-date
    call still returns 3 centers.
  - **A6 — dates 1/1:** dates load with no center picked
    (`["2026-12-10", "2026-12-11"]`).
  - **E — sessions filter 6/6:** German filter 4 sessions, Arkan
    2, no filter 9, flow `targeted` (unchanged).
  - **B — paged 2/2, C — empty 2/2 + honest detail, D — 401
    2/2** (honest "token is expired"), **F — lb 2/2**
    (placeholders pass the filter, `loadBalancer: true`).
  - **A2 — dated mode 4/4 (the live bug, reproduced + fixed):**
    no date → 0 centers with honest detail; with
    `date=2026-12-10` → 3 centers incl. German TTC.
  - **A3 — ad-only 2/2:** centers come from `available_dates`
    even when every session is a placeholder.
  - **A4 — pacco-shape 2/2:** the `methodology: in_person`
    fallback returns 3 centers when the live-site shape
    returns placeholders only.
  - **A5 — dates-no-center 3/3:** 0 centers, no error, honest
    detail ("none named a test center").
  - **G — real PACC API, dummy token 2/2:** 0 centers, honest
    "token is expired" error, nothing saved.

## Honest limits (round 2)

- **Not pushed.** The parent asks the user before pushing.
- **No live end-to-end test yet** — the mock proves the new
  code paths, but whether Qiwa returns centers for a real
  credential + date (e.g. Offices/Dhaka/Dec 10 → German TTC)
  still needs a live check with a real credential after push.
  If live still returns zero centers for Load and Unload Worker,
  the remaining explanations are: (i) the API genuinely lists
  no center-bearing sessions for that occupation/city/date, or
  (ii) the panel's match came from its own DB cache, in which
  case VEO's `test_centers` cache only fills up from assigned
  sessions over time.
- **Load-balancer note, unchanged:** for Bangladesh the assigned
  session's center is what Review shows and what Qiwa puts on
  the slip; the Test Center step shows it read-only once
  assigned.

---

## Round 3 — load-balancer Test Center step must not block (2026-12-07)

### Live facts that forced this round

Live check 2026-12-07 01:34–01:43 +06 (agent check-agent-13,
MD RAJU AHAMED Active, commit 0b8bff58, bundle
`main-4mm0bfav.js`): the stepper order was right and the date
was no longer blocked on a center — but the Test Center
dropdown stayed EMPTY for every date/city tried (Dhaka
2026-12-20/21/22/23/24, Chattogram 2026-12-29/30, Sylhet
2026-12-13; 215–221 items answered, NOT ONE naming a test
center), the stepper stayed stuck on step 6, and Review was
unreachable. Each date pick burned a temporary seat hold until
Qiwa refused with 422 "You have exceeded the maximum number
of temporary seat holds. Please try again after 30 minutes."

### Root cause (three defects, not one)

1. **Numeric ids were read as "missing".** Qiwa's Rails API
   returns ids as INTEGERS — the temporary reservation's
   assigned `exam_session_id` and the assigned session's own
   `id` are numbers, not strings. VEO's `paccStr` returns null
   for a number, so every assign dropped the id Qiwa had just
   given it and reported "Qiwa created the temporary hold but
   did not assign a session" — while the hold itself WAS created
   (and burned). Same class of bug in `paccoSessionToOut`
   (numeric session id → null → "its details could not be
   read"), the slot-hold id, the reserve `remoteId`, and every
   other id read. Pacco (PHP) never noticed because it is
   type-agnostic. This is the main reason no assign ever landed
   live: 8 date picks = 8 burned holds = 422.
2. **The client guard key used the raw placeholder-id order.**
   Every sessions refetch (language auto-select, adopting the
   assigned center — the sessions query key includes
   `testCenter?.name`) could return the same ids in a different
   order, and the old `lbSessionIds.join(",")` key treated that
   as a new date → a NEW temp hold. That is how the hold limit
   was burned even without picking many dates.
3. **The adoption effect was gated on the centers query.**
   It required `centers.data` to exist AND be empty before
   adopting the assigned center — so a pending or errored
   centers query blocked the adoption even after the assign had
   landed. And the step itself was still a manual `<select>`
   whose empty list blocked step 6, contradicting the page's own
   intro ("for Bangladesh Qiwa assigns it automatically").

### Fix

**Server (`server/src/actions.ts`):**
- New `paccIdStr(v)`: accepts a finite integer (stringified)
  or a non-empty string; used for ALL id-typed reads (35
  sites): temp-response `exam_session_id` (plus deeper nesting
  — `data.exam_session.id`,
  `data.temporary_seat.exam_session.id`), session/slot/site/
  center/reservation/payment ids. Names, dates, times and
  statuses still go through strict `paccStr`.
- `paccoBookingAssignSession`: server-side idempotency cache —
  one temp hold per (credential, category, city, date, SORTED
  placeholder set); a repeat call (re-render, double submit,
  re-pick) inside the hold window returns the cached assigned
  session with NO new POST. Entries live until the hold's
  `expired_at` (capped 15 min, 5 min when Qiwa gives no
  expiry); failed assigns are never cached, so a retry can run.
- Assign now sleeps 1s after the temp hold (like Pacco's
  `ReservedExamBookingController`) and retries the GET-by-id
  once on 404 only; any other failure (401, 422, 500) fails
  straight away with Qiwa's real error.

**Client (`client/src/App.tsx`, `ExamBookingView`):**
- For load-balancer countries the Test Center step is now
  READ-ONLY — no dropdown at all. It shows "Assigned by Qiwa:
  <name> — <address>" once assigned, "assigning…" while
  pending, Qiwa's real error + a **Retry assigning** button on
  failure, and a plain "pick a date first" note before that.
  Never a blank step, never a fake center.
- The manual `<select>` renders ONLY for non-load-balancer
  countries, where dated sessions actually carry centers.
- Adoption no longer waits on the centers query: the assigned
  center is adopted as soon as `assignedSession.testCenterName`
  exists, so `stepNo` advances past 6 and Review becomes
  reachable.
- Guard key is built from the SORTED placeholder ids (+ a retry
  nonce); the ids are still SENT to Qiwa in list order. The
  guard ref stays set on failure (no auto-retry loop); the
  Retry button bumps the nonce so the same date can be assigned
  again on purpose. Nonce resets on credential / occupation /
  city / date change and after a successful reserve.
- The red "Qiwa listed no test centers" box and the centers
  `detail` line ("221 items but none named a test center") are
  hidden for load-balancer countries — for Bangladesh an empty
  center list is the normal state, not an error.

### Verification (mock harness, `/tmp/centerfetch/`)

New mock modes: `lb-num` (numeric assigned id + numeric
session id), `lb-422` (422 hold limit), `lb-slow` (first
GET-by-id 404s, then succeeds); new `POST /temporary_seats`
(422s when the ids are not sent as an array), `GET
/exam_sessions/{id}`, and a `/counts` endpoint proving how many
temp holds the mock actually saw. New driver sections H–L plus
a G extension. Full run: **79 passed, 0 failed** (all round-1/2
sections still pass, plus):

- **H — LB assign 12/12:** 2 placeholders, `loadBalancer:
  true` → assign returns `s-assigned`, center "Bangladesh
  German TTC", address "Mirpur -2, Dhaka 1216, Bangladesh",
  city Dhaka, start 09:30, hold expiry returned, exactly **1**
  temp hold, assigned session cached in `exam_sessions` with
  the center name.
- **I — idempotency 3/3:** repeat assign + reordered ids return
  the same assigned id; still exactly **1** temp hold.
- **J — lb-num 4/4:** numeric assigned id `987` read as a
  string, center name present, exactly 1 temp hold. (This is
  the live bug, reproduced and fixed.)
- **K — lb-422 5/5:** no data; error contains "exceeded the
  maximum number of temporary seat holds", "30 minutes", and
  "422"; the failed POST happened once.
- **L — lb-slow 5/5:** 404 retried, assign succeeds, center
  name present, exactly 1 temp hold, by-id read twice.
- **G — real PACC API, dummy token 3/3:** centers 0 with
  honest "token is expired", and now also assign → honest
  "token is expired".
- **E — non-LB unchanged 1/1:** dhaka mode sessions report
  `loadBalancer: false`, so the manual dropdown still shows
  there (sections A/E: 3 centers).

Build: `bun run build` clean (bundle `main-tq3m9287.js`);
`bun run typecheck` (client + server) clean.

### Honest limits (round 3)

- **Not pushed.** The parent asks the user before pushing.
- **No live end-to-end test yet.** The mock proves the assign
  path end to end (temp hold → assigned session → center name →
  cache), but the live proof still needs a real credential after
  push: pick a date in Exam Booking and the Test Center step
  should show "Assigned by Qiwa: <center name>" read-only, then
  Review and Reserve become reachable. The client-side step
  advance (adoption → `stepNo` past 6) is verified by build +
  typecheck + code review only — no live browser run was
  possible from this task.
- **The 422 hold limit from the 01:43 +06 live check is still
  in force for ~30 minutes from then** — the first live retest
  may still hit it until the window passes; that is Qiwa's
  limit, not a VEO bug, and the UI now shows its real message
  with a Retry button.
- **Reschedule for a load-balancer booking** still uses the
  plain session dropdown (no assign step) — the same
  placeholder problem would apply there; not fixed in any
  round so far.
