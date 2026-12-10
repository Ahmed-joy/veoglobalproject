# Find Exam Center — t2hub-style resolved-session cache (PACC)

Built 2026-12-10 in staging only (not pushed — pushes need Shahariar's
separate approval). The Find Exam Center page (`CenterFinderView` in
`client/src/App.tsx`) now reads resolved sessions from a server-side
cache filled by a read-only "Fix Search", modeled on t2hub.app's
`pacc-exam-sessions` + `fix-search`.

## How t2hub does it (proven from their page source, 2026-12-10)

- Categories from their PACC occupations API; cities/dates from Qiwa
  `available_dates` proxied through their backend; centres from PACC
  sites (full name + short name, e.g. "German", "Dhaka Arkan").
- Sessions with seats/time come from **their own DB cache** via
  `pacc-exam-sessions`: each row `{resolved, available_seats, exam_time,
  exam_date, center_name, center_city}`.
- The cache is filled by **Fix Search** (`POST fix-search`): server-side,
  using a master PACC/SVP token, it runs the real session matching and
  writes resolved sessions to the DB. It auto-triggers when cached data
  for a combo is stale (>3h, checked via `fix-search-mode`). First search
  can come back empty and a second try finds sessions; unresolved sessions
  show as pending (~10 min to populate).
- Token health via `token-status` / `refresh-token`.

## What the resolver investigation proved (Pacco source + VEO code)

The **only** mechanism that resolves a Bangladesh dated session into
centre name + exam time + available seats is creating a real reservation
or a temp hold:

- Pacco `ExamAvailabilityController::getSessions`: GET `exam_sessions`,
  then **POST a REAL reservation** to `exam_reservations` per session,
  then GET `exam_reservations/{id}` to read `test_center` +
  `exam_session.available_seats` + `start_at`. No cancellation there.
- Pacco `ExamBookingController::resolveAndSaveTestCenter`: POST a real
  reservation → read `test_center` from the response → DELETE it.
- Pacco `ReservedExamBookingController` and VEO `paccoBookingAssignSession`:
  POST `temporary_seats` → assigned numeric session id → sleep 1s →
  GET `exam_sessions/{id}` → real time + centre name.
- A single GET `exam_sessions/{hash-placeholder-id}` is **unproven** —
  the hash id is only ever used as a POST input, never as a GET target.
- Pacco `getSessionsList` (read-only list) gets a centre only from the
  session's own `test_center` (present for non-load-balancer countries)
  or from its own DB cache; its DB fallback hardcodes
  `available_seats => 10` — fabrication VEO must NOT copy.

**Decision (changed 2026-12-10):** VEO's Fix Search used to be
read-only for the same reason — but Shahariar approved temp holds
explicitly ("Ha, temp hold diye resolve koro"). Fix Search now
enumerates with temporary seat holds for load-balancer countries
(see "Pass 4" below), capped at 5 holds per run, and it STILL never
posts a reservation and never pays. Holds expire on their own
(~20 min). The read-only passes still run first, so a hold is only
spent when GETs cannot prove the session.

## What VEO's Fix Search resolves

For one occupation + city + date, three GETs plus a local read, then
(for load-balancer countries) temp-hold enumeration:

1. **Dated sessions list** — GET `exam_sessions` (same params as
   `paccoBookingSessions`, no `available_seats` filter for load-balancer
   countries or the placeholders are hidden). A session that itself names
   a centre AND a time resolves → source `live_list`. This is the
   non-load-balancer case (e.g. Riyadh: centre + 09:30 + 9 seats).
2. **This account's own reservations** — GET `exam_reservations`
   (skips withdrawn/cancelled/expired and centre-less rows). A placeholder
   resolves → source `own_reservation` only when the match is
   unambiguous: exactly ONE placeholder for the combo AND exactly ONE
   own reservation for the same city+date (and category, when Qiwa
   provides it). With several placeholders sharing a date+city there is
   no honest way to say which reservation belongs to which placeholder,
   so they all stay unresolved. The embedded session seat count is a
   snapshot from booking time (often 0 after booking) — only a positive
   count is shown.
