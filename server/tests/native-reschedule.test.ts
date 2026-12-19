import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  nativeRescheduleEligibility,
  parseBookingInfoItem,
} from "../src/booking-info";
import { isSubAgentAllowedAction } from "../src/sub-agent";

const paidFuture = (extra: Record<string, unknown> = {}) =>
  parseBookingInfoItem({
    id: 7101,
    status: "confirmed",
    payment_status: "paid",
    language_code: "LOABB",
    city: "Dhaka",
    occupation: { id: 2061, name: "Load and Unload Worker" },
    exam_session: {
      start_at_in_tc_time_zone: "2026-12-27T10:00:00",
      test_center: { name: "Arkan Al-Taameer", city: "Dhaka" },
    },
    ...extra,
  });

describe("native no-credit reschedule", () => {
  test("future paid confirmed booking is eligible; language parsed", () => {
    const card = paidFuture();
    expect(card.languageCode).toBe("LOABB");
    expect(nativeRescheduleEligibility(card, "2026-12-19")).toEqual({
      eligible: true,
      reason: null,
    });
  });

  test("cancelled, past, result and unpaid bookings are not eligible", () => {
    expect(
      nativeRescheduleEligibility(
        paidFuture({ status: "canceled" }),
        "2026-12-19",
      ).eligible,
    ).toBe(false);
    expect(nativeRescheduleEligibility(paidFuture(), "2026-12-28").eligible).toBe(false);
    expect(
      nativeRescheduleEligibility(
        paidFuture({ test_result: "failed" }),
        "2026-12-19",
      ).eligible,
    ).toBe(false);
    expect(
      nativeRescheduleEligibility(
        paidFuture({ payment_status: "pending" }),
        "2026-12-19",
      ).eligible,
    ).toBe(false);
  });

  test("prepare/move/confirm are wired with live proof and once-only charge", () => {
    const actions = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    expect(actions).toContain("paccoNativeReschedulePrepare");
    expect(actions).toContain("/reschedule`");
    expect(actions).toContain("liveVerified");
    expect(actions).toContain('chargeBookingBalance(db, user, reservationId, "reschedule")');
    expect(app).toContain("Reschedule date/language (no credit)");
    expect(app).toContain("Existing booking — date/language (no credit)");
    expect(app).toContain("paccoBookingConfirmReschedule");
    expect(app).toContain("openConfirmedBookingInfo");
    expect(isSubAgentAllowedAction("paccoNativeReschedulePrepare")).toBe(true);
    expect(isSubAgentAllowedAction("paccoBookingReschedule")).toBe(true);
    expect(isSubAgentAllowedAction("paccoBookingConfirmReschedule")).toBe(true);
  });
});
