import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const read = (rel: string) =>
  readFileSync(new URL(rel, import.meta.url), "utf8");

describe("Exam Booking has no My Bookings list and no pending-payment card", () => {
  test("UI has no My Bookings section and no pending-payment card", () => {
    const app = read("../../client/src/App.tsx");
    const bookingList = read("../../client/src/bookingList.ts");
    expect(app).not.toContain(">\n            My Bookings");
    expect(app).not.toContain("Search reservation, occupation, centre, city");
    expect(app).not.toContain("pendingPayments.map");
    expect(app).not.toContain("pendingPaymentBookings");
    expect(app).not.toContain("Payment pending — if you already paid");
    expect(app).not.toContain('"Pay now"');
    expect(app).not.toContain('"Check payment"');
    expect(bookingList).not.toContain("pendingPaymentBookings");
  });

  test("payment success still opens Booking Info automatically", () => {
    const app = read("../../client/src/App.tsx");
    // Reserve already-paid + checkPayment paid both route to Booking Info.
    expect(app).toContain('if (r.state === "paid")');
    expect(app).toContain("await openConfirmedBookingInfo");
    expect(app).toContain("setBookingInfoOpen(true)");
    // HyperPay panel + return flow remain for the Reserve payment step.
    expect(app).toContain("<PaymentPanel");
    expect(app).toContain("paymentReturn");
  });
});
