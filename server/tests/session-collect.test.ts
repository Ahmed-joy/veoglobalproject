import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  buildCollectPlan, classifyCollectOutcome, collectAvailableKey, collectOccupationsForScope,
  collectCitiesForScope, collectQueueCounters, orderCollectPrepareGroups,
  pickNextCollectRow, COLLECT_PACE_MS,
  COLLECT_PREPARE_BATCH_CATEGORIES, COLLECT_PREPARE_FETCH_TIMEOUT_MS,
} from "../src/session-collect";
import { mapWithConcurrency } from "../src/session-collect-parallel";
const today = "2026-12-16", now = Date.parse("2026-12-16T10:00:00Z");
const occupations = [
  { id: "2061", name: "Load and Unload Worker", categoryId: 159 },
  { id: "9999", name: "Other Worker", categoryId: 999 },
];
describe("all session collect", () => {
  test("small popular Dhaka cap, all occupation city available dates", () => {
    const available: Record<string, string[]> = {};
    for (const city of collectCitiesForScope("all")) {
      available[collectAvailableKey("2061", city)] = ["2026-12-20", "2026-12-21"];
      available[collectAvailableKey("9999", city)] = ["2026-12-20"];
    }
    const small = buildCollectPlan({ occupations, cities: collectCitiesForScope("small"), availableDates: available, today, scope: "small" });
    expect(small.every(c => c.city === "Dhaka" && c.occupationId === "2061" && c.phase === 1)).toBe(true);
    const all = buildCollectPlan({ occupations, cities: collectCitiesForScope("all"), availableDates: available, today, scope: "all" });
    expect(all.length).toBe(27);
    expect(new Set(all.map(c => c.city)).size).toBe(9);
    expect(all.some(c => c.occupationId === "9999")).toBe(true);
    // Popular occupation + popular city first: Load/Dhaka leads,
    // non-popular occupation is last; pace reduced for 30 workers.
    expect(all[0]).toMatchObject({ occupationId: "2061", city: "Dhaka" });
    expect(all[1]).toMatchObject({ occupationId: "2061", city: "Dhaka" });
    expect(all[2]).toMatchObject({ occupationId: "2061", city: "Chattogram" });
    expect(all[all.length - 1]!.occupationId).toBe("9999");
    expect(COLLECT_PACE_MS).toBe(1_000);
  });
  test("missing partial retries, counters expected saved missing", () => {
    expect(classifyCollectOutcome({ saved: 3, expected: 5, note: "pending checkout lock" }))
      .toMatchObject({ status: "lock", missing: 2 });
    expect(classifyCollectOutcome({ saved: 5, expected: 5, note: "" }).status).toBe("done");
    expect(classifyCollectOutcome({ saved: 0, expected: 5, note: "429 rate limit" }).status).toBe("rate_limit");
    const rows = [
      { status: "done", phase: 1, priority: 0, nextRunAt: now + 86400000, savedCount: 5, expectedCount: 5, missingCount: 0, collectedAt: now, date: "2026-12-20" },
      { status: "pending", phase: 2, priority: 1, nextRunAt: now - 1, savedCount: 3, expectedCount: 5, missingCount: 2, collectedAt: now, date: "2026-12-20" },
      { status: "lock", phase: 2, priority: 2, nextRunAt: now + 600000, savedCount: 0, expectedCount: 4, missingCount: 4, collectedAt: null, date: "2026-12-21" },
    ];
    expect(collectQueueCounters(rows, now)).toMatchObject({ queueTotal: 3, queueExpected: 14, queueSaved: 8, queueMissing: 6, queueMissingCombos: 2, queueDue: 1 });
    expect(pickNextCollectRow(rows, now, today)?.missingCount).toBe(2);
  });
  test("small scope known category wins over stale cache; resolver tops up capped list", () => {
    expect(collectOccupationsForScope(
      [{ id: "2061", name: "Load and Unload Worker", categoryId: 999 }],
      "small",
    )[0]?.categoryId).toBe(159);
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    // Same completeness top-up Exam Booking uses; old collect
    // resolver only paged when the one-fetch was empty.
    expect(act).toContain("!occupationListComplete(raw, count) || langsFromRaw(raw).length === 0");
    expect(act).toContain("mergeOccupationListRows(\n            raw,\n            await paccoFetchOccupations(token)");
    expect(act).toContain("occupationPaginationState(countRes.data, 1).count");
    expect(act).toContain("Re-Prepare is the operator retry");
    expect(act).toContain("Language-code read is read-only");
    expect(act).toContain('status: "pending", lastError: "no exam-engine language code"');
  });
  test("wiring queue migration prepare all search counters booking unchanged", () => {
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    const mig = readFileSync(new URL("../../drizzle/0022_session_collect_queue.sql", import.meta.url), "utf8");
    expect(mig.includes("session_collect_queue")).toBe(true);
    expect(act.includes("adminCentreStorePrepare")).toBe(true);
    expect(act.includes("queueMissing")).toBe(true);
    expect(app.includes("Prepare All")).toBe(true);
    expect(app.includes("Start All Collect")).toBe(true);
    expect(app.includes("queueMissing")).toBe(true);
    expect(app.includes("Date select -> centre show")).toBe(true);
  });
});

