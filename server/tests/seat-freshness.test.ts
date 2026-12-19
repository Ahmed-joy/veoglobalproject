import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  buildOccupationCityCentreList, freshLearnedSeats,
  mergeVerifiedCentresOntoSessions, ADMIN_CENTRE_STORE_SOURCE,
} from "../src/centre-search";
import { buildLoadedExamSessions } from "../src/session-load";
import { mergeCentreSessions } from "../../client/src/bookingList";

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
});
