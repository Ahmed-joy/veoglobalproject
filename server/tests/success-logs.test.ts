import { describe, expect, test } from "bun:test";
import { PAYMENT_SUCCESS_LOG_ACTION, isPaymentSuccessLog, paymentSuccessLogDetail } from "../src/success-logs";

describe("My Logs success filter", () => {
  test("shows payment success slip logs", () => {
    expect(isPaymentSuccessLog({ action: PAYMENT_SUCCESS_LOG_ACTION, detail: "Candidate · Slip available" })).toBe(true);
    expect(isPaymentSuccessLog({ action: "exam-booking", detail: "Payment confirmed for Qiwa reservation 123." })).toBe(true);
  });
  test("hides reserve draft checkout internal logs", () => {
    expect(isPaymentSuccessLog({ action: "exam-booking", detail: "Reserved Arkan on 2026-12-31 (adopted from centre-reveal draft; checkout reused)." })).toBe(false);
    expect(isPaymentSuccessLog({ action: "Logged in", detail: "" })).toBe(false);
  });
  test("detail includes candidate occupation centre date reservation", () => {
    expect(paymentSuccessLogDetail({ candidateName: "MD TEST", occupationName: "Load and Unload Worker", centreName: "Arkan", centreCity: "Dhaka", date: "2026-12-31", reservationId: "6612051" }))
      .toBe("MD TEST · Load and Unload Worker · Arkan, Dhaka · 2026-12-31 · Qiwa reservation 6612051 · Slip available in Exam Booking.");
  });
});
