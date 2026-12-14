// Mock-only regression tests for the Exam Booking centre order
// (live 2026-12-14 13:46 +06: Dhaka 31 Dec, 2 sessions, 0 resolved;
// available_dates city-only + whole-list temporary hold ran BEFORE
// the probe, probe then answered HTTP 422 pending-transaction lock).
// No network, no Qiwa calls: pure helpers + a mocked call-order
// simulation + a source-order guard on the resolver.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  buildRescheduleOwnSystem,
  centreStatusLine,
  classifyCentreBlocker,
  creditCentreRevealPlan,
  isPendingCheckoutLockNote,
  revealedCentres,
  shouldRetryExpiredSeat,
  shouldRunPostProbeCentrePaths,
  shouldRunTemporaryHold,
  shouldRunTemporaryPreview,
  shouldSkipCreditResolver,
} from "../src/centre-search";

const PENDING_NOTE =
  "Qiwa answered HTTP 422: There is already a transaction with pending status. " +
  "A payment checkout from an earlier reveal is still pending on this Qiwa account " +
  "and locks this category for about 8-10 minutes (there is no payment-cancel endpoint).";
const EXPIRED_NOTE =
  "Qiwa answered HTTP 422: Your seat reservation has expired. Please select a session again.";

describe("zip booking order (mocked call sequence)", () => {
  test("sessions -> probe reserve all -> payment reveal -> merge; post paths only after", async () => {
    const calls: string[] = [];
    const mock = (name: string) => async () => {
      calls.push(name);
    };
    // Simulate the resolver's decision points with the real gates.
    await mock("sessions")();
    // Pre-probe whole-list hold must be refused in booking.
    expect(
      shouldRunTemporaryHold({
        unresolvedPlaceholderCount: 2,
        alreadyRan: false,
        stopped: false,
        phase: "pre_probe",
        keepProbeDrafts: true,
      }),
    ).toBe(false);
    await mock("probe_reserve_all")();
    await mock("payment_reveal")();
    await mock("centre_merge")();
    // Still unresolved, no lock: read-only learn may run now.
    expect(
      shouldRunPostProbeCentrePaths({
        loadBalancer: true,
        unresolvedCount: 1,
        pendingLock: false,
        authOrLimitStop: false,
      }),
    ).toBe(true);
    await mock("available_dates_learn")();
    // Whole-list hold stays disabled in Exam Booking even post-probe
    // (kept drafts must not be expired by a summary hold).
    expect(
      shouldRunTemporaryHold({
        unresolvedPlaceholderCount: 1,
        alreadyRan: false,
        stopped: false,
        phase: "post_probe",
        keepProbeDrafts: true,
      }),
    ).toBe(false);
    expect(calls).toEqual([
      "sessions",
      "probe_reserve_all",
      "payment_reveal",
      "centre_merge",
      "available_dates_learn",
    ]);
  });

  test("non-booking resolver keeps post-probe whole-list fallback, never pre-probe", () => {
    const base = { unresolvedPlaceholderCount: 2, alreadyRan: false, stopped: false };
    expect(shouldRunTemporaryHold({ ...base, phase: "pre_probe", keepProbeDrafts: false })).toBe(false);
    expect(shouldRunTemporaryHold({ ...base, phase: "post_probe", keepProbeDrafts: false })).toBe(true);
    expect(
      shouldRunTemporaryHold({ ...base, phase: "post_probe", keepProbeDrafts: false, pendingLock: true }),
    ).toBe(false);
    expect(
      shouldRunTemporaryHold({ ...base, phase: "post_probe", keepProbeDrafts: false, probeBlocked: true }),
    ).toBe(false);
  });

  test("post-probe paths never run into pending lock / auth-limit / resolved", () => {
    const base = { loadBalancer: true, unresolvedCount: 2, pendingLock: false, authOrLimitStop: false };
    expect(shouldRunPostProbeCentrePaths(base)).toBe(true);
    expect(shouldRunPostProbeCentrePaths({ ...base, pendingLock: true })).toBe(false);
    expect(shouldRunPostProbeCentrePaths({ ...base, authOrLimitStop: true })).toBe(false);
    expect(shouldRunPostProbeCentrePaths({ ...base, unresolvedCount: 0 })).toBe(false);
    expect(shouldRunPostProbeCentrePaths({ ...base, loadBalancer: false })).toBe(false);
  });

  test("temporary preview is a post-payment fallback, skipped under a pending checkout", () => {
    const base = { centreKnown: false, hasReservation: true, paymentCreated: false, creditBlocked: false };
    expect(shouldRunTemporaryPreview(base)).toBe(true);
    expect(shouldRunTemporaryPreview({ ...base, centreKnown: true })).toBe(false);
    expect(shouldRunTemporaryPreview({ ...base, hasReservation: false })).toBe(false);
    // Payment reveal created the pending checkout: no extra hold.
    expect(shouldRunTemporaryPreview({ ...base, paymentCreated: true })).toBe(false);
    // Credit-blocked (no card payment created): preview is the path.
    expect(
      shouldRunTemporaryPreview({ ...base, paymentCreated: true, creditBlocked: true }),
    ).toBe(true);
  });

  test("resolver source order: probe create + payment reveal before available_dates / whole-list hold", () => {
    const src = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    const start = src.indexOf("async function centerFinderRunFixSearchOnce");
    const end = src.indexOf("async function centerFinderRunFixSearch(");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = src.slice(start, end);
    const sessions = body.indexOf("paccoFetchSessionsResilient");
    const probeCreate = body.indexOf("paccoProbeCreatePhase({");
    const payment = body.indexOf("paccoProbePaymentPhase(state)");
    const tempPreview = body.indexOf("paccoProbeTemporaryPhase(state)");
    const finish = body.indexOf("paccoProbeFinishPhase(state");
    const avail = body.indexOf("paccoFetchAvailableDates(");
    const wholeList = body.indexOf("buildTemporaryHoldPayload({");
    for (const idx of [sessions, probeCreate, payment, tempPreview, finish, avail, wholeList]) {
      expect(idx).toBeGreaterThan(-1);
    }
    expect(sessions).toBeLessThan(probeCreate);
    expect(probeCreate).toBeLessThan(payment);
    expect(payment).toBeLessThan(tempPreview);
    expect(tempPreview).toBeLessThan(finish);
    expect(finish).toBeLessThan(avail);
    expect(avail).toBeLessThan(wholeList);
    // No pre-probe stop flag may gate probing any more.
    expect(body).not.toContain("preProbeStop");
  });
});