3. **VEO's own `exam_bookings` rows** — fallback with the same 1:1 rule
   → source `own_booking` (occupation stored as the occupation id,
   `exam_time` stored as the ISO start, formatted to a display time).

Anything the three passes cannot prove goes to pass 4 — unless the
country is not a load-balancer country (its sessions already carry
centre/time in the dated list, so there is nothing a hold could add).

4. **Temp-hold enumeration** (load-balancer only, approved
   2026-12-10) — the same round-trip Exam Booking uses, via the
   shared helper `paccoReadAssignedSession`:
   `POST temporary_seats` with the day's placeholder id array →
   read the assigned session (embedded object on the temp response,
   else `GET exam_sessions/{id}` with backoff — up to 4 attempts,
   2s apart — else a re-fetch of the day's list). Each hold reveals
   ONE distinct real session; it is written onto the next
   still-unresolved placeholder row with source `temp_hold`. The
   assignment is random, so there is no honest 1:1 mapping between
   a placeholder and a resolved row — the row shows real Qiwa data
   for this date+city+category (centre name, exam time, available
   seats), never invented data. A hold that re-assigns a session
   this account already booked (seeded from the own-reservation
   session ids) counts as a repeat, not a new resolution.
   Deliberately NOT `paccoBookingAssignSession` itself: its
   idempotency cache returns the same assigned session for the same
   placeholder set without a new hold, which would defeat
   enumeration. The low-level temp POST + shared read are called
   directly instead.
   Caps per run: **at most 5 holds**. Stop after **2 consecutive
   repeats** (same assigned id again), **2 consecutive unreadable**
   assignments, or Qiwa's **422 hold-limit** (surfaced honestly as
   "Qiwa hold limit reached — try again after 30 minutes", keeping
   the rows already resolved). A 401 token-expired error still
   fails the run honestly. **NEVER a reservation, NEVER a payment**
   — holds expire on their own (~20 min).

Anything else stays `resolved = 0` ("unresolved") — the row keeps only
what the dated list itself gave (nothing at all for load-balancer
placeholders) and never invents centre/time/seats.

Centres for the city come from Qiwa's PUBLIC list
(GET `visitor_space/test_centers`, no token, name/address/city only, no
date-wise seats) and are shown as a city list, never as dated
availability. They are also upserted into the shared `test_centers`
directory.

Load-balancer detection: the country lookup (`paccoFetchCountry`,
10-min cache) plus the same placeholder fallback `paccoBookingSessions`
uses — if every session came back a placeholder, the country IS a
load-balancer country even when the lookup failed.

## Cache schema

Migration `drizzle/0011_center_finder_sessions.sql` — table
`center_finder_sessions` (also in `server/src/schema.ts`):

