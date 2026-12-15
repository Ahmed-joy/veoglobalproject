import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  filterConfirmedBookingInfoCards,
  parseBookingInfoItem,
  sortBookingInfoCards,
} from "../src/booking-info";

describe("candidate SVP Booking Info", () => {
  test("live reservation card: all screenshot fields, search city kept", () => {
    const c = parseBookingInfoItem({
      id: 7001,
      reservation_status: "canceled",
      methodology: "in_person",
      city: "Cumilla",
      occupation: { id: 2063, name: "Offices and Facilities Cleaning Worker", occupation_key: "911203" },
      exam_session: {
        start_date_in_tc_time_zone: "2026-12-22",
        start_at_in_tc_time_zone: "2026-12-22T12:30:00",
        end_at_in_tc_time_zone: "2026-12-22T14:30:00",
        available_seats: 6,
        test_center: { name: "Cumilla Technical Training Centre", city: "Cumilla" },
      },
    });
    expect(c).toMatchObject({
      bookingNo: "7001",
      occupation: "Offices and Facilities Cleaning Worker",
      occupationCode: "911203",
      status: "Canceled",
      methodology: "Direct Assessment",
      online: false,
      testDate: "2026-12-22",
      testTime: "12:30 - 14:30",
      availableSeats: 6,
      testCenter: "Cumilla Technical Training Centre",
      city: "Cumilla",
      testResult: "No Result",
    });
  });

  test("completed failed card, centre city differs from search city", () => {
    const c = parseBookingInfoItem({
      reservation: {
        id: 7002, status: "completed", methodology_type: "in_person", city: "Cumilla",
        occupation_name: "Offices and Facilities Cleaning Worker", occupation_code: 911203,
        test_result: "failed",
        exam_session: {
          exam_date: "2026-12-13", start_time: "10:00", end_time: "12:00",
          test_center: { name: "Brahmanbaria Technical Training Centre", city: "Brahmanbaria" },
        },
      },
    });
    expect(c).toMatchObject({
      status: "Completed", testResult: "Failed", city: "Cumilla",
      testCenter: "Brahmanbaria Technical Training Centre", testTime: "10:00 - 12:00",
    });
    const sorted = sortBookingInfoCards([
      parseBookingInfoItem({ id: 1, exam_session: { exam_date: "2026-12-13" } }),
      parseBookingInfoItem({ id: 2, exam_session: { exam_date: "2026-12-22" } }),
    ]);
    expect(sorted.map((x) => x.bookingNo)).toEqual(["2", "1"]);
  });

  test("filter: confirmed + completed failed/pass keep, draft/pending/cancelled hide", () => {
    const cards = [
      { id: 1, reservation_status: "confirmed" },
      { id: 2, reservation_status: "completed", test_result: "failed" },
      { id: 3, reservation_status: "completed", test_result: "passed" },
      { id: 4, reservation_status: "reserved", paid: true },
      { id: 5, reservation_status: "draft" },
      { id: 6, reservation_status: "pending" },
      { id: 7, reservation_status: "reserved", paid: false },
      { id: 8, reservation_status: "canceled", paid: true },
      { id: 9, reservation_status: "pending", payment_status: "successful" },
    ].map(parseBookingInfoItem);
    const kept = filterConfirmedBookingInfoCards(cards);
    // 9 = pending status but payment successful: paid dashboard
    // booking whose status has not flipped yet, so it shows.
    expect(kept.map((c) => c.bookingNo)).toEqual(["1", "2", "3", "4", "9"]);
    expect(kept.every((c) => c.confirmed && c.ticketAvailable)).toBe(true);
    expect(kept[1]?.testResult).toBe("Failed");
    expect(kept[2]?.testResult).toBe("Passed");
  });

  test("dashboard shapes: reserved+paid/ticket, final_result, credit payment show", () => {
    const cards = [
      // Live dashboard booking: status stays "reserved", paid flag set.
      { id: 11, reservation_status: "reserved", paid: true,
        occupation: { english_name: "Offices and Facilities Cleaning Worker" } },
      // Credit-paid booking: paid flag false, ticket issued.
      { id: 12, reservation_status: "reserved", paid: false, ticket: { id: 900 } },
      { id: 13, reservation_status: "booked", payment_status: "reservation_credit" },
      { id: 14, reservation_status: "scheduled", paid: "true" },
      { id: 15, reservation_status: "completed", final_result: "failed" },
      { id: 16, reservation_status: "failed", final_result: "failed" },
      { id: 17, reservation_status: "pending", ticket_id: 901 },
      // Still hidden: bare reserved draft, pending-unpaid, cancelled+ticket.
      { id: 18, reservation_status: "reserved", paid: false },
      { id: 19, reservation_status: "pending", paid: false },
      { id: 20, reservation_status: "canceled", ticket: { id: 902 } },
      { id: 21, reservation_status: "draft", paid: true },
    ].map(parseBookingInfoItem);
    const kept = filterConfirmedBookingInfoCards(cards);
    expect(kept.map((c) => c.bookingNo)).toEqual(["11", "12", "13", "14", "15", "16", "17"]);
    expect(kept[0]?.occupation).toBe("Offices and Facilities Cleaning Worker");
    expect(kept[4]?.testResult).toBe("Failed");
    expect(kept.every((c) => c.ticketAvailable)).toBe(true);
  });

  test("wiring: Booking click info first, New Appointment booking, Back to Entries", () => {
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    expect(act).toContain("paccoCandidateBookingInfo");
    expect(act).toContain("paccoFetchReservationsList(cred.token");
    expect(app).toContain("SVP Booking Info");
    expect(app).toContain("New Appointment");
    expect(app).toContain("Credits:");
    expect(app).toContain("Back to Entries");
    expect(act).toContain("filterConfirmedBookingInfoCards");
    expect(act).toContain("paccoCandidateBookingTicket");
    expect(act).not.toContain("VEO te save kora booking gula dekhano hocche");
    expect(app).not.toContain("Manual entry — the SVP server does not know");
    expect(app).toContain("Download Ticket");
    expect(app).toContain("ticketAvailable");
    expect(app).toContain("setBookingInfoOpen(true)");
    expect(app).toContain("onNewAppointment={() => { setBookingInfoOpen(false); setBookingOpen(true);");
    for (const label of ["Occupation Code", "Booking Status", "Methodology", "Available Seats", "Test Center", "Test Result"])
      expect(app).toContain(label);
  });
});
