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

**Decision:** VEO's Fix Search NEVER posts a reservation or a temp hold.
It resolves only what read-only GETs can prove, and leaves the rest
honestly unresolved. t2hub's full resolution (which needs the
reservation/temp-hold round-trip with a master token) is NOT replicated
— VEO has no master token and must not burn seats or create reservations
to look up data.

## What VEO's Fix Search resolves (read-only sources only)

For one occupation + city + date, three GETs plus a local read:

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
| source TEXT | `live_list` / `own_reservation` / `own_booking` / `unresolved` |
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
  Runs the three GETs + local read, rewrites the cache rows for the
  combo, and returns the fresh result. Expired Qiwa token (401/403 on
  the reservations GET) throws the honest "reboot the credential"
  error; other fetch failures are tolerated as empty (public-centres
  failure just empties the city list).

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
  search"), and the plain explanation that Fix Search only resolves
  sessions this Qiwa account already booked and never books or holds a
  seat. No booking/select control on results — the page stays read-only.

## Verification (mock tests, 2026-12-10)

`/tmp/center-finder-pacc-test.ts` — mock PACC server + real VEO server
against a throwaway DB. **45 passed, 0 failed.** Covered:

- 1:1 own-reservation resolution (Dhaka 10 Dec: centre "Dhaka Arkan
  Center", 10:00 AM, 4 seats, reservation id recorded, source
  `own_reservation`); cache row written to the DB.
- Cache read (2nd search: no re-run), staleness (>3h + server restart:
  auto re-run on read), 5-min rate limit (manual fix search skipped).
- Ambiguity (Dhaka 13 Dec: 2 placeholders + 1 reservation → both
  unresolved, all nulls, no hardcoded seat count).
- Withdrawn reservation ignored (Dhaka 15 Dec: unresolved).
- Own-booking fallback (Dhaka 18 Dec: source `own_booking`, 2:00 PM
  formatted, 3 seats).
- Live list (Riyadh 12 Dec: source `live_list`, real centre/time/9
  seats); empty date (Riyadh 20 Dec: zero sessions).
- No-credential call fails honestly ("Credential not found.").
- **No POST to `exam_reservations` / `temporary_seats` during the whole
  run** (mock flags it; also statically checked in the resolver code).
- UI contract: new action call, Fix Search button + explanation,
  centres line, "Not resolved" / "Auto-assigned" labels, no booking
  control.

The original finder test (`/tmp/center-finder-test.ts`) still passes
**38/38** — no regression to the existing page.

Bug found by the tests and fixed: reservation dates come back as ISO
datetimes (`2026-12-10T10:00:00`) but `toIsoDate` only understands bare
dates, so the 1:1 match silently failed; the resolver now slices the
date part before normalising.

Build: `bun run typecheck` clean, `bun run build` clean, client bundle
**`main-v6gn8s86.js`**.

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
- t2hub's full resolution (reservation/temp-hold round-trip with a
  master token) is deliberately NOT replicated — VEO cannot do it
  without creating reservations or burning temp holds, which the
  standing rules forbid.
- The list-refresh/Delete fix (commit `106447f4`) and this page still
  need a live check on Railway after a push Shahariar approves.
