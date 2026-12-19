import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  mergeBookingOccupationOptions,
  mergeOccupationListRows,
  occupationDisplayName,
  occupationListComplete,
  occupationPaginationState,
  findOccupationForLanguage,
} from "../src/centre-search";
import { filterOccupationOptions } from "../../client/src/bookingList";

describe("occupation list completeness (Musned Car Driver)", () => {
  test("partial cache still shows Private Car Driver - Musaned and Car Driver", () => {
    const out = mergeBookingOccupationOptions([
      { id: "2061", name: "Load and Unload Worker", categoryId: 159 },
    ]);
    expect(out.find((o) => o.id === "2151")).toEqual({
      id: "2151",
      name: "Private Car Driver - Musaned",
      categoryId: 52,
    });
    expect(out.find((o) => o.id === "2021")?.name).toBe("Car Driver");
  });

  test("live row wins, non-Latin cached name keeps known English label", () => {
    const out = mergeBookingOccupationOptions([
      { id: "2151", name: "سائق خاص", categoryId: null },
      { id: "9999", name: "Live Occupation", categoryId: 7 },
    ]);
    expect(out.find((o) => o.id === "2151")).toEqual({
      id: "2151",
      name: "Private Car Driver - Musaned",
      categoryId: 52,
    });
    expect(out.find((o) => o.id === "9999")?.name).toBe("Live Occupation");
  });

  test("localized/name_en occupation names are not dropped", () => {
    expect(occupationDisplayName({ name: { en: "Private Car Driver - Musaned" } })).toBe(
      "Private Car Driver - Musaned",
    );
    expect(occupationDisplayName({ name_en: "Car Driver" })).toBe("Car Driver");
    expect(occupationDisplayName({ english_name: "Driver", name: "سائق" })).toBe("Driver");
  });

  test("capped first fetch is incomplete until pages are merged", () => {
    const firstPage = Array.from({ length: 100 }, (_, i) => ({ id: 2000 + i }));
    expect(occupationListComplete(firstPage, 180)).toBe(false);
    const rest = Array.from({ length: 80 }, (_, i) => ({ id: 2100 + i }));
    const merged = mergeOccupationListRows(firstPage, rest);
    expect(merged).toHaveLength(180);
    expect(occupationListComplete(merged, 180)).toBe(true);
    expect(
      occupationPaginationState(
        { data: { pagination: { total: "180", last_page: 2, current_page: 1 } } },
        1,
      ),
    ).toEqual({ count: 180, pages: 2, current: 1 });
  });
});

describe("collect language occupation match", () => {
  test("occupation_id variant and category codes match Load worker", () => {
    const hit = findOccupationForLanguage(
      [{ occupation_id: 2061, category: { id: 159, exam_engine_codes: [{ code: "LOABB", language_code: "bn", methodology: "in_person" }] } }],
      "2061",
      159,
    );
    expect(hit?.occupation_id).toBe(2061);
  });
});

describe("searchable occupation selector filter", () => {
  const options = mergeBookingOccupationOptions([
    { id: "2061", name: "Load and Unload Worker", categoryId: 159 },
    { id: "3000", name: "Landscaping worker", categoryId: 90 },
  ]);

  test("musned/musaned/car driver/driver all find Musaned Car Driver", () => {
    for (const query of ["musned", "musaned", "car driver", "driver", "2151", "52"]) {
      expect(
        filterOccupationOptions(options, query).some((o) => o.id === "2151"),
      ).toBe(true);
    }
    expect(filterOccupationOptions(options, "landscaping")[0]?.id).toBe("3000");
    expect(filterOccupationOptions(options, "zzzz")).toEqual([]);
    expect(filterOccupationOptions(options, "")).toHaveLength(options.length);
  });

  test("wiring: search selector everywhere, full-list server fetch", () => {
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    const boxes = readFileSync(new URL("../../client/src/bookingBoxes.tsx", import.meta.url), "utf8");
    const actions = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    expect(app.split("<OccupationSearchSelect").length - 1).toBe(3); // Exam Booking + centre finder + centre search (separate Reschedule page removed)
    expect(boxes).toContain("data-occupation-search-select");
    expect(boxes).toContain("Search occupation — car driver / musned / code");
    expect(boxes).toContain("No occupation found");
    expect(boxes).toContain('e.key === "Enter"');
    expect(boxes).toContain('e.key === "Escape"');
    // Search lives inside the occupation box itself (one combobox
    // input + dropdown results), never a separate box above it.
    expect(boxes).toContain('role="combobox"');
    expect(boxes).toContain('role="listbox"');
    expect(boxes).toContain("value={open ? query : (selected?.name ?? \"\")}");
    expect(boxes).not.toContain('type="search"');
    expect(boxes).not.toContain("<BookingSelectField\n          label={label}\n          icon=\"occupation\"");
    expect(actions).toContain("occupations?per_page=1&page=1&locale=en");
    expect(actions).toContain("occupationListComplete(raw, count)");
    expect(actions).toContain("mergeBookingOccupationOptions(out)");
  });
});
