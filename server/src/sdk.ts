// Standalone replacement for the Muse `@hatch/space-sdk` server API.
//
// The original space defined its actions with the SDK's `defineAction`,
// `z` (zod) and a `Ctx` whose `db` was a callable returning the drizzle
// instance. This file provides the same surface with plain zod + drizzle,
// so `server/src/actions.ts` keeps every action, request/response shape,
// auth check and money rule exactly as written — only the import line
// changes (from "@hatch/space-sdk" to "./sdk").
//
// `ctx.invalidateQueries()` is a no-op here: the browser client invalidates
// its own React Query cache after each mutation.

import { z } from "zod";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";

export { z };

export interface Ctx {
  /** Returns the drizzle database instance. `T` is the caller's schema
   *  type (e.g. `ctx.db<typeof schema>()`); the `__schema` marker only
   *  carries it for the type-checker and never exists at runtime. */
  db: <T>() => BunSQLiteDatabase<any> & { __schema?: T };
  /** No-op on the standalone server; the client invalidates its own cache. */
  invalidateQueries: () => void;
  /** Best-effort client address for public-action rate limiting only. */
  clientIp?: string;
}

export interface ActionDef<
  R extends z.ZodTypeAny = z.ZodTypeAny,
  S extends z.ZodTypeAny = z.ZodTypeAny,
> {
  description?: string;
  request: R;
  response: S;
  handler: (ctx: Ctx, args: z.infer<R>) => Promise<z.infer<S>> | z.infer<S>;
}

export function defineAction<
  R extends z.ZodTypeAny,
  S extends z.ZodTypeAny,
>(def: ActionDef<R, S>): ActionDef<R, S> {
  return def;
}

export type ActionsModule = Record<string, ActionDef<any, any>>;
