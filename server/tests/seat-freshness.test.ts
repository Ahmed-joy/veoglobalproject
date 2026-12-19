import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  buildOccupationCityCentreList, freshLearnedSeats,
  mergeVerifiedCentresOntoSessions, ADMIN_CENTRE_STORE_SOURCE,
  normalizeAvailableSeats, learnedSessionSeats,
  cachedSessionsNeedSeatRefresh, sessionNeedsLiveSeatCheck,
  liveSeatCheckApplies,
} from "../src/centre-search";
import { buildLoadedExamSessions } from "../src/session-load";
import { classifyCollectOutcome, collectRowDue, COLLECT_SEAT_REFRESH_MS } from "../src/session-collect";
import { mergeCentreSessions, liveSessionNeedsSeatCheck, matchLiveSessionAfterSeatCheck } from "../../client/src/bookingList";

const now = Date.parse("2026-12-19T06:00:00Z");
const today = "2026-12-19";
const storedRow = (o: any = {}) => ({
  session: "123", testCenterName: "Bangladesh German TTC",
  occupationId: "2061", categoryId: 159, city: "Dhaka", searchCity: "Dhaka",
  centreCity: "Dhaka", centreAddress: null, date: "2026-12-28",
  time: "09:30 AM", language: "LOABB", availableSeats: 13,
  source: ADMIN_CENTRE_STORE_SOURCE, updatedAt: now - 5 * 60_000, ...o,
});

