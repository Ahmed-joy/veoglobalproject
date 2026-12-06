# Test-center / seat data fix — Exam Booking (2026-12-06)

## What was wrong

Pacco is outdated — after Qiwa's update it was never updated, so VEO was
copying Pacco's old booking calls instead of what the live Qiwa site does.
Verified against the live site's own JS bundles
(`svp-international.qiwa.sa/assets/…`, fetched publicly 2026-12-06, no
login): `BookingAppointment-Dz-JZETM.js`, `BookingDateAndSession-CD7036mj.js`,
`api-DEyywb0U.js`.

| Step | What VEO did (Pacco way) | What the live site does |
|---|---|---|
| Cities | Derived from `GET exam_sessions?category_id`, no `country_id` | `GET individual_labor_space/test_centers/cities?category_id&per_page=10000` → `{cities: [{city, country_id}]}` |
| Dates | Derived from `GET exam_sessions?category_id&city` | `GET individual_labor_space/exam_sessions/available_dates` with `category_id, country_id, start_at_date_from=today, available_seats="greater_than::0", status="scheduled", per_page=1000` → `{available_dates: [...]}`; dates filtered by `test_center.city`, read off `start_date_in_tc_time_zone` |
| Sessions | `GET exam_sessions?category_id&city&exam_date`, no seat filter | Same endpoint plus `available_seats="greater_than::0"` (only sessions with seats left); response key `exam_sessions` |
| Occupations | Paged 100 at a time (up to 20 pages) + 3 DB queries per occupation, refetched on every page visit — this is why the list hung on "Loading occupations from Qiwa…" | Reads `pagination.count` first, then one fetch with `per_page=count` |
| Center name | Only nested `test_center.name` | Merged: nested `test_center` first, then flat `test_center_name` / `test_center_id` on the session itself |
| Address | Only a plain string | Also an object (`{formattedAddress, locality}`) on the live site's centers |
| Seats | Only `available_seats`, defaulted to `0` when missing | `available_seats` then `seats`; `null` when the API gives neither (client shows "—", never an invented 0) |
| Time | Only `start_at*` / `test_time` | Explicit `start_time_*` fields first, then `start_at*`; bare `"14:00"` values formatted to 12-hour |

One honest limit, from the live bundles themselves: **the live Qiwa site never
displays a seat count in the booking flow** — `available_seats` is only a
server-side filter (`greater_than::0`). VEO keeps showing the count when the
API provides it, and "—" when it does not.

## What changed

`server/src/actions.ts`
- New `paccoFetchAvailableDates` (available_dates endpoint) and
  `paccoFetchCities` (test_centers/cities endpoint).
- `paccoBookingCities` now returns `{city, countryId}[]` from the live
  cities endpoint; falls back to the old sessions-derived list only if the
  endpoint answers empty.
- `paccoBookingDates` now takes optional `countryId` and uses the live
  available_dates call; falls back to sessions-derived dates only if it
  answers empty.
- `paccoBookingSessions` sends `available_seats="greater_than::0"`,
  returns `availableSeats: number | null`, and uses the new
  `paccoSessionTestCenter` merge + `paccoAvailableSeats` + object-address
  handling. `paccoSessionDate`/`paccoSessionTime` read the live field
  order (incl. `start_date`, `exam_date`, `start_time_*`, bare `"HH:mm"`).
- `paccoBookingOccupations`: count-first single fetch + 24h local cache
  (like Pacco's 86400s cache) + batched upsert (one read of existing rows
  instead of 3 queries per occupation). Removed the now-unused
  `paccoUpsertOccupation`.
- `paccoSaveSession` / `paccoReservationDetails` / `paccoUpsertTestCenter`
  use the same merged center + seat + address helpers.
- `paccoQiwaManualOtp` password schema now carries a plain-words message.

`server/index.ts` — Zod validation errors now return the first issue's
message in plain words instead of the raw JSON issues array.

`client/src/App.tsx`
- Exam Booking: city select keeps the city's `countryId` and passes it to
  the dates call; sessions with no seat count show "Seats: —".
- Step pill: the highlighted pill now matches the step shown
  (`credentialId === null → 1`; previously it was always ≥ 2, so pill "2.
  Occupation" was dark while step 1 was showing).
- Manual OTP step ("I already have the code"), both login panels: opening
  it with an empty password now shows "Please enter your Qiwa password
  first — the code can only be checked together with the password." and
  stays on the login form; Verify is guarded the same way. The raw
  `[{origin:"string",code:"too_small",path:["password"],…}]` error can no
  longer surface.
- Occupations query has a 5-minute `staleTime`.

## Verification

- `bun run build` clean (bundle `main-yrcsgk8x.js`), `bun run typecheck` clean.
- Live server on a throwaway DB, dummy/expired token: occupations, cities,
  dates and sessions all return the honest error "This Qiwa token is
  expired — reboot the credential for a fresh code." — no crash, no fake
  data. Manual OTP with an empty password returns the plain-words message.
- Mock-shape end-to-end test (real VEO server against a local mock PACC
  API returning payloads shaped exactly like the live frontend reads
  them): **25/25 checks pass** — count-first occupations (2 API calls,
  second call served from cache), cities with `countryId: 78`, dates from
  `available_dates` filtered to Dhaka with the live query params, and
  sessions for all three shapes (nested center + `available_seats`,
  flat center + `seats` fallback, object address + no seat count → `null`).
  Mock test scripts were in `/tmp` and deleted; the throwaway DBs were
  deleted too.
- NOT verified live: a real booking flow with a real credential — the
  session/center/seat mapping is proven against the live response shape,
  but the final proof still needs the user's own Qiwa account on the live
  site after push. No GitHub push made.
