# Load-Balancer Fix — Exam Booking (2026-12-06, second round)

Fixes the two bugs that REMAINED after commit d8de9800, found live on
2026-12-06 (agent check-agent-8, Qiwa account MD RAJU AHAMED Active;
occupation Load and Unload Worker, Rajshahi, 2026-12-09, Bengali):
the session card showed the literal word "Session" as the title with
an empty center name and "Seats: —", and Reserve failed with
"Booking failed. Qiwa answered HTTP 400: param is missing or the
value is empty or invalid: methodology".

## Root cause (from the live site's own JS bundles)

**Bangladesh is a LOAD-BALANCER country** (`targeted: true` +
`load_balancer: true` on the country). The live site
(`BookingDateAndSession`) reads it as `isLoadBalancerActive` off the
selected country, and for such countries:

- The sessions list is **never rendered at all**
  (`localSessions.length > 0 && !loading && !isLoadBalancerActive`).
  Instead the alert shows, word for word:
  *"Once you choose the test date, the time and location will be
  assigned automatically and randomly."*
- The sessions the API returns for the date are **placeholders — id
  only, no time, no center, no seats**. The list is auto-selected
  (`isLoadBalancerActive && chooseSession(r)` — the whole array).
- On the summary step the site creates the temporary reservation
  with `exam_session_id` = **the whole placeholder list as an array**
  (+ `country_id`, `category_id`), and the response carries the
  **ASSIGNED session id** in `exam_session_id`. It then fetches that
  session by id (`GET exam_sessions/{id}`) — that is the real session
  with time + test center — and the Review shows it. The reservation
  POST uses the assigned id.
- The sessions GET for load balancer does **not** send
  `available_seats: "greater_than::0"` (the live `getSessions`
  only adds it when NOT load-balanced) — placeholders carry no seat
  count, so the filter would hide them.

VEO did the opposite of all of that: it rendered the placeholder as
a card ("Session" title, empty center), and its Reserve POST sent
the placeholder id with no methodology. The API cannot derive a
methodology from a placeholder id, so it answered HTTP 400
"methodology missing". Pacco's proven body (`bookSingleSession`)
sends `methodology: "in_person"` on the same POST, and the live
site's `handleCreateSession` sends no methodology only because it
always posts a REAL session id.

## What changed

### `server/src/actions.ts`
- `paccoCreateTemporaryReservation` now accepts
  `examSessionId: string | string[]` (array for load balancer) and
  returns `{expiredAt, examSessionId}` — the assigned id off the
  response — instead of just the expiry string.
- New `paccoFetchExamSessionById` (live `getExamSessionById`):
  `GET /individual_labor_space/exam_sessions/{id}`, unwraps
  `exam_session` / `data` / bare object.
- New shared `paccoSessionToOut` mapper (module-level
  `PaccoSessionOut` type) used by the list and the assign step.
- `paccoBookingSessions`: response adds `loadBalancer: boolean`
  (from `paccoFetchCountry`'s `loadBalancer` flag, plus a fallback:
  if every returned session is a placeholder — no time, no center —
  it is treated as load balancer even when the country lookup failed
  or lied). The targeted path omits the `available_seats` filter
  when load-balanced, exactly like the live `getSessions`.
- New action `paccoBookingAssignSession`: temp reservation with the
  placeholder ids (array when >1, plain string when 1 — the
  plain-string temp call is the one proven to succeed) → reads the
  assigned id → `GET exam_sessions/{id}` → returns
  `{assignedSession, expiredAt}`. The assigned session carries the
  real time range + TEST CENTER NAME.
- `paccoBookingReserve`: request adds `assignedSessionId` and
  `tempAlreadyCreated`. The POST uses the assigned id (never a
  placeholder) and now sends `methodology: "in_person"` (Pacco's
  proven body; the API 400s without it). When `tempAlreadyCreated`
  is set the second temporary reservation is SKIPPED — a second one
  would assign a DIFFERENT random session and strand the first
  hold. The temp step (when it runs) uses the effective session id.

### `client/src/App.tsx`
- New `BookingSession` type + `assignedSession` /
  `assignedExpiresAt` / `assignError` / `assignPending` state and a
  guard ref so one date creates exactly one temporary hold.
