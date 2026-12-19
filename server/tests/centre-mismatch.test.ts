import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  buildRescheduleOwnSystem,
  centreSelectionMismatch,
  mergeVerifiedCentresOntoSessions,
} from "../src/centre-search";
import {
  mergeLoadedLiveSessions,
  reserveCentreCheck,
} from "../../client/src/bookingList";

const q = { occupationId: "2063", categoryId: 160, city: "Cumilla" };
const session = (over: Record<string, unknown> = {}) => ({
  sessionId: "ph1",
  resolved: false,
  centerName: null,
  centerAddress: null,
  centerCity: null,
  centerId: null,
  examTime: null,
  startAt: null,
  availableSeats: null,
  source: "unresolved",
  reservationId: null,
  ...over,
}) as any;
const verified = (over: Record<string, unknown> = {}) => ({
  sessionId: "41",
  token: null,
  centerName: "Brahmanbaria Technical Training Centre",
  centerAddress: null,
  centerCity: "Brahmanbaria",
  date: "2026-12-22",
  time: "06:30 AM - 02:30 PM",
  availableSeats: 9,
  language: "OFFBB",
  source: null,
  categoryId: 160,
  occupationId: "2063",
  city: "Cumilla",
  searchCity: "Cumilla",
  ...over,
}) as any;