describe("loaded seat count follows live main server", () => {
  test("30-minute freshness: 29m shows, 31m stale/unknown", () => {
    expect(freshLearnedSeats(13, now - 29 * 60_000, now)).toBe(13);
    expect(freshLearnedSeats(13, now - 31 * 60_000, now)).toBeNull();
  });

  test("seat observation time, not row touch time, decides freshness", () => {
    // Row was touched 5 minutes ago (partial learn / collect
    // re-save) but seats were last read live 2 hours ago.
    const r = buildOccupationCityCentreList(
      [storedRow({ seatsUpdatedAt: now - 2 * 3600_000 })],
      { occupationId: "2061", categoryId: 159, city: "Dhaka" }, now, today);
    expect(r.sessions[0]).toMatchObject({
      centreName: "Bangladesh German TTC", availableSeats: null, fresh: false,
    });
    // And a recently-read seat count shows even on an older row.
    const r2 = buildOccupationCityCentreList(
      [storedRow({ updatedAt: now - 2 * 3600_000, seatsUpdatedAt: now - 5 * 60_000, availableSeats: 4 })],
      { occupationId: "2061", categoryId: 159, city: "Dhaka" }, now, today);
    expect(r2.sessions[0]).toMatchObject({ availableSeats: 4, fresh: true });
  });

  test("loaded row: centre/time stays, stale seats hidden", () => {
    const q = { occupationId: "2061", city: "Dhaka", date: "2026-12-28", languageCode: "LOABB" };
    const fresh = buildLoadedExamSessions([storedRow()], q, now, today);
    expect(fresh[0]).toMatchObject({ availableSeats: 13, fresh: true });
    const stale = buildLoadedExamSessions(
      [storedRow({ seatsUpdatedAt: now - 31 * 60_000 })], q, now, today);
    expect(stale[0]).toMatchObject({
      centreName: "Bangladesh German TTC", availableSeats: null, fresh: false,
    });
  });

  test("live lower count wins; live read with no count hides stored", () => {
    const stored = [{
      selectionRef: "sel_1", centreName: "Bangladesh German TTC", city: "Dhaka",
      date: "2026-12-28", time: "09:30 AM", availableSeats: 13,
    }];
    const lower = mergeCentreSessions({
      stored, liveDate: "2026-12-28", city: "Dhaka",
      live: [{ id: "a", date: "2026-12-28", time: "09:30 AM - 05:30 PM", testCenterName: "Bangladesh German TTC", testCenterCity: "Dhaka", availableSeats: 4, resolved: true }],
    });
    expect(lower.sessions[0]?.availableSeats).toBe(4);
    const none = mergeCentreSessions({
      stored, liveDate: "2026-12-28", city: "Dhaka",
      live: [{ id: "a", date: "2026-12-28", time: "09:30 AM - 05:30 PM", testCenterName: "Bangladesh German TTC", testCenterCity: "Dhaka", availableSeats: null, resolved: true }],
    });
    expect(none.sessions[0]?.availableSeats).toBeNull();
  });

  test("verified merge: live session seats beat stored verified seats", () => {
    const sessions = [{
      sessionId: "123", date: "2026-12-28", city: "Dhaka", examTime: "09:30 AM",
      startAt: null, centerName: null, centerAddress: null, centerCity: null,
      availableSeats: 4, resolved: false, source: "placeholder",
    }] as any[];
    const verified = [{
      sessionId: "123", token: null, centerName: "Bangladesh German TTC",
      centerAddress: null, centerCity: "Dhaka", date: "2026-12-28",
      time: "09:30 AM", availableSeats: 13, source: "database",
    }] as any[];
    const merged = mergeVerifiedCentresOntoSessions(sessions, verified, "2026-12-28").sessions;
    expect(merged[0]).toMatchObject({
      centerName: "Bangladesh German TTC", availableSeats: 4,
    });
  });

  test("wiring: provenance, cache seats, reschedule learn, migration", () => {
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    // DB/draft-derived learns never refresh the seat timestamp.
    expect(act).toContain("seatsLive: state.seatsLive");
    expect(act).toContain("seatsLive: false");
    expect(act).toContain("row.seatsUpdatedAt ?? row.updatedAt");
    // Centre-finder cache seats expire with the freshness window.
    expect(act).toContain("freshLearnedSeats(r.availableSeats, r.resolvedAt, Date.now())");
    // Reschedule live read learns sessions (seat drop updates store).
    expect(act).toContain("Any live session read updates stored seats");
    // Loaded label marks stale/unknown whenever seats are hidden.
    expect(act).toContain("seats stale/unknown");
    const mig = readFileSync(
      new URL("../../drizzle/0030_exam_sessions_seats_updated_at.sql", import.meta.url), "utf8");
    expect(mig).toContain("seats_updated_at");
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain('"loaded-exam-sessions"');
    expect(app).toContain("seats stale/unknown");
  });

  test("nested live seat shapes parse; capacity alone does not", () => {
    expect(normalizeAvailableSeats({ exam_session: { available_seats: 5 } })).toBe(5);
    expect(normalizeAvailableSeats({ data: { remaining_seats: "7" } })).toBe(7);
    expect(learnedSessionSeats({ exam_session: { seats_available: 3 } })).toBe(3);
    expect(learnedSessionSeats({ capacity: 40 })).toBeNull();
    expect(normalizeAvailableSeats(0)).toBeNull();
  });

  test("cache: resolved row with stale/missing seats needs live refresh", () => {
    const row = { resolved: 1, availableSeats: 13, resolvedAt: now - 31 * 60_000 };
    expect(cachedSessionsNeedSeatRefresh([row], now)).toBe(true);
    expect(cachedSessionsNeedSeatRefresh([{ ...row, resolvedAt: now - 5 * 60_000 }], now)).toBe(false);
    expect(cachedSessionsNeedSeatRefresh([{ resolved: 1, availableSeats: null, resolvedAt: now }], now)).toBe(true);
    expect(cachedSessionsNeedSeatRefresh([{ resolved: 0, availableSeats: null, resolvedAt: now }], now)).toBe(false);
  });

  test("live seat check targets + centre mismatch guard", () => {
    expect(sessionNeedsLiveSeatCheck({ resolved: true, availableSeats: null })).toBe(true);
    expect(sessionNeedsLiveSeatCheck({ resolved: true, availableSeats: 4 })).toBe(false);
    // Select/view/collect force refresh re-reads even a known count.
    expect(sessionNeedsLiveSeatCheck({ resolved: true, availableSeats: 13 }, true)).toBe(true);
    expect(sessionNeedsLiveSeatCheck({ resolved: false, availableSeats: 4 })).toBe(true);
    expect(liveSeatCheckApplies("Bangladesh German TTC", "Bangladesh German TTC")).toBe(true);
    expect(liveSeatCheckApplies("Bangladesh German TTC", "Arkan Al-Taameer")).toBe(false);
    expect(liveSeatCheckApplies("Bangladesh German TTC", null)).toBe(true);
    expect(liveSeatCheckApplies(null, "Arkan Al-Taameer")).toBe(true);
  });

  test("client select: known seats still live-check, exact match seats win", () => {
    const live = { id: "a", resolved: true, date: "2026-12-28", time: "09:30 AM - 05:30 PM", testCenterName: "Bangladesh German TTC", availableSeats: null } as any;
    expect(liveSessionNeedsSeatCheck(live)).toBe(true);
    // Load-time count shown: select must still re-read live seats.
    expect(liveSessionNeedsSeatCheck({ ...live, availableSeats: 13 })).toBe(true);
    const rows = [
      { ...live, id: "b", testCenterName: "Arkan Al-Taameer", availableSeats: 37 },
      { ...live, id: "c", availableSeats: 4 },
    ];
    expect(matchLiveSessionAfterSeatCheck(live, rows)?.availableSeats).toBe(4);
    expect(matchLiveSessionAfterSeatCheck(live, [rows[0]])).toBeNull();
  });

  test("wiring: detail seat check, cache refresh, client select", () => {
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    expect(act).toContain("sessionNeedsLiveSeatCheck(r, args.refreshSeats === true)");
    expect(act).toContain("refreshSeats: true");
    expect(act).toContain("refreshSeats: args.forceScanAll === true");
    expect(act).toContain("liveSeatCheckApplies(");
    expect(act).toContain("cachedSessionsNeedSeatRefresh(rows, Date.now())");
    expect(act).toContain("cachedSessionsNeedSeatRefresh(rows, now)");
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain("selectLiveSession");
    expect(app).toContain("Live seat check hocche");
    expect(app).toContain("seats unknown (Qiwa live count dey nai)");
  });
});

