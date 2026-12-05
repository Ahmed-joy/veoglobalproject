# Veo Global — Takamol SVP Dashboard (standalone)

This is a standalone Bun app, ready for Railway — not a Muse space anymore.

- Client: React in `client/src/`, built by `client/build.mjs`
  (Bun.build + Tailwind CSS v4 CLI) into `client/dist/`.
- Server: `server/index.ts` (Bun.serve) + actions in `server/src/actions.ts`,
  schema in `server/src/schema.ts`, SQLite via `server/src/db.ts`.
- The old Muse `@hatch/space-sdk` is gone; its place is taken by the small
  local layer in `server/src/sdk.ts` (server) and `client/src/api.ts` /
  `client/src/fields.ts` (client). Do not re-add the SDK dependency.
- Data lives in `./data/app.db` (or `$DATABASE_PATH`), created on first
  start; migrations in `drizzle/` run once and are tracked.
- Build with `bun run build`, run with `bun run start` (`$PORT`, default 3000).
