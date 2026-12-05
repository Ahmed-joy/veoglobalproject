# Veo Global — Takamol SVP Dashboard

Source export of the Takamol SVP Dashboard, published from Muse on 2026-12-05.

## What this is

- Agent Panel and Admin Panel are fully separate — no switcher between them.
- An agent login goes only to the Agent Panel, an admin login goes only to the Admin Panel.
- Agent dashboard: Balance, Rate, Loan Balance, Total Billed, Total Paid, Balance Due, SVP Auto Payment and Pax Ready cards, Takamol Entry, SVP Registration, Choice Works, Bill / Transaction Reports, Payments Request, Card Management, Price List, Takamol Center and Tutorial (view-only).
- Admin Panel: Overview & Sub Agents, Staff Users, All Takamol Entries, All SVP Registrations, Payment Approvals, All Transactions, Manage Centers, Manage Price List, Manage Tutorials, Manage Choice Works and Notice Manager.
- First account created becomes admin, later accounts are agents.

## Original runtime

This code was built as a Muse TypeScript space. It uses:

- Bun + React 19 + Tailwind CSS 4
- Drizzle ORM with SQLite (`drizzle/*.sql`)
- `@hatch/space-sdk` (see `package.json` — `file:/opt/hatch/skills/spaces/ts-runtime/dist/space-sdk.tgz`)

That SDK path only exists inside Muse, so this source as-is does **not** run on Railway yet.

## Railway — next step

Railway deployment needs a standalone adaptation first: replace the Muse space-sdk server/client layer with a normal standalone server, use a Railway database instead of the local `app.db`, and add a start command / Dockerfile. That adaptation is the next step after this publish — the local database (`app.db`), `node_modules`, build output and audit screenshots are intentionally not included here.

## Run in Muse (original)

Open the Takamol SVP Dashboard space in Muse. Create the admin account first, then add centers, prices and agents.

## Files

- `client/src/App.tsx` — full dashboard UI (Agent + Admin panels)
- `server/src/actions.ts` — server actions / data logic
- `server/src/schema.ts` — database schema
- `drizzle/` — database migrations
- `space.json` — Muse space metadata
