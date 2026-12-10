# Find Exam Center — VEO GLOBAL

New separate page in the agent panel (and the admin's "My Agent Work"),
modeled on t2hub.app's Takamol Center "Find Exam Center" page
(verified live 2026-12-10, check-only). Read-only: it checks center
availability, it never books, reserves, selects or pays anything.

## Where it lives

- Agent panel, **Main** section, right after the existing **Takamol
  Center** item. The old Takamol Center page is a static list and is
  NOT renamed or removed — this is a separate page.
- Admin panel, **My Agent Work** section ("Find Exam Center"), same
  page, no manage controls.
- Menu key `centerFinder` (added to `MENU_DEFS` and to
  `AGENT_MENU_KEYS` in `server/src/actions.ts`, so it is visible by
  default and toggleable in Menu Manager like the other Main items).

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
"No Qiwa account saved yet — log in a Qiwa account on Takamol Entry
first, then come back here to check centers." state with a
"Go to Takamol Entry" button, never a fake list.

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
