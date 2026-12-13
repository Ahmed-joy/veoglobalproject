# Find Exam Center + Exam Booking session resolution (probe-reservation)

Updated 2026-12-13 in staging only — **not pushed**. A push/redeploy
wipes saved Qiwa logins (no Railway Volume yet), so Shahariar must
approve and be warned before any push.

## What went wrong live, and the corrected mechanism

The first live probe (2026-12-13 12:10 +06, reservation **6577569**)
created a real reservation but resolved 0 sessions and its DELETE
answered **HTTP 404**. Investigation proved VEO had copied Pacco's
`resolveAndSaveTestCenter`, which is **dead code** (zero callers in
both Pacco copies) — its bare-DELETE release was never exercised,
and the create response carries **no `test_center`** (proven shape
from real reservation 6558301: embedded `exam_session` with
time/seats only), so VEO's name+time gate also discarded the
partial time/seats.

Corrected mechanism, from Pacco's live code paths:

1. `POST /individual_labor_space/exam_reservations?locale=en` with
   Bearer + `x-tenant-name: svp-international`, body
   `{exam_session_id, language_code, methodology: "in_person",
   credential_id: (int), occupation_id: (int)}` — unchanged.
2. Centre from the **reservations list**
   (`GET exam_reservations?per_page=100`, match the probe
   reservation id, read the list item's `test_center` — Pacco
   `getTestCenterBySession`), then one bounded detail GET
   `exam_reservations/{id}` if the list item lacks it, then
   `exam_session.location_link` coordinates matched only against
   centres VEO itself has resolved before (the public centre list
   has no lat/lng; source labelled `probe_coordinates`). A failed
   create response carrying `test_center` (e.g. 422) is still read.
   Time/seats are kept from whichever response carried them, even
   when the centre stays unresolved ("centre not resolved" — never
   dashes over data actually read, never an invented centre).
3. Release via **`POST /exam_reservations/{id}/cancel`**
   `{cancellation_reason: "Probe reservation released by VEO"}` —
   Pacco's "Official Cancel endpoint"
   (ExamBookingController.php:5525-5533). DELETE is only a fallback
   when cancel answers 403/404/422 (Pacco :5540-5549). A probe
   counts as released **only** on cancel 2xx or when a follow-up
   reservations-list check shows it gone/cancelled — a DELETE 2xx
   alone is not proof, and a DELETE 404 is never treated as "gone"
   (that is what left 6577569 behind). The reserve local-save
   rollback uses the same cancel-first release.

Probe responses are logged as **sanitized key structure only**
(key names + value types, `[probe]` server log lines) so the real
nesting is learnable without storing candidate data.

## Pile-up safety: persistent probe block

If a probe reservation cannot be confirmed released, VEO persists
a per-credential block (`probe_reservation_blocks`, migration
0012: credentialId + reservationId + createdAt) and **refuses
further probes** for that credential in both Exam Booking resolve
and Fix Search (read-only resolution still works). The block
clears only by:

- the operator's **"Cancel probe reservation"** button
  (`paccoProbeCleanup` — POST /cancel, DELETE fallback; clears
  only on confirmed release), shown wherever the block warning
  appears — this is how 6577569 gets cleaned up after the push;
- the operator's **"I cancelled it on Qiwa"** confirmation
  (`paccoProbeConfirmCleanup`, explicit UI action only);
- **auto-clear** when a reservations-list check shows the
  reservation gone/cancelled.

An "unknown" reservation id (Qiwa never answered the probe POST)
never auto-clears. Cleanup also clears the 5-minute rerun guards
for that credential so the operator can re-probe at once.

**Pre-probe guard:** if the account already holds an unpaid,
still-live reservation for the same occupation category + date (a
leftover probe like 6577569, or the operator's own unpaid
booking), probing is skipped, the block engages with that
reservation id (reason `existing_unpaid`), and the cleanup buttons
surface it.

Other caps unchanged: at most **5 probes per run**, sequential,
never retried after a lost connection; one Fix Search run per
combo per **5 minutes**; 3-hour cache freshness; stop on
auth/limit/unconfirmed-release/unknown-creation or two consecutive
unresolved answers. Notes carry Qiwa's HTTP status + upstream
message text, sanitized. Only the operator's own saved credential
is used; no master token; no payment call.

## Resolution order

