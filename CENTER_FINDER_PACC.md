# Centre/session resolution — rebuilt from the uploaded zip's live paths

Updated 2026-12-13 in staging only — **not pushed**. A push/redeploy
wipes saved Qiwa logins and the learned centre/session DB (no Railway
Volume yet), so Shahariar must approve and be warned before any push.
The rebuild also needs his explicit approval for Pacco's
payment-detail centre reveal: `POST /payments` creates a
payment/checkout object (no card is entered and nothing is charged),
then `GET /payments/{id}` is read.

## Why: the Soyful live result

2026-12-13 12:29 +06, SOYFUL ISLAM, Load and Unload Worker / Dhaka /
2026-12-27 / Bengali, after commit `c52f9be0` went live: two probes,
0 resolved · 2 not resolved, no centre/time/seats, note "Qiwa answered
HTTP 200: Qiwa gave no reason — try again" twice, no probe-block
warning, no cleanup button. Shahariar then confirmed Soyful's Qiwa
account is completely fresh with no unpaid booking — the probes left
nothing behind.

Code trace of the note (pre-rebuild `server/src/actions.ts`):
`paccBookingMessage` returned "Qiwa gave no reason — try again." when
the body had no readable message/error; `paccoProbeReservationSession`
set `status`/`message` only from the probe **create POST** response;
`centerFinderRunFixSearch` built both note sentences from those two
fields. So both HTTP 200 values came from the create POSTs — not the
reservations list, detail GET, cancel, or delete, none of which were
visible in the note. The generic (non-partial) note proves the parsed
session had neither time nor startAt for either probe. "Source: probe
reservation" proved nothing: the old code labelled the row whenever a
parsed session object existed, and it always did (placeholder id).

Absence of a block proved only one of two things per probe: (a) an id
was parsed and release was confirmed (cancel 2xx or list-gone), or
(b) **no id was parsed**, so list/detail/cancel were skipped,
`released` stayed null, and no block engaged — a safety hole: a 200
create with the id under an unparsed wrapper could have left an unpaid
reservation with no warning. The fresh-account evidence proves nothing
was left behind this time; it does not distinguish (a) from (b). The
rebuild closes (b): a 2xx create with no parseable id is now
unknown-creation, engages the block, and stops the run.

## Pacco audit: live vs dead (uploaded zip, callers checked)

Live, actually called:

- `ExamBookingController::getSessionsList` — route + Blade callers.
  Dated sessions `category_id, city, exam_date, per_page=100,
  country_id=78, methodology=in_person, locale=en, page`, max ~200;
  undated category+city fallback filtered by date in PHP; DB fallback
  when PACC returns nothing (with invented `available_seats: 10` —
  **not** copied; VEO never invents seats). Live rows enriched from DB
  by exact session/token, coordinates, or single-centre city; never
  blindly guessed by date+city in multi-centre cities. No probing here.
- `getTestCenterFromDatabase` — exact `exam_sessions.session/token` →
  exact `exam_bookings.exam_session` → coordinates (exact 0.0002°,
  then nearest within 0.005°) → strictly single distinct centre in
  city. (Its hard-coded session-2255668 fix is **not** ported.)
- `bookSingleSession` STEP 10 — create-response centre, else DB by
  numeric session id (priority 1, token updated to the placeholder),
  else DB exact/coords/single, else coordinates from
  `location_link q=lat,lng`, else `fetchTestCenterViaPayment`
  (`POST /payments {payment:{payment_method:"card",
  payable_type:"Reservation", payable_id}}`, payment id from top-level
  `id` only, `GET /payments/{id}`, centre from
  `reservation.exam_session.test_center` / `reservation.test_center`).
  Detail GET is explicitly skipped ("always 404 while unpaid").
  Learned centre/session saved to shared DB via
  `saveTestCenterAndSessionToDatabase` (numeric session id as
  `session`, placeholder as `token`).
- `revealDateCenters` — dated sessions (first 5), reserves each with
  the booking body, DB-by-numeric centre, payment-detail reveal for
  unknown centres, learns DB. Pacco leaves them pending and parallel;
  VEO probes sequentially, capped, and cancels after reading.
- `getVerifiedCenters` + `bookVerifiedSession` — DB future sessions
  with valid centre + numeric session (limit 60); booking refreshes
  the encrypted token via `GET exam_sessions/{numericId}` first.
