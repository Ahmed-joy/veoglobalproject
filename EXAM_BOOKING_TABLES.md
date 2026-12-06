# Exam Booking Tables — migration 0007

Translated from the Pacco MySQL schema
(`~/workspace/pacco-project/pacco-schema.sql`) into the VEO GLOBAL
SQLite database. Implementation only — no GitHub push yet.

## Files changed

- `drizzle/0007_add_exam_booking_tables.sql` — new migration (7 tables + indexes)
- `drizzle/meta/_journal.json` — entry idx 6, tag `0007_add_exam_booking_tables`
- `server/src/schema.ts` — `occupations`, `occupationCities`,
  `occupationLanguages`, `testCenters`, `examSessions`, `examBookings`,
  `reschedulePending`
- `server/src/actions.ts` — read-only actions `listOccupations`,
  `listOccupationCities`, `listTestCenters`, `listExamSessions`

## MySQL → SQLite mapping

| MySQL | SQLite (this migration) |
|---|---|
| `BIGINT UNSIGNED AUTO_INCREMENT` | `INTEGER PRIMARY KEY AUTOINCREMENT` |
| `DECIMAL(10,2)` (amount) / `DECIMAL(10,7)` (lat/lng) | `REAL` (drizzle `real()`) |
| `ENUM('pending','paid','failed','cancelled')` etc. | `TEXT` with the allowed values kept in comments + schema; `payment_status` default `'pending'`, `reschedule_pending.status` default `'pending'` |
| `DATE` | `TEXT`, ISO `'YYYY-MM-DD'` (`available_date`, `exam_sessions.date`) |
| `TIMESTAMP` | `INTEGER` epoch ms (drizzle `timestamp_ms`, same as the rest of VEO) |
| `ENGINE=InnoDB / CHARSET=utf8mb4` | dropped |
| `KEY` / `UNIQUE KEY` | `CREATE [UNIQUE] INDEX` after the table |

## Tables created

1. **occupations** — `id, pacc_id, name, category_id, created_at, updated_at`.
   `pacc_id` (TEXT, unique index) is new: it holds the PACC occupation id,
   the source of truth for lookups. `category_id` groups occupations for
   cities / languages.
2. **occupation_cities** — `id, occupation_id → occupations(id), city,
   created_at, updated_at`.
3. **occupation_languages** — `id, category_id, prometric_code,
   language_name, language_code, is_active (default 1), created_at,
   updated_at`.
4. **test_centers** — `id, center_id (unique), name, address, city,
   country_code (default 'BD'), phone, email, latitude REAL, longitude
   REAL, is_active (default 1), created_at, updated_at`. Distinct from
   VEO's own `centers` table (Takamol centers managed by the admin).
5. **exam_sessions** — `id, session (PACC numeric session id, TEXT),
   token, test_center_id, test_center_name, occupation_id (TEXT, PACC
   id), city, date (ISO text), time, language, available_seats,
   created_at, updated_at`.
6. **exam_bookings** — `id, veo_user_id → users(id), credential_id →
   qiwa_credentials(id) ON DELETE SET NULL, booking_id (PACC reservation
   id), checkout_id, occupation, city, available_date, exam_language,
   exam_session, test_center_id, test_center_name, test_center_address,
   test_center_city, exam_time, available_seats, verification_code,
   card_id (plain integer, no FK — see below), payment_status
   (pending|paid|failed|cancelled, default pending), amount REAL, notes,
   created_at, updated_at`.
7. **reschedule_pending** — `id, veo_user_id → users(id), reservation_id,
   old_session_id, new_session_id, language_code, status
   (pending|confirmed, default pending), created_at, updated_at`;
   unique on `(veo_user_id, reservation_id)`.

## Foreign-key mapping (Pacco → VEO)

Pacco's `user_id` becomes `veo_user_id` referencing VEO's `users(id)` —
same table name (`users`), different shape: VEO users are
admin/agent accounts with `name/username`, not Pacco's
`first_name/last_name/email/role` clients. `credential_id` references
`qiwa_credentials(id)` from migration 0006 (Pacco's `credentials` table
is the same concept). `exam_sessions.test_center_id` is a plain
nullable INTEGER with no FK — Pacco's own schema has no FK on it
either. SQLite FK enforcement is off by default in this app (same as
all existing tables; the `REFERENCES` clauses are declarative).

## Deliberately left out

- **Credit / reseller tables** (`credit_packages`, `payment_gateways`,
  `reseller_*`, `credit_orders`, `credit_transactions`,
  `reseller_transactions`) — not exam booking tables; VEO already has
  its own payment-request / transaction / balance system.
- **Notifications / announcements** — same reason.
- **Cards table** — VEO already has a `cards` table (label/last4 only),
  which is not Pacco's encrypted card-number/cvv table. `exam_bookings.card_id`
  is a plain nullable integer with no foreign key until a Pacco-style
  card system is built.
- **No booking flow UI, no booking submit, no payment** — tables +
  read actions only, as scoped.

## New server actions (read-only, logged-in user required)

- `listOccupations({token})` → occupations ordered by name.
- `listOccupationCities({token, occupationId})` → cities for one local
  occupation id, ordered by city.
- `listTestCenters({token, city?})` → test centers, optional city filter,
  ordered by name.
- `listExamSessions({token, occupationId?, city?, date?, language?})` →
  sessions ordered by date, time; `date` validated as `YYYY-MM-DD`.
- No PACC API calls, no writes. The client UI does not call them yet.

## Verification (throwaway DB `/tmp/veo-test-0007/app.db`, since removed)

- `bun run build` clean (client built: `main-5tv5sqab.js` + `theme.css`).
- `bun run typecheck` clean (client + server `tsc --noEmit`).
- Fresh server on the throwaway DB applied migrations 0001–0007 in
  order; `__migrations` lists all 7, including `0007_add_exam_booking_tables.sql`.
- All 7 tables exist with the columns above (verified via
  `PRAGMA table_info`); all 16 indexes exist (unique: `occupations_pacc_id`,
  `test_centers_center_id`, `reschedule_pending_user_reservation`).
- Live HTTP test with a throwaway registered user: `listOccupations`,
  `listTestCenters`, `listExamSessions`, `listOccupationCities`
  (occupationId 1) and filtered `listExamSessions` (city Dhaka) all
  returned empty lists cleanly (`{"data":{...:[]}}`) — no errors.
- Test server stopped afterwards; temp DB and files removed.
