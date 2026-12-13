# Exam Booking Flow — Pacco-style, in VEO GLOBAL

Built 2026-12-06 in `~/workspace/veo-global-publish/` (Railway staging).
No GitHub push — the parent asks the user first.

## Step flow (copies Pacco)

Pacco's create view (`workspace/pacco-project/resources/views/client/
exam-bookings/create.blade.php`): credential → occupation → city →
language → date → session list → Step 2 Confirm & Pay. VEO's new
Agent-panel page **Exam Booking** follows the same order, with the same
fields. The old Takamol Entry "Start Booking" button now opens this page
(the old in-panel 4-step clone is kept only as a fallback where the page
has no agent nav, e.g. the SVP Registration clone and the admin's
My Agent Work view).

New nav: Agent Panel → SVP Work → **Exam Booking** (menu key
`examBooking`, added to `AGENT_MENU_KEYS` so it is on by default and the
admin can toggle it in Menu Manager like the other items).

## Server actions (server/src/actions.ts)

All server-side, using the saved `qiwa_credentials` Bearer token of the
credential the operator picks. Tokens are never returned to the client.
PACC base `https://svp-international-api.pacc.sa/api/v1`, header
`x-tenant-name: svp-international`, `?locale=en` on every call.

| Action | PACC endpoint | Pacco source |
|---|---|---|
| `paccoBookingOccupations` | GET `/individual_labor_space/occupations` (paginated, per_page 100) | ExamBookingController@getOccupations, line 538 |
| `paccoBookingCities` | GET `/individual_labor_space/exam_sessions?category_id` → unique `test_center.city` | getCities, line 690 |
| `paccoBookingDates` | GET `.../exam_sessions?category_id&city` → unique session dates | getAvailableDates, line 737 |
| `paccoBookingSessions` | GET `.../exam_sessions?category_id&city&exam_date` | getSessions, line 927 |
| `paccoBookingLanguages` | VEO `occupation_languages` table by category_id (Pacco: getExamLanguagesFromCategory, line 904) | — |
| `paccoBookingReserve` | POST `/individual_labor_space/exam_reservations` `{exam_session_id, language_code, methodology:"in_person", credential_id, occupation_id}`, then GET `/.../exam_reservations/{id}` for the test-center details | bookSingleSession line 1479, storeStep1 line 2458 |
| `paccoBookingList` | VEO `exam_bookings` table only (no PACC call) | — |
| `paccoBookingCancel` | POST `/.../exam_reservations/{id}/cancel` `{cancellation_reason}` | cancelWithReason, line 2717 |
| `paccoBookingReschedule` | POST `/.../exam_reservations/{id}/reschedule` `{id, exam_session_id, language_code}` (+ pending row in `reschedule_pending`) | ReservedExamBookingController@reschedule, line 553 |
| `paccoBookingConfirmReschedule` | local only (flips the pending row to `confirmed`) | confirmReschedule, line 739 |
| `paccoBookingRevertReschedule` | POST `.../reschedule` with the old session id, deletes the pending row | revertReschedule, line 752 |
| `paccoBookingPaymentStatus` | GET `/individual_labor_space/payments` (read-only, finds the payment for the reservation) | svpSyncPayments, line 2282 |

Caches written on the way (migration 0007 tables): occupations (by
`pacc_id`), occupation_cities is not written (cities come from the live
sessions list, as in Pacco), test_centers (by `center_id`),
exam_sessions (by bookable session id), exam_bookings on a successful
reserve (`booking_id` = PACC reservation id, `payment_status` pending).

Reserve mirrors Pacco's `bookSingleSession` steps: duplicate check
(same user + session, pending/paid → returns the existing booking),
one POST to PACC, 429 / "cannot proceed" / "try again in" rate-limit
detection, full-reservation fetch, test-center resolution, DB save —
and on a DB-save failure it DELETEs the remote reservation again so
Qiwa and VEO do not drift apart.

## Deliberately NOT built

- **Payment / checkout**: Pacco's `svpCheckout` (line 2205) creates a
  HyperPay checkout (POST `/individual_labor_space/payments`
  `{payment:{payment_method:"card", payable_type:"Reservation",
  payable_id}}`). That starts a real card charge, so it is NOT ported.
  VEO only checks payment status. After reserving, the operator pays on
  the real Qiwa site.
- **svpReserve's extra fields** (`country_id:78`, `site_id/site_city/
  hold_id:null`, line 2116) are not sent — the reserve call follows
  `bookSingleSession`/`storeStep1`, which are Pacco's main booking
  paths. If Qiwa ever rejects a reserve for a missing `country_id`,
  that body is the first thing to try.
- **BookingProxyController's `submitBooking`** (POST
  `https://svp-international-api.pacc.sa/api/v1/exam_bookings`) is not
  used — its own comment says the URL had to be found by the author,
  and Pacco's real booking code uses
  `/individual_labor_space/exam_reservations` instead.