- `Admin/SessionScannerController::scanOccupation` — admin UI caller;
  undated `exam_sessions category_id, per_page=100, page, locale=en`,
  max 20 pages; upserts named centres/sessions. `scanByCity` (same +
  `city`, max 10 pages) has a route but no Blade caller found; VEO
  uses its bounded params inside the resolver.
- `ExamAvailabilityController::getSessions` — public checker: dated
  sessions, **parallel** probe POSTs on the **master credential**
  (body without `language_code`), detail GET, coordinate matching,
  **never cancels**. VEO does not copy master credential, parallel
  probing, never-release, or the detail-GET centre source.
- Release: `POST /exam_reservations/{id}/cancel
  {cancellation_reason}` is Pacco's official cancel; DELETE is only a
  fallback on 403/404/422. Pacco treats DELETE 404 as gone; VEO does
  not — release is confirmed only by cancel 2xx or a complete
  reservations-list check showing it gone/cancelled.

Dead / not ported:

- `resolveAndSaveTestCenter` — zero callers in both Pacco copies. Its
  bare-DELETE release left reservation 6577569 behind on 2026-12-13.
- `buildTestCenterMap` — zero callers; bookSingleSession skips the
  pre-booking reservations list as dead.
- `getTestCenterBySession` — route exists, no UI caller; its
  reservations-list centre lookup (per_page=100, match by
  exam_session_id) is **removed** from VEO. The reservations list is
  now safety-only (existing-unpaid guard + release-gone proof).
- `bookAllParallel` route points at a missing method.
- VEO's own accumulated patches removed: own-reservation and
  own-booking 1:1 city+date mapping, public centre-list fetch/upsert
  during Fix Search, fresh per-user combo cache as a resolution
  source, broad wrapper/localized/attributes parsing, broad
  location-link URL guessing (only Pacco `q=lat,lng` + centre
  lat/lng), request-supplied centre fallback for load-balancer
  Reserve, and the reversed numeric/token `paccoSaveSession`.

## New clean flow (one resolver, both pages)

`centerFinderRunFixSearch` serves Find Exam Center/Fix Search and
Exam Booking resolve (`paccoBookingResolveSessions`):

1. Dated sessions, Pacco getSessionsList params (max 200). Centre+time
   rows resolve as `live_list` and are learned into the shared DB.
2. Dated empty → undated category+city fallback (max 200), exact-date
   filter. Still empty → verified DB rows (`verified_database`:
   exact date, numeric session, valid centre, category/occupation,
   city; seats only when positive, never invented).
3. Shared DB enrichment in Pacco order: exact session/token → exact
   booking → coordinates → single-centre city. The single-centre pass
   is guarded: Pacco assumes its accumulated DB is complete, but a
   fresh VEO DB that just learned one Dhaka centre would falsely call
   Dhaka single-centre, so VEO allows it only after a complete scanner
   backfill proves one distinct named centre for the city (source
   labelled `single_city_center`).
4. Scanner backfill (scanByCity params, max 10 pages, 200ms between
   full pages) when load-balancer rows remain unresolved; only named
   sessions learned; then DB enrichment again.
5. Safety: persistent probe block check; reservations list
   (`per_page=100&locale=en`, VEO adds `page=` up to 5 solely to prove
   completeness before absence auto-clears a block — deliberate safety
   deviation) for the existing-unpaid guard. Numeric list ids coerced.
6. Sequential probes, cap 5/run, exact Pacco booking body
   `{exam_session_id: placeholder, language_code,
   methodology:"in_person", credential_id, occupation_id}`, no retry
   after a lost connection. Per probe: create centre/time/seats →
   DB by numeric session id (priority 1) → DB exact/coords → payment
   detail reveal when centre still unknown → learn shared DB
   (numeric `session`, placeholder `token`, category/occupation/city/
   date/time/seats/language; partial mappings learned too) → release
   via POST /cancel first, DELETE fallback on 403/404/422, confirmed
   only by cancel 2xx or complete list-gone.
7. Resolved only with centre + time/startAt. Partial real time/seats
   kept with "Centre not resolved". Sources name the exact path:
   `live_list`, `database`, `database_coordinates`,
   `single_city_center`, `verified_database`, `probe_create`,
   `probe_database`, `probe_coordinates`, `probe_payment`,
   `probe_reservation` (probe observed, centre unresolved),
   `unresolved`.
