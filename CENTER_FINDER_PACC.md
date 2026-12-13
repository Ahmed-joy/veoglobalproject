# Find Exam Center + Exam Booking session resolution (probe-reservation)

Updated 2026-12-13 in staging only — **not pushed**. A push/redeploy
wipes saved Qiwa logins (no Railway Volume yet), so Shahariar must
approve and be warned before any push.

## Proven mechanism (user's uploaded Pacco code)

For a load-balancer country (Bangladesh), Qiwa's dated
`exam_sessions` list returns ID-only placeholders: no centre, time
or seats. Pacco's
`Client/ExamBookingController::resolveAndSaveTestCenter()` proves
the pre-booking source:

1. `POST /individual_labor_space/exam_reservations?locale=en`
   with Bearer + `x-tenant-name: svp-international`, body
   `{exam_session_id, language_code, methodology: "in_person",
   credential_id: (int), occupation_id: (int)}` — no
   hold/site/country fields.
2. Read `id` / `reservation_id` / `reservation.id`,
   `exam_session`, and `test_center`
   (`name`/`test_center_name`, address, city) from the response —
   **including a failed response** (for example 422 already-booked)
   that still carries `test_center`.
3. `DELETE /individual_labor_space/exam_reservations/{id}?locale=en`
   immediately to release the seat.

`temporary_seats` is not used for resolution. VEO does not call
`GET exam_reservations/{id}` for a probe: PACC 404s it while the
reservation is pending/unpaid.

VEO safety differences from Pacco:

- Probes are **sequential**, never Pacco's parallel pool.
- Probe POST and DELETE are **never retried** after a lost
  connection; a retry could create a second reservation.
- A DELETE failure is **surfaced with the reservation id**, Qiwa's
  HTTP status and message, and a warning that an unpaid reservation
  may remain. Pacco swallows delete failures; VEO does not.
- Only the operator's own saved Qiwa credential is used. No master
  token. No payment endpoint is called.

## Resolution order

For one occupation + city + date, `centerFinderRunFixSearch`:

1. Dated sessions list. A session naming centre + time resolves as
   `live_list` (non-load-balancer case).
2. Fresh (<3h) cached resolved row for the same placeholder is
   reused as-is; no new probe for the same combo.
3. This account's own Qiwa reservations, only on an unambiguous
   1:1 placeholder/reservation match for city+date (+category when
   present) → `own_reservation`. Withdrawn/cancelled/expired rows
   are skipped.
4. VEO's own `exam_bookings`, same 1:1 rule → `own_booking`.
5. Load-balancer placeholders still unresolved are probed one by
   one → `probe_reservation`. Mapping is deterministic: the probe
   is for that exact placeholder id, whose id remains the bookable
   id. The embedded numeric session id is not substituted.

Anything not proved stays `resolved = 0`, source `unresolved`,
labelled **Not resolved** with dashes. Centre/time/seats are never
filled from the public centre list, another city/date, or another
booking. The public centre list is shown as names only, explicitly
not dated availability.

## Caps and stop rules

- At most **5 probes per run**.
- At most one Fix Search run per combo per **5 minutes**;
  `centerFinderSessions` auto-runs only when cache is missing or
  stale (>3h), subject to the same guard.
- Stop immediately on: DELETE failure, unknown-creation network
  failure (status 0, no reservation id), 401/403 auth failure, or
  a Qiwa limit answer (429 or limit wording).
- Stop after **two consecutive unresolved** probe answers.
- Notes carry Qiwa's HTTP status + upstream message text,
  sanitized (emails/passport-like values/tokens removed), instead
  of a generic note. This closes the old hold-limit note gap.
- A deleted probe's reservation id is not stored as a booking. A
  delete-failed probe id is kept on the cache row as the operator's
  handle for checking Qiwa.

## Cache

Migration `0011_center_finder_sessions.sql`, table
`center_finder_sessions`, scoped per VEO user + credential +
category + city + date + session id. `source` is one of
`live_list`, `own_reservation`, `own_booking`,
`probe_reservation`, `unresolved`. `resolved_at` is the last check
time; rows older than 3h are stale. No new migration was needed for
the probe source (plain text column).

## Actions and client

- `centerFinderSessions` — cache read; auto Fix Search when
  missing/stale.
- `centerFinderFixSearch` — manual run, 5-minute guard.
- `paccoBookingResolveSessions` — Exam Booking's view of the same
  cache/resolver after date + language, returning selectable
  sessions with `resolved`/`source`, counts, checked time and note.
- Find Exam Center stays a tab inside Takamol Center; Exam Booking
  stays its own page. Blue-only palette (`#0b2a5b` / `#0ea5e9`),
  Nunito, no new dependencies.
- UI copy explains brief probe reservations, immediate deletion,
  no payment, and delete-failure reporting. Rows name their source
  (for example “probe reservation (deleted)”).

The old temp-hold enumeration and the assign-404 read hardening
(`paccoBookingAssignSession`, `paccoReadAssignedSession`) were
removed cleanly: probe responses carry centre/time/seats directly,
so there is no assigned-session read left to harden.
`temporary_seats` remains only in non-load-balancer reserve flows.

## Verification (mock only, 2026-12-13)

- `/tmp/probe-booking-test.ts` — **38/38**: probe success + exact
  Pacco body + immediate delete; 422 carrying `test_center`
  resolves and deletes; DELETE 500 surfaced with id/status/message
  and email sanitized; 5-probe cap; 429 limit stop with upstream
  text; fresh-cache reuse and carry-over after restart; own
  reservation/live-list passes; booking resolve + operator reserve;
  no payment, no temp hold, no unpaid-detail GET; UI/static
  contract.
- `/tmp/center-finder-regression-test.ts` — **19/19**: cascading
  occupations/cities/dates, placeholder honesty, ambiguous own
  reservation not mapped, withdrawn ignored, own-booking fallback,
  empty date, stale auto-rerun, Takamol Center tabs, separate Exam
  Booking, assign path replaced.
- The earlier `/tmp` finder (45/45), PACC-cache (66/66) and
  assign-404 (41/41) test files were not present in this session;
  their still-relevant behaviours are covered by the two suites
  above, with temp-hold/assign expectations replaced by probe
  expectations where behaviour legitimately changed.
- `bun run typecheck` clean; `bun run build` clean; client bundle
  `main-jer71hp8.js`.

## Still unproven live

- A real probe round-trip with a saved Qiwa credential (create →
  read centre/time/seats → delete) after a push Shahariar approves.
- Whether live Qiwa's probe response always carries centre + time
  in the parsed shapes, and how its limit/delete errors word
  themselves.
- A real operator-confirmed booking through the new load-balancer
  reserve path, and payment afterwards on Qiwa (payment is never
  taken in VEO).
