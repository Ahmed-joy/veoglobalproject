import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parseBookingInfoItem, sortBookingInfoCards } from "../src/booking-info";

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

  test("wiring: Booking click info first, New Appointment booking, Back to Entries", () => {
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    expect(act).toContain("paccoCandidateBookingInfo");
    expect(act).toContain("paccoFetchReservationsList(cred.token");
    expect(app).toContain("SVP Booking Info");
    expect(app).toContain("New Appointment");
    expect(app).toContain("Credits:");
    expect(app).toContain("Back to Entries");
    expect(app).toContain("setBookingInfoOpen(true)");
    expect(app).toContain("onNewAppointment={() => { setBookingInfoOpen(false); setBookingOpen(true);");
    for (const label of ["Occupation Code", "Booking Status", "Methodology", "Available Seats", "Test Center", "Test Result"])
      expect(app).toContain(label);
  });
});