8. `center_finder_sessions` remains only the per-combo result/run
   cache (3h freshness, 5-minute rerun guard); shared
   `exam_sessions`/`test_centers` are the source of truth, so a centre
   learned by one operator resolves for every operator. Migration
   `0013` adds `exam_sessions.category_id` + indexes.

Reserve (`paccoBookingReserve`) follows bookSingleSession: existing
local booking check; numeric verified session → fresh token via
`GET exam_sessions/{numericId}` (status must be
scheduled/open/active/empty) then POST with the fresh token, booking
row stores the numeric id; placeholder → direct POST. Centre order:
create response → DB numeric → exact placeholder DB/coords →
payment detail → non-load-balancer selected centre only. Checkout id
from a payment reveal is stored on the booking; card checkout/charge
is still not built. Local-save failure rolls back via cancel-first
release and surfaces an unconfirmed release.

## Diagnostics in the UI note

Railway logs are unreachable, so unresolved/partial notes state
sanitized facts only — key names, statuses, booleans, counts; no
personal values, no reservation/payment/checkout id values (the
cleanup id appears only in the block warning where the operator needs
it). Per probe: create HTTP status, reservation id parsed yes/no,
create top-level keys, create centre/time/seats yes/no, numeric
session parsed yes/no, DB numeric lookup, DB exact lookup + source,
payment lookup (not checked / create status / payment id parsed /
keys / detail status / keys / detail centre/time/seats), coordinates
present, parsed centre/time/seats, cancel status, delete status,
release-list status, release confirmed. Plus scanner status/pages/
found/named/learned/complete/distinct centres and safety-list
status/pages/items/complete.

## Safety layer kept

Operator's own saved credential only (no master token); sequential
capped probes (5/run); 5-minute rerun guard; stop on auth, limit,
unconfirmed release, unknown creation, or two consecutive unresolved;
persistent per-credential probe block (migration 0012) with
"Cancel probe reservation" / "I cancelled it on Qiwa" buttons, neither
automatic; existing-unpaid guard; honest Not-resolved labelling;
upstream status+message in notes; blue-only (`#0b2a5b`/`#0ea5e9`),
Nunito, no new dependencies. No temp hold in load-balancer
resolve/reserve; no reservation detail GET centre lookup; no invented
seats, centre ids, or hard-coded session fixes.

## Verification (mock only, 2026-12-13)

- `/tmp/probe-booking-test.ts` — **76/76**: payment-detail centre
  resolve + exact payment body; shared DB reuse after restart and for
  another operator/credential without probing; 422 carrying centre;
  partial time/seats kept; coordinates labelled; cancel-404 → DELETE
  → complete list-gone; 5-probe cap; limit stop; exact DB session;
  live list; booking resolve + operator Reserve exact body; release
  failure block/refusal/cleanup fail/success/re-probe;
  cancel404+delete500 block/operator-confirm; existing-unpaid guard;
  unknown block; auto-clear only on complete list; scanner backfill
  resolves exact session with scanByCity params; dated params match
  getSessionsList; **200 create without id** → one probe, unknown
  block, diagnostics; **Soyful-like** create 200 + id with no
  centre/time/seats anywhere → 0/2, no block, full diagnostics;
  verified DB fallback; numeric verified booking via fresh token;
  no temp hold; no detail GET; dead paths absent.
- `/tmp/center-finder-regression-test.ts` — **21/21**: cascades,
  placeholder honesty, ambiguous own reservation not mapped, withdrawn
  ignored, exact DB booking, non-exact booking not borrowed by
  city+date, empty date, stale cache re-runs from shared DB without
  re-probing, tabs/separate booking, dead paths removed.
- `bun run typecheck` clean; `bun run build` clean; client bundle
  `main-c5dqkf90.js`.

## Still unproven live

- Create-response id/numeric-session parsing on the real 200 shape.
- Whether payment detail carries centre/time/seats for a pending
  probe, and whether POST /cancel releases a pending/unpaid probe.
