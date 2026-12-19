import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  COLLECTED_SESSIONS, PACC_COLLECT_SOURCE, collectedCentreRows,
  collectedOccupationNames, mergeCollectedOccupationOptions,
} from "../src/collected-sessions";
import { buildOccupationCityCentreList } from "../src/centre-search";

const rows = collectedCentreRows();
const atCollect = Date.parse("2026-12-16T13:35:00Z");
const today = "2026-12-16";

describe("collected 27 sessions (2026-12-16 PACC collect)", () => {
  test("27 rows, unique non-numeric keys, no invented ids/cities/language", () => {
    expect(COLLECTED_SESSIONS).toHaveLength(27);
    expect(new Set(COLLECTED_SESSIONS.map((r) => r.session)).size).toBe(27);
    for (const r of COLLECTED_SESSIONS) {
      expect(r.session.startsWith("pacc-collect:")).toBe(true);
      expect(/^\d+$/.test(r.session)).toBe(false);
      expect(r.seats).toBeGreaterThan(0);
    }
    for (const r of rows) {
      expect(r.source).toBe(PACC_COLLECT_SOURCE);
      expect(r.city).toBeNull();
      expect(r.centreCity).toBeNull();
      expect(r.language).toBeNull();
      expect(r.searchCity).toBeTruthy();
    }
    // Only static-mapping-proven occupation ids are filled.
    const byName = new Map(COLLECTED_SESSIONS.map((r) => [r.occupationName, r]));
    expect(byName.get("Construction Worker")).toMatchObject({ occupationId: "2028", categoryId: 74 });
    expect(byName.get("Load and Unload Worker")).toMatchObject({ occupationId: "2061", categoryId: 159 });
    expect(byName.get("Offices and Facilities Cleaning Worker")).toMatchObject({ occupationId: "2063", categoryId: 160 });
    for (const n of ["Plumber", "Welder", "Street clean worker"]) {
      expect(byName.get(n)).toMatchObject({ occupationId: null, categoryId: null });
    }
    expect(collectedOccupationNames()).toEqual([
      "Construction Worker", "Load and Unload Worker",
      "Offices and Facilities Cleaning Worker", "Plumber",
      "Street clean worker", "Welder",
    ]);
  });

  test("candidate-free search shows every occupation, counts exact", () => {
    const search = (q: any) => buildOccupationCityCentreList(rows, q, atCollect, today);
    expect(search({ occupationId: "2028", categoryId: 74, city: "Dhaka", occupationName: "Construction Worker" }).sessions).toHaveLength(8);
    expect(search({ occupationId: "2061", categoryId: 159, city: "Dhaka", occupationName: "Load and Unload Worker" }).sessions).toHaveLength(6);
    expect(search({ occupationId: "2063", categoryId: 160, city: "Dhaka", occupationName: "Offices and Facilities Cleaning Worker" }).sessions).toHaveLength(5);
    // Collected-only occupations: no category, match by name.
    const plumber = search({ occupationId: "collected:plumber", categoryId: null, city: "Sylhet", occupationName: "Plumber" });
    expect(plumber.sessions).toHaveLength(1);
    expect(plumber.sessions[0]).toMatchObject({
      centreName: "Technical Training Center, Sylhet", date: "2026-12-28",
      time: "12:00 PM", availableSeats: null, source: "pacc_collect", fresh: false, city: null,
    });
    expect(search({ occupationId: "collected:welder", categoryId: null, city: "Dhaka", occupationName: "Welder" }).sessions).toHaveLength(2);
    expect(search({ occupationId: "collected:street-clean-worker", categoryId: null, city: "Dhaka", occupationName: "Street clean worker" }).sessions).toHaveLength(5);
    // Wrong city / wrong occupation stays empty — no borrowed centre.
    expect(search({ occupationId: "2028", categoryId: 74, city: "Khulna", occupationName: "Construction Worker" }).sessions).toHaveLength(0);
    expect(plumber.note).toContain("live verify");
  });

  test("stale seats hidden, past dates hidden, live row wins dedup", () => {
    const stale = buildOccupationCityCentreList(rows,
      { occupationId: "2061", categoryId: 159, city: "Dhaka", occupationName: "Load and Unload Worker" },
      Date.parse("2026-12-18T14:00:00Z"), "2026-12-18");
    expect(stale.sessions.length).toBeGreaterThan(0);
    for (const s of stale.sessions) {
      expect(s.fresh).toBe(false);
      expect(s.availableSeats).toBeNull();
    }
    const past = buildOccupationCityCentreList(rows,
      { occupationId: "2028", categoryId: 74, city: "Dhaka", occupationName: "Construction Worker" },
      Date.parse("2026-12-18T14:00:00Z"), "2026-12-18");
    expect(past.sessions.every((s) => s.date >= "2026-12-18")).toBe(true);
    expect(past.sessions).toHaveLength(3); // 17 Dec 5 rows gone, 20 Dec 3 stays

    const live = {
      session: "123456", testCenterName: "Arkan Al-Taameer for professional classification - Dhaka",
      occupationId: "2061", categoryId: 159, city: "Dhaka", searchCity: "Dhaka",
      date: "2026-12-28", time: "12:00 PM - 08:00 PM", language: "LOABB",
      availableSeats: 4, source: null, updatedAt: atCollect - 10 * 60_000,
    };
    const merged = buildOccupationCityCentreList([...rows, live as any],
      { occupationId: "2061", categoryId: 159, city: "Dhaka", occupationName: "Load and Unload Worker" },
      atCollect, today);
    const slot = merged.sessions.filter((s) => s.date === "2026-12-28" && s.time?.startsWith("12:00"));
    expect(slot).toHaveLength(1);
    // Main server seat dropped 13 -> 4: live count shows.
    expect(slot[0]).toMatchObject({ sessionId: "123456", availableSeats: 4, source: "live_learned" });
  });

  test("dropdown options gain collected-only occupations once", () => {
    const base = [{ id: "2028", name: "Construction Worker", categoryId: 74, source: "static" }];
    const merged = mergeCollectedOccupationOptions(base as any);
    expect(merged.map((o) => o.name)).toContain("Plumber");
    expect(merged.find((o) => o.name === "Plumber")).toMatchObject({
      id: "collected:plumber", categoryId: null, source: "collected",
    });
    expect(merged.filter((o) => o.name === "Construction Worker")).toHaveLength(1);
  });

  test("wiring: candidate-free merge + reserve guard, no push of key to Qiwa", () => {
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    expect(act).toContain("collectedCentreRows()");
    expect(act).toContain("mergeCollectedOccupationOptions(mergeOccupationOptions(");
    expect(act).toContain("selection.collectedOnly");
    const exam = app.slice(app.indexOf("function ExamBookingView"), app.indexOf("function NoLoginCentreSearch"));
    expect(exam).not.toContain("pacc_collect");
    // Separate Reschedule page removed: collected-only rows stay
    // unbookable via server reserve guard + loaded-list filter.
    expect(app).not.toContain("function RescheduleBookingView");
    const bookingList = readFileSync(new URL("../../client/src/bookingList.ts", import.meta.url), "utf8");
    expect(bookingList).toContain("r.collectedOnly !== true");
  });
});