| column | meaning |
|---|---|
| veo_user_id, credential_id | per-VEO-user scope, like `qiwa_credentials` |
| category_id, occupation_id, city, exam_date | the combo (unique index on veo_user_id + credential_id + category_id + city + exam_date + session_id) |
| session_id | the dated session's id (hash placeholder or real id) |
| center_id, center_name, center_address, center_city | resolved centre, or null |
| exam_time, start_at | resolved display time / ISO start, or null |
| available_seats | resolved seats, or null (never a hardcoded 10) |
| resolved INTEGER | 1 only when a read-only source proved centre+time |
| source TEXT | `live_list` / `own_reservation` / `own_booking` / `temp_hold` / `unresolved` |
| reservation_id | the own reservation / VEO booking id that proved it |
| resolved_at INTEGER | epoch ms of the last CHECK (t2hub's `last_run`); rows older than 3h are stale |

`resolved_at` is the last check time for the row, not the booking time.

## Server actions (`server/src/actions.ts`)

Both take `{token, credentialId, categoryId, occupationId (string),
city, date (YYYY-MM-DD), countryId?}` and return
`centerFinderResultShape`:
`{loadBalancer, sessions[], centers[], resolvedCount, unresolvedCount,
resolvedAt, stale, fixSearchRan, fixSearchSkipped, note}`. Each session
row: `{sessionId, resolved, source, centerId, centerName, centerAddress,
centerCity, examTime, startAt, availableSeats, reservationId}`.

- **`centerFinderSessions`** — the read. Returns the cache when it is
  fresh (< 3h old). When missing or stale it auto-runs one Fix Search
  (capped by the 5-min rule); if that auto-run fails it returns the stale
  cache with the real error as `note`, never throws. The page's Search
  button calls this.
- **`centerFinderFixSearch`** — the manual run. At most one run per
  combo per 5 minutes (in-memory `centerFinderLastRun` map + a
  `centerFinderRunning` set for in-flight runs); a second call inside
  the window returns the cached rows with `fixSearchSkipped: true`.
  Runs the GETs + local read, then (load-balancer only) the
  temp-hold enumeration (at most 5 holds, repeat/unreadable/422
  stops, note set when a stop leaves rows unresolved), rewrites the
  cache rows for the combo, and returns the fresh result. Expired
  Qiwa token (401/403 on the reservations GET) throws the honest
  "reboot the credential" error; other fetch failures are tolerated
  as empty (public-centres failure just empties the city list).
  NEVER posts a reservation, NEVER pays.

Both use the agent's own saved Qiwa credential (`qiwa_credentials`) as
the token source — VEO has no global master token. With no credential
saved, the call fails with "Credential not found." and the page shows
its existing plain "No Qiwa account saved yet" state, never fake data.

Constants: `CENTER_FINDER_STALE_MS` = 3h, `CENTER_FINDER_MIN_RERUN_MS`
= 5 min.

## Client (`CenterFinderView` in `client/src/App.tsx`)

- Search calls `api.centerFinderSessions` (was `paccoBookingSessions`).
- One table row per cached session: resolved rows show Centre / Available
  / time / seats; unresolved load-balancer rows show Slot "Auto-assigned"
  with dashes; unresolved non-load-balancer rows show "Not resolved".
  A date with no sessions shows the "Not Available" row of dashes.
- Under the table: the "Centres in {city} (Qiwa public list)" line for
  load-balancer cards, the server `note` when present, a Fix Search
  button (disabled while running) with the status line ("N resolved ·
  M not resolved · Checked …" / "older than 3 hours, re-checked on next
  search"), and the plain explanation that Fix Search creates
  temporary holds to resolve each session's centre, time and seats —
  it never books or pays, and holds expire on their own in about 20
  minutes. No booking/select control on results — the page never
  books or pays.

## Verification (mock tests, 2026-12-10)

`/tmp/center-finder-pacc-test.ts` — mock PACC server + real VEO server
against a throwaway DB. **66 passed, 0 failed** (was 45; the temp-hold
enumeration cases below are new). Covered:

- 1:1 own-reservation resolution (Dhaka 10 Dec: centre "Dhaka Arkan
  Center", 10:00 AM, 4 seats, reservation id recorded, source
  `own_reservation`); cache row written to the DB.
- Cache read (2nd search: no re-run), staleness (>3h + server restart:
  auto re-run on read), 5-min rate limit (manual fix search skipped).
- **Temp-hold enumeration (Dhaka 13 Dec: 2 placeholders, ambiguous
  for the own-reservation pass) — both resolve via holds with source
  `temp_hold`: hold 1 via `GET exam_sessions/{id}` (German Center,
  09:30, 1 seat), hold 2 via the embedded session object (Dhaka
  Arkan Center, 12:00, 4 seats — the mock asserts no GET was made
  for it). Exactly 2 holds used; the two rows are distinct real
  sessions, not one copied twice; cache rows stored with source
  `temp_hold`.**
- **422 hold-limit (Dhaka 15 Dec: withdrawn reservation + temp hold
  answers 422) — 0 resolved, the withdrawn reservation is NOT used,
  the honest "hold limit" note is returned, rows kept, exactly 1
  hold attempted.**
- **5-hold cap (Dhaka 20 Dec: 6 placeholders) — 5 resolved, 1
  unresolved, exactly 5 holds, cap note returned.**
- **Repeat-stop (Dhaka 21 Dec: every hold assigns the same session)
  — 1 resolved, 2 unresolved, exactly 3 holds (1 resolve + 2
  repeats), repeat note returned.**
- Withdrawn reservation ignored as an own-reservation source (15 Dec
  proves it: no row has source `own_reservation`).
- Own-booking fallback (Dhaka 18 Dec: source `own_booking`, 2:00 PM
  formatted, 3 seats).
- Live list (Riyadh 12 Dec: source `live_list`, real centre/time/9
  seats); empty date (Riyadh 20 Dec: zero sessions).
- No-credential call fails honestly ("Credential not found.").
- **No POST to `exam_reservations` during the whole run** (mock
  flags it; the resolver's reservations URL appears exactly once in
  the finder code — the read-only own-reservations GET; temp holds
  go only through the shared `paccoCreateTemporaryReservation`
  helper, no direct POST in the finder code). No temp hold for a
  combo that resolved without one (no unexpected holds).
- UI contract: new action call, Fix Search button + temp-hold
  explanation, centres line, "Not resolved" / "Auto-assigned"
  labels, no booking control.

Bug found by the tests and fixed while writing them: the two static
"resolver never mentions temporary_seats / never POSTs" checks were
vacuous — their slice anchor (`CENTER FINDER (t2hub-style)`) never
matched the real section header, so they passed on an empty string.
The anchors are now the real header (`center finder: t2hub-style
resolved-session cache` → `export const Actions = {`) with a
non-empty guard check, and the checks assert the real properties
(holds only via the helper, no direct POST, reservations URL once).
The same class of fix was applied to the assign-404 test's static
checks, which read the inline read logic — it now lives in the
shared `paccoReadAssignedSession` helper, so those checks read the
helper slice (with a non-empty guard) and verify the assign action
wires into it.

The original finder test (`/tmp/center-finder-test.ts`) still passes
**45/45** — no regression to the existing page. The assign-404 test
(`/tmp/assign-404-fix-test.ts`) passes **41/41** (was 39; 2 new
checks for the shared helper) — the refactor preserved the assign
behaviour exactly (slow-404-then-200, never-readable with id in the
message, embedded session, list fallback, temp-422, no reservation
POST).

Build: `bun run typecheck` clean, `bun run build` clean, client bundle
**`main-yvzstvbt.js`**.

## What is still unproven live

- A single GET `exam_sessions/{hash-placeholder-id}` has never been
  shown to return centre/time/seats — the hash id is only ever a POST
  input in Pacco's code. VEO does not attempt it.
- Whether a real own-reservation match resolves end-to-end on the live
  site (mock proves the logic; live Qiwa reservation payloads may carry
  different field shapes — e.g. `start_date_in_tc_time_zone` vs
  `start_at` vs `test_date` — the resolver tries all three, but the
  real shape is unconfirmed).
- Whether live Qiwa `exam_reservations` rows carry `categories` /
  `category` (used for the category filter; the filter is skipped when
  absent, so a mismatch degrades to city+date only).
- Temp-hold enumeration is built and mock-verified, but **unproven
  live**: whether a real hold round-trip resolves distinct sessions
  for a fresh Bangladesh date (and whether Qiwa's 422 hold-limit
  behaves as the mock assumes) needs a live run with a real saved
  Qiwa credential + a date with available sessions, after a push
  Shahariar approves. The Exam Booking assign flow (same mechanism)
  has also never succeeded end-to-end live — its 404 hardening
  (shared helper) is mock-verified only.
- The list-refresh/Delete fix (commit `106447f4`) and this page still
  need a live check on Railway after a push Shahariar approves.