- Scanner/DB behaviour on real Bangladesh data; shared learning reuse.
- One careful live run after an approved push (including explicit
  payment-object approval) settles these; the UI note will show every
  fact above. First live session must clean up **6577569** on Raju's
  account before probing it. Do not repeatedly probe if diagnostics
  show unknown creation or unconfirmed release — the block stops it.

## Pending-transaction lock fix (2026-12-13, staging, not pushed)

Live after 4091070b: centre resolved via payment detail, but the
second sequential probe and Reserve both failed HTTP 422 "There is
already a transaction with pending status." Zip findings: no
payment-cancel/checkout-cancel endpoint exists anywhere in the
upload. `fetchTestCenterViaPayment` never cleans up; the checkout
stays pending and locks the category ~8-10 minutes (guide
troubleshooting table). Pacco avoids the bite by phase order in
`revealDateCenters`: reserve ALL sessions first (zero POST
/payments), parallel payment reveals, and the revealed cards stay
reserved as pending bookings with checkout ready — picking one
reuses its checkout (`PaymentController` reuse + pending-recovery
from GET /payments), the rest are cancelled
(keepOneCancelRest/cancelDraft). Cancelling the reservation does
not clear the pending payment lock (proven live).

VEO now mirrors that: batch probe phases (reserve all -> parallel
payment reveals -> learn), Exam Booking keeps probe reservations
as `draft` bookings and Reserve adopts the chosen draft (no new
reservation/payment POST), cancelling other drafts; Find Exam
Center cancels probes and honestly notes the 8-10 minute category
lock (DB learning makes repeat searches probe-free). A
pending-transaction 422 is surfaced with the wait guidance.
Mock: `/tmp/pending-fix-test.ts` 16/16 (stateful lock mock; assumes
parallel payment creates in one batch succeed as Pacco's pool
design intends — unproven live; if the second still 422s, that
session stays Not resolved with diagnostics and its draft remains
adoptable). Old 76/76 + 21/21 harnesses were lost in a runtime
restart; behaviours they covered are unchanged except probe order.

## Adoption failure fix + payment/slip (2026-12-13, staging, not pushed)

Live 16:07 +06 after 3b9d44cf: both sessions resolved (German
TTC, payment detail), Reserve still failed pending-transaction
422, so adoption did not happen. Root causes ranked: (1)
cache/DB/scanner-resolved sessions carry the reveal source label
but no kept draft from that search — resolution only probed
unresolved rows and served fresh cache without creating drafts;
(2) the pre-probe existing-unpaid guard treated VEO's own kept
draft as a foreign unpaid reservation, blocking re-probes (and
cleanup could cancel the draft before Reserve); (3) liveness
false-negative silently marked the draft cancelled and fell
through; (4) draft key mismatch (credential/user/date or numeric
vs placeholder session id).

Fix: Exam Booking resolution ensures drafts — cache/rerun guard
bypassed when a resolved session lacks a draft, draft-ensuring
probes for resolved-but-draftless rows, kept-draft probes always
create the checkout (payment phase no longer skips when centre
known), guard exempts own draft ids, Reserve tries the
numeric<->placeholder alternate key, liveness-unknown throws an
honest retry error without cancelling the draft or falling
through, and the pending-422 note shows sanitized adoption
diagnostics + remaining lock time. Migration 0014
(`checkout_created_at`) supports checkout-age/lock-age math.

Payment page + slip built per zip PaymentController/widget/
downloadTicket (no payment-proxy, no saved-card autofill):
Reserve -> HyperPay COPYandPAY widget with the adopted draft's
checkout (fresh-checkout reuse <15 min, POST /payments with
return_url otherwise, pending-recovery from GET /payments);
operator pays in HyperPay's form; return URL triggers live
status check (paid only on live evidence); paid -> exam slip PDF
from `tickets/{id}/show_pdf` downloads, also via My Bookings
Download slip. Mock 42/42 (`/tmp/veo-payment-test.ts`), bundle
`main-eyfcskam.js`, typecheck/build clean. Not pushed.

## 2026-12-13 (later) — draft adoption vs reservations list

A kept Exam Booking draft with checkout can be absent from a
complete HTTP-200 reservations list seconds after reveal (live
16:31). Absence is not proof of gone; Reserve now verifies via
payments list/detail or trusts draft+checkout (see
EXAM_BOOKING_FLOW.md). Finder probes are still cancelled as before.