- Load balancer: the first placeholder id is auto-selected as the
  selection key; the assign action runs once per
  credential+category+city+date+ids key. The sessions step shows the
  live site's alert instead of cards, plus the assign status
  ("Assigning your time and test center…" / error / assigned time +
  center name + hold expiry). The Review stays hidden until the
  assignment lands — a placeholder is never reviewed or booked —
  and then shows the assigned time + TEST CENTER NAME, with the hold
  expiry note. Reserve is disabled while assigning or unassigned.
  Reserve passes the assigned session's fields, `assignedSessionId`
  and `tempAlreadyCreated: true`.
- Card title fallback is now the date, never the literal word
  "Session" (same fix in the reschedule dropdown).

No changes to the login flow, the 7-step structure, or styling
beyond these fixes.

## Verification (all local; NOT pushed to GitHub)

- `bun run build` and `bun run typecheck` clean
  (client bundle `main-806w52cq.js`).
- **Mock PACC load-balancer end-to-end** (new mode in
  `/tmp/sessionfix/mock-pacc.ts`, driver
  `/tmp/sessionfix/run-lb-tests.ts`, runner `run-lb.sh`):
  **27/27 PASS**, including:
  - sessions flagged `loadBalancer: true`, 2 placeholders with null
    time / center / seats (the exact live shape);
  - the OLD path (placeholder id, no assign) still fails with the
    live `HTTP 400 methodology` and saves nothing — proving the fix
    is what makes it pass;
  - assign sends the placeholder ids as an ARRAY, returns the real
    session "10:00 AM - 12:00 PM" at "Rajshahi Technical Training
    Centre" with seats 3 and a hold expiry;
  - reserve succeeds (`RES-LB-1`, center name saved), its POST
    carries `exam_session_id: "sess-assigned-1"` (never the
    placeholder) + `methodology: "in_person"` + `hold_id: null`,
    and creates **no second temporary reservation**;
  - exactly 1 local booking saved.
- **Regression — mock modes re-run:** prometric ALL PASS, targeted
  ALL PASS, 422 error mode ALL PASS (methodology assertions updated:
  the reserve POST now sends `methodology: "in_person"` in all
  flows, still no `credential_id`).
- **Dummy token vs the real PACC API — 8/8 PASS:** sessions and
  reserve fail honestly with token-expired, no crash, no fake data,
  0 rows saved in `exam_bookings`.

## Still open / next steps

- **Not pushed.** The parent asks the user before pushing to GitHub.
  After the push + Railway redeploy, the SQLite DB wipes again, so
  the Qiwa credential must be re-added and Exam Booking re-tested
  live with Load and Unload Worker / Rajshahi / 2026-12-09 / Bengali.
  The live check should now show: no session cards, the
  "assigned automatically and randomly" note, then the assigned time
  + test center name in Review, and a successful Reserve.
- Reschedule for a load-balancer booking still uses the plain
  session dropdown (no assign step) — same placeholder problem
  would apply there; not fixed in this round.
- Honest limit (unchanged): for load-balancer countries the center
  name only exists AFTER the temporary reservation assigns it, so
  VEO shows it in Review (like the live site's summary), not in the
  date step. It never invents a center name.

---

# Session Display + Reserve Fix — Exam Booking (2026-12-06)

Fixes the two live bugs found on 2026-12-06 (agent check-agent-7, Qiwa account
MD RAJU AHAMED Active; occupation Private Car Driver - Musaned, Rajshahi,
2026-12-28, Bengali): session cards showed a long hash ID as the title with an
empty center name and "Seats: —", and Reserve failed with the generic
"Booking failed. Qiwa gave no reason — try again."

## What the live site actually does

Read from the live Qiwa site's own public JS bundles (Vue 2 + Vite SPA;
chunks `BookingAppointment-*`, `BookingDateAndSession-*`,
`bookingSessionsMixin-*`, `BookingDetails-*`, `api-*` — fetched publicly, no
login, no booking). Pacco was used only as a stale hint: it was never updated
after Qiwa's new update.

**Which flow runs depends on the country's `targeted` flag**
(`GET /individual_labor_space/countries/{id}` → `country.targeted`).
Whether Bangladesh is targeted was **not** established from the bundles, so
both flows are implemented; the live check after push will settle it.

### Non-targeted flow (Prometric)
- `GET {space}/prometric_scheduling/sites_availabilities`
  `{prometric_code, city, start_date, end_date, country_id?}` →
  `{sites: [{site_id, test_center: {name, address: {locality,
  formattedAddress}}, available_dates}], exam_id}`
