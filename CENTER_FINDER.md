# Find Exam Center — VEO GLOBAL

> **2026-12-13 update:** resolution now uses Pacco probe-reservation
> (brief reservation → read centre/time/seats → immediate delete),
> capped and cached. Sections below describing temp holds,
> “Auto-assigned” rows or the assign-404 read are historical and
> superseded by `CENTER_FINDER_PACC.md`.

The finder lives INSIDE the Takamol Center page (two tabs), modeled
on t2hub.app's Takamol Center "Find Exam Center" page (verified live
2026-12-10, check-only). It checks center availability — it never
books, selects or pays anything. Resolving a load-balancer session
uses a brief probe reservation deleted immediately after reading
centre/time/seats (see CENTER_FINDER_PACC.md).

## Where it lives (restructured 2026-12-10)

- **No separate menu page.** The old separate "Find Exam Center"
  menu entry (`centerFinder` key) is gone from agent and admin
  navigation, and from `AGENT_MENU_KEYS` and `MENU_DEFS`.
- The **Takamol Center** page (`CentersView`) now has two tabs:
  - **Find Exam Center** (default tab) — the finder section
    (`CenterFinderView` rendered `embedded`, so it skips its own big
    page title; the page title stays "Takamol Center").
  - **Center List** — the existing static center list the admin
    publishes. In the admin's Manage Centers view the Add/Edit form
    lives inside this tab too.
