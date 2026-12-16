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

## Centre/session resolution rebuilt (2026-12-13, staging only)

Not pushed. Step order is Credential → Occupation → City → Date →
Language → Test Center → Session → Review. Full detail:
`CENTER_FINDER_PACC.md`.

The old accumulated resolution paths were removed and rebuilt cleanly
from the uploaded zip's live, actually-called mechanism. Removed:
reservations-list and detail-GET centre lookup (dead/route-only
Pacco paths), own-reservation/own-booking 1:1 city+date mapping,
public centre-list fetch during Fix Search, per-user combo cache as a
resolution source, broad wrapper parsing, and request-supplied centre
fallback for load-balancer Reserve.

One resolver now serves Exam Booking and Find Exam Center/Fix Search:
dated sessions (Pacco getSessionsList params) → undated fallback →
verified DB rows when Qiwa returns nothing → shared DB enrichment
(exact session/token → exact booking → coordinates → guarded
single-centre city) → bounded scanner backfill (scanByCity params) →
safety list guard → capped sequential probes. Each probe follows
bookSingleSession STEP 10: create centre → DB by numeric session id →
DB exact/coords → payment-detail reveal (`POST /payments` creates a
checkout object, `GET /payments/{id}` read; no card, no charge —
explicit approval needed before push/live) → learn shared
`exam_sessions`/`test_centers` (numeric `session`, placeholder
`token`, migration 0013 adds `category_id`) → release via POST
/cancel first, DELETE fallback, confirmed only by cancel 2xx or
complete list-gone. A 2xx create with no parseable id now engages the
persistent probe block as unknown-creation (the Soyful 12:29 +06 run
exposed that hole; his account was confirmed fresh, nothing left
behind). Unresolved notes carry sanitized diagnostics (statuses,
key names, booleans) because Railway logs are unreachable.

Reserve is operator-confirmed and the only booking step: placeholder
direct POST with the exact Pacco body, or numeric verified session →
fresh token via `GET exam_sessions/{numericId}` then POST with the
fresh token. Centre order matches STEP 10; checkout id from a payment
reveal is stored on the booking; card checkout/charge is not built.
No temp hold in load-balancer resolve/reserve.

Mock verification: `/tmp/probe-booking-test.ts` 76/76 and
`/tmp/center-finder-regression-test.ts` 21/21 (fake data only);
typecheck/build clean, bundle `main-c5dqkf90.js`. Still unproven
live: real create id/numeric parsing, payment-detail centre for a
pending probe, POST /cancel on a pending probe, scanner/DB on real
Bangladesh data. Leftover probe reservation 6577569 is cleaned up
with the cleanup button in the first live session; do not probe that
account until cleared. Redeploy wipes saved Qiwa logins and the
learned DB (no Railway Volume yet).

## Reserve after reveal (2026-12-13, staging, not pushed)

Reserve no longer POSTs a fresh reservation for a revealed
session: resolution keeps probe reservations as draft bookings
(checkout stored), Reserve adopts the chosen draft after a
reservations-list liveness check, flips it to pending, and cancels
the other drafts. This is Pacco's revealDateCenters +
keepOneCancelRest semantics and avoids Qiwa's pending-transaction
422 (live-proven blocker). A stale/gone draft falls through to the
normal reservation POST; a pending-transaction answer there is
surfaced with 8-10 minute wait guidance and "no booking created".

## Adoption fix + payment page + slip (2026-12-13, staging, not pushed)

Live 16:07 +06: both sessions resolved, Reserve still hit the
pending-transaction 422 — draft adoption did not happen. Ranked
causes from code: (1) sessions resolved from cache/DB/scanner with
no draft kept in that search (source label preserved, lock still
pending); (2) the pre-probe existing-unpaid guard did not exempt
VEO's own kept drafts, so a re-search could block probes and/or
cleanup could cancel the draft; (3) liveness false-negative marked
the draft cancelled locally and fell through silently; (4) draft
key mismatch (credential/user/date, numeric vs placeholder id).

Fixes: Exam Booking resolution now ensures a kept draft for every
revealed session — fresh cache is bypassed when a resolved session
has no draft, the 5-minute rerun guard is bypassed in that case
(and when cache is empty), probes run for resolved-but-draftless
rows, and kept-draft probes always create the payment checkout
even when the centre is already known. The existing-unpaid guard
exempts own draft ids. Reserve adoption tries the numeric<->
placeholder alternate key via shared `exam_sessions`, never marks
a draft cancelled on liveness-unknown (list failure/incomplete:
honest retry error, no fallthrough POST), and the pending-422 note
carries sanitized diagnostics (draft found, checkout present,
other drafts, liveness list HTTP, in-list/gone/paid) plus remaining
lock time from checkout/cache timestamps. Already-booked lookup is
scoped to credential + date. Migration 0014 adds
`exam_bookings.checkout_created_at`.

Payment + slip (Pacco PaymentController/widget/downloadTicket,
without its payment-proxy redirection or saved-card autofill):
Reserve success opens the HyperPay COPYandPAY payment page
(`paymentWidgets.js?checkoutId=...`, brands VISA MASTER AMEX,
form action = VEO return URL). `paccoBookingPaymentInit` reuses a
fresh valid checkout (<15 min, Pacco rule), else POSTs
`/individual_labor_space/payments` with `return_url`; on failure
reuses the existing checkout, then pending-recovery from
`GET /payments?per_page=25&page=1` matched by reservation id.
Checkout ids are validated (length >= 20, not all digits, not
UUID). The operator types the card into HyperPay's widget; VEO
never sees or stores card details. On return
(`/?paymentReturn=1&bookingId=...`) Exam Booking checks live state
via `paccoBookingPaymentStatus` (payments list, reservation-detail
fallback; paid only on live evidence) and auto-downloads the slip
when paid. My Bookings: Pay now (pending), Check payment,
Download slip (paid, `GET /individual_labor_space/tickets/{id}/show_pdf`
via server, PDF magic checked), draft rows labelled. Unpaid slip
requests are refused honestly with the current state.

Mock verification: `/tmp/veo-payment-test.ts` 42/42 (fake data,
mocked fetch; adoption hit/miss, Reserve under lock with zero new
reservation/payment POSTs, draft-ensuring probe, own-draft guard
exemption, liveness-unknown, numeric<->placeholder fallback,
checkout reuse/recovery, paid->slip, unpaid->no slip, Finder
probe release + lock note). Typecheck/build clean, bundle
`main-eyfcskam.js`. Not pushed; live payment step needs explicit
approval, card entry is the operator's.

## 2026-12-13 (later) — adoption when draft absent from list + reschedule inside Exam Booking

Live 16:31: both sessions resolved, Reserve 422 pending-transaction,
diagnostics "draft found yes, draft checkout present yes, other
drafts 1, liveness list HTTP 200, draft in list no, gone no, paid
no", reveal ~0 min earlier. Root cause: adoption treated absence
from a complete reservations list as proven gone, marked the draft
cancelled locally and fell through to a fresh POST into the pending
lock. Pacco never list-checks a kept booking before reusing it
(PaymentController checkout reuse / pending-recovery trust the stored
reservation + checkout). Fix: absence is not proof of gone. Verify
in order — list item (paid/gone/live) -> payments list (+ detail
fallback; payment object for the reservation proves the draft) ->
trust kept draft+checkout and let payment-init reuse the checkout.
Only positive proof (list/detail cancelled/expired) stops adoption;
paid proof returns the booking paid; no checkout + complete-list
absence = gone; otherwise honest retry error, no fresh POST.
Diagnostics extended (list size/complete, verification source,
payment found/state). `paccoReservationIdFromShape` also reads
nested `reservation.id`.

Reschedule (user direction: NO separate section — cancelled slips
are booked again through Exam Booking). Zip mechanisms traced:
(A) native `POST exam_reservations/{id}/reschedule` (existing
My Bookings Reschedule, pending confirm/revert); (B) credit rebook
— cancelling a paid slip leaves a reservation credit
(`GET /users/{paccUserId}/balance?methodology_type=in_person`),
book again normally, `POST reservation_credits/use
{methodology_type, reservation_id, occupation_id}` pays the new
booking. Built inside Exam Booking: paid booking gets
"Cancel & rebook (Reschedule)" with a confirmation naming the slip
(once/72h warning, checkbox) -> `paccoRescheduleCancelSlip`
(cancel verified vs list, credits re-read) -> rebook banner +
stepper prefilled -> Reserve adopts draft -> credit applied
(`paccoRescheduleApplyCredit`, paid only on live read) -> slip
download. Credit banner + "use credit" toggle when the account
already holds credit; Apply credit button on pending bookings.
Credit failure leaves the booking pending with card-payment
fallback and double-pay warning. No live cancel/rebook/payment
without explicit go-ahead; card entry is the operator's.

Payment review vs zip: payment-init already matches
PaymentController (fresh-checkout reuse <15 min, POST /payments
payable Reservation, fallback reuse, pending-recovery from
GET /payments, eu-prod.oppwa.com widget, checkout-id validation).
Numeric `payable_id` kept — live-proven by centre reveal; zip sends
a string, unproven difference, not changed.

Mock: `/tmp/veo-reschedule-test.ts` 17/17 (list-absent adoption via
payments + via draft/checkout trust, zero fresh POSTs; proven-gone
and no-checkout fresh POST; paid draft; credits read; cancel slip
verified + credit after; credit apply paid; credit failure honest;
native reschedule). Prior harness 40/42 — G1/G3 expectations
superseded by design: list-down + kept checkout now adopts instead
of throwing (zero POSTs preserved). Typecheck/build clean.

## My Bookings organizing pass (2026-12-13, staging, not pushed)

User delegated keep/remove decisions. Kept: all rows and every
existing flow (Pay now, Check payment, Download slip, native
Reschedule, Cancel & rebook, Apply credit, cancel confirmations,
paid-only-on-live-evidence). Changed presentation only:

- Filters with counts: Active (Pending + Paid, default), Drafts,
  Cancelled, All. Active sorts Pending first (action needed), then
  Paid, newest first within group.
- Buttons strictly by status (`client/src/bookingList.ts`
  `bookingActions`): Draft → guidance + "Cancel draft" only (no
  Reschedule/Check payment); Pending → Pay now, Check payment,
  Reschedule, Cancel (+ Apply credit when credit exists); Paid →
  Download slip, Check payment, Cancel & rebook; Cancelled → none.
- Draft age shown; draft older than 1h labelled stale with cancel
  guidance. Nothing auto-cancels — operator action only.
- "No Name Found" never shown: server `paccoBookingPublic` resolves
  the centre name from shared `test_centers` by centre id, then
  learned `exam_sessions` by session/token, else honest "Centre
  name not provided by Qiwa". New rows store NULL instead of the
  placeholder. Session cards/Review/reschedule options guard the
  placeholder client-side too.