- Day click → `GET {space}/prometric_scheduling/slots_availabilities`
  `{site_ids[], exam_id, start_date, end_date}` →
  `[{site_id, slots: [{id, startDateTime, duration, ...}]}]`
- Slots are merged with sites by `site_id`. **The session card title is a
  time range** built from `startDateTime` + `duration` (minutes); the body
  shows duration + `site_name` + `site_address`. **The live site displays no
  seat count for slots** — availability is the slot itself plus the hold.
- Slot hold (step 3→4): `POST {space}/prometric_scheduling/slots_availabilities`
  `{slot_id, site_id}` → hold `{id}`; no hold id = no seat left.
- Temporary reservation (summary mount):
  `POST /individual_labor_space/temporary_seats`
  `{exam_session_id: holdId, country_id, category_id}` → `{expired_at, ...}`.

### Targeted flow
- `GET {space}/exam_sessions`
  `{category_id, city, exam_date, available_seats: "greater_than::0"}` →
  `exam_sessions` with `start_at_in_tc_time_zone`, `end_at_in_tc_time_zone`,
  `duration` (**seconds**), `site_name`, `site_address`, `site_id`,
  `site_city`, `available_seats`.
- Temporary reservation holds the session id instead of a hold id.

### Reserve submit (live `handleCreateSession`)
- `POST {space}/exam_reservations`
  `{exam_session_id: targeted ? selectedSession.id : examId,
    occupation_id, language_code, site_id, site_city, hold_id, duration,
    start_at, country_id}` — then payment/credits.
- **No `methodology`, no `credential_id` in the body.**
- Live error surfacing (`handleErrorMsg` / `getServerErrors`) joins **all**
  strings under the `errors` object, whatever the keys.

## What was wrong

1. **Center name empty / hash as title.** The old code never called the
   Prometric sites/slots endpoints at all, so for a non-targeted country the
   session list had no site to merge with. The center reader only knew
   nested `test_center.name` and flat `test_center_name` — not the live
   `site_name` / `site_address` / `site_city`. The time readers did not know
   Prometric `startDateTime` or the `*_in_tc_time_zone` fields, so `time`
   was null and the client fell back to `s.id` — the long hash — as the
   card title. The Review line printed the empty center name with a bare
   separator.
2. **Seats "—".** The live Prometric flow genuinely provides no seat count
   (the slot itself is the availability); the old code had no other source
   either. Targeted `available_seats` was read, but the Prometric path
   never ran.
3. **Reserve failed with no reason.** The old body was the stale Pacco one:
   `{exam_session_id: sessionId, language_code, methodology: "in_person",
   credential_id, occupation_id}` — `methodology` and `credential_id` are
   not in the live body, `exam_session_id` must be the **exam id** (not the
   slot id) for the Prometric flow, and the live flow requires a slot hold
   + temporary reservation first. The live API answered with a 422, but
   `paccBookingMessage` only read `errors.reservation`, so the real reason
   was swallowed and the user got "Qiwa gave no reason — try again."

## What changed

### `server/src/actions.ts`
- `paccBookingMessage` replaced with a full flattener: joins every string
  under `errors` (any keys), falls back to `message`/`error`/`raw`, else
  "Qiwa gave no reason — try again."
- Session field readers extended: `paccoSessionDate` / `paccoSessionTime` /
  `paccoSessionStartAt` now also read Prometric `startDateTime`; new
  `paccoSessionDurationMinutes` (seconds→minutes for targeted, minutes
  as-is for slots) and `paccoSessionDurationRaw` (raw value for the reserve
  body); new `paccoSessionTimeRange` ("10:00 AM - 12:00 PM" from start +
  duration or start/end); `paccoSessionTestCenter` now also reads flat
  `site_name` / `site_address` / `site_city` / `site_id` (+ camelCase
  variants); `paccoAvailableSeats` also reads `remaining_seats`.
- New Prometric helpers: `paccoFetchCountry` (10-minute module cache per
  country id), `paccoFetchPrometricSites`, `paccoFetchSlots` (repeated
  `site_ids[]` params), `paccoSlotToSession` (slot + site merged into VEO's
  session shape), `paccoCreateSlotHold`, `paccoCreateTemporaryReservation`.
- `paccoBookingSessions`: request adds optional `languageCode`, `countryId`;
  response adds `flow: "prometric" | "targeted"`, `examId`, and per-session
  `durationMinutes`, `durationRaw`, `siteId`, `startDateTime`. When the
  country is not targeted it tries Prometric sites→slots first and falls
  back to the `exam_sessions` path. Time is the range, never the id.