- Agent panel: Takamol Center in the **Main** section, as before.
- Admin: the finder entry under "My Agent Work" (`myCenterFinder`)
  is gone; the admin uses the same merged page from **Manage
  Centers** (the admin's Takamol Center page), with "Go to Takamol
  Entry" pointing at the admin's own entry (`myEntry`).
- **Exam Booking stays a completely separate page** — nothing
  booking-related was moved or merged into Takamol Center.

## What it does (t2hub model)

Three cascading dropdowns, then a search:

1. **Occupation** — from Qiwa (`paccoBookingOccupations`).
2. **City** — loads per occupation (`paccoBookingCities`).
3. **Exam Date** — a dropdown of the available dates Qiwa returns
   for that occupation + city (`paccoBookingDates`), shown as
   `DD-MM-YYYY • weekday` (e.g. `10-12-2026 • Thursday`). NOT a free
   calendar.
4. **Search Exam Centers** — disabled until all three are chosen.
   Red **Clear** button resets the form and the results.

Results appear under **Exam Availability Results** as one card per
search, newest first — each new search ADDS a card, it never replaces
the earlier ones. Each card is headed `city • occupation • date` and
has a table with exactly four columns: **Center Name, Exam Slot, Exam
Time, Seats**. No address column, no booking/selection button.

Loading states match t2hub: "Loading cities…", "Loading dates…",
"Searching sessions…".

## Data sources (no new endpoints invented)

All lists come live from Qiwa through the server actions Exam Booking
already uses:

| Step | Action |
|---|---|
| Qiwa account | `paccoQiwaList` |
| Occupations | `paccoBookingOccupations` |
| Cities per occupation | `paccoBookingCities` |
| Dates per occupation + city | `paccoBookingDates` |
| Centers + sessions for the picked date | `paccoBookingSessions` (no language sent — the Prometric path defaults to `en` server-side; the targeted path does not use it). Centers come from inside the sessions, exactly like Exam Booking's dated-centers approach. |

If no Qiwa credential is saved, the page shows the plain
"No Qiwa account saved yet — log in a Qiwa account in Exam Booking
first, then come back here to check centers." state with a
"Go to Exam Booking" button, never a fake list.

## Bangladesh honesty rule — CRITICAL

For Bangladesh (a load-balancer country) Qiwa's dated sessions are
ID-only placeholders with no center, time or seats — Qiwa itself
assigns the center and time automatically after the date is picked.
The page NEVER invents a center name, time or seat count:

- The `loadBalancer` flag from `paccoBookingSessions` decides the
  rendering. When it is true, the card shows the note plainly:
  "For Bangladesh, Qiwa assigns the center and time automatically
  after the date is picked — no per-center availability is
  published." and a single table row with Slot **Auto-assigned** and
  dashes elsewhere.
- For non-load-balancer countries, rows show the real center name,
  time and seats straight from Qiwa (`testCenterName`, `time` /
  `startAt`, `availableSeats`; a null seat count shows "—", never an
  invented 0). **Exam Slot** is the availability status from Qiwa:
  a returned session is "Available".
- A date with no sessions shows a single row: Slot **Not Available**,
  dashes elsewhere — exactly like t2hub's empty date.

## Styling

Blue-only VEO palette (`#0b2a5b` / `#0ea5e9`), Nunito, same page
styling as the rest of the agent panel (`PageTitle`, `Field`,
`PrimaryButton`, `EmptyState`, the standard white card).

## Verification (2026-12-10, local, fake data only)

- `bun run typecheck` — clean. `bun run build` — clean, client
  bundle `main-z609htnj.js`.
- Mock tests **38/38 pass** (`/tmp/center-finder-test.ts`,
  throwaway SQLite DB, mock PACC server, real VEO server as a child
  process, fake occupations/cities/dates/sessions only):
  - Cascading loads: occupations (2 fake), cities per occupation
    (Dhaka + Chittagong for one, Riyadh only for the other, with the
    right country ids 78 / 100), dates per occupation + city (Dhaka
    dates exclude the Chittagong date — the city filter works).
  - Bangladesh date (Dhaka, 2026-12-10): `loadBalancer: true`,
    sessions are ID-only placeholders (null time / center / seats).
  - Non-load-balancer date (Riyadh, 2026-12-12): `loadBalancer:
    false`, real center "Fake Riyadh Center", real time containing
    9:30, 9 real seats.
  - Empty date (Riyadh, 2026-12-20): zero sessions.
  - Date formatter: `2026-12-10 → 10-12-2026 • Thursday`,
    `2026-12-12 → 12-12-2026 • Saturday`,
    `2026-12-15 → 15-12-2026 • Tuesday`.
  - UI contract (static checks on the real client source): page
    title, results heading, the four columns, Search disabled until
    all three chosen, second search appends newest-first, Clear,
    no-credential state, auto-assign note, "Auto-assigned",
    "Not Available", no booking/select control on the results, agent
    nav placement, admin nav entry, menu defs + `AGENT_MENU_KEYS`,
    Takamol Center page untouched.
- Not verified live: the page has not been opened in a browser yet —
  that needs a live check after deploy (with a real saved Qiwa
  credential, read-only).

## Restructure verification (2026-12-10, local, fake data only)

- `bun run typecheck` — clean. `bun run build` — clean, client
  bundle `main-mt0abcqf.js`.
- Mock tests **45/45 pass** (`/tmp/center-finder-test.ts`, updated
  for the merged page): all the earlier cascading-load / placeholder
  / live-list / empty-date / date-format checks still pass, plus the
  new merged-page contract — no `centerFinder` or `myCenterFinder`
  entry anywhere (nav, ViewKey, menu defs, `AGENT_MENU_KEYS`),
  Takamol Center has Find Exam Center / Center List tabs with the
  finder default, `CentersView` renders the finder `embedded` with
  `onGoToEntry` (agent → entry, admin Manage Centers → myEntry),
  embedded finder skips its own PageTitle, and Exam Booking is still
  a separate page.
- Mock tests **48/48 pass** (`/tmp/center-finder-pacc-test.ts`):
  all the earlier cache / staleness / fix-search / no-credential /
  read-only checks still pass, plus the merged-page UI checks.
- Not verified live: the merged Takamol Center page (tabs + finder)
  has not been opened in a browser yet — that needs a live check
  on Railway after a push the user approves, with a real saved
  Qiwa credential for the search form (the form itself is gated
  behind one).

## Exam Booking assign read, hardened (2026-12-10, staging only)

- Live failure that prompted it: Barishal / Load and Unload Worker /
  13-12-2026, MD MOHIN UDDIN account — the temp hold POST succeeded
  but `GET exam_sessions/{assignedId}` 404'd twice (1s sleep + 1
  retry) and the Test Center step showed a bare 404. The assign flow
  had never succeeded end-to-end live, so the 404 was treated as
  possibly systematic, not just transient.