describe("loaded seats refresh instead of persisting load-time count", () => {
  test("collect combo due again after 15m, not 24h", () => {
    const row = { status: "done", phase: 1, priority: 0, nextRunAt: now + 24 * 3600_000, savedCount: 5, missingCount: 0, collectedAt: now - 16 * 60_000, date: "2026-12-28" };
    expect(collectRowDue(row, now)).toBe(true);
    expect(collectRowDue({ ...row, collectedAt: now - 5 * 60_000 }, now)).toBe(false);
    expect(classifyCollectOutcome({ saved: 5, expected: 5, note: "" }).retryMs).toBe(COLLECT_SEAT_REFRESH_MS);
  });

  test("duplicate loaded rows: newest seat observation wins over row touch", () => {
    const q = { occupationId: "2061", city: "Dhaka", date: "2026-12-28", languageCode: "LOABB" };
    const rows = buildLoadedExamSessions([
      storedRow({ id: 1, availableSeats: 13, seatsUpdatedAt: now - 20 * 60_000, updatedAt: now - 60_000 }),
      storedRow({ id: 2, availableSeats: 4, seatsUpdatedAt: now - 2 * 60_000, updatedAt: now - 10 * 60_000 }),
    ], q, now, today);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.availableSeats).toBe(4);
  });

  test("wiring: periodic view refresh + loaded poll", () => {
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain("Periodic live seat refresh");
    expect(app).toContain("refetchInterval: 30_000");
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    expect(act).toContain("COLLECT_SEAT_REFRESH_MS");
    expect(act).not.toContain("loaded.newest + COLLECT_FRESH_MS");
  });
});
