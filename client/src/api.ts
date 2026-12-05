// Typed RPC client (standalone replacement for `@hatch/space-sdk/client`).
//
// Types come straight from `server/src/actions.ts` — no codegen. Each call
// POSTs `{action, args}` to `/api/actions` and returns the typed response.
// `import type { Actions }` is type-only by design: the client bundle never
// pulls in any server runtime (bun:sqlite, file APIs, etc.).

import type { z } from "zod";
import type { Actions } from "../../server/src/actions";

type Client = {
  [K in keyof typeof Actions]: (
    args: z.infer<(typeof Actions)[K]["request"]>,
  ) => Promise<z.infer<(typeof Actions)[K]["response"]>>;
};

export const api: Client = new Proxy({} as Client, {
  get(_target, name: string) {
    return async (args: unknown) => {
      const res = await fetch("/api/actions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: name, args }),
      });
      const json = (await res.json()) as { data?: unknown; error?: string };
      if (!res.ok || json.error) {
        throw new Error(json.error ?? `Request failed (${res.status})`);
      }
      return json.data;
    };
  },
}) as Client;

// Re-exported for convenience so client code can do
//
//     import { api, type ApiResponse } from "./api";
//     type Bootstrap = ApiResponse<typeof api, "getBootstrap">;
export type ApiRequest<T, N extends keyof T> =
  T[N] extends (args: infer A) => unknown ? A : never;
export type ApiResponse<T, N extends keyof T> =
  T[N] extends (...args: never[]) => Promise<infer R> ? R : never;