- `paccoBookingAssignSession` now reads the assigned session in
  order: (1) an `exam_session` object embedded on the temp response
  itself, used directly when it carries a real centre or start time;
  (2) `GET exam_sessions/{id}` with backoff — up to 4 attempts, 2s
  apart (after Pacco's 1s sleep), retrying only on 404; (3) a
  re-fetch of the day's list, accepting only a match for the assigned
  id that carries a real centre or start time. A bare placeholder is
  never accepted as the assignment at any step.
- When every read fails, the error now names the assigned session id:
  `Qiwa assigned session <id> but its details could not be read
  (Qiwa answered 404) — try another date, or retry assigning.`
  A failed assign is still never cached, so a retry can run.
- Verified by mock test `/tmp/assign-404-fix-test.ts`: **39/39 pass**
  (slow 404-then-200, never-readable with id in the message, embedded
  full session with zero GETs, bare embedded echo ignored, list
  fallback, list-placeholder-only failure, fast-path no-regression
  with success cached, temp-hold 422 with no GET, no POST to
  `exam_reservations`). Typecheck and build clean; client bundle
  unchanged (`main-mt0abcqf.js`, server-only fix). Not pushed.

## Centre/session core rebuilt (2026-12-13, staging only)

Supersedes the temp-hold/assign and list-centre mechanisms above.
Find Exam Center (tab inside Takamol Center) and Exam Booking now
share one clean resolver rebuilt from the uploaded zip's live paths:
dated sessions → undated fallback → verified DB rows → shared DB
enrichment → scanner backfill → safety guard → capped sequential
probes with payment-detail centre reveal and shared DB learning.
Dead paths (resolveAndSaveTestCenter, buildTestCenterMap,
reservations-list/detail centre lookup, own-reservation/own-booking
1:1 mapping, public-list fetch) were removed. Full detail, Soyful
branch trace, diagnostics, and safety deviations:
`CENTER_FINDER_PACC.md`. Mock 76/76 + 21/21, typecheck/build clean,
bundle `main-c5dqkf90.js`. Not pushed; no live calls made.

## No-Qiwa-login centre search (2026-12-13 23:33 +06)

Takamol Center → Find Exam Center now opens with "Centre Search —
No Qiwa Login": occupation + city + date, no Qiwa ID login.
Server actions `takamolCentreSearchOptions` / `takamolCentreSearch`
read no credential and run no probe/booking/payment. Occupations
come from the synced cache, learned verified sessions, and a
static mapping fallback (fresh DB); cities are the Bangladesh list
plus DB cities. Results: verified DB sessions exact-date first,
then nearby future dates labelled with their own dates (centre/
address/time/seats-if-known/session id, source labelled learned
vs imported), plus Qiwa's public `visitor_space/test_centers`
list for the city merged with DB test_centers — labelled "centre
list, session not verified for this date". Honest empty state;
nothing invented. The login-based Fix Search below is unchanged.
Helpers in `server/src/centre-search.ts`; mock
`/tmp/veo-centre-search-test.ts` 21/21; bundle `main-jp1bw23b.js`.
Not pushed.

## Session-style results + reveal auto-scan (2026-12-13 23:38 +06)

User: like t2hub's Takamol Center option — occupation + date +
city gives sessions showing centre name + seats, no ID login
for the searcher (not "go to Exam Booking"). `takamolCentreSearch`
now returns `sessions` session cards (date, time, centre name,
address, seats labelled "N seats · last verified" only when real
learned seats exist, session id, source), exact-date first then
nearby dates labelled; `exact`/`nearby` kept for compatibility.
On an exact-date miss, if the operator configured a reveal
candidate (saved candidate without credit, confirmed once in
Reschedule Booking / Verified Test Centers), the search
auto-runs the bounded multi-date scan with it — zero-credit and
probe-block checked first, probes released, shared probe
budget/caps unchanged, no credit/card, 5-minute per-combo
guard — then re-reads verified rows and shows sessions;
`autoScanRan`/`revealConfigured`/`scanNote` report what happened.
No reveal candidate: honest note to set one once; verified/
imported sessions still show. Public centre-list fallback kept.
Helpers `toSessionCards` / `shouldAutoScanCentreSearch` in
`server/src/centre-search.ts`; mock
`/tmp/veo-centre-search-sessions-test.ts` 28/28 + centre-search
regression 21/21; typecheck/build clean, bundle
`main-18xaxy7j.js`. Not pushed; no live calls made.

## Auto reveal candidate — search just works (2026-12-13 23:46 +06)

User: still not working — occupation + city selected should show
sessions with centre name and seats. Root cause: auto-scan only
ran with a manually configured reveal candidate and the verified
DB was empty, so search showed nothing/public list only. Now an
exact-date miss auto-picks ANY saved Active candidate of the
operator with zero reservation credit (configured reveal
candidate preferred, balance checks bounded to 5, probe-block
checked), runs the bounded multi-date scan (probes released,
caps/block unchanged, no credit/card), learns centres, re-reads
and shows session cards centre+seats; scan note names auto
reveal + candidate name. No saved candidate / all hold credit /
blocked / unconfirmed: honest note to login a candidate without
credit once in Exam Booking; public centre list still shows.
5-minute guard now set only when a scan actually runs, so retry
after login works. Occupation mapping fixed: verified rows match
category OR occupation id OR occupation_key alias (Load and
Unload Worker 2061 / 933301 / category 159), city
case-insensitive (`verifiedRowMatchesSearch`). Helpers
`orderAutoRevealCandidates` / `pickAutoRevealCandidate` /
`autoRevealNoneNote` in `server/src/centre-search.ts`; mock
`/tmp/veo-centre-search-autoreveal-test.ts` 25/25 + regressions
28/28 + 21/21; typecheck/build clean, bundle
`main-18xaxy7j.js` (client unchanged, server-only fix). Not
pushed; no live calls made.

## Probe language code — exam-engine, auto Bengali (2026-12-13 23:57 +06)

Live: Dhaka Car Driver (category 52) 28-12-2026, Exam
Availability centre name not showing — session detail HTTP 200
with no centre/time/seats, probe sent bare ISO `en`, create
HTTP 422 "Exam engine code not found", probing stopped, 0
resolved. Root cause: Find Exam Center / centre search select
no language, and the resolver defaulted the probe to `"en"`;
reservation create wants the category's in-person exam-engine
code (Pacco `extractInPersonLanguages`, Bengali first), never
bare ISO. Fix: no language picker is shown or required in
centre search / Fix Search (booking language selection
untouched) — before probing, the resolver auto-picks the
Bengali in-person exam-engine code internally
(`paccoResolveProbeLanguage`: occupation detail
`category.exam_engine_codes`, then detail `prometric_codes`,
then synced `occupation_languages` table; Car Driver's Bengali
code resolves from the detail shape), falls back to other
in-person codes, substitutes an exam code for any bare
`en`/`bn` handed in, and keeps an already-chosen exam code.
No exam-engine code anywhere: honest stop before probing (no
rate limit burned), note names the reason; probe notes name
the code sent. Helpers `pickProbeLanguageCode` /
`isBareIsoLanguage` / `probeLanguageNote` /
`probeLanguageNoneNote` in `server/src/centre-search.ts`;
mock `/tmp/veo-centre-search-language-test.ts` 28/28 +
regressions 25/25 + 28/28 + 21/21. Not pushed; no live calls.

## Probe language code source fix (2026-12-14 00:05 +06 live)

Centre search still showed no centre (Dhaka Car Driver 28-12-2026):
"Probing stopped before it started: no in-person exam-engine code
could be read for this occupation category". Root cause:
`paccoResolveProbeLanguage` read only the occupation DETAIL
endpoint + synced `occupation_languages` table, but
`category.exam_engine_codes` ride on the occupations LIST payload
(zip `PaccCatalogService::fetchOccupationsAndSyncLanguages`,
`locale=en`) — the source booking syncs from. On a fresh DB the
table is empty and detail carries no codes, so no code was read.

Fix: resolution order is now detail → occupations list (count
first, one fetch, paged fallback; reveal/auto-picked credential
token; match occupation id, else category; prefer row carrying
codes) → synced table. Languages read from the list payload sync
into `occupation_languages`. Methodology values normalized
(`in-person`/`In Person` → `in_person`). Mock
`/tmp/veo-centre-search-listcode-test.ts` 25/25; typecheck/build
clean; bundle `main-18xaxy7j.js` (client unchanged, server-only).
Not pushed.
