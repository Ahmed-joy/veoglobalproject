import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { pickNextCollectRows } from "../src/session-collect";
import {
  COLLECT_MAX_PARALLEL_WORKERS,
  COLLECT_WORKER_STAGGER_MS,
  createAsyncMutex,
  planCollectWorkers,
  runParallelCollectWorkers,
} from "../src/session-collect-parallel";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

describe("parallel session load collect", () => {
  test("worker plan dedupes and caps at 30", () => {
    const ids = Array.from({ length: 35 }, (_, i) => i + 1);
    expect(planCollectWorkers(ids)).toEqual(ids.slice(0, 30));
    expect(planCollectWorkers([9, 9])).toEqual([9]);
    expect(COLLECT_MAX_PARALLEL_WORKERS).toBe(30);
    expect(COLLECT_WORKER_STAGGER_MS).toBe(250);
  });

  test("30 workers claim 90 combos once, truly concurrent", async () => {
    const queue = Array.from({ length: 90 }, (_, i) => ({ id: i + 1, status: "pending" }));
    const mutex = createAsyncMutex();
    const claimedBy = new Map<number, number>();
    let active = 0, maxActive = 0, running = true;
    const result = await runParallelCollectWorkers({
      candidateIds: Array.from({ length: 30 }, (_, i) => i + 1),
      paceMs: 1,
      shouldContinue: () => running,
      runOnce: async (candidateId) => {
        const combo = await mutex(async () => {
          const next = queue.find((r) => r.status === "pending");
          if (!next) return null;
          next.status = "running";
          return next;
        });
        if (!combo) { running = false; return { claimed: false, waitMs: 1 }; }
        claimedBy.set(combo.id, candidateId);
        active++; maxActive = Math.max(maxActive, active);
        await sleep(10);
        active--; combo.status = "done";
        return { claimed: true };
      },
    });
    expect(result.workers).toBe(30);
    expect(claimedBy.size).toBe(90);
    expect(maxActive).toBeGreaterThanOrEqual(25);
    expect(new Set(claimedBy.values()).size).toBe(30);
  });

  test("due rows in claim order, running/excluded never handed out", () => {
    const now = Date.parse("2026-12-18T10:00:00Z");
    const rows = [
      { id: 1, status: "running", phase: 1, priority: 0, nextRunAt: null, savedCount: 0, collectedAt: null, date: "2026-12-20" },
      { id: 2, status: "pending", phase: 1, priority: 2, nextRunAt: null, savedCount: 0, collectedAt: null, date: "2026-12-20" },
      { id: 3, status: "pending", phase: 1, priority: 1, nextRunAt: null, savedCount: 0, collectedAt: null, date: "2026-12-20" },
      { id: 4, status: "lock", phase: 1, priority: 0, nextRunAt: now + 600_000, savedCount: 0, collectedAt: null, date: "2026-12-20" },
    ];
    expect(pickNextCollectRows(rows, now, "2026-12-18", 10).map((r) => r.id)).toEqual([3, 2]);
    expect(pickNextCollectRows(rows, now, "2026-12-18", 10, new Set([3])).map((r) => r.id)).toEqual([2]);
  });

  test("parallel claim: no duplicates, workers truly concurrent", async () => {
    const queue = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, status: "pending" }));
    const mutex = createAsyncMutex();
    const claimedBy = new Map<number, number>();
    let active = 0;
    let maxActive = 0;
    let running = true;
    const result = await runParallelCollectWorkers({
      candidateIds: [11, 12, 13],
      paceMs: 1,
      shouldContinue: () => running,
      runOnce: async (candidateId) => {
        const combo = await mutex(async () => {
          await sleep(2); // widen the race window
          const next = queue.find((r) => r.status === "pending");
          if (!next) return null;
          next.status = "running";
          return next;
        });
        if (!combo) {
          running = false;
          return { claimed: false, waitMs: 1 };
        }
        claimedBy.set(combo.id, candidateId);
        active++;
        maxActive = Math.max(maxActive, active);
        await sleep(15);
        active--;
        combo.status = "done";
        return { claimed: true };
      },
    });
    expect(result.workers).toBe(3);
    expect(claimedBy.size).toBe(12);
    expect(new Set(claimedBy.keys()).size).toBe(12);
    expect(maxActive).toBeGreaterThanOrEqual(3);
    // Every candidate did work.
    expect(new Set(claimedBy.values()).size).toBe(3);
  });

  test("lock wait pauses only that worker, others keep loading", async () => {
    const events: { candidateId: number; at: number }[] = [];
    const start = Date.now();
    let running = true;
    let lockedRuns = 0;
    await runParallelCollectWorkers({
      candidateIds: [21, 22],
      paceMs: 1,
      shouldContinue: () => running,
      runOnce: async (candidateId) => {
        events.push({ candidateId, at: Date.now() - start });
        if (candidateId === 21) {
          lockedRuns++;
          if (lockedRuns === 1) return { claimed: true, waitMs: 80 }; // lock/rate wait
          running = false;
          return { claimed: true };
        }
        await sleep(5);
        return { claimed: true };
      },
    });
    const lockedSecond = events.filter((e) => e.candidateId === 21)[1]!;
    const otherDuringWait = events.filter(
      (e) => e.candidateId === 22 && e.at < lockedSecond.at,
    ).length;
    expect(lockedSecond.at).toBeGreaterThanOrEqual(70);
    expect(otherDuringWait).toBeGreaterThanOrEqual(3);
  });

  test("pause stops new claims, in-flight finishes", async () => {
    let running = true;
    let claims = 0;
    let finished = 0;
    await runParallelCollectWorkers({
      candidateIds: [31, 32, 33],
      paceMs: 1,
      shouldContinue: () => running,
      runOnce: async () => {
        claims++;
        if (claims >= 3) running = false; // Pause pressed
        await sleep(10);
        finished++;
        return { claimed: true };
      },
    });
    expect(claims).toBe(3);
    expect(finished).toBe(3);
  });

  test("actions wiring: atomic claim, per-candidate worker, stale resume, booking untouched", () => {
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    expect(act).toContain("adminStoreClaimMutex");
    expect(act).toContain("eq(schema.sessionCollectQueue.status, fresh.status)");
    expect(act).toContain("runParallelCollectWorkers({");
    expect(act).toContain("planCollectWorkers(own.map((c) => c.id))");
    expect(act).toContain("stale from a restart/crash");
    expect(act).toContain("Pause all workers");
    expect(act).toContain("credit-charai candidate pai nai");
    // Collect still runs the same credit-less resolver path.
    expect(act).toContain("keepProbeDrafts: false");
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain("worker parallel");
    expect(app).toContain("(max 30)");
    // Bounded claim query + fresh-loaded skip + candidate cache:
    // 30 workers never scan the whole queue per claim.
    expect(act).toContain(".limit(1000)");
    expect(act).toContain("freshLoaded.get(key)");
    expect(act).toContain("freshOwnCandidates");
    expect(act).toContain("staggerMs: COLLECT_WORKER_STAGGER_MS");
    expect(app).toContain("Start All Collect");
    expect(app).toContain("Pause Collect");
  });
});
