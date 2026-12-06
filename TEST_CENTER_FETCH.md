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