- Search box filters by reservation id / occupation / centre / city;
  per-filter empty states.

Mock `/tmp/veo-organize-test.ts` 20/20 (counts, sort, button sets,
stale label, fallback chain incl. server list, search, empty
states); reschedule harness 17/17 no regression. Typecheck/build
clean, bundle `main-t046sa05.js`. No migration, no new dependencies.

## Takamol Entry moved inside Exam Booking (2026-12-13, staging, not pushed)

User directives: (1) the Exam Booking subtitle text is removed
entirely; (2) no separate Takamol Entry menu/page — Qiwa login and
the candidate list live inside Exam Booking.

- Exam Booking opens on the Qiwa login panel (existing
  `QiwaLoginPanel` exactly: real SVPI first, Pacco, SVP panel,
  manual OTP fallback — login logic unchanged) with the candidate
  list below it (`QiwaCandidatesPanel` + `LaborListing`, heading
  "Candidates"). A successful login adds the candidate there.
- Each saved candidate row: **Booking** (opens the stepper + My
  Bookings for that candidate, credential preselected; disabled
  with "Reboot to book" when Expired), Reboot/Auto-refresh or
  Check token/Log out by status, Use this account, and **Delete**
  (in-page confirmation first, then the existing
  `paccoQiwaDelete` flow; deleting the selected candidate clears
  the stepper selection). Manual (unsaved) rows show Booking
  disabled ("Log in above to save & book") and Delete removes the
  local entry after confirmation.
- Booking section has "← Back to candidates" and names the
  candidate being booked. Login dashboard "Start Booking" opens
  the stepper for that signed-in saved credential; an unsaved
  login stays on the candidates with an honest notice. Returning
  from the HyperPay payment page opens the booking section
  directly (agent and admin).
- Navigation: Takamol Entry removed from agent sidebar, Menu
  Manager defs, view routing, and server `AGENT_MENU_KEYS`
  (stale saved `entry` menu keys are filtered out server-side).
  Admin "My Takamol Entries" becomes "My Exam Booking" (same
  Exam Booking page); admin "All Takamol Entries" (entry records)
  is unchanged. Registration's "Create Takamol Entry" (entry
  record creation) is unchanged.
- Find Exam Center empty state now says log in in Exam Booking
  with a "Go to Exam Booking" button (agent → Exam Booking,
  admin → My Exam Booking). Candidates, Exam Booking and Find
  Exam Center all read the same `pacco-credentials` store
  (`paccoQiwaList`); SVP Registration is untouched.
- Tutorial step 2 now points at adding a candidate in Exam
  Booking. Payment/reschedule/adoption behaviour and the My
  Bookings organizing pass are unchanged.

Mock `/tmp/veo-restructure-test.ts` 24/24 (subtitle gone in source
+ bundle, candidates-first structure, Booking wiring, expired/
manual disabled reasons, delete confirmation before delete flow,
no Takamol Entry nav/routing/menu key, finder links, shared
credential store); organizing harness 20/20 no regression.
Typecheck/build clean, bundle `main-p4d6z6gf.js`. No migration, no
new dependencies, blue-only.

## Login panel cleanup + reschedule/booking-data re-verification (2026-12-13)

User direction 17:29 +06: the Qiwa login panel in Exam Booking no
longer shows the optional Passport No. field (passport comes from
the Qiwa profile after login and candidate rows read it from the
saved credential), the standing reCAPTCHA explanation box (widget,
loader and sitekey removed; no captcha token is sent — if Qiwa
demands the check, the server's one-line error at that moment
points to "Send OTP via Qiwa" on the real site), "Remember me", or
"Forgot password? · Don't have an account? Sign up". Kept: email,
password with eye toggle, Sign in, Send OTP via Qiwa / I already
have the code / Open Yopmail inbox, OTP step, error messages.
Login logic unchanged.

Reschedule re-verified end to end (mock): Cancel & rebook cancels
the paid slip (verified), credit appears, the operator chooses
city/date/language/centre/session, Reserve adopts the kept draft
for exactly that chosen session — so the new booking lands at the
chosen centre/date/time, not the old one — credit applies, paid
only on live read, slip PDF is that reservation's ticket. Native
reschedule POSTs the chosen session id. Caveat: if the draft is
proven gone (or none was kept) Reserve falls back to a fresh
load-balancer POST, which Qiwa assigns and can land at a different
centre; the booking row always records Qiwa's actual centre, and
the client now checks booked centre/date against the chosen ones
(`reserveCentreCheck` in `client/src/bookingList.ts`) before any
automatic step — on mismatch or unknown centre it stops with an
honest warning, no credit applied and no payment page opened; the
booking stays pending in My Bookings for manual cancel/pay/credit.

Fixes from the re-check: native reschedule now moves the VEO row's
date with the session (`newDate` from the operator's pick, else
Qiwa's new start_at date — previously the old date stayed beside
the new centre/time) and no longer wipes centre address/city/seats
when Qiwa's detail omits them (revert likewise). My Bookings rows
verified: occupation name, date, centre, city, time, language and
status per reservation; draft/pending/paid/cancelled button
mapping; "No Name Found" never surfaces (shared DB fallback, else
"Centre name not provided by Qiwa").

Mock `/tmp/veo-login-reschedule-verify-test.ts` 33/33; regression
reschedule 17/17, organize 20/20, restructure 24/24. Typecheck/
build clean, bundle `main-t8pmk0s4.js`. Changed:
`client/src/App.tsx`, `client/src/bookingList.ts`,
`client/src/globals.d.ts`, `server/src/actions.ts`, this doc. No
migration, no new dependencies, blue-only. Not pushed.

## Date/centre/session/review box design (2026-12-13)

User direction 17:36 +06: the booking date and centre display is now
a clean box/card design, visual only. Available dates render as
responsive date boxes (weekday, large day number, month/year);
test centres as centre boxes (icon, name, address, city); sessions
as larger boxes with prominent time, Resolved/Selected/Not resolved
state, centre/address, and city/seats/source footer; Review is a
navy-headed summary box with label/value rows for occupation, city,
date, time, test centre, seats, and language. Selected boxes use
navy `#0b2a5b` with sky `#0ea5e9` accents/check marks; unresolved
sessions remain disabled, dashed, and labelled Not resolved. Empty
or prerequisite states use honest dashed status boxes instead of
invented dates/centres. All state handlers, resolution diagnostics,
source labels, buttons, payment, reschedule, and Reserve behaviour
are unchanged.

Presentational components live in `client/src/bookingBoxes.tsx` and
are wired from `client/src/App.tsx`. Mock/render harness
`/tmp/veo-booking-box-design-test.tsx` 24/24; regression organize
20/20, restructure 24/24, reschedule 17/17. Typecheck/build clean,
bundle `main-82sg1t58.js`. No migration, no new dependencies,
blue-only/Nunito. Not pushed.

## Candidate row cleanup, photos, confirmation popups (2026-12-13)

User directions 18:02–18:03 +06. The Sessions explanation paragraph
under the "Sessions — N on DATE · X resolved · Y not resolved"
heading is removed (heading and diagnostics/error notes kept). The
SVP dashboard clone (Qiwa Login — SVP profile header, Account
Dashboard/Transactions History, Start Verification panel,
Bookings/Requests table) stays inside Exam Booking, rendered by the
login panel above the Candidates list. Candidate rows no longer have
"Use this account" (and its email-prefill plumbing is removed);
buttons are one serial row: Booking, Check token (Reboot/
Auto-refresh when Expired), Log out, Delete.

Candidate photo + passport image: the existing Qiwa profile read
(`GET /individual_labor_space/profile`, already fetched at login)
carries `personal_photo_url` and `passport_url` (same fields Pacco's
`Credential::refreshProfile` reads). They are now parsed, stored as
URLs on `qiwa_credentials` (migration
`0015_qiwa_credentials_image_urls.sql`), returned by
`paccoQiwaList`, and shown on the candidate line: round photo avatar
beside the name and a passport thumbnail beside the passport number,
each click-to-view larger in a popup. No photo / image load failure
falls back to the navy initials avatar; no passport image renders no
thumbnail. Manual (unsaved) rows show initials only. No new live
fetch was added — URLs come from the profile response already read
at login/reboot/refresh, so existing saved candidates gain images on
their next login/reboot.

Confirmation popups: candidate Delete opens a popup modal (same
warning text, Confirm delete / Keep candidate) instead of the inline
red panel. The same popup pattern now covers Cancel booking/draft
(reason field, Confirm cancel / Keep booking) and Cancel & rebook
(checkbox + Confirm cancel & rebook / Keep this slip), reusing the
existing `ListModal`. Native Reschedule stays an inline form (date/
session selects, not a confirmation). Destructive confirms stay red;
the rest is navy/sky.

Candidate tables widened (saved min-width 1080px, manual 880px,
email/passport cells no-wrap, horizontal scroll on mobile) so
photo + passport image + info + serial buttons fit comfortably.

Mock harness `/tmp/veo-cleanup-test.ts` 27/27 (paragraph gone in
source+bundle, dashboard inside Exam Booking, button order/serial
row, photo/passport source + fallback, migration applies, popup
open/keep/confirm). Typecheck/build clean, bundle
`main-q8rszqfk.js`. Changed: `client/src/App.tsx`,
`server/src/actions.ts`, `server/src/schema.ts`,
`drizzle/0015_qiwa_credentials_image_urls.sql`, this doc. No new
dependencies, blue-only/Nunito. Not pushed.

## 2026-12-13 (later) — Water Tanks Cleaner / Feni "Invalid input" fix

Live bug: Water Tanks Cleaner, Feni, 2026-12-15, Bengali showed
"No test centers from Qiwa for this date", "Qiwa answered 62 items
... but none named a test center", "Qiwa listed no test centers for
Feni on 2026-12-15" and "Qiwa did not answer the sessions for this
date ... Invalid input". Other occupations resolved fine.

