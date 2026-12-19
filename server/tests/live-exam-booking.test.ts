import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  isStoredCollectedSession,
  liveExamBookingSessions,
  liveExamSessionSelectable,
} from "../../client/src/bookingList";

const live = {
  id: "placeholder-token-1",
  date: "2026-12-22",
  time: "09:30 AM - 11:30 AM",
  startAt: null,
  testCenterName: "Bangladesh German TTC",
  availableSeats: 7,
  resolved: true,
};
const collected = {
  ...live,
  id: "sel_collected",
  collectedOnly: true,
};
const adminStored = { ...live, id: "sel_loaded", needsLiveVerify: true };
const unresolved = {
  ...live,
  id: "placeholder-token-2",
  time: null,
  testCenterName: null,
  availableSeats: null,
  resolved: false,
};
const creditUnknown = {
  ...unresolved,
  creditCentreUnknown: true,
};

describe("live Exam Booking sessions only", () => {
  test("stored/collected rows never enter or select in booking", () => {
    expect(isStoredCollectedSession(collected)).toBe(true);
    expect(isStoredCollectedSession(adminStored)).toBe(true);
    expect(
      liveExamBookingSessions(
        [live, collected, adminStored, { ...live, id: "other", date: "2026-12-23" }],
        "2026-12-22",
      ).map((s) => s.id),
    ).toEqual([live.id]);
    expect(liveExamSessionSelectable(collected, false)).toBe(false);
    expect(liveExamSessionSelectable(adminStored, true)).toBe(false);
  });

  test("resolved live centre/time selects; unresolved does not", () => {
    expect(liveExamSessionSelectable(live, false)).toBe(true);
    expect(liveExamSessionSelectable(unresolved, false)).toBe(false);
    expect(liveExamSessionSelectable(creditUnknown, false)).toBe(false);
    expect(liveExamSessionSelectable(creditUnknown, true)).toBe(true);
  });

  test("wiring: date+language loaded+live resolver, Reserve preview for all", () => {
    const app = readFileSync(
      new URL("../../client/src/App.tsx", import.meta.url),
      "utf8",
    );
    const exam = app.slice(
      app.indexOf("function ExamBookingView"),
      app.indexOf("function RescheduleBookingView"),
    );
    expect(exam).toContain("api.paccoBookingDates");
    expect(exam).toContain(".paccoBookingResolveSessions({");
    expect(exam).toContain("languageCode: language");
    expect(exam).toContain("dates={dates.data?.dates ?? []}");
    expect(exam).toContain("displaySessions.map");
    expect(exam).toContain("api.loadedExamSessions");
    expect(exam).toContain("selectLoadedSession");
    expect(exam).toContain("setSessionPreview(displaySession)");
    expect(exam).toContain('"Reserve preview"');
    expect(exam).toContain('"Native reschedule preview — live session"');
    expect(exam).toContain('"Reserve preview — live session"');
    expect(exam).not.toContain("occupationCityCentreSessions");
    expect(exam).not.toContain("pacc_collect");
    expect(exam).not.toContain("mergedFiltered");
  });
});
