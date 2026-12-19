import { describe, expect, test } from "bun:test";
import { Actions } from "../src/actions";

// Live 2026-12-19: Vehicle Cleaner (Dhaka, 2026-12-27, Bengali,
// Bangladesh German TTC resolved) — Confirm Reserve failed under
// Review with "Too big: expected string to have <=20 characters".
// Sessions/resolve accepted the exam-engine language code at
// max 50, but paccoBookingReserve capped languageCode at max 20.
const LONG_CODE = "VEHICLE_CLEANER_BENGALI_209"; // 27 chars

describe("reserve language code length", () => {
  test("Vehicle Cleaner live-session Reserve confirm payload parses", () => {
    expect(LONG_CODE.length).toBeGreaterThan(20);
    const parsed = Actions.paccoBookingReserve.request.parse({
      token: "test-token",
      selectionRef: "sel_test123",
      credentialId: 1,
      languageCode: LONG_CODE,
      balanceFlow: "booking",
    });
    expect(parsed.languageCode).toBe(LONG_CODE);
  });

  test("sessions/resolve/reserve share the same bound", () => {
    const base = {
      token: "test-token",
      credentialId: 1,
      categoryId: 209,
      occupationId: "2146",
      city: "Dhaka",
      date: "2026-12-27",
      languageCode: LONG_CODE,
    };
    expect(
      Actions.paccoBookingSessions.request.parse(base).languageCode,
    ).toBe(LONG_CODE);
    expect(
      Actions.paccoBookingResolveSessions.request.parse(base).languageCode,
    ).toBe(LONG_CODE);
  });

  test("still bounded: >50 chars rejected", () => {
    expect(() =>
      Actions.paccoBookingReserve.request.parse({
        token: "test-token",
        selectionRef: "sel_test123",
        credentialId: 1,
        languageCode: "X".repeat(51),
        balanceFlow: "booking",
      }),
    ).toThrow();
  });
});