describe("credit-safe skip never applies to a zero-credit booking credential", () => {
  test("payment reveal plan: 0 credit => card payment reveal runs", () => {
    expect(creditCentreRevealPlan(0).skipCardPaymentCreate).toBe(false);
    expect(creditCentreRevealPlan(0).creditBlocked).toBe(false);
    expect(creditCentreRevealPlan(1).skipCardPaymentCreate).toBe(true);
    expect(creditCentreRevealPlan(null).skipCardPaymentCreate).toBe(false);
  });

  test("cached credit_unknown skip is lifted when balance is now 0", () => {
    const rows = [{ resolved: false, source: "credit_centre_unknown" }];
    expect(shouldSkipCreditResolver({ rows, hasDraft: true, forceScanAll: false, knownCredits: 0 })).toBe(false);
    expect(shouldSkipCreditResolver({ rows, hasDraft: false, forceScanAll: true, knownCredits: 0 })).toBe(false);
    expect(shouldSkipCreditResolver({ rows, hasDraft: true, forceScanAll: false, knownCredits: 2 })).toBe(true);
    expect(shouldSkipCreditResolver({ rows, hasDraft: true, forceScanAll: false, knownCredits: null })).toBe(true);
    expect(shouldSkipCreditResolver({ rows, hasDraft: true, forceScanAll: false })).toBe(true);
  });
});

describe("expired-seat retry never re-probes into a pending lock", () => {
  test("plain expired retries once; expired+lock / 429 / auth does not", () => {
    expect(shouldRetryExpiredSeat({ note: EXPIRED_NOTE, attempt: 0 })).toBe(true);
    expect(shouldRetryExpiredSeat({ note: EXPIRED_NOTE, attempt: 1 })).toBe(false);
    expect(shouldRetryExpiredSeat({ note: `${EXPIRED_NOTE} ${PENDING_NOTE}`, attempt: 0 })).toBe(false);
    expect(shouldRetryExpiredSeat({ note: PENDING_NOTE, attempt: 0 })).toBe(false);
    expect(
      shouldRetryExpiredSeat({ note: `${EXPIRED_NOTE} Qiwa answered HTTP 429: too many requests`, attempt: 0 }),
    ).toBe(false);
    expect(
      shouldRetryExpiredSeat({ note: `${EXPIRED_NOTE} Qiwa answered HTTP 401: unauthorized`, attempt: 0 }),
    ).toBe(false);
  });
});