describe("selected centre exact or stop (2026-12-19)", () => {
  test("date+city learned centre is never borrowed onto a placeholder", () => {
    const r = mergeVerifiedCentresOntoSessions(
      [session(), session({ sessionId: "ph2" })],
      [verified(), verified({ sessionId: "42", centerName: "Cumilla Technical Training Centre" })],
      "2026-12-22",
      q,
    );
    expect(r.mergedCount).toBe(0);
    expect(r.sessions.every((s: any) => !s.resolved && s.centerName === null)).toBe(true);
  });

  test("exact token match resolves, centre city never filters search city", () => {
    const r = mergeVerifiedCentresOntoSessions(
      [session()],
      [verified({ token: "ph1" })],
      "2026-12-22",
      q,
    );
    expect(r.sessions[0]).toMatchObject({
      resolved: true,
      centerName: "Brahmanbaria Technical Training Centre",
      centerCity: "Brahmanbaria",
    });
  });

  test("ambiguous token with two centres proves nothing", () => {
    const r = mergeVerifiedCentresOntoSessions(
      [session()],
      [
        verified({ token: "ph1" }),
        verified({ sessionId: "42", token: "ph1", centerName: "Cumilla Technical Training Centre" }),
      ],
      "2026-12-22",
      q,
    );
    expect(r.sessions[0]).toMatchObject({ resolved: false, centerName: null });
  });

  test("old borrowed-centre cache row strips to Not resolved", () => {
    const r = mergeVerifiedCentresOntoSessions(
      [session({
        resolved: true,
        centerName: "Cumilla Technical Training Centre",
        examTime: "06:30 AM",
        source: "verified_database_date_city",
      })],
      [],
      "2026-12-22",
      q,
    );
    expect(r.sessions[0]).toMatchObject({
      resolved: false, centerName: null, source: "unresolved",
    });
  });

  test("centreSelectionMismatch: exact pass, other/unnamed stop, no selection pass", () => {
    expect(centreSelectionMismatch("Cumilla TTC", " cumilla  ttc ")).toBe(false);
    expect(centreSelectionMismatch("Cumilla TTC", "Noakhali TTC")).toBe(true);
    expect(centreSelectionMismatch("Cumilla TTC", null)).toBe(true);
    expect(centreSelectionMismatch("Cumilla TTC", "No Name Found")).toBe(true);
    expect(centreSelectionMismatch(null, "Noakhali TTC")).toBe(false);
    expect(reserveCentreCheck(
      { centreName: "Cumilla TTC", date: "2026-12-22" },
      { testCenterName: "Noakhali TTC", availableDate: "2026-12-22" },
    )).toBe("mismatch");
  });

  test("reschedule own: same-time stored row does not lend its centre", () => {
    const built = buildRescheduleOwnSystem({
      sessions: [{ id: "ph1", time: "06:30 AM", availableSeats: 5 }],
      publicCentres: [],
      availableRows: [],
      storedRows: [{
        sessionId: "99", token: null, learnable: true, centerId: null,
        centerName: "Cumilla Technical Training Centre", centerAddress: null,
        centerCity: "Cumilla", date: "2026-12-22", time: "06:30 AM",
        availableSeats: 5, city: "Cumilla", categoryId: 160,
        occupationId: "2063", latitude: null, longitude: null,
        source: "admin_centre_store",
      }],
      date: "2026-12-22", city: "Cumilla", languageCode: "OFFBB",
    });
    expect(built.sessions[0]?.centreName).toBeNull();
  });

  test("loaded merge: one loaded row matches at most one live row", () => {
    const loaded = [{
      selectionRef: "sel_loaded", searchCity: "Cumilla",
      centreName: "Cumilla Technical Training Centre", centreCity: "Cumilla",
      centreAddress: null, date: "2026-12-22", time: "06:30 AM",
      availableSeats: 9, language: "OFFBB", loadedLabel: "Admin loaded",
      fresh: true,
    }] as any[];
    const live = [1, 2].map((n) => ({
      id: `live${n}`, date: "2026-12-22", time: "06:30 AM - 02:30 PM",
      startAt: null, testCenterName: "Cumilla Technical Training Centre",
      testCenterAddress: null, testCenterCity: "Cumilla",
      availableSeats: 5, resolved: true,
    })) as any[];
    const merged = mergeLoadedLiveSessions(loaded, live, "2026-12-22", false);
    expect(merged.filter((x) => x.loaded !== null)).toHaveLength(1);
    expect(merged).toHaveLength(2);
  });

  test("exact example: selected Bangladesh German TTC, assigned Arkan", () => {
    // Borrowed German centre on a placeholder with no exact
    // binding: stripped, cannot be selected as German.
    const borrowed = mergeVerifiedCentresOntoSessions(
      [session({
        resolved: true, centerName: "Bangladesh German TTC",
        examTime: "04:00 AM - 12:00 PM",
        source: "verified_database_date_city",
      })],
      [verified({
        sessionId: "77", centerName: "Arkan Al-Taameer for professional classification - Dhaka",
        centerCity: "Dhaka", city: "Dhaka", searchCity: "Dhaka",
        occupationId: "2063", categoryId: 160,
      })],
      "2026-12-22",
      { occupationId: "2063", categoryId: 160, city: "Dhaka" },
    );
    expect(borrowed.sessions[0]).toMatchObject({ resolved: false, centerName: null });
    // Cached German row, exact session learned Arkan: corrected
    // to Arkan before selection, never shown as German.
    const corrected = mergeVerifiedCentresOntoSessions(
      [session({
        resolved: true, centerName: "Bangladesh German TTC",
        examTime: "04:00 AM - 12:00 PM", source: "database",
      })],
      [verified({
        token: "ph1",
        centerName: "Arkan Al-Taameer for professional classification - Dhaka",
        centerCity: "Dhaka", city: "Dhaka", searchCity: "Dhaka",
      })],
      "2026-12-22",
      { occupationId: "2063", categoryId: 160, city: "Dhaka" },
    );
    expect(corrected.sessions[0]?.centerName).toContain("Arkan Al-Taameer");
    expect(centreSelectionMismatch(
      "Bangladesh German TTC",
      "Arkan Al-Taameer for professional classification - Dhaka",
    )).toBe(true);
  });

  test("wiring: Reserve gates every path, preview-bound selection", () => {
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    expect(act).toContain("assertSelectedCentre(live.testCenterName, live.bookingId)");
    expect(act).toContain("assertSelectedCentre(draft.testCenterName, draft.bookingId)");
    expect(act).toContain("assertSelectedCentre(centre?.name ?? null, remoteId)");
    expect(act).toContain("centreSelectionMismatch(selection.testCenterName, d.testCenterName)");
    expect(act).toContain("centreSelectionMismatch(args.testCenterName, freshCentre.name)");
    expect(act).not.toContain("DB by numeric session id overrides create centre");
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain("selectionRef: preview.id");
    expect(app).toContain("reserve.mutate(sessionPreview)");
    expect(app).toContain("if (centreCheck !== \"match\" && !chosen.creditUnknown)");
  });
});