Root cause: the dated `exam_sessions` call in the full Pacco shape
(`category_id+city+exam_date+methodology=in_person+country_id`)
answered "Invalid input" for this category, while the bare shape
(`category_id+city+exam_date`, the centres call's first attempt)
answered placeholder sessions. `paccoBookingSessions` threw, so the
client never learned `loadBalancer=true`, the probe resolver never
ran, and both the centres and sessions red boxes showed. The "62
items" detail also double-counted the same sessions across attempts
and counted every `available_dates` item for every date.

Fix (staging, mock only, not pushed):
- `paccoFetchSessionsResilient`: full shape, then drop `methodology`,
  then drop `country_id`, then bare; auth failures rethrow at once.
  Used by `paccoBookingSessions` (new `diagnostic` field, shown in
  the UI) and the resolver's dated call (diagnostic in the note).
  Placeholders from the reduced shape flag load-balancer and probe
  as before (cap/block/Not-resolved honesty unchanged).
- Centres detail counts UNIQUE session ids + this date/city's
  `available_dates` items only.
- Client: centres red box suppressed when the sessions error already
  shows; reduced-filters diagnostic displayed under Sessions.
- Occupation/language audit (no static table exists — occupations
  are live from Qiwa; zip has no occupation seed): nested
  `category.id` now wins over flat `category_id` (Pacco catalog
  order); languages read `exam_engine_codes` as well as
  `prometric_codes`, preferring in-person entries; occupations fetch
  syncs `occupation_languages` per category from the list payload
  (Pacco `PaccCatalogService`); table fallback returns the Prometric
  code first, never ISO `bn` when a code exists.

Mock harness `/tmp/veo-watertank-test.ts` 18/18 (62-placeholder Feni
fixture: full shape 422 Invalid input, bare shape resolves via probe
cap 5 + payment detail, 57 stay Not resolved, diagnostic carried,
auth rethrows, occupation/language audit assertions).
Typecheck/build clean, bundle `main-7ggpx2pn.js`. Changed:
`server/src/actions.ts`, `client/src/App.tsx`, this doc.

Still to confirm live (user can open the list): Water Tanks
Cleaner's occupation id, `category.id` vs flat `category_id`,
`occupation_key`, and its category's `exam_engine_codes` /
`prometric_codes` Bengali entry (code, methodology, non_targeted) —
the authoritative list only exists on Qiwa
(`GET /individual_labor_space/occupations` + `.../occupations/{id}`).

## Exam Booking width (2026-12-13, staging)

User: widen the Exam Booking box so candidate data needs no
horizontal scroll. PanelShell main container is now
`max-w-[1440px] lg:px-6` for the `examBooking` / `myExamBooking`
views only (other views keep `max-w-6xl lg:px-8`); the SVP
dashboard panel, stepper and My Bookings are fluid inside it.
Saved-candidate table min-width 1080px -> 940px with a colgroup
(Name 16 / Email 19 / Passport 16 / Last login 10 / Status 8 /
Actions 31%), email wraps (`break-all`), serial buttons compact
(px-2.5, 13px, nowrap); manual table 880px -> 820px.
`overflow-x-auto` retained for truly narrow/mobile widths.
Fit math (sidebar 280 + main padding 48 + section padding 40):
table area 996px @1366 viewport, 1070px @1440 — both >= 940px,
no scroll. Mock `/tmp/veo-width-test.ts` 18/18; typecheck/build
clean, bundle `main-0z17xpyg.js`. Changed: `client/src/App.tsx`,
this doc. Not pushed.

## Exam engine code selection + probe stop (2026-12-13, staging)

Live: Water Tanks Cleaner / Feni / 2026-12-21 / Bengali — sessions
loaded after the resilient-fetch fix, but probe create answered
HTTP 422 "Exam engine code not found", the next probe HTTP 429.
Root cause: VEO language selection diverged from Pacco. Pacco
(`PaccCatalogService::extractInPersonLanguages`) reads ONLY
`category.exam_engine_codes`, methodology strictly `in_person`,
pool = targeted + category's primary `exam_engine`
(`exam_engine_name` match), else targeted, else any in-person,
dedup by `language_code`, Bengali first; that code is what
probe/reserve send as `language_code`. VEO read `prometric_codes`
first, allowed missing methodology, ignored the primary engine,
and fell back to ISO defaults (`bn`/`en`) — any of those sends a
code Qiwa has not registered for the category. Working
occupations (LOABB, OFFBB) have identical prometric/exam-engine
codes, so they never hit it.

Fix: `paccExtractInPersonLanguages` mirrors Pacco exactly and is
now the primary source in `paccoBookingLanguages` and the
occupations language sync (sync no longer merges prometric_codes
or null-methodology rows, and never wipes existing rows for a
category with no in-person exam-engine codes). `prometric_codes`
(live-site list, targeted-filtered) is fallback only when the
category has no in-person exam-engine codes; then the synced
table; then ISO defaults. Response carries
`source: exam_engine|prometric|table|defaults`; the client
defaults warning now says these are not registered exam codes.
Probe diagnostics include `language code sent <code>`. Probing
stops at the first 422 exam-engine-code answer with a plain note
("Qiwa has no exam code '<code>' for this occupation in the
selected language… Pick another exam language") instead of
repeating the failure into a 429. Caps/block/429 stop unchanged.

Mock `/tmp/veo-examcode-test.ts` 13/13 (primary-engine preference,
online excluded, non-targeted fallback pool, prometric fallback,
defaults flagged, missing methodology excluded, one probe POST
then stop, honest note, diagnostics code); Water Tanks harness
regression 18/18; typecheck/build clean, bundle
`main-03np6v1r.js`. Changed: `server/src/actions.ts`,
`client/src/App.tsx`, this doc. Not pushed.

Still live-only: Water Tanks Cleaner's actual category payload
(`exam_engine`, `exam_engine_codes` Bengali entry
code/methodology/non_targeted/exam_engine_name, and whether
`prometric_codes` Bengali differs). If the category genuinely
has no in-person Bengali exam-engine code, the honest note above
is the correct behaviour and another language must be picked.

## 2026-12-13 21:29 — Reschedule credit given, centre not showing

Live: cancel-slip + reservation credit worked, but the rebook
stepper (Load and Unload Worker / Dhaka / 2026-12-28 / Bengali,
a combo that resolved earlier the same day) showed 2 sessions,
0 resolved, source "probe reservation", no note. Two causes, both
fixed minimally (nothing else changed):

1. Poisoned fresh cache: `paccoBookingResolveSessions` served a
   cached run as fresh for the whole 3h stale window even when
   every session was Not resolved, with note null — so one
   transient probe failure (pending-checkout lock / rate limit /
   guard) hid centres for hours with no explanation and no
   re-probe. Unresolved cached rows now re-run the resolver,
   still subject to the 5-minute rerun guard; inside the guard
   the cached result carries a note saying centres are still
   Not resolved and to search again after 5 minutes.
2. Stale prefilled language in rebook: Cancel & rebook prefills
   language from the cancelled booking row, which can hold an
   older/ISO value (e.g. "bn") instead of the registered exam
   code (e.g. LOABB) — the dropdown visually showed Bengali
   while probes sent the stale code. The client now corrects a
   language value that is not among the loaded exam codes to
   the Bengali option (when the stale value looks like Bengali)
   or the first option. Language-code selection itself was
   verified unchanged: Bengali for Load and Unload Worker
   selects LOABB from exam_engine_codes (Pacco mirror).

Mock `/tmp/veo-reschedule-centre-test.ts` 7/7 (LOABB selection,
re-probe despite fresh unresolved cache, both sessions resolve
with centre, resolved cache served without probes, rerun-guard
note, client stale-language correction). Changed:
`server/src/actions.ts`, `client/src/App.tsx`, this doc.
Not pushed.

Typecheck/build clean, bundle `main-hv8704ze.js`.

## 2026-12-13 (later) — payment-create 400 in centre reveal

Live reschedule rebook (credit given, Load and Unload
Worker/Dhaka/2026-12-28/Bengali): probe create HTTP 200 with keys
[id] only, language code LOABB correct, but POST /payments
answered HTTP 400 {errors} for both sessions, so no payment detail
and both stayed Not resolved. The same combo had resolved via
payment detail earlier that day, so the account state changed
(pending transaction from an earlier reveal/payment, duplicate
payment, or credit-covered reservation are the ranked causes; the
old diagnostics showed only `payment keys [errors]`, never the
reason).

Fix, only this path: `paccoFetchCentreViaPayment` now surfaces the
sanitized upstream error text in diagnostics, then runs Pacco
PaymentController::initiate-style pending-recovery — GET /payments
(per_page 25, never payable params) matched by reservation id,
reads the existing payment's detail for centre/time/seats/checkout
— then falls back to the reservation detail. A recovered checkout
is kept on the draft so Reserve/credit flow reuses it. No centre
is invented when recovery finds nothing; the note names the Qiwa
error and the failed recovery. Also, the client now refreshes My
Bookings after session resolution, so kept drafts appear under
Drafts immediately (they previously showed 0 until another action
invalidated the list; list scoping per VEO user was correct).

Mock `/tmp/veo-payment400-test.ts` 6/6 (400 + existing payment ->
both resolved with centre, drafts carry recovered checkout; 400 +
no existing payment + reservation detail 404 -> honest Not
resolved with sanitized error text; client refresh after resolve).
Regression `/tmp/veo-reschedule-centre-test.ts` 7/7. Changed:
`server/src/actions.ts`, `client/src/App.tsx`, this doc.
Not pushed.

Typecheck/build clean, bundle `main-g7qjegnx.js`.

## Credit-state centre reveal (2026-12-13 21:45 live error)

Reschedule rebook (Load and Unload Worker/Dhaka/2026-12-28/Bengali,
credit given): probe create HTTP 200 (LOABB, id parsed), payment
create HTTP 400 "There are available reservation credits in your
account", payment recovery list empty, reservation detail
unavailable — both sessions Not resolved. Qiwa refuses card-payment
creation while reservation credit exists, so the payment-detail
centre reveal cannot work in reschedule state.

Zip trace (user note: "reschedule er akta option ache zip a"): the
zip has TWO reschedule systems. (A) ReservedExamBookingController
"Reserved Exam Booking (Without Cancel)": native POST
exam_reservations/{id}/reschedule {id, exam_session_id,
language_code} on the existing paid reservation, pending row,
confirm/revert; sessions from dated exam_sessions, preview via
POST temporary_seats + GET exam_sessions/{id}. No cancel, no
credit, no payment. VEO already mirrors this
(paccoBookingReschedule/Confirm/Revert). It cannot help once the
slip is already cancelled and only credit remains. (B) Credit
reschedule (ExamBookingController rescheduleCreate/checkCredit/
rescheduleBookSingleSession/rescheduleBookAllSessions/
rescheduleKeepOneCancelRest + client/reschedule/create.blade.php):
checkCredit reads GET /users/{paccUserId}/balance; reveal is DB or
fetchTestCenterViaPayment only, else "Test Center Unknown"; the
view still lets the operator click the Unknown card, confirm
("1 credit will be used"), keep-one applies POST
reservation_credits/use, cancels the rest, then reads reservation
detail for the official centre. No zip read reveals the centre
pre-commit in credit state; credit is never spent on a probe.

Fix mirrors (B), only this problem:
- Payment-create credit error now exhausts non-consuming reads:
  payments recovery, reservation detail, reservations list
  (slipDownloaderReservations/getTestCenterBySession shapes),
  ticket list (slipDownloaderTicket). Sources
  probe_reservation_list / probe_ticket when they reveal.
- Still unknown: kept draft labelled credit_centre_unknown,
  honest "Centre not shown by Qiwa while reservation credit is
  available", selectable only in credit context (rebook mode / Use
  credit) with explicit confirmation checkbox; time/seats shown
  only if actually read. Normal unresolved stays disabled.
- Reserve adopts the exact credit draft despite no checkout and
  list absence when credit balance > 0 (zero fresh POST).
- Credit applies only to the chosen draft; after credit the
  reservation detail refreshes centre/time/seats, learns the
  shared DB mapping, and the note verifies centre city vs chosen
  city (mismatch surfaced immediately).
- Credit-unknown cache rows serve like resolved rows so repeat
  searches do not pile up drafts. DB learning note: this combo
  resolved earlier the same day but the redeploy wiped learned
  rows; Railway Volume + DATABASE_PATH remains the durable fix
  (not built here).

Mock /tmp/veo-credit-centre-test.ts 15/15 (list reveal, ticket
reveal, unknown honest draft, no credit spent in resolution,
Reserve adopts with zero fresh POST, credit once + centre
verified + DB learned, city mismatch surfaced, client selectable
only in credit context). Regressions: payment400 6/6,
reschedule-centre 7/7. Typecheck/build clean, bundle
main-9cxy8sge.js. Changed: server/src/actions.ts,
client/src/App.tsx, client/src/bookingBoxes.tsx,
client/src/bookingList.ts, this doc. NOT pushed.

## Reschedule system set properly (2026-12-13 22:06)

Whole zip reschedule traced: (A) Reserved Exam Booking Without
Cancel (ReservedExamBookingController: reservations list active
filter, cities/dates/sessions, temporary_seats preview, native
POST exam_reservations/{id}/reschedule, reschedule_pending
confirm/revert, book-single) and (B) credit reschedule
(ExamBookingController rescheduleCreate/checkCredit/
rescheduleBookSingleSession/rescheduleBookAllSessions/
rescheduleKeepOneCancelRest + reschedule/create.blade.php;
no_cancel_create.blade.php is dead — no routes/controller).
VEO keeps both inside Exam Booking (no separate section, per user):
native Move booking + Confirm/Revert in My Bookings; credit
Cancel & rebook + credit banner + stepper rebook.

Live bug: after redeploy/re-login the in-memory rebookMode/
useCredit flags were lost, so credit drafts stayed disabled
("Not resolved") even though credit was on the account. Shared
booking/reschedule state was the cause — not the one-page layout.
Fix: credit context auto-detected from the PACC balance read
(checkCredit shape) or from a credit_centre_unknown session
itself (creditContextFor); Reserve applies credit on that
context; server labels credit-blocked kept drafts
credit_centre_unknown explicitly. Confirmation checkbox before
Reserve unchanged; searching never spends credit.

Zip gaps also set: apply-credit expired-reservation recovery
once (refresh session token if numeric, rebook exact session,
retry reservation_credits/use once) and PACC balance re-read
after credit use (credits left in note; zip local decrement not
mirrored). Already-paid skip stays before any credit spend.
Native reschedule session list still shows load-balancer
placeholders without centre (zip preview uses temporary_seats,
which 422'd live before — not revived).

## Verified Test Centers — 1-Click Direct Reschedule (2026-12-13)

User's live Pacco screenshot (22:24 +06): reschedule form with
credit available shows "Verified Test Centers — 1-Click Direct
Reschedule", count badge, cards (centre, date/time, address,
#sessionId, Reschedule Direct). Card dates differ from the selected
date — previously verified/learned sessions from the shared DB.
User requirement: centre visible BEFORE the slip in reschedule.

VEO mirror (Exam Booking, credit context, occupation + city
chosen): `paccoVerifiedCenters` returns future learned
`exam_sessions` rows with proved centre + time for the
occupation/category + city (numeric session id, dedup newest
learning, nearest date first, seats as last learned or null —
never invented). Read-only: viewing creates no reservation and
spends no credit. Empty state is honest (no verified centres yet;
they appear after a centre resolves once). `paccoVerifiedCentersScan`
is the operator-confirmed bounded scanner backfill
(scanByCity, max 10 pages, named only) to populate the list;
no reservation/payment/credit.

Reschedule Direct: confirmation popup + checkbox naming centre/
date/1 credit → `paccoBookingReserve` for that exact session
(kept-draft adoption when a draft exists, else fresh POST; verified
numeric session token refresh inside Reserve) → booked centre
verified against the card (`reserveCentreCheck`; mismatch/unknown
stops with no credit used) → `paccoRescheduleApplyCredit` once →
slip downloads. Gone/full session: honest failure naming Qiwa's
error, seats may have changed, no credit used, offer another
verified centre / scan / Load Sessions.

Learning writes verified + gaps fixed: resolution/probe reveal,
scanner, fresh Reserve and credit outcome already learned via
`paccoLearnCentreSession`; draft-adoption and proven-paid Reserve
returns now learn too, and credit-apply learning falls back to the
booking's numeric session id when the detail shape omits it
(without a numeric id a row can never become a verified card).
DB population live: any booking search that resolves a centre,
Find Exam Center Fix Search, scanner backfill, a real booking, or
a credit outcome teaches the shared DB for every operator — but a
Railway redeploy without a Volume wipes it, so cards reappear only
after centres resolve again post-deploy.
Contract mirror (network screenshot 2026-12-13 22:26 +06): his page
calls occupations?credential_id=…, check-credit,
cities?credential_id=…&category…, exam-languages-from-category,
verified-centers?category_id=159… (Load and Unload category 159),
available-dates?credential_id=…. VEO's paccoVerifiedCenters is
likewise keyed by categoryId (+ occupationId), city optional
narrows, date accepted for parity but does not filter.

### Verified-centers zip verification (2026-12-13 22:28 +06)

Zip source found: `ExamBookingController::getVerifiedCenters`
(php:1465, route web.php:310 `GET /verified-centers`) +
`bookVerifiedSession` (php:1560, `POST /book-verified-session`) +
reschedule blade `loadRescheduleVerifiedCenters` / direct click /
stepPreview confirm. Query: future `exam_sessions`, numeric
`session`, valid centre name, category OR occupation (occupation
derives category), city exact case-insensitive, date filters only
when given (blade passes '' = all future), order date asc + centre
name asc, limit 60, dedup by session, address/city from
`test_centers` by name, time '—' when unknown. `single_center_city`:
exactly one distinct centre name in `test_centers` for the city.
Population: `saveTestCenterAndSessionToDatabase` (php:393) from
reveal/booking/scanner paths. Direct: fresh token
`GET exam_sessions/{numeric}` → reserve exact session → preview
(centre/date/seats) → confirm applies credit; cancel releases draft.
VEO gaps fixed to match: singleCenterCity in both verified actions +
banner UI, limit 60, date/name ordering, date-filter parity, time
'—' rows kept, and the preview-confirm step (credit only from
preview Confirm; preview Cancel releases the draft, no credit).
Mock 27/27 + reschedule-system regression 17/17, bundle
main-w6zy8ka6.js. Not pushed.

## Verified centres seed + import + auto scan (2026-12-13)

Live: Verified section showed 0 verified — redeploy wiped the
learned DB, scanner saw 8 load-balancer placeholders (0 named), and
probe/payment reveal is refused while reservation credit exists.
Zip `SessionScannerController::scanOccupation`/`scanByCity` only
reads `exam_sessions` with the chosen credential's token and names a
centre only when the list embeds `test_center` — no probe, no
payment reveal, no master credential — so Bangladesh placeholders
name nothing there either.

Fix (staging, not pushed): (1) the operator's supplied
verified-centers response (22:27 +06; German TTC 2026-12-22
#2368997, Arkan Al-Taameer 2026-12-24 #2401915, category 159 Dhaka)
is seeded into `exam_sessions`/`test_centers` on server start if
absent (idempotent by numeric session id, `source='verified_import'`,
migration 0016; future-date filter expires them naturally).
(2) "Import verified centres" in the Verified section: paste a
verified-centers JSON, each row validated (numeric id, real centre
name, future date, category, city), junk rejected with reasons,
count reported — resync after any DB wipe. (3) Auto scan (user
22:35 +06 "auto scan hoye show korbe center ta"): when the section
loads with occupation + city and the list is empty/stale, the
bounded read-only scan runs automatically once per combo — never
probes, never payment-reveals, never spends credit; on a
credit-blocked account the note stays honest and seeded/imported
cards still show. Manual Scan/search learning unchanged.

## Verified centres multi-date scan + date chips (2026-12-13 22:38 +06)

User: not just the 2 seeded dates — whichever date has a session,
its centre shows for that date, like booking resolves per date.
`paccoVerifiedCentersScan` is now a multi-date scan: reads ALL
available dates (available_dates, sessions fallback), then resolves
each date with no verified card yet (selected date first, then
nearest, max 12 dates/run) through the same resolver as booking
(DB → scanner → bounded probe+payment reveal), learning every
resolved centre into the shared verified DB. One shared probe
budget (5 total) across the whole run — never multiplied per date;
sequential; stop on credit-block/pending lock/auth/limit/probe
block; probe reservations released, never kept; dates with a kept
draft or resolved <5 min ago are skipped. Credit balance is read
up front: while credit exists Qiwa refuses the payment reveal, so
probe budget is 0 (DB/scanner learning still runs) and the note
says centres populate from booking searches on accounts without
credit, or Import. Response adds availableDates/scannedDates/
creditBlocked. UI: date chips (All dates + each verified date with
count, nearest first), chip filters cards to that date, selected
booking date preselects its chip when cards exist. Auto scan now
triggers when the list is empty/stale OR any available session
date lacks a verified card, once per combo + missing-date set (a
credit-blocked scan leaves the set unchanged, so no loop), with a
"scanning dates …" progress note. Seed/import unchanged.
Mock: multi-date 30/30, seed/import regression 20/20,
verified-centres 27/27, reschedule-system 17/17; typecheck/build
clean, bundle main-bzpfdd1v.js. Not pushed.

## Real centre in reschedule sessions, seed removed (2026-12-13 22:54-22:58 +06)

User complaint: seeded verified cards were data VEO placed itself,
not Qiwa data and not like the booking system; centre must show in
the real Sessions area from real Qiwa data. Final direction
22:58 +06: keep everything in ONE place (no separate
booking/reschedule tab/mode, no UI restructure); only
cancelled-slip bookings holding credit follow the reschedule
rules inside Exam Booking.

Zip separation traced to understand why it works on his other
server: booking = `exam-bookings/create.blade.php` +
`create/store/bookSingleSession/revealDateCenters/keepOneCancelRest`
(routes web.php exam-bookings group + get-sessions-list /
verified-centers / book-verified-session / reveal-date-centers /
book-single-session); credit reschedule =
`reschedule/create.blade.php` + `rescheduleCreate/checkCredit/
rescheduleBookSingleSession/rescheduleBookAllSessions/
rescheduleKeepOneCancelRest` (routes exam-bookings/reschedule/*);
native reschedule = `ReservedExamBookingController` +
`reserved_exam_booking.blade.php` (routes reserved-booking/*,
`reschedule_pending` table, temporary_seats preview). Separate
pages = separate JS state (booking currentBookingId vs reschedule
creditAvailable/selectedCredentialId/selectedCategoryId/
currentPreviewBookingId/batchLocalIds), credential chosen per
page, credit checked before Load Sessions in reschedule only,
verified-centers shared endpoint used by both blades
(mode:'booking' vs mode:'reschedule'). Reveal order in credit
reschedule: getSessionsList (live list + DB enrichment
exact session/token → booking → coordinates → single-centre city)
→ click session → reserve → DB by numeric id → payment-detail
reveal → else "Test Center Unknown" preview → keep-one applies
credit → official centre read after. No credit-preview endpoint,
no payment credit flag (only card/Reservation), scanner names
nothing on load-balancer placeholders, master/other-credential
probing exists only in ExamAvailabilityController::getSessions
(never cancels there). So on his server centre-before-slip in
reschedule comes from the accumulated verified DB built by prior
real bookings/reveals — not from a credit-state Qiwa read.

VEO fix, one place: (1) server-start seed REMOVED entirely
(no placed centre data anywhere; import kept, rows marked
source='verified_import' and labelled "Imported verified centre
(operator-pasted response)" vs "Learned from a real Qiwa centre
reveal"). (2) Session-detail read added to the resolver order:
live list → shared DB → scanner → GET exam_sessions/{id} detail
(centre/time/seats/coordinates, bounded 5, stop auth/limit) →
probe create → DB numeric/exact/coordinates → session detail by
numeric id → payment-detail reveal → payments-list recovery →
reservation detail → reservations list → ticket list (credit
state) → temporary-seat preview fallback (zip native-reschedule
previewSession shape, exact-session match only, sequential,
stop auth/limit, hold expires, no credit). Diagnostics name
each path. (3) Operator-confirmed other-candidate reveal
(`paccoRescheduleRevealCentres` + popup in Sessions): another
saved candidate WITHOUT credit (checked first, probes nothing
otherwise) runs the booking resolver for this one date, probes
released, centres learned shared DB and merged onto the credit
account's session rows on exact session-id match only; no
credit/card on either account; reveal candidate's checkout lock
(~8-10 min) named in the confirmation. (4) Credit path stays
zip rules in the same place: credit check, Load Sessions,
verified centres from real learned/imported rows, keep-one
credit apply once on the chosen draft, centre verified vs
chosen city, slip. Internal state isolation without UI split:
credit context derived from balance/rebook flags, resolve guard
per combo, verified/reveal only in credit context.

## Credit-reschedule process (zip-traced 2026-12-13 23:13 +06)

Two processes: (1) booking without credit; (2) cancelled booking → reservation credit → second slip via credit reschedule. Zip centre-with-credit truth: `rescheduleBookSingleSession/BookAllSessions` reveal order is verified `exam_sessions` DB by numeric session id FIRST, else `fetchTestCenterViaPayment` (POST /payments {payment:{payment_method:card, payable_type:Reservation, payable_id}} → GET payment detail) on the SAME credit credential, else "Test Center Unknown" preview → keep-one `reservation_credits/use`. No master/reveal credential in reschedule (master refresh cron only); scanner names nothing on load-balancer placeholders and has no cron. On his other server centre shows because the verified DB is accumulated from prior real bookings/reveals — the DB is the bridge between the two processes. Live Qiwa now refuses payment creation while credit exists, so VEO adds an operator-configured reveal candidate: saved candidate without credit, confirmed once (`paccoRevealCandidate`, settings key `reveal_candidate:{userId}`, id only), auto-used by the multi-date auto-scan in credit context (zero-credit checked, probe-block checked, probes released, centres learned to shared verified DB, no credit/card on either account). State machine in one Exam Booking place: credit check → Load Sessions all dates → centre cards (verified DB + zip reveal order) → preview → keep-one credit once → slip. Honest Not resolved + exact reason when no path reveals.

## Separate Reschedule Booking page (2026-12-13 23:18 +06)

User: still same problem in one place — separate reschedule option like
the zip. New sidebar option **Reschedule Booking** (agent, SVP Work,
menu key `rescheduleBooking`, follows Exam Booking visibility for
previously saved agent menus; admin: **My Reschedule Booking** in My
Agent Work). Own page/view (`RescheduleBookingView`) with fully
isolated state mirroring zip `reschedule/create.blade.php`: candidate
picker (saved Active Qiwa candidates) → occupation → check-credit
banner (Credits Available / No reservation credit honest) → city →
available date → exam language → **Load Sessions** → sessions with
centre + Verified Test Centers 1-Click Direct cards (date chips,
scan/import, reveal-candidate setting, auto scan) → Reschedule
Direct / session Reserve → preview popup (centre verified) →
Confirm applies 1 credit once (keep-one) → slip download; preview
Cancel releases the draft, no credit. Server actions reused
(paccoRescheduleCredits, paccoBookingResolveSessions,
paccoVerifiedCenters/Scan/Import, paccoRevealCandidate,
paccoBookingReserve, paccoRescheduleApplyCredit,
paccoBookingTicket, paccoBookingCancel). Exam Booking page kept as
is (booking without credit + My Bookings) with a link button to
Reschedule Booking. Mock `/tmp/veo-reschedule-page-test.ts` 18/18;
typecheck/build clean. Not pushed at build time.

## Reschedule centre recheck + auto reveal (2026-12-14)

Root causes ranked: (1) `paccoVerifiedCentersScan` only used a
manually configured reveal candidate — none configured + credit on
the account = probe budget 0, verified 0 forever, while no-login
centre search already auto-picked any saved zero-credit candidate.
(2) Reschedule Load Sessions (`paccoBookingResolveSessions`)
resolved only on the credit credential (payment reveal refused
under credit → `credit_centre_unknown` / Not resolved) with no auto
reveal scan and no verified merge afterwards. (3)
`credit_centre_unknown` cache rows served as stable/fresh, hiding
centres learned later in the verified DB. Language was not a cause:
the Reschedule UI sends the exam-engine code from the languages
list, and the resolver substitutes bare ISO via
`paccoResolveProbeLanguage` (Bengali LOABB for Load and Unload
Worker; mock-asserted).

Fix: shared `paccoAutoPickRevealCandidate` (configured preferred,
otherwise any saved Active zero-credit candidate, credit credential
excluded, balance checks bounded at 5, probe-block checked) now
used by centre search, `paccoVerifiedCentersScan`, and Load
Sessions. Load Sessions re-checks the verified DB before serving
any cached/resolved result and exact-merges centres (numeric
session id or learned placeholder token only — same date+city rows
are never borrowed onto another session; they show as Verified
Test Centers cards and the note points there), persisting merged
rows to the combo cache. Still unresolved in credit context
(`credit_centre_unknown` row or positive balance; normal
zero-credit Exam Booking never probes another candidate) runs one
bounded multi-date auto reveal scan (selected date first, shared
probe budget/caps/block unchanged, probes released, no credit or
card), 5-minute per-combo guard, then merges again. No zero-credit
candidate saved → honest note: login a candidate without credit
once in Exam Booking; the blocker also surfaces in the Verified
section and verified cards refetch after Load Sessions. Find Exam
Center cached serves re-check the verified DB the same way.
Mock `/tmp/veo-reschedule-centre-recheck-test.ts` 47/47, regression
`/tmp/veo-svp-reg-revert-test.ts` 13/13; typecheck/build clean,
bundle `main-034nqejm.js`. Not pushed; no live calls made.

## Verified section removed — centre in Sessions rows (2026-12-14 01:05 +06)

User: the Verified Test Centers section was assistant-added; remove
it, centre must show directly in Sessions. Removed from Exam Booking
and Reschedule Booking: verified cards, date chips, Scan/Import
buttons and reveal-candidate setting UI, Reschedule Direct card
modal. Server verified-DB learning, internal multi-date auto reveal
scan, import/reveal-candidate actions stay (no UI section).

`mergeVerifiedCentresOntoSessions` now merges learned centres onto
session rows in two passes: (1) exact numeric session id / learned
placeholder token; (2) remaining same occupation/category + city +
date learned rows mapped onto remaining unresolved session rows in
order (time, centre name, session id), source
`verified_database_date_city`, labelled "verified database" in the
UI. Centre name/address/time/seats come from the learned row; extra
session rows stay honest `credit_centre_unknown`. No learned row is
used twice; already-resolved real-reveal rows keep their centre and
consume their exact row. Load Sessions auto reveal now scans the
selected date even when some centres are already learned for it, so
remaining rows can learn centres. Note: pass-2 order mapping is a
display mapping, not proof that placeholder row = that exact centre
(zip `getSessionsList` itself only exact-matches and warns against
date+city guessing); the safety gate is unchanged — selecting a
session previews the centre, Reserve verifies Qiwa's booked centre
against the session-row centre, mismatch stops before credit.
Exam Booking credit flow now opens the same preview modal
("Preview centre + credit" → Confirm reserves + applies credit);
Reschedule keeps Reserve — preview centre → Confirm credit + slip.
Rate-limit (429/422) notes unchanged and honest.

Zip truth (why centre shows on the other server): zip reschedule
sessions (`getSessionsList`) show a centre title only when
`from_db` — i.e. the accumulated `exam_sessions` + `test_centers`
DB on that server already learned that session (booking searches,
single-session click reserve, Scan All / book-all-sessions save via
`saveTestCenterAndSessionToDatabase`); otherwise the card says
"Session N" and clicking reserves to reveal. `getVerifiedCenters`
is a pure DB read (category/occupation + city, future, limit 60) —
no Qiwa call. VEO lacks that accumulated DB (redeploys wipe SQLite
until the Railway `/data` Volume is attached) and, on a credit
account, Qiwa refuses payment-detail reveal, so centre can only
come from learned rows or a zero-credit candidate reveal; Feni
2026-12-17 had no learned row and auto reveal hit the 429 limit.
Unblock data the operator can supply: verified-centers JSON for the
occupation/city (Feni) from the other server, or its
`exam_sessions` rows for that occupation/city/date; alternatively a
saved Active zero-credit candidate in VEO + waiting out the rate
limit. Mock `/tmp/veo-verified-merge-test.ts` 18/18 (exact, token,
date+city order, extra unknown, no reuse, wrong date, mismatch
gate, section gone, previews present); typecheck/build clean,
bundle `main-6zj059zk.js`. Not pushed; no live calls made.


## Reschedule Scan All (2026-12-14, staging, not pushed)
Zip `reschedule/create.blade.php` shows **Scan All Sessions (Reveal All Centers)** after Load Sessions (`rescheduleBookAllSessions`: reserve all sessions first, parallel payment-detail centre reveal, learn DB, keep-one credit). VEO Reschedule Booking now has the same button after sessions load: `forceScanAll` bypasses only the 5-minute rerun/reveal guards; reveal runs on an auto-picked saved zero-credit candidate (credit account reveal is refused by Qiwa), probes released, caps/probe-block/rate-limit stops unchanged, centres merge into session rows (centre name/address/time/seats), preview mismatch gate before credit. No credit/card spent on scan.

## Imported centre database (2026-12-14)
Operator SQL export (exam_sessions/test_centers only) converted to
`server/src/centre-database-import.json` (128 sessions, 27 centres,
future 15: Dhaka/Barishal/Cumilla/Khulna/Rajshahi, categories
159/160/161/50, dates to 2026-12-31). `importCentreDatabase`
upserts idempotently on server start, source='imported_database',
dedup session+date+centre, never overwrites live-learned rows.
Centres merge into session rows (exact token/session, then
date+city order) without any ID login; survives redeploy.

## Nearest-date imported centre merge (2026-12-14, staging, not pushed)
Live 01:36/01:37 +06: Dhaka 2026-12-28 and 2026-12-29 Load and
Unload both 0 resolved. Diagnosis: imported DB has NO Dhaka
category-159 row on 28 or 29 Dec (the 29 Dec row is Khulna
Narail; Dhaka 159 future rows are only 22 Dec Bangladesh German
TTC and 24 Dec Arkan Al-Taameer) — earlier "Dhaka 29 covered"
was wrong. `paccoVerifiedMergeRows` also fetched exact-date rows
only, so nothing could merge, and no zero-credit candidate was
saved after the redeploy wipe. Import-on-start and merge-on-serve
(incl. credit_centre_unknown rows) were already wired.
Fix: merge pass 3 maps nearest-date imported/learned rows for the
same occupation/category + city onto remaining session rows
(absolute day distance, future wins tie), source
`imported_database_nearby`, labelled "imported database (nearest
date — centre verified at preview)"; centre name/address from the
imported row, session date shown, other date's time not borrowed,
seats only if the imported row has them ("last verified"). Never
across city/category (caller filter + merge guard). Preview
mismatch gate before credit remains the protection. Mock
`/tmp/veo-nearby-centre-merge-test.ts` 24/24 reproducing imported
JSON rows for 28+29 Dec; verified-merge regression 17/18 (the
"other-date never merges" assertion is superseded by pass 3).
Typecheck/build clean, bundle `main-ktv1x231.js`. Not pushed; no
live calls.

## Live-data-only reschedule centre (2026-12-14 01:38 +06)

User: imported/old data bad dao, live data lagbe, Exam Booking er
moto centre show korbe. Removed: centre-database import-on-start
(`server/src/centre-database.ts` + `centre-database-import.json`
deleted), nearest-date merge pass (`imported_database_nearby`),
imported labels. Server start purges earlier
`imported_database`/`verified_import` exam_sessions rows.
Reschedule Load Sessions / Scan All Sessions reveals live exactly
like Exam Booking: auto-pick saved zero-credit candidate, probe +
payment-detail reveal, centre/time/seats in session rows, probes
released, no credit/card; no zero-credit candidate -> honest
login-once note; rate-limit/lock notes honest with wait. Only
exact session / same occupation+city+date rows learned from live
reveals in the current DB merge. Mock
`/tmp/veo-live-centre-only-test.ts` 18/18, bundle
`main-pz9qfrfq.js`. Not pushed.

## Reschedule centre proper check (2026-12-14 01:40 +06, staging, not pushed)

Root causes centre na ashar: (1) Scan All force outer guard bypass korto kintu scan er per-date rerun guard bypass korto na — selected date skip; (2) reveal guard scan probed na korleo set hoto; (3) guard 5 min < checkout lock 8-10 min, retry te Qiwa 429; (4) selected date available-dates list e na thakle scan theke bad; (5) prottek Load Sessions credit account ei age probe korto (payment 429), reveal pore; (6) redeploy wipe e zero-credit candidate hariye jay (Volume /data lagbe). Fixes: scan force per-date guard bypass, selected date always first, guard only when scanned, lock-until tracking + wait status (lock thakle probe na kore wait bole), 429 scan stop, credit resolver skip when credit_unknown draft/Scan All, operator centreStatus banner (message + next step + wait), diagnostics collapsed. Mock 22/22 + live-centre regression 18/18, bundle main-0a3nt6eg.js.

## Bug audit (2026-12-14 01:43 +06, staging, not pushed)

Audit Load Sessions / Scan All / auto reveal / lock-429 / merge / preview-credit-slip / Exam Booking / centre search. Bugs fixed: (1) merge second pass could shuffle fallback centres between rows + recount — fallback centre now kept stable, exact still corrects; (2) empty cache + Scan All skipped resolver and auto reveal never triggered — skip requires rows; (3) multi-date scan kept "scanning" dates after shared probe budget spent (guards set, nothing probed) — now stops with lock-wait reason; (4) reveal-created checkout lock was not recorded, next date/retry probed into it (429) — scan records lock + stops; (5) probe budget burned by unattempted targets on create-phase stop — refunded; (6) centre search guard set before scan + no lock check — guard only when scanned, lock wait note, no probe inside lock; (7) Qiwa-empty verified fallback could serve imported rows + no occupation-key alias — live-only + alias match like other reads; (8) draft combo ignored city — other-city draft blocked scan/cancelled as other draft, now city-filtered; (9) reschedule preview claimed centre verified when Qiwa named no centre — unknown now stops before credit like Exam Booking; (10) reschedule language/city/date change left stale sessions/status — cleared. Mock /tmp/veo-bug-audit-test.ts 18/18, regressions live-centre 18/18, proper-check 22/22, verified-merge 18/18 (scanall 11/12 + recheck 43/47 are superseded string/Verified-section assertions). Typecheck clean, bundle main-0gwzgqsq.js. Remaining live risks: zero-credit candidate must be saved Active (redeploy wipe until Railway Volume /data), pending-checkout lock 8-10 min wait is real (status banner says wait), lock/guard maps are in-memory (redeploy forgets lock, first retry may 429 once then records), balance-read failure (credits null) does not trigger auto reveal.

## Zip reschedule reveal trace (2026-12-14 01:53, read full flow)

Files read fully: `resources/views/client/reschedule/create.blade.php`
(1252 lines), `ExamBookingController` getSessionsList (1035),
getVerifiedCenters (1465), bookVerifiedSession (1560), cancelDraft
(2454), rescheduleCreate/checkCredit (4093/4118),
rescheduleBookSingleSession (4242), rescheduleBookAllSessions
(4467), rescheduleKeepOneCancelRest (4833),
fetchTestCenterViaPayment (76), and ReservedExamBookingController
previewSession temporary_seats (448).

Zip mechanism, same credit credential, no other candidate:
Load Sessions = getSessionsList (exam_sessions list; centre only
from exact DB session/token, coordinates, single-centre city —
from_db). Session click = rescheduleBookSingleSession: POST
exam_reservations?locale=en {exam_session_id, language_code,
methodology in_person, credential_id, occupation_id} on the credit
credential → DB exact numeric session → else
fetchTestCenterViaPayment: POST payments?locale=en
{payment:{payment_method card, payable_type Reservation,
payable_id}} → GET payments/{id}?locale=en → reservation.
exam_session.test_center. Scan All = rescheduleBookAllSessions:
Phase 1 reserve ALL sessions on the credit credential (zero
POST /payments in loop, 429 breaks), DB exact numeric per session,
Phase 2 parallel POST /payments for unknown + parallel GET detail,
saveTestCenterAndSessionToDatabase. Preview → Confirm =
rescheduleKeepOneCancelRest: POST reservation_credits/use
{methodology_type in_person, reservation_id, occupation_id} FIRST,
then DELETE other drafts, local credit decrement, GET
exam_reservations/{id} official centre. Cancel preview =
cancelDraft DELETE exam_reservations/{id}. temporary_seats preview
is the separate native ReservedExamBooking flow, NOT credit
reschedule. No payment cancel/delete endpoint anywhere in zip;
reservation cancel does not clear a pending checkout.

Exact difference vs live Qiwa now: zip sends the identical payment
payload VEO sends, with no credit check before it — and live Qiwa
answers HTTP 400 "There are available reservation credits in your
account" (2026-12-13 21:45, repeated 2026-12-14 diagnostics:
payment create HTTP 400, recovery list no existing payment,
reservation detail unavailable, temporary preview HTTP 400
category_id missing). So on a fresh date with no accumulated DB
row, same-credential centre reveal is blocked server-side today;
on his Pacco server centre shows because exam_sessions DB already
learned that exact session (from_db / verified centres), needing
zero POST /payments. VEO fix: Scan All now runs the same-credential
zip bookAll resolver first (force no longer skips it), payment/
temporary-seats URLs zip-exact ?locale=en; other-candidate reveal
is fallback only when Qiwa credit-blocks the payment reveal.

## Reschedule centre aligned with Exam Booking (2026-12-14 02:16 +06)

User: centre dekhanor code exam booking ei paba, reschedule er sathe milaite hobe.
Exam Booking shows centre by running `centerFinderRunFixSearch` directly on the
selected occupation/city/date/language (keepProbeDrafts: true). Reschedule
Load Sessions/Scan All now runs that exact resolver with those exact parameters
on the auto-picked zero-credit candidate (`alignedRevealFinderArgs`) — only
differences: credit credential excluded from reveal (Qiwa refuses its payment
lookup) and reveal probe drafts released, not kept; preview + credit stay on
the credit account. Removed from the reschedule reveal path: multi-date scan,
available-dates fetch, covered-date/draft-holds-date skips, shared probe budget.
Scan All no longer re-probes the credit account first. Mock
`/tmp/veo-reschedule-exambooking-align-test.ts` 24/24. Not pushed.

## Credit centre same-credential (2026-12-14)
Temporary-seat preview runs FIRST on same credit credential with live summary-hold payload {exam_session_id:[id], methodology, category_id, country_id:78} (missing category_id caused HTTP 400). Payment reveal only if centre still unknown; zero-credit reveal fallback. No credit spent on preview; hold expires.

## Temporary-seat preview centre handling (2026-12-14)
Live Dhaka 28 Dec credit account: temporary preview HTTP 200, assigned session parsed, but assigned session detail had no centre/time/seats/coords and was a different session — 0 resolved. Fix: parse the temporary_seats response itself (nested temporary_seat.exam_session.test_center, flat test_center_name, centre/center/site variants, location_link, lat/lng) via parseTemporarySeatPreview; a different-session assigned centre is never shown on the placeholder row but is learned (source temporary_preview_assigned, coords matched to test_centers directory) for the same occupation/category+city+date merge; when no centre fields exist, diagnostics name sanitized response keys (names only, no values).

## New reschedule centre paths (2026-12-14, staging, not pushed)

Research ranked for centre on the credit credential itself
(payment-detail reveal HTTP 400 under credit): (1) available_dates
centre read — read-only, same credential, items carry test_center
(live site filters dates by test_center.city); previously only the
centres-for-date action used it, never the resolver merge.
(2) Whole-list temporary_seats hold — live Qiwa summary shape
{exam_session_id:[...all placeholder ids], country_id, category_id},
no methodology; assigned exam_session_id is the real session.
Single-id preview + methodology assigned a different session with
no centre in detail. (3) Probe/payment reveal + zero-credit reveal
candidate unchanged as later fallbacks.

Built in centerFinderRunFixSearch before probes (steps 4c/4d, only
while load-balancer rows unresolved): 4c available_dates read
(category/country/date/city filter, Dhaka today), named rows learned
source available_dates (cap 60, dedup, city-unconfirmed counted),
merged exact token/id then date-city in time order
(available_dates / available_dates_date_city), sanitized item keys
in diagnostics when none named. 4d one whole-list temporary hold
(all unresolved placeholder ids, summary shape, no credit/payment,
hold expires), parseTemporarySeatPreview on the response + assigned
session detail read, centre/coords learned source
temporary_hold_assigned (coords matched to test_centers directory
when no name), merged exact/date-city; bounded once per resolver
run, auth/rate-limit stops new paths and probing. Pure helpers in
server/src/centre-search.ts (parseAvailableDatesCentres,
buildAvailableDatesParams, buildTemporaryHoldPayload,
shouldRunTemporaryHold, isAuthOrLimitStop,
temporaryHoldAssignedCentre, learnedRowFromTemporaryHold,
mergeLearnedCentresOntoSessions); mergeVerifiedCentresOntoSessions
gained source-label opts + centre-id apply, defaults unchanged.
Mock /tmp/veo-new-centre-way-test.ts 35/35, typecheck clean, build
clean, client bundle main-0gwzgqsq.js (unchanged, server-only),
server bundle sha256 66ee1a9e…d2df. No live call/probe/booking/
payment/credit in this build; not pushed. Live chance honest:
available_dates is the best shot (read-only, centre-bearing items
already proven in centres-for-date) but unproven that its items
name centres for load-balancer Dhaka dates; whole-list hold is the
real summary shape but assigned detail previously carried no
centre, so it depends on the response embedding test_center/coords
— diagnostics now print sanitized keys either way.

## available_dates centre parsing (2026-12-14 13:29 live)
Live: 111 items, 2 for 2026-12-29 Dhaka, 0 named, item keys
[start_date_in_tc_time_zone, test_center, test_center.city] —
that item's test_center carried city only, no name field.
Parser now handles test_center as string, {name}, {name,city:{name}},
nested test_center/data/attributes wrappers, localized name
objects, title/label/display_name/test_center_name; city as
string or {name}. Diagnostics count test_center present vs
city-only (no centre name sent). Time also read from
start_date_in_tc_time_zone datetime. Banner: rows already
carrying a centre name never show the credit-charai-candidate
error; auto-reveal skips when every row is named. Mock
/tmp/veo-available-dates-centre-test.ts 23/23. Not pushed.

## Booking vs Reschedule centre call compare (2026-12-14 13:31 +06, staging, not pushed)
Exam Booking and Reschedule Booking both call `paccoBookingResolveSessions` with identical client params (credentialId, categoryId, occupationId, city, date, languageCode exam-engine code, countryId; Reschedule adds only forceScanAll). Server resolver `centerFinderRunFixSearch` is shared: dated exam_sessions {category_id, city, exam_date, methodology in_person, country_id, per_page 100, locale en} → DB/scanner/session-detail → available_dates {category_id, country_id, start_at_date_from, available_seats greater_than::0, status scheduled, per_page 1000, locale en} → whole-list temporary_seats?locale=en {exam_session_id[], category_id, country_id} → probe POST exam_reservations?locale=en {exam_session_id, language_code, methodology in_person, credential_id, occupation_id} → temp preview → POST payments?locale=en {payment:{payment_method card, payable_type Reservation, payable_id}} → GET payments/{id}?locale=en centre merge. Only real difference: Booking probe credential has no credit so payment reveal succeeds and drafts kept; Reschedule credit credential payment reveal is refused by Qiwa (HTTP 400 credit exists), so reveal reruns exact resolver on auto-picked zero-credit candidate, drafts released. Locale en added to sessions/available_dates/probe-create/session-detail/tickets calls to match zip/live shapes. Mock 14/14, bundle main-0gwzgqsq.js.

## Credit-safe centre reveal (2026-12-14)
Zip research: every `payment_method` in Pacco is `card`; no reservation_credit/credit payment variant exists. Credit is spent only via `POST reservation_credits/use`, after which reservation detail names the centre. Logic added: when credit balance is known > 0, VEO skips the card `POST /payments` Qiwa refuses (HTTP 400) and reads centre from existing payment/reservation/ticket + available_dates/temporary hold/learned DB only — no credit spent on Load Sessions, no checkout lock created. Credit applies only at operator preview Confirm; preview Cancel releases draft, mismatch stops before credit. Balance unknown/zero keeps Exam Booking card reveal with credit-block fallback reads.

## Expired-seat retry + banner (2026-12-14 13:37 live)
Live Dhaka 29 Dec: available_dates city-only 2 (Qiwa sent no
centre name), temporary hold assigned centre no, probe create
HTTP 422 "Your seat reservation has expired. Please select a
session again.", sessions Not resolved, banner blamed missing
credit-charai candidate. Fix: resolver wrapper detects the
422 expired-seat answer, clears the stale placeholder cache
for the combo, refetches fresh sessions and retries the whole
probe/reserve path exactly once (no loop, credit-safe logic
unchanged, no credit spent). Banner primary truth now: Qiwa
booking complete korar age centre name dey nai; next step Scan
All fresh session diye, na ashle booking complete korlei centre
verify hobe, credit tokhoni katbe. Missing zero-credit
candidate is only the fallback reveal path, never the headline.

## Reschedule own system (2026-12-14 13:43)
Login-milano reveal system bad: Reschedule Load Sessions now uses `paccoRescheduleOwnSessions` — date/city/language session cards, centre options from live public `visitor_space/test_centers` + available_dates named centres, preferred centre select (preference only, Qiwa random assign), Reserve preview, booking complete applies credit and Qiwa verifies centre; mismatch = cancel slip, credit back, rebook. No credit-charai candidate dependency/banner, no Scan All in Reschedule. Exam Booking unchanged. Mock 14/14, bundle main-drrea79x.js. Not pushed.

## Collect system removed (2026-12-14)

User direction: data collect kore kaj hobe na, collect system
remove kore dao. Removed from staging (not pushed by this change):
Collect Queue / Collect All / Collect Next, Auto Collect loop,
instant collected-data Fix Search (`centreFixSearch`,
`centreCollect*` actions), separate collect database
(`centre-collect.db`, `server/src/collect-db.ts`, backup
export/import), collect helpers in `centre-search.ts`, and the
`centre_collect_queue` schema (migration
`0019_drop_centre_collect_queue.sql` drops the table created by
0018). Kept: Exam Booking, Reschedule own system, Takamol Center
live Search Exam Centers (`takamolCentreSearch` + login-based
centre search resolver), booking/payment/credit core, and the
shared available_dates parser used by booking/reschedule dates.

## Narrow admin backend centre store (2026-12-14, staging, NOT pushed)
Admin Panel candidate IDs (admin-owned, selected in Manage Centers, agents never see them) -> backend reveal checkout on rotated credit-less candidate -> fresh rows in exam_sessions source=admin_centre_store (24h expiry, past/stale hidden). Narrow: popular occupations + Dhaka + Qiwa proven available dates only, cap 24 combos, one reveal per candidate/category then ~10 min lock rest. Users (Takamol Center search) and Reschedule read fresh stored centres without checkout; Reschedule credit gate: stored centre must match live reserved centre, mismatch/unknown stops before credit. No card/payment/credit in store run. Live unproven until a centre saves and shows in Reschedule; Railway Volume /data needed for persistence.

## Occupation + city centre list, date filter (2026-12-14)
Occupation + city select korle stored admin-centre-store + live-learned centre sessions sob date show kore (provenance + age, past/stale/imported hidden), date filter kore session select, Reserve preview te live centre verify — mismatch/unknown hole payment/credit katbe na. Takamol Center e booking preview summary, Reschedule e stored session theke Reserve preview (credit gate same). DB read only on list; no checkout/booking/payment/credit on select. Live centre row save + display ekhono unproven.

## Exam Booking occupation+city centre-first (2026-12-14, staging, not pushed)
Stepper: Credential -> Occupation -> City -> Test Center (stored centre sessions, sob date) -> Date filter -> Language -> Session -> Review. Occupation+city select korlei admin-centre-store/live-learned centre sessions all dates show (provenance/age/fresh), date filter kore session select korle date/centre/session set hoy, live resolve probe suppressed (checkout lock burn hoy na), placeholder Not resolved rows hidden. Reserve preview existing flow: live centre verify, mismatch/unknown hole payment/credit stop. Stored row na thakle honest Not resolved + live date path fallback. Language/credit/payment core + admin store unchanged. Mock only; live centre save ekhono unproven.

## Manage Centers section closed (2026-12-15, staging, not pushed)
User direction: Manage site dorkar nai, close kore dao — kotha
Exam Booking system niye. Removed admin Manage Centers menu/page/
UI only (adminCenters nav + route + CentersView manage branch:
add/edit/activate/delete centre form). Admin Centre Store panel
moved minimal inside admin My Exam Booking (showAdminCentreStore;
agents never see it) so backend store still runs. Kept: Exam
Booking occupation+city centre-first sessions + date filter,
Reschedule Booking, agent Takamol Center, booking/payment/credit
core, admin centre store backend actions. Mock only, no live
call/booking/payment/credit, not pushed.

## Exam Booking UI cleanup (2026-12-15, staging)
- Qiwa dashboard clone after login removed: saved login goes directly to Exam Booking stepper; unsaved/manual login stays with candidate list below.
- Candidate passport is written text only (no copy thumbnail inline); clicking the passport number smoothly opens the passport image popup.
- Exam Booking old process kept: occupation + city auto-loads stored centre sessions for all dates, date filter boxes, centre/session beautiful boxes, Reserve preview live verify.

## Booking UI extra text removed + blue selects (2026-12-15, staging)
User screenshots: extra text remove. Removed session-detail
diagnostics, centre/time/seats source, Reserve/Book explanation,
stored-centre Not resolved/long notes, centre-session explanatory
paragraphs, source/age labels and Reschedule/Finder diagnostics.
Kept centre/date/session boxes and essential labels/errors/consent.
Qiwa account, Occupation and City are clean modern blue-only
select boxes (navy icon tile, sky-blue border/focus/chevron).
Mock only; not pushed.

## 2026-12-15 merged session list + diagnostics removal (staging)
- Occupation + city centre list is one merged list: stored rows (sob date) + live rows for the selected date, deduped only on same session id or same date+centre+time. Credit-unknown live rows stay visible as honest centre-after-Reserve rows; centre selection never hides other resolved sessions; duplicate lower Sessions lists removed in Exam Booking/Reschedule.
- Date filter counts are computed from the merged list (e.g. 3 stored + 4 live on 22 Dec with 3 exact matches = 4 rows, count 4), date boxes show session counts, and date filter / Date step stay in sync.
- Booking/Reschedule/Finder UI renders no diagnostics/all-data notes, source labels, resolved-count or explanation paragraphs; operator messages are cleaned of diagnostic segments before display. Mock tests only, not pushed in this step.

## 2026-12-15 date select centre, collect-charai zip way (staging)
- User: date select korlei centre show korbe; collect thakle asbe
  emon na — zip file er moto live resolver. Flow kept: occupation
  + city -> date boxes -> date select -> centre/time/seats session
  boxes auto-load, date filter kore session select.
- Dates (zip getAvailableDates + live available_dates union):
  paccoBookingDates always runs both live sources and merges
  (mergeBookingDates, future-only, sorted); either answering
  empty/failing never blanks the other; country_id defaults 78
  like the zip. No stored/collected data needed for dates.
- Sessions: dated exam_sessions empty -> zip getSessionsList
  undated category+city fallback filtered to the picked date.
- Date select auto-runs the existing live resolver
  (paccoBookingResolveSessions: dated sessions -> DB enrichment
  -> scanner/detail -> batch probe reserve-all -> payment-detail
  reveal -> merge; probes only as existing resolver, drafts kept
  for Reserve adoption) even when the dated list is empty/errored
  or missed the load-balancer flag; skipped only when the list
  already resolved every session. Resolved rows show centre/
  time/seats in clean boxes, no diagnostics/collect text.
- Mock only: 33 tests pass, typecheck/build clean, bundle
  main-vezqc0ct.js. Not pushed; live centre after date select
  unproven until pushed and checked with a real candidate
  (checkout lock ~8-10 min after a reveal can still delay a
  second date's reveal; credit accounts still cannot payment-
  reveal, centre-after-Reserve path unchanged).


## Search city vs centre city (2026-12-15, Brahmanbaria under Cumilla)
Qiwa search cities are hubs: Cumilla search can assign Brahmanbaria/Noakhali
centres, Barishal a Madaripur centre. Learned rows now store the SEARCH city
(`exam_sessions.search_city`, migration 0020; `city` = search city) and centre
city stays in `test_centers` as display data only — centre city never filters a
row out of its search. Legacy rows without `search_city` match their hub via
known aliases (Cumilla→Brahmanbaria/Noakhali, Barishal→Madaripur). Verified
merge, occupation+city list, admin store and reschedule stored rows all use
search-city matching; merged-list dedupe keeps same centre+time sessions with
different known seats as distinct rows.


2026-12-15: 22 Dec Offices Cumilla 2 Not resolved fix — probe targets unresolved-first, single-date cap covers all unresolved max 10 (scan budget still limits), resolved-no-draft after. Qiwa login hole candidate list e add, direct booking page na, list theke Booking. Date boxes compact 72px.

## Candidate SVP Booking Info (2026-12-15)
Candidate list Booking click opens SVP Booking Info first (screenshot layout): candidate name/passport heading, New Appointment + Credits button, Back to Entries, and live Qiwa booking history cards (occupation, booking no, occupation code, status, methodology, online, test date/time, available seats, test centre, city, test result) from read-only `paccoCandidateBookingInfo` (GET exam_reservations + credit balance; local VEO rows only if Qiwa does not answer). New Appointment opens the existing booking process for that candidate. No booking/payment on the info page.


## 2026-12-15 — 2 Not resolved force retry

22 Dec Offices Cumilla 5 sessions, 3 resolved, 2 Not resolved still after unresolved-first ordering. Resolved-no-draft rows no longer consume a reveal run while any session is centre-unknown (`selectProbeTargets`: unresolved-only targets; draft-ensuring probes only once all resolved), so their create/parallel payment checkout cannot compete with unresolved reveals. Client now keeps `centreStatus`, shows one clean lock/guard wait line (no diagnostics), and Retry / same-date re-select sends `forceScanAll` past the 5-minute rerun guard and cached unresolved rows. Mock-tested only; live all-5-resolved still needs push + live check (pending checkout lock may still require ~8-10 min wait).

## 2026-12-15 — duplicate session list removed (staging)
Exam Booking shows centre sessions in ONE list only (occupation +
city Centre sessions, date filter, session boxes). The duplicate
lower "Test center*" centre-box section under Date/language was
removed; selecting a session in the single list still sets the
test centre/date and Reserve/review flow is unchanged. Resolve
error + Retry resolving kept compact. Mock only, not pushed.

## 2026-12-15 — Booking Info confirmed-only + ticket
SVP Booking Info now shows only main-Qiwa-dashboard confirmed
bookings for that candidate: paid/confirmed plus completed
failed/pass cards. Draft, pending-unpaid, cancelled and
transaction-history rows are hidden, and there is no local VEO
fallback when Qiwa does not answer. Each confirmed card has
Download Ticket where applicable; `paccoCandidateBookingTicket`
re-verifies live paid/confirmed/completed before show_pdf.
Credits/New Appointment/Back to Entries unchanged. Mock only.

## 2026-12-15 — centre + seat display audit (staging, not pushed)
Centre/seat bugs fixed: (1) search city (Cumilla) was written/shown
as centre city for hub centres (Noakhali/Brahmanbaria) — centre
city is now only the real centre city or unknown, stored list also
carries centre address (unique-name directory match only).
(2) Stored start-only time vs live time-range never deduped, so one
session showed twice with two seat counts — merge now keys on
centre + start minutes, live seats win, distinct same-slot sessions
kept only when multiplicity proves them. (3) Seat counts are
positive-whole only (0/garbage = unknown, never "0 seats
available"), alternate seat fields parsed, stale learned seats
(>24h) hidden while centre/time still show, re-learn bumps
updatedAt and centre-learn without seats clears the stale count.
(4) Live payment-detail centre/time/seats override DB-filled
values; session time no longer formats through server (UTC)
timezone — test-centre zone first, instants in Asia/Dhaka.
Mock tests only; live centre/seat accuracy still needs push +
live check with a real candidate.

## 2026-12-15 — Booking Info missing confirmed booking fix (staging)
Confirmed dashboard booking was missing from SVP Booking Info:
Qiwa's live booking keeps reservation_status "reserved" (zip
active statuses reserved/confirmed/booked/scheduled), and the
filter only accepted paid-boolean/confirmed/completed, so a
reserved dashboard booking (incl. credit-paid, paid flag false,
ticket issued) was hidden; final_result/examination_result and
occupation english_name were not read either. Filter now: hard-hide
cancel/withdraw/expired/rejected/draft only; completed/passed/
failed status or passed/failed result shows; reserved/booked/
scheduled shows with paid (bool/1/"true")/ticket/certificate/
credit-payment evidence; pending shows only with paid/ticket
evidence. Bare reserved draft and pending-unpaid stay hidden.
Reservations list now sends locale=en like the zip. Manual-entry
long OTP text removed from the login panel. Mock only, not pushed;
live dashboard card + ticket still needs push + real candidate.

## 2026-12-15 — centre status long text removed (staging)
Unresolved centre sessions no longer render the long centre-status
explanation in booking/reschedule UI. `centreStatusLine` is now
state/wait only (message/nextStep empty); Exam Booking shows just
the "Abar try koro" button while sessions stay unresolved.
Mock only, not pushed.

## 2026-12-15 — Booking Info centre/city + certificate (staging)
Completed card showed Test Center/City "—": the parser took the
first centre object (exam_session.test_center) even when empty or
city-only and never fell through to reservation.test_center (zip
reads res.test_center first), and Booking Info never read the
reservation detail. Parser now merges centre candidates across
reservation/session/root/data/ticket holders (test_center/
test_centre/centre/center/site/location/venue, string centre,
localized {en}/{english_name} names, flat site_* fields; unknown
placeholders skipped, never invented); city is search city first,
then centre city fields, address locality last. Cards still
missing centre/city get bounded sequential read-only fallback:
GET exam_reservations/{id} detail (max 10), then GET
tickets?reservation_id= (max 10), merging only missing fields of
the same booking. Downloads: booking thakle Download Ticket
(failed eo ticket ache), pass thakle Download Certificate
(certificateAvailable = confirmed + passed; failed e certificate
na). New paccoCandidateBookingCertificate re-verifies live passed
result + active certificate on the detail (zip
downloadCertificate), then certificates/{id}/show_pdf or the
same-host pdf_url only (candidate token never sent to an
arbitrary host), %PDF checked. Mock only, not pushed; live
centre/city + certificate PDF needs push + real candidate.

## All-session collect (2026-12-16, staging)
- Admin backend queue `session_collect_queue` (migration 0022): available dates first; small popular/Dhaka phase cap 24 proves rows, then all occupations × Bangladesh cities × available dates.
- Sequential paced runs rotate selected credit-less admin candidates; checkout lock rest 10m, rate limit retry 30m, no-session 6h, failed 1h, fresh done refresh 24h.
- Every combo records expected/saved/missing; partial/missing combos stay retryable and counters show in Admin Centre Store + candidate-free search.
- Collected live rows: `exam_sessions.source=admin_centre_store`, searchCity separate from centre city, language/seats/updatedAt provenance. Search shows all future collected rows; stale rows fresh=false with seats hidden. Booking/reschedule live-verifies before payment/credit.
- Exam Booking date-select live resolver unchanged, never gated on collect.