describe("pending-lock banner / diagnostic honesty", () => {
  test("pending transaction classifies as checkout_lock with a wait", () => {
    expect(isPendingCheckoutLockNote(PENDING_NOTE)).toBe(true);
    expect(isPendingCheckoutLockNote("already a transaction with pending status")).toBe(true);
    expect(isPendingCheckoutLockNote(EXPIRED_NOTE)).toBe(false);
    expect(classifyCentreBlocker({ note: PENDING_NOTE })).toBe("checkout_lock");
    expect(classifyCentreBlocker({ note: "HTTP 422 pending transaction" })).toBe("checkout_lock");
  });

  test("own-credential lock banner names the wait, not reveal candidates", () => {
    const line = centreStatusLine({
      resolvedCount: 0,
      totalCount: 2,
      blocker: "checkout_lock",
      waitMinutes: 10,
      ownCheckoutLock: true,
    });
    expect(line.state).toBe("checkout_lock");
    expect(line.waitMinutes).toBe(10);
    expect(line.message + line.nextStep).toContain("8-10");
    expect(line.message).not.toContain("reveal candidate");
  });
});

describe("reschedule own system untouched", () => {
  test("buildRescheduleOwnSystem still builds sessions + centre options", () => {
    const out = buildRescheduleOwnSystem({
      sessions: [{ id: "s1", time: null, availableSeats: 5, testCenterName: null, testCenterAddress: null }],
      publicCentres: [{ name: "Centre A", address: "Dhaka", city: "Dhaka" } as never],
      availableRows: [],
      date: "2026-12-31",
      city: "Dhaka",
      languageCode: "bn",
    });
    expect(out.sessions).toHaveLength(1);
    expect(out.centreOptions.map((c) => c.name)).toEqual(["Centre A"]);
  });
});

describe("draft adoption never claims the requested centre", () => {
  test("adopted booking takes centre name/address from the draft only", () => {
    const src = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    const start = src.indexOf("let draft = (await draftQuery(args.sessionId))[0];");
    const end = src.indexOf("adopted from centre-reveal draft via");
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const body = src.slice(start, end);
    expect(body).not.toContain("args.testCenterName");
    expect(body).not.toContain("args.testCenterAddress");
  });
});

describe("reschedule shows learned centres by exact session only", () => {
  const row = {
    sessionId: "111", token: "tok-1", centerName: "Centre B", centerAddress: "Dhaka",
    centerCity: "Dhaka", date: "2026-12-31", time: "—", availableSeats: null,
    language: null, source: null, categoryId: null, occupationId: null, city: "Dhaka",
  };
  const run = (id: string, date = "2026-12-31") =>
    buildRescheduleOwnSystem({
      sessions: [{ id }], publicCentres: [], availableRows: [],
      verifiedRows: [{ ...row, date }], date: "2026-12-31", city: "Dhaka", languageCode: "bn",
    }).sessions[0]!;

  test("exact id or token gets the centre, anything else stays unknown", () => {
    expect(run("111").centreName).toBe("Centre B");
    expect(run("tok-1").centreSource).toBe("verified_database");
    expect(run("222").centreName).toBeNull();
    expect(run("111", "2026-12-30").centreName).toBeNull();
  });
});

describe("reschedule auto reveal result", () => {
  test("order-mapped centres are never pinned to a session", () => {
    const base = { centerAddress: null, examTime: null };
    const out = revealedCentres([
      { ...base, sessionId: "a", centerName: "Centre A", source: "probe_payment" },
      { ...base, sessionId: "b", centerName: "Centre B", source: "verified_database_date_city" },
      { ...base, sessionId: "c", centerName: null, source: "unresolved" },
    ]);
    expect(out.map((c) => [c.sessionId, c.name])).toEqual([["a", "Centre A"], [null, "Centre B"]]);
  });
});