- **Languages**: VEO's `occupation_languages` table is empty (Pacco
  seeds it from its own data), so the action returns the usual Qiwa
  set — English, Bengali, Hindi, Urdu — labelled `fromDefaults: true`
  until an admin seeds the table.
- No bulk/parallel booking (`bookAllParallel`, `keepOneCancelRest`),
  no slip/ticket/certificate download, no result checker. Those are
  separate Pacco features, not part of the booking flow.

## Bug found and fixed while testing (affects the login system too)

PACC returns **HTTP 529 "something went wrong"** for any GET that
carries a `Content-Type: application/json` header. Verified live
2026-12-06 with a bogus token: the same GET returns a real 401
`{"error":"Not enough or too many segments"}` without the header, and
529 with it. Both `qiwaCallApi` and `paccoCallApi` in
`server/src/actions.ts` used to send Content-Type on every call.
They now send it only when there is a request body (POSTs), like
Pacco's own Laravel code. This also fixes the existing token-validity
probe (`paccoQiwaTokenValid`), which used to get 529s on its GET.

## Verification (local, throwaway DB, no real credentials)

- `bun run build` clean, `bun run typecheck` clean. Client bundle
  (`main-pq6mpt6t.js`) contains the new Exam Booking page.
- Fresh server applied migrations 0001–0007.
- Unknown credential id (999999) → honest `"Credential not found."`
  for occupations and reserve; unknown booking id → `"Booking not
  found."` for cancel, reschedule, payment status.
- `paccoBookingList` on a fresh account → empty list, no crash.
- `paccoBookingLanguages` with an unknown category → the 4 default
  languages with `fromDefaults: true`.
- Live PACC test with a bogus saved token: occupations and sessions
  return PACC's real 401, surfaced as "This Qiwa token is expired —
  reboot the credential for a fresh code."; reserve returns PACC's own
  401 message and creates **no** booking (list stays empty);
  `paccoQiwaTokenValid` now correctly reports status 401, valid false.
- No real booking, no payment, no real password or token was used.
  Test server stopped afterwards; the throwaway DB was deleted.

## Still untested live

A real end-to-end booking with a real Qiwa account (occupation →
session → reserve → PACC reservation id) — that needs the user's own
Qiwa account after push + redeploy, and it creates a real reservation
on Qiwa, so it must only be done when the user actually wants a
booking.

## Probe-reservation booking update (2026-12-13, staging only)

Not pushed. Step order is Credential → Occupation → City → Date →
Language → Test Center → Session → Review.

After date + language, load-balancer placeholders are resolved via
`paccoBookingResolveSessions`, which shares the
`center_finder_sessions` cache and Fix Search resolver with Find
Exam Center (see `CENTER_FINDER_PACC.md`). Fresh cached rows are
reused; otherwise capped sequential probe reservations (max 5/run)
resolve each exact placeholder.

First live probe (2026-12-13, reservation 6577569) proved the
original copy of Pacco's `resolveAndSaveTestCenter` was dead code:
its bare DELETE release answered 404 and the create response
carried no `test_center`, so 0 resolved. Corrected mechanism:
centre is read from the **reservations list** (detail GET and
`location_link` coordinates as labelled fallbacks), partial real
time/seats are kept with "centre not resolved", and release is
**POST /cancel first** (Pacco's official cancel endpoint), DELETE
only as fallback on 403/404/422, confirmed only by cancel 2xx or a
list check showing it gone. A release that cannot be confirmed
engages a persistent per-credential **probe block**
(`probe_reservation_blocks`, migration 0012) refusing further
probes until the operator cleans up ("Cancel probe reservation" /
"I cancelled it on Qiwa" buttons, or list-gone auto-clear); a
pre-probe guard also skips probing when the account already holds
an unpaid reservation for the same occupation + date. Test Center
choices are the distinct resolved centres; Session cards are
selectable only when resolved and name their source; partial cards
show real time/seats with "Centre not resolved"; unresolved cards
are disabled and labelled Not resolved.

Reserve remains operator-confirmed and is the only booking step:

- Load-balancer: Pacco `bookSingleSession` direct POST
  `{exam_session_id: <selected placeholder>, language_code,
  methodology: "in_person", credential_id, occupation_id}`. No
  temp hold, no POST retry after a lost connection.
- Prometric/targeted non-load-balancer: existing slot-hold /
  temporary-seat + reservation paths retained.
- No payment/checkout is built or called. If the local booking
  save fails, VEO rolls the remote reservation back with the same
  cancel-first release; an unconfirmed release is reported with
  the reservation id and a warning that an unpaid reservation may
  remain.

Mock verification: `/tmp/probe-booking-test.ts` 62/62 and
`/tmp/center-finder-regression-test.ts` 19/19 (fake data only);
typecheck/build clean, bundle `main-n8bc1nr2.js`. Still unproven
live: POST /cancel on a pending probe, list `test_center` for a
pending reservation, `location_link` in the create response — one
careful live probe after a user-approved push settles them
(redeploy wipes saved Qiwa logins). Leftover probe reservation
6577569 is cleaned up with the new button in that first live
session; do not probe that account until it is cleared.
