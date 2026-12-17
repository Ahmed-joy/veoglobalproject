# VEO GLOBAL Dashboard

Standalone (Railway-ready) build of the VEO GLOBAL Dashboard, published from Muse on 2026-12-05.

## Branding — VEO GLOBAL

- Name: **VEO GLOBAL**, tagline *"Connecting Talent, Building Futures"*.
- Main colours: dark navy blue **#0B2A5B** (primary) and deep navy **#0A1F45**, with dark sky blue **#0EA5E9** as the accent (no light sky blue). Font: Nunito for now — a different font is to be confirmed by the user.
- Login page: full-page navy gradient with sky-blue glow, centred white glass card, sky-blue globe mark, "VEO GLOBAL" wordmark (white + sky blue) and tagline, Log In / Create Account tabs, rounded pill inputs and a navy primary button.
- The logo is rendered as text/SVG in code (no image file is bundled).

## What this is

- Agent Panel and Admin Panel are fully separate — no switcher between them.
- An agent login goes only to the Agent Panel, an admin login goes only to the Admin Panel.
- Agent dashboard: Balance, Rate, Loan Balance, Total Billed, Total Paid, Balance Due, SVP Auto Payment and Pax Ready cards, Takamol Entry, SVP Registration, Choice Works, Bill / Transaction Reports, Payments Request, Card Management, Price List, Takamol Center and Tutorial (view-only).
- Admin Panel: Overview & Sub Agents, Staff Users, All Takamol Entries, All SVP Registrations, Payment Approvals, All Transactions, Manage Centers, Manage Price List, Manage Tutorials, Manage Choice Works and Notice Manager.
- Accounts register and log in with a mobile number + password. Bangladesh `01...` and `+880...` are the same account; international numbers use `+country` format. No SMS verification is performed. Legacy username accounts can still log in with their old username. First account created becomes admin, later accounts are agents.

## Deploy on Railway

1. In Railway, create a new project from this GitHub repo (`Ahmed-joy/veoglobalproject`).
2. Railway detects Bun (`bun.lock`) and uses `railway.json`:
   - Build: `bun install && bun run build`
   - Start: `bun run start`
   - Healthcheck: `GET /health`
3. No environment variables are required for normal use. Data is stored in a SQLite file at
   `./data/app.db` inside the service (created on first start; migrations in
   `drizzle/*.sql` run automatically). Set `DATABASE_PATH` to use a different
   SQLite file location. Note: Railway's filesystem is ephemeral — redeploys
   keep the volume only if you attach a Railway Volume to the service and
   point `DATABASE_PATH` at it (e.g. `/data/app.db`).
4. Open the Railway URL, create the first account — it becomes the admin —
   then add centers, prices and agents.

### Forgot admin password

The login page has **Forgot admin password?** for recovering the existing
admin account without deleting candidates, bookings, registrations or
collect data. It is deliberately not a mobile-number-only reset. In Railway
Variables, the owner sets `VEO_ADMIN_RECOVERY_SECRET` to a private random
value of at least 32 characters and redeploys. Then, on the login page,
enter the existing admin mobile number (or legacy username), a new password, and that same recovery
secret. Recovery updates only that admin row, revokes that admin's old
sessions, and writes an activity-log entry without the secret or password.
Never send the recovery secret or new password through chat.

## Run locally

```bash
bun install
bun run build
bun run start   # listens on $PORT, default 3000; GET /health returns {"ok":true}
```

## How it works

- `server/index.ts` — Bun server: serves `client/dist`, dispatches
  `POST /api/actions` (`{action, args}`) to the action registry.
- `server/src/actions.ts` — all 51 actions: auth (salted SHA-256 passwords,
  session tokens re-validated on every call), centers, prices, tutorials,
  Takamol entries, SVP registrations, choice works, payment requests,
  transactions, cards, notices, users, settings, admin overview. Money is
  BDT integers; balance changes only through recorded transactions.
- `server/src/db.ts` — SQLite via `bun:sqlite` + drizzle-orm, migrations
  tracked so restarts never re-run them.
- `server/src/sdk.ts` — small local layer replacing the Muse-only
  `@hatch/space-sdk` (zod `defineAction`, `Ctx`, `invalidateQueries`).
- `client/src/api.ts` — fetch-based typed RPC client.
- `client/src/fields.ts` — form-field props copied from the zod schemas
  (replaces the SDK `actionFields` macro).
- `client/build.mjs` — Bun.build for JS + Tailwind CSS v4 CLI for CSS.

## Files

- `client/src/App.tsx` — full dashboard UI (Agent + Admin panels)
- `server/src/actions.ts` — server actions / data logic
- `server/src/schema.ts` — database schema
- `drizzle/` — database migrations
- `railway.json`, `Dockerfile` — Railway (Nixpacks, primary) and Docker (fallback)