- `paccoBookingReserve`: request adds optional `flow`, `examId`, `siteId`,
  `siteCity`, `durationRaw`, `startAt`, `countryId`, `testCenterName`,
  `availableSeats`. Handler does slot hold (Prometric only — "Qiwa has no
  seat left for this session" when no hold id) → temporary reservation →
  reservation POST with the exact live body (no `methodology`, no
  `credential_id`). Failures throw
  `Qiwa answered HTTP <status>: <flattened real error>` (or "…with no error
  message" when the body is empty). On success the saved booking falls back
  to the request's `testCenterName` / `availableSeats` when the reservation
  response carries none.
- `QIWA_API_BASE` is env-overridable (defaults to
  `https://svp-international-api.pacc.sa/api/v1`) for mock testing.

### `client/src/App.tsx`
- Sessions query passes `languageCode` + `countryId` (and includes them in
  the query key).
- Session card title is now `{s.time ?? s.testCenterName ?? "Session"}` —
  **never `s.id`**. Sub-line still shows center name / city and seats
  (`Seats: —` only when the API genuinely provides no count).
- Review line is built from non-empty parts joined with " · " — no empty
  slot where the center name used to be.
- Reserve mutation passes `flow` / `examId` / `siteId` / `siteCity` /
  `durationRaw` / `startAt` / `countryId` / `testCenterName` /
  `availableSeats` from the selected session.
- Reschedule dropdown shows "—" instead of "null" when a session has no
  seat count.

No changes to the login flow, the 7-step structure, or styling beyond these
fixes.

## Verification (all local; NOT pushed to GitHub)

- `bun run build` and `bun run typecheck` clean
  (client bundle `main-7xmqp77b.js`).
- **Mock PACC end-to-end** (local mock server on `:18099` returning
  live-shaped payloads; scripts in `/tmp/sessionfix/` — ephemeral):
  - **Prometric mode — 19/19 PASS:** flow `prometric`, `examId` from
    sites, 3 slots, first session "Rajshahi City Center" with title
    "09:00 AM - 11:00 AM" (not the id), `siteId`/`durationMinutes`/
    `durationRaw` present, reserve ok with reservation id `RES-123` and
    center name saved. Recorded request bodies asserted exactly:
    hold POST `{slot_id, site_id}`, temp POST
    `{exam_session_id: "HOLD-1", country_id: 78, category_id: 5}`,
    reserve POST `{exam_session_id: "EXAM-999", occupation_id: 42,
    language_code: "bn", site_id, site_city: "Rajshahi", hold_id:
    "HOLD-1", duration: 120, start_at: "2026-12-28T10:00:00",
    country_id: 78}` and **no `methodology` / `credential_id` keys**.
  - **Targeted mode — 16/16 PASS:** flow `targeted`, center from
    `site_name`, time range from start/end, seats 5, duration 120 min
    from 7200 s (raw 7200 sent in the reserve body), no slot hold,
    temp POST `{exam_session_id: "sess-target-1"}`, reserve POST
    `exam_session_id` = session id, `hold_id: null`.
  - **422 error mode — 13/13 PASS:** reserve against a mock 422
    `{errors: {exam_session: ["is not available for booking"], base:
    ["Session is full"]}}` now surfaces
    `Qiwa answered HTTP 422: exam_session: is not available for booking;
    base: Session is full` — both keys, with the status, no generic
    "gave no reason".
- **Dummy token against the real PACC API — 8/8 PASS:** throwaway DB,
  fake token, no mock. Sessions and reserve both fail honestly with
  "This Qiwa token is expired — reboot the credential for a fresh code.",
  no crash, no fake sessions, no fake reservation, **0 rows** saved in
  `exam_bookings`.

## Still open / next steps

- **Not pushed.** The parent asks the user before pushing to GitHub.
  After the push + Railway redeploy, the SQLite DB wipes again, so the
  Qiwa credential must be re-added and Exam Booking re-tested live with
  Private Car Driver - Musaned / Rajshahi / 2026-12-28 / Bengali.
- **Open question:** whether Bangladesh is `targeted`. Both flows are
  implemented (country lookup + Prometric-first with `exam_sessions`
  fallback), so this does not block the fix; the live check settles it.
- Honest limit (unchanged): the live site never displays a seat count for
  Prometric slots, so VEO shows the count only when the API provides one
  (targeted `available_seats`) and "—" otherwise — it never invents one.
