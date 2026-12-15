import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  buildOccupationCityCentreList,
  freshLearnedSeats,
  learnedSessionSeats,
  normalizeAvailableSeats,
} from "../src/centre-search";
import { mergeCentreSessions, sessionStartMinutes } from "../../client/src/bookingList";

const now = Date.parse("2026-12-15T10:00:00Z");
const today = "2026-12-15";
const q = { occupationId: "2063", categoryId: 160, city: "Cumilla" };
const base = {
  occupationId: "2063", categoryId: 160, date: "2026-12-22",
  language: "OFFBB", source: null, updatedAt: now - 3600_000,
};

describe("centre + seat display audit", () => {
  test("seat parsing: positive whole only, alternate fields, object shape", () => {
    expect(normalizeAvailableSeats(6)).toBe(6);
    expect(normalizeAvailableSeats("6")).toBe(6);
    expect(normalizeAvailableSeats(6.9)).toBe(6);
    expect(normalizeAvailableSeats(0)).toBeNull();
    expect(normalizeAvailableSeats(-3)).toBeNull();
    expect(normalizeAvailableSeats("abc")).toBeNull();
    expect(normalizeAvailableSeats({ available: 4 })).toBe(4);
    expect(learnedSessionSeats({ available_seat_count: 7 })).toBe(7);
    expect(learnedSessionSeats({ seats_available: "8" })).toBe(8);
    expect(learnedSessionSeats({ available_seats: 0, seats: 5 })).toBe(5);
    expect(learnedSessionSeats({ capacity: 40 })).toBeNull();
  });

  test("stale learned seats hidden, fresh seats kept", () => {
    expect(freshLearnedSeats(9, now - 3600_000, now)).toBe(9);
    expect(freshLearnedSeats(9, now - 25 * 3600_000, now)).toBeNull();
    expect(freshLearnedSeats(9, null, now)).toBeNull();
    const r = buildOccupationCityCentreList([
      { ...base, session: "61", testCenterName: "Noakhali Technical Training Centre", city: "Cumilla", searchCity: "Cumilla", centreCity: "Noakhali", centreAddress: "Begumganj, Noakhali", time: "04:30 AM", availableSeats: 3, updatedAt: now - 30 * 3600_000 },
    ] as any, q, now, today);
    expect(r.sessions[0]).toMatchObject({
      centreName: "Noakhali Technical Training Centre",
      centreAddress: "Begumganj, Noakhali",
      city: "Noakhali",
      availableSeats: null,
      fresh: false,
    });
  });

  test("search city never shown as centre city; freshest duplicate wins", () => {
    const r = buildOccupationCityCentreList([
      { ...base, session: "71", testCenterName: "Noakhali Technical Training Centre", city: "Cumilla", searchCity: "Cumilla", centreCity: null, time: "04:30 AM", availableSeats: 13, updatedAt: now - 20 * 3600_000 },
      { ...base, session: "71", testCenterName: "Noakhali Technical Training Centre", city: "Cumilla", searchCity: "Cumilla", centreCity: "Noakhali", time: "04:30 AM", availableSeats: 2, updatedAt: now - 3600_000 },
    ] as any, q, now, today);
    expect(r.sessions).toHaveLength(1);
    expect(r.sessions[0]).toMatchObject({ city: "Noakhali", availableSeats: 2 });
    const unknown = buildOccupationCityCentreList([
      { ...base, session: "72", testCenterName: "Noakhali Technical Training Centre", city: "Cumilla", searchCity: "Cumilla", centreCity: null, time: "04:30 AM", availableSeats: 3 },
    ] as any, q, now, today);
    expect(unknown.sessions[0]?.city).toBeNull();
  });

  test("merged list: stored start-only + live range dedupe, live seats win", () => {
    expect(sessionStartMinutes("06:30 AM")).toBe(390);
    expect(sessionStartMinutes("06:30 AM - 02:30 PM")).toBe(390);
    expect(sessionStartMinutes("2026-12-22T06:30:00")).toBe(390);
    const stored = [
      { sessionId: "81", centreName: "Cumilla Technical Training Centre", centreAddress: "Kotbari, Cumilla", city: "Cumilla", date: "2026-12-22", time: "06:30 AM", availableSeats: 9, source: "live_learned", fresh: true },
      { sessionId: "82", centreName: "Noakhali Technical Training Centre", city: "Noakhali", date: "2026-12-22", time: "07:00 AM", availableSeats: 13, source: "live_learned", fresh: false },
    ];
    const live = [
      { id: "ph1", date: "2026-12-22", time: "06:30 AM - 02:30 PM", testCenterName: "Cumilla Technical Training Centre", testCenterCity: "Cumilla", availableSeats: 6, resolved: true, source: "probe_reservation" },
      { id: "ph2", date: "2026-12-22", time: null, testCenterName: null, availableSeats: 0, resolved: false, source: "unresolved" },
    ];
    const r = mergeCentreSessions({ stored, live, liveDate: "2026-12-22", city: "Cumilla" });
    expect(r.sessions).toHaveLength(3);
    expect(r.sessions.find((x) => x.id === "ph1")).toMatchObject({
      availableSeats: 6, testCenterAddress: "Kotbari, Cumilla", resolved: true,
    });
    // Stale stored seats hidden; centre still shows.
    expect(r.sessions.find((x) => x.id === "82")).toMatchObject({
      testCenterName: "Noakhali Technical Training Centre", availableSeats: null,
    });
    // Zero seats is unknown, row stays honest Not resolved.
    expect(r.sessions.find((x) => x.id === "ph2")).toMatchObject({
      availableSeats: null, resolved: false, testCenterName: null,
    });
    expect(r.dates).toEqual([{ date: "2026-12-22", count: 3 }]);
  });

  test("merged list: multiplicity keeps distinct same-slot sessions", () => {
    const stored = [
      { sessionId: "91", centreName: "Cumilla Technical Training Centre", city: "Cumilla", date: "2026-12-22", time: "06:30 AM", availableSeats: 9, source: "live_learned" },
    ];
    const live = [
      { id: "a", date: "2026-12-22", time: "06:30 AM - 02:30 PM", testCenterName: "Cumilla Technical Training Centre", testCenterCity: "Cumilla", availableSeats: 9, resolved: true, source: "probe_reservation" },
      { id: "b", date: "2026-12-22", time: "06:30 AM - 02:30 PM", testCenterName: "Cumilla Technical Training Centre", testCenterCity: "Cumilla", availableSeats: 3, resolved: true, source: "probe_reservation" },
    ];
    const r = mergeCentreSessions({ stored, live, liveDate: "2026-12-22", city: "Cumilla" });
    expect(r.sessions).toHaveLength(2);
    expect(r.sessions.map((x) => x.availableSeats).sort()).toEqual([3, 9]);
  });

  test("wiring: live payment wins, learn keeps centre city, freshness bumps", () => {
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    expect(act).toContain("state.seats = normalizeAvailableSeats(viaPayment.seats) ?? state.seats;");
    expect(act).toContain("city: args.centre.city ?? null,");
    expect(act).toContain("city: m.testCenterCity,");
    expect(act).toContain("city: r.centerCity,");
    expect(act).toContain("updatedAt: new Date(),");
    expect(act).not.toContain("testCenterCity: centre?.city ?? args.city");
    expect(act).toContain('timeZone: "Asia/Dhaka"');
    const boxes = readFileSync(new URL("../../client/src/bookingBoxes.tsx", import.meta.url), "utf8");
    expect(boxes).toContain("session.availableSeats > 0");
    expect(boxes).not.toContain("session.testCenterCity ?? city");
  });
});
