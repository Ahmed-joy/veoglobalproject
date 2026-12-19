import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  buildAdminLoadedSessionList,
  buildLoadedExamSessions,
  groupLoadedSessions,
  isAdminLoadedKey,
} from "../src/session-load";
import {
  loadedLiveMismatchNote,
  matchLoadedSessionToLive,
  mergeLoadedLiveSessions,
} from "../../client/src/bookingList";
import { isSubAgentAllowedAction } from "../src/sub-agent";
import { AUTO_REVEAL_MAX_BALANCE_CHECKS, mergeVerifiedCentresOntoSessions } from "../src/centre-search";

const now = Date.parse("2026-12-17T10:00:00Z");
const today = "2026-12-17";
const row = (o: Record<string, unknown> = {}) => ({
  id: 41,
  session: "9001",
  testCenterName: "Brahmanbaria TTC",
  centreCity: "Brahmanbaria",
  centreAddress: "Brahmanbaria address",
  occupationId: "2061",
  occupationName: "Load and Unload Worker",
  categoryId: 159,
  city: "Cumilla",
  searchCity: "Cumilla",
  date: "2026-12-22",
  time: "09:30 AM",
  language: "LOABB",
  availableSeats: 13,
  source: "admin_centre_store",
  updatedAt: now - 10 * 60_000,
  ...o,
});
const q = {
  occupationId: "2061",
  city: "Cumilla",
  date: "2026-12-22",
  languageCode: "LOABB",
};
const live = (o: Record<string, unknown> = {}) => ({
  id: "placeholder-1",
  date: "2026-12-22",
  time: "09:30 AM - 11:30 AM",
  startAt: null,
  testCenterName: "Brahmanbaria TTC",
  testCenterAddress: "Brahmanbaria address",
  testCenterCity: "Brahmanbaria",
  availableSeats: 5,
  resolved: true,
  ...o,
});

const browserLoaded = (loaded: ReturnType<typeof buildLoadedExamSessions>[number]) => ({
  ...loaded,
  selectionRef: "sel_loaded_test",
  loadedLabel: "Admin loaded · just now",
});

