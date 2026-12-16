// Standalone server for the VEO GLOBAL Dashboard (Railway / Bun).
//
// - Serves the built client from `client/dist` (SPA fallback to index.html).
// - POST /api/actions dispatches `{action, args}` to the action registry in
//   `server/src/actions.ts` (request validated with zod, errors as
//   `{error: message}` with HTTP 400).
// - GET /health returns `{ok: true}` (Railway healthcheck).
// - Listens on `$PORT` (Railway provides it), default 3000.

import { existsSync } from "node:fs";
import { dirname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Actions } from "./src/actions";
import { createDb, type AppDb } from "./src/db";
import type { Ctx } from "./src/sdk";
import { eq } from "drizzle-orm";
import * as schema from "./src/schema";
import { isSubAgentAllowedAction } from "./src/sub-agent";

const db: AppDb = createDb();
const baseCtx: Ctx = {
  db: (() => db) as Ctx["db"],
  invalidateQueries: () => {},
};

function clientIp(req: Request, server: { requestIP: (r: Request) => { address: string } | null }): string | undefined {
  // Railway terminates the public connection, so the first forwarded
  // address is the useful rate-limit bucket. This value is never used
  // for authorization — only to slow repeated recovery guesses.
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || server.requestIP(req)?.address;
}

const here = dirname(fileURLToPath(import.meta.url));

function resolveDist(): string {
  // Works whether the server runs from server/ source or server/dist/ bundle.
  const candidates = [
    process.env.CLIENT_DIST,
    join(process.cwd(), "client", "dist"),
    join(here, "..", "client", "dist"),
    join(here, "..", "..", "client", "dist"),
  ].filter((d): d is string => Boolean(d));
  for (const dir of candidates) {
    if (existsSync(join(dir, "index.html"))) return resolve(dir);
  }
  return resolve(candidates[1] ?? join(process.cwd(), "client", "dist"));
}

const DIST = resolveDist();

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

async function serveStatic(pathname: string): Promise<Response> {
  const rel = pathname === "/" ? "index.html" : decodeURIComponent(pathname).replace(/^\/+/, "");
  const safe = normalize(join(DIST, rel));
  if (!safe.startsWith(DIST)) return new Response("Not found", { status: 404 });
  let file = Bun.file(safe);
  if (!(await file.exists()) || safe.endsWith("/")) {
    // SPA fallback: unknown routes render the dashboard shell.
    file = Bun.file(join(DIST, "index.html"));
  }
  if (!(await file.exists())) {
    return new Response("Client not built — run `bun run build` first.", {
      status: 500,
    });
  }
  const ext = safe.slice(safe.lastIndexOf("."));
  return new Response(file, {
    headers: { "content-type": MIME[ext] ?? "application/octet-stream" },
  });
}

const server = Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  async fetch(req, server) {
    const url = new URL(req.url);

    if (url.pathname === "/health") {
      return Response.json({ ok: true });
    }

    if (url.pathname === "/api/actions" && req.method === "POST") {
      try {
        const body = (await req.json()) as { action?: unknown; args?: unknown };
        const name = typeof body.action === "string" ? body.action : "";
        const def = (Actions as Record<string, { request: { parse: (a: unknown) => unknown }; handler: (ctx: Ctx, args: never) => Promise<unknown> }>)[name];
        if (!def) {
          return Response.json({ error: `Unknown action: ${name}` }, { status: 404 });
        }
        const args = def.request.parse(body.args ?? {});
        // Sub-agent isolation: a sub-agent session may only call the
        // Exam Booking / Reschedule / SVP Registration actions (plus
        // shell basics). Everything else is refused here, before the
        // handler runs — menu hiding alone is never the guard.
        const callToken = (args as { token?: unknown })?.token;
        if (typeof callToken === "string" && !isSubAgentAllowedAction(name)) {
          const sessionRows = await db
            .select()
            .from(schema.sessions)
            .where(eq(schema.sessions.token, callToken))
            .limit(1);
          if (sessionRows[0]) {
            const userRows = await db
              .select()
              .from(schema.users)
              .where(eq(schema.users.id, sessionRows[0].userId))
              .limit(1);
            if (userRows[0]?.role === "sub_agent") {
              return Response.json(
                {
                  error:
                    "Sub agent accounts can only use Exam Booking, Reschedule Booking and SVP Registration.",
                },
                { status: 403 },
              );
            }
          }
        }
        const data = await def.handler({ ...baseCtx, clientIp: clientIp(req, server) }, args as never);
        return Response.json({ data });
      } catch (err) {
        // Zod validation failures come back as a JSON blob of issues —
        // show the first issue in plain words instead, never raw JSON.
        const issues = (err as { issues?: { message?: unknown }[] })
          ?.issues;
        const plain =
          Array.isArray(issues) && issues.length > 0
            ? String(issues[0]?.message ?? "")
            : "";
        const message =
          plain ||
          (err instanceof Error ? err.message : "Request failed.");
        return Response.json({ error: message }, { status: 400 });
      }
    }

    if (req.method === "GET") return serveStatic(url.pathname);
    return new Response("Not found", { status: 404 });
  },
});

console.log(`[server] listening on http://localhost:${server.port} (client: ${DIST})`);
