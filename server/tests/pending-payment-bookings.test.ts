import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { pendingPaymentBookings } from "../../client/src/bookingList";

const row = (
  id: number,
  credentialId: number | null,
  paymentStatus: string,
  createdAt: string,
) => ({
  id,
  credentialId,
  bookingId: String(6600000 + id),
  occupation: "2061",
  occupationName: "Load and Unload Worker",
  city: "Dhaka",
  testCenterName: "Arkan Al-Taameer",
  testCenterCity: "Dhaka",
  paymentStatus,
  createdAt,
});

describe("Exam Booking pending payment card (no My Bookings list)", () => {
  test("only selected candidate pending payments show, newest first", () => {
    const rows = [
      row(1, 10, "pending", "2026-12-17T10:00:00Z"),
      row(2, 10, "paid", "2026-12-17T12:00:00Z"),
      row(3, 10, "draft", "2026-12-17T13:00:00Z"),
      row(4, 10, "cancelled", "2026-12-17T14:00:00Z"),
      row(5, 11, "pending", "2026-12-17T15:00:00Z"),
      row(6, 10, "pending", "2026-12-17T11:00:00Z"),
    ];
    expect(pendingPaymentBookings(rows, 10).map((b) => b.id)).toEqual([6, 1]);
    expect(pendingPaymentBookings(rows, null)).toEqual([]);
  });

  test("UI has no My Bookings section and payment success opens Booking Info", () => {
    const app = readFileSync(
      new URL("../../client/src/App.tsx", import.meta.url),
      "utf8",
    );
    expect(app).not.toContain(">\\n            My Bookings");
    expect(app).not.toContain("Search reservation, occupation, centre, city");
    expect(app).toContain("pendingPayments.map");
    expect(app).toContain('if (r.state === "paid")');
    expect(app).toContain("await openConfirmedBookingInfo");
    expect(app).toContain("setBookingInfoOpen(true)");
  });
});