describe("admin session load -> agent live verify", () => {
  test("loaded rows exact occupation/searchCity/date/language; centre city separate", () => {
    const rows = [
      row(),
      row({ id: 42, session: "9002", occupationId: "2063" }),
      row({ id: 43, session: "9003", searchCity: "Dhaka", city: "Dhaka" }),
      row({ id: 44, session: "9004", date: "2026-12-23" }),
      row({ id: 45, session: "9005", language: "LOAEN" }),
      row({ id: 46, session: "9006", source: "pacc_collect" }),
      row({ id: 47, session: "pacc-collect:abc" }),
      row({ id: 48, session: "9008", date: "2026-12-16" }),
    ];
    const loaded = buildLoadedExamSessions(rows as never, q, now, today);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]).toMatchObject({
      key: "admin-loaded:41",
      searchCity: "Cumilla",
      centreCity: "Brahmanbaria",
      centreName: "Brahmanbaria TTC",
      availableSeats: 13,
      fresh: true,
      source: "admin_centre_store",
    });
    expect(isAdminLoadedKey(loaded[0]!.key)).toBe(true);
  });

  test("stale loaded seats hidden, past dates expire, groups count", () => {
    const stale = row({ updatedAt: now - 31 * 60_000 });
    const loaded = buildLoadedExamSessions([stale] as never, q, now, today);
    expect(loaded[0]?.availableSeats).toBeNull();
    expect(loaded[0]?.fresh).toBe(false);
    expect(
      buildLoadedExamSessions([row()] as never, { ...q, date: "2026-12-16" }, now, today),
    ).toEqual([]);
    const list = buildAdminLoadedSessionList(
      [row(), stale, row({ id: 49, session: "9009", date: "2026-12-16" })] as never,
      now,
      today,
    );
    // Same centre+time dedupes to one; past row expires.
    expect(list).toHaveLength(1);
    expect(groupLoadedSessions(list)[0]).toMatchObject({ count: 1, searchCity: "Cumilla" });
  });

  test("loaded select live match exact centre+time; lower live seat wins", () => {
    const loaded = buildLoadedExamSessions([row()] as never, q, now, today)[0]!;
    const matched = matchLoadedSessionToLive(browserLoaded(loaded), [live()]);
    expect(matched?.id).toBe("placeholder-1");
    expect(matched?.availableSeats).toBe(5);
    const display = mergeLoadedLiveSessions([browserLoaded(loaded)], [live()], q.date, false);
    expect(display).toHaveLength(1);
    expect(display[0]).toMatchObject({
      kind: "live",
      badge: "Live verified",
      availableSeats: 5,
      selectable: true,
    });
  });

  test("mismatch/unresolved/credit-unknown blocks reserve path", () => {
    const loaded = buildLoadedExamSessions([row()] as never, q, now, today)[0]!;
    expect(matchLoadedSessionToLive(browserLoaded(loaded), [live({ testCenterName: "Other TTC" })])).toBeNull();
    expect(matchLoadedSessionToLive(browserLoaded(loaded), [live({ time: "11:00 AM - 01:00 PM" })])).toBeNull();
    expect(
      matchLoadedSessionToLive(browserLoaded(loaded), [
        live({ resolved: false, creditCentreUnknown: true, testCenterName: null, time: null }),
      ]),
    ).toBeNull();
    expect(loadedLiveMismatchNote(browserLoaded(loaded), [live({ testCenterName: "Other TTC" })])).toContain(
      "Slip/payment/credit hoi nai",
    );
    const display = mergeLoadedLiveSessions(
      [browserLoaded(loaded)],
      [live({ testCenterName: "Other TTC" })],
      q.date,
      false,
    );
    // One list, loaded + differing live both visible once.
    expect(display.map((x) => x.kind).sort()).toEqual(["live", "loaded"]);
    expect(display.find((x) => x.kind === "loaded")?.badge).toContain("live verify");
  });


  test("credit reschedule: same-category loaded row shows centre before credit", () => {
    // Screenshot 2026-12-19: Worker to clean kitchen appliances
    // (2096, category 29) Dhaka 2026-12-22 Bengali showed only
    // Centre-after-Reserve. A loaded row learned under Kitchen
    // Worker (2062, same category 29) is the same session pool.
    const loaded = buildLoadedExamSessions([
      row({ id: 61, session: "9101", occupationId: "2062", categoryId: 29, city: "Dhaka", searchCity: "Dhaka", centreCity: "Dhaka", testCenterName: "Arkan Al-Taameer for professional classification - Dhaka", language: "KCHBB", availableSeats: 7 }),
      row({ id: 62, session: "9102", occupationId: "2061", categoryId: 159, city: "Dhaka", searchCity: "Dhaka", language: "KCHBB" }),
      row({ id: 63, session: "9103", occupationId: "2062", categoryId: 29, city: "Dhaka", searchCity: "Dhaka", language: null, time: "11:00 AM" }),
    ] as never, { occupationId: "2096", categoryId: 29, city: "Dhaka", date: "2026-12-22", languageCode: "KCHBB" }, now, today);
    expect(loaded.map((x) => x.centreName)).toContain("Arkan Al-Taameer for professional classification - Dhaka");
    expect(loaded).toHaveLength(2);
    const display = mergeLoadedLiveSessions(
      loaded.map(browserLoaded),
      [live({ resolved: false, creditCentreUnknown: true, testCenterName: null, time: null, availableSeats: null })],
      "2026-12-22", true,
    );
    expect(display.some((x) => x.kind === "loaded" && x.testCenterName?.includes("Arkan"))).toBe(true);
    expect(display.some((x) => x.creditCentreUnknown)).toBe(true);
  });

  test("exact verified merge still never borrows centre; reveal pool covers 30", () => {
    const sessions = [{ sessionId: "placeholder-a", centerId: null, centerName: null, centerAddress: null, centerCity: null, examTime: null, startAt: null, availableSeats: null, resolved: false, source: "credit_centre_unknown" }];
    const verified = [{ sessionId: "9101", token: "placeholder-b", centerId: null, centerName: "Arkan", centerAddress: null, centerCity: "Dhaka", date: "2026-12-22", time: "09:30 AM", availableSeats: 7, language: "KCHBB", source: "admin_centre_store", categoryId: 29, occupationId: "2062", city: "Dhaka", searchCity: "Dhaka" }];
    const noBorrow = mergeVerifiedCentresOntoSessions(sessions as never, verified as never, "2026-12-22", { city: "Dhaka", categoryId: 29, occupationId: "2096" });
    expect(noBorrow.sessions[0]?.centerName).toBeNull();
    const exact = mergeVerifiedCentresOntoSessions(
      [{ ...sessions[0], sessionId: "placeholder-b" }] as never, verified as never, "2026-12-22", { city: "Dhaka", categoryId: 29, occupationId: "2096" },
    );
    expect(exact.sessions[0]).toMatchObject({ centerName: "Arkan", resolved: true, availableSeats: 7 });
    expect(AUTO_REVEAL_MAX_BALANCE_CHECKS).toBeGreaterThanOrEqual(30);
  });

  test("static pacc_collect never bookable in loaded list", () => {
    const loaded = buildLoadedExamSessions([row()] as never, q, now, today)[0]!;
    const display = mergeLoadedLiveSessions(
      [{ ...browserLoaded(loaded), collectedOnly: true }],
      [],
      q.date,
      false,
    );
    expect(display).toEqual([]);
  });

  test("admin-only load controls; agent/sub-agent loaded read only", () => {
    expect(isSubAgentAllowedAction("loadedExamSessions")).toBe(true);
    expect(isSubAgentAllowedAction("adminCentreStoreStatus")).toBe(false);
    expect(isSubAgentAllowedAction("adminCentreStorePrepare")).toBe(false);
    expect(isSubAgentAllowedAction("adminCentreStoreRunOnce")).toBe(false);
    expect(isSubAgentAllowedAction("adminCentreStoreStart")).toBe(false);
    const actions = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    for (const name of [
      "adminCentreStoreStatus",
      "adminCentreStoreSetCandidates",
      "adminCentreStorePrepare",
      "adminCentreStoreRunOnce",
      "adminCentreStoreStart",
    ]) {
      const at = actions.indexOf(`${name}: defineAction`);
      expect(actions.slice(at, at + 900)).toContain("requireAdmin");
    }
    expect(actions).toContain("selection.collectedOnly");
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain('label: "Session Load"');
    expect(app).toContain("function SessionLoadPage");
    expect(app).toContain("VPS database e save thake");
    expect(actions).toContain("stale running rows resume on next start");
    const agentNav = app.slice(app.indexOf("const AGENT_NAV_SECTIONS"), app.indexOf("const ADMIN_NAV_SECTIONS"));
    expect(agentNav).not.toContain("Session Load");
    const exam = app.slice(app.indexOf("function ExamBookingView"), app.indexOf("function RescheduleBookingView"));
    expect(exam).toContain("api.loadedExamSessions");
    expect(exam).toContain("selectLoadedSession");
    expect(exam).toContain("forceScanAll: true");
    expect(exam).toContain("matchLoadedSessionToLive");
    expect(exam).not.toContain("AdminSessionLoadPanel");
    expect(exam).not.toContain("pacc_collect");
  });
});