For one occupation + city + date, `centerFinderRunFixSearch`:

1. Dated sessions list. A session naming centre + time resolves as
   `live_list` (non-load-balancer case).
2. Fresh (<3h) cached resolved row for the same placeholder is
   reused as-is; fresh partial rows (real time/seats, centre
   unresolved) carry their data over.
3. This account's own Qiwa reservations, only on an unambiguous
   1:1 placeholder/reservation match for city+date (+category when
   present) → `own_reservation`. Withdrawn/cancelled/expired rows
   are skipped.
4. VEO's own `exam_bookings`, same 1:1 rule → `own_booking`.
5. Load-balancer placeholders still unresolved are probed one by
   one → `probe_reservation` (or `probe_coordinates`), subject to
   the probe block + pre-probe guard above. Mapping is
   deterministic: the probe is for that exact placeholder id,
   whose id remains the bookable id.

Anything not proved stays `resolved = 0`, labelled **Not
resolved** (or "Centre not resolved" when real partial time/seats
were read). Centre/time/seats are never filled from the public
centre list, another city/date, or another booking.

## Cache and actions

- `center_finder_sessions` (migration 0011), per VEO user +
  credential + category + city + date + session id. `source`:
  `live_list`, `own_reservation`, `own_booking`,
  `probe_reservation`, `probe_coordinates`, `unresolved`.
- `probe_reservation_blocks` (migration 0012), one active block
  per user + credential.
- `centerFinderSessions` / `centerFinderFixSearch` /
  `paccoBookingResolveSessions` — as before, now also returning
  `probeBlock` so the cleanup buttons render wherever the warning
  appears.
- `paccoProbeCleanup` / `paccoProbeConfirmCleanup` — operator
  cleanup actions above; neither ever fires automatically.
- Find Exam Center stays a tab inside Takamol Center; Exam Booking
  stays its own page. Blue-only palette (`#0b2a5b` / `#0ea5e9`),
  Nunito, no new dependencies.

## Verification (mock only, 2026-12-13)

- `/tmp/probe-booking-test.ts` — **62/62** (stateful mock list;
  create responses carry no `test_center`, the proven live shape):
  centre from reservations list; exact Pacco probe body; release
  via POST /cancel with reason, no DELETE on the happy path; 422
  carrying `test_center` resolves + cancels; partial time/seats
  kept with centre not resolved; coordinates match labelled
  `probe_coordinates`; cancel 404 → DELETE fallback → list-gone
  release; 5-probe cap; 429 limit stop with upstream text; own
  reservation + live-list passes; booking resolve + operator
  reserve; release failure (cancel 500) surfaced with
  id/status/message, email sanitized, block engaged, further
  probes refused, cleanup failure keeps block, cleanup button
  releases + clears, probing works again; cancel 404 + DELETE 500
  blocks, operator-confirm clears; pre-probe guard skips +
  surfaces existing unpaid, cleaned via button; unknown-id block
  refuses probes and never auto-clears, operator-confirm clears;
  detail-GET centre fallback; block auto-clears when list shows
  reservation gone; no payment, no temp hold; UI/static contract.
  Expectation changes vs the earlier 38: release is cancel-first
  (not DELETE), centre comes from the list (not the create
  response), source label no longer claims "(deleted)", detail
  GET is a bounded fallback (was asserted never called).
- `/tmp/center-finder-regression-test.ts` — **19/19**: cascading
  lists, placeholder honesty, ambiguous own reservation not
  mapped, withdrawn ignored, own-booking fallback, empty date,
  stale auto-rerun, tabs/separate booking. Mock change: the
  ambiguous own reservation is now paid (the pre-probe guard is
  unpaid-only) and a cancel endpoint was added.
- `bun run typecheck` clean; `bun run build` clean; client bundle
  `main-n8bc1nr2.js`.

## Still unproven live

- Whether POST /cancel releases a **pending/unpaid** probe
  (Pacco labels it for reserved/paid; the pending path is their
  fallback logic, not proof).
- Whether the reservations **list** carries `test_center` for a
  pending reservation, and whether the create response carries
  `location_link`.
- One careful live probe after a user-approved push settles all
  three (the `[probe]` key-structure logs will show the real
  nesting). Cleanup of the leftover **6577569** via the new
  button is part of that first live session — do not probe that
  account again until it is cleared. Payment is never taken in
  VEO.