describe("prepare small batches fast load", () => {
  test("popular categories first, one group per category", () => {
    const groups = orderCollectPrepareGroups([
      { id: "9999", name: "Other Worker", categoryId: 999 },
      { id: "2063", name: "Offices and Facilities Cleaning Worker", categoryId: 160 },
      { id: "2061", name: "Load and Unload Worker", categoryId: 159 },
      { id: "8888", name: "Same Category Worker", categoryId: 159 },
      { id: "7777", name: "No Category", categoryId: null },
    ]);
    expect(groups.map(g => g.categoryId)).toEqual([159, 160, 999]);
    expect(groups[0]!.popular).toBe(true);
    expect(groups[0]!.occupations.map(o => o.id)).toEqual(["2061", "8888"]);
    expect(groups[2]!.popular).toBe(false);
    expect(COLLECT_PREPARE_BATCH_CATEGORIES).toBe(4);
    expect(COLLECT_PREPARE_FETCH_TIMEOUT_MS).toBe(10_000);
  });

  test("bounded concurrency never exceeds limit, order preserved", async () => {
    let active = 0, maxActive = 0;
    const out = await mapWithConcurrency([1, 2, 3, 4, 5, 6, 7, 8], 3, async (n) => {
      active++; maxActive = Math.max(maxActive, active);
      await new Promise(r => setTimeout(r, 5));
      active--;
      return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14, 16]);
    expect(maxActive).toBeLessThanOrEqual(3);
    expect(maxActive).toBeGreaterThanOrEqual(2);
  });

  test("prepare is background/incremental, Start not blocked", () => {
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    // Returns immediately, progress in status, first batch only
    // awaited (bounded) by RunOnce/workers on an empty queue.
    expect(act).toContain("adminStorePrepareQueueJob");
    expect(act).toContain("adminStoreAwaitFirstPrepareBatch");
    expect(act).toContain("prepareRunning: adminStoreState.prepare.running");
    expect(act).toContain("Start ekhoni dite paro");
    // One fetch per category for all cities, bounded timeout,
    // batched inserts — no category x city sequential walk.
    expect(act).toContain("orderCollectPrepareGroups(scopedOccupations)");
    expect(act).toContain("timeoutMs: COLLECT_PREPARE_FETCH_TIMEOUT_MS, retries: 0");
    expect(act).toContain("inserts.slice(i, i + 200)");
    expect(act).not.toContain("byCategoryCity");
    // Collect speed: language cache + filtered saved-row lookup.
    expect(act).toContain("collectLanguageCache");
    expect(act).toContain("inArray(schema.examSessions.session, resolvedIds)");
    // Client: Start/Pause/RunOnce stay enabled during prepare.
    expect(app).toContain("disabled={busy || d.prepareRunning}");
    expect(app).toContain("Prepare cholche");
    expect(app).toContain("Start All Collect");
  });
});
