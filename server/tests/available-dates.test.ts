// Mock-only tests for the shared available_dates parser used by
// booking/reschedule date loading. No network, no Qiwa calls.
import { describe, expect, test } from "bun:test";
import {
  buildAvailableDatesParams,
  normalizeAvailableDateValue,
  parseAvailableDatesItems,
  mergeBookingDates,
} from "../src/centre-search";

describe("available_dates parsing", () => {
  const today = "2026-12-14";

  test("params are live-site shape, no city param", () => {
    const p = buildAvailableDatesParams({
      categoryId: 159,
      countryId: 78,
      date: "2026-12-28",
      today,
    });
    expect(p).toEqual({
      category_id: 159,
      start_at_date_from: today,
      available_seats: "greater_than::0",
      status: "scheduled",
      country_id: 78,
    });
    expect("city" in p).toBe(false);
  });

  test("Dhaka dates parsed across city/date shapes, other cities excluded", () => {
    const diag = parseAvailableDatesItems(
      [
        { start_date_in_tc_time_zone: "2026-12-28", test_center: { city: "Dhaka" } },
        { start_at_in_tc_time_zone: "2026-12-29T09:30:00+06:00", test_center: { city: { name: "Dhaka" } } },
        { start_date: "30-12-2026", test_center: { city: { en: "dhaka " } } },
        { exam_date: "31/12/2026", city: "Dhaka City" },
        { start_date_in_tc_time_zone: "2026-12-20", test_center: { city: "Khulna" } },
        { start_date_in_tc_time_zone: "2026-12-21", test_center: {} },
        { start_date_in_tc_time_zone: "bad", test_center: { city: "Dhaka" } },
        { start_date_in_tc_time_zone: "2026-12-01", test_center: { city: "Dhaka" } },
      ],
      { city: "Dhaka", today },
    );
    expect(diag.dates).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
    ]);
    expect(diag.cityMatched).toBe(6);
    expect(diag.cityOther).toBe(1);
    expect(diag.cityMissing).toBe(1);
    expect(diag.proven).toBe(true);
  });

  test("empty/city-missing answers are not proven", () => {
    const empty = parseAvailableDatesItems([], { city: "Dhaka", today });
    expect(empty.dates).toEqual([]);
    expect(empty.proven).toBe(false);
    const missingOnly = parseAvailableDatesItems(
      [{ start_date_in_tc_time_zone: "2026-12-28", test_center: {} }],
      { city: "Dhaka", today },
    );
    expect(missingOnly.dates).toEqual([]);
    expect(missingOnly.proven).toBe(false);
    expect(normalizeAvailableDateValue("31-02-2026")).toBeNull();
  });
});

describe("booking dates zip union (collect-charai)", () => {
  const today = "2026-12-15";
  test("available_dates empty, session dates still show (Cumilla case)", () => {
    expect(mergeBookingDates({ availableDates: [], sessionDates: ["2026-12-22", "2026-12-20", null], today }))
      .toEqual(["2026-12-20", "2026-12-22"]);
  });
  test("union dedupes, drops past/bad, sorts", () => {
    expect(mergeBookingDates({ availableDates: ["2026-12-28", "2026-12-01"], sessionDates: ["2026-12-28", "bad", "29-12-2026"], today }))
      .toEqual(["2026-12-28", "2026-12-29"]);
  });
});
