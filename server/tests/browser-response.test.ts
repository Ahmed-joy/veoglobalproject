import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  ActionRateLimiter,
  actionRateLimit,
  browserSecurityHeaders,
  capBrowserArrays,
  issueSelectionRef,
  markSelectionRefUsed,
  resolveSelectionRef,
  sanitizeBrowserError,
} from "../src/browser-response";
import { Actions } from "../src/actions";

const SENSITIVE_KEYS = [
  "token",
  "password",
  "otp",
  "source",
  "sessionId",
  "examSession",
  "testCenterId",
  "diagnostic",
  "probeBlock",
  "centreStatus",
  "ageHours",
  "collectedAt",
  "selectedIds",
  "currentCombo",
  "counters",
  "publicSource",
  "scanNote",
  "centreSource",
  "fromDefaults",
  "paymentId",
  "transactionStatus",
  "reservationStatus",
  "revealCredentialId",
];

function expectNoSensitiveKeys(value: unknown): void {
  const text = JSON.stringify(value);
  for (const key of SENSITIVE_KEYS) {
    expect(text).not.toContain(`"${key}"`);
  }
  expect(text).not.toContain("admin_centre_store");
  expect(text).not.toContain("pacc_collect");
  expect(text).not.toContain("credit_centre_unknown");
  expect(text).not.toContain("9001");
}

describe("Qiwa login autofill off", () => {
  test("fields start empty, autocomplete off, manual controls remain", () => {
    const app = readFileSync(
      new URL("../../client/src/App.tsx", import.meta.url),
      "utf8",
    );
    const panel = app.slice(
      app.indexOf("function QiwaLoginPanel"),
      app.indexOf("function CandidateAvatar"),
    );
    expect(panel).toContain('const [email, setEmail] = useState("");');
    expect(panel).toContain('const [password, setPassword] = useState("");');
    expect(panel).toContain('autoComplete="off"');
    expect(panel).toContain('name="qiwa-candidate-email"');
    expect(panel).toContain('name="qiwa-candidate-password"');
    expect(panel).toContain("readOnly={autofillLocked}");
    // Mobile keyboard: readonly must clear synchronously on tap
    // (pointerdown/touchstart, before focus), not only in onFocus.
    expect(panel).toContain("el.readOnly = false;");
    expect(panel).toContain(
      "onPointerDown={(e) => unlockAutofill(e.currentTarget)}",
    );
    expect(panel).toContain(
      "onTouchStart={(e) => unlockAutofill(e.currentTarget)}",
    );
    expect(panel).toContain(
      "onFocus={(e) => unlockAutofill(e.currentTarget)}",
    );
    expect(panel).not.toContain("onFocus={() => setAutofillLocked(false)}");
    expect(panel).toContain('data-lpignore="true"');
    expect(panel).toContain('data-1p-ignore="true"');
    expect(panel).not.toContain('autoComplete="email"');
    expect(panel).not.toContain('autoComplete="current-password"');
    expect(panel).toContain("Sign in");
    expect(panel).toContain("Send OTP via Qiwa");
    expect(panel).toContain("I already have the code");
    expect(panel).toContain("Open Yopmail");
    expect(panel).toContain("setShowPassword");
  });
});

describe("VEO account autofill off", () => {
  test("login/register and staff/sub-agent fields start locked and empty", () => {
    const app = readFileSync(
      new URL("../../client/src/App.tsx", import.meta.url),
      "utf8",
    );
    const auth = app.slice(
      app.indexOf("function AuthScreen"),
      app.indexOf("// ---------- dashboard home ----------"),
    );
    const staff = app.slice(
      app.indexOf("function StaffView"),
      app.indexOf("// ---------- sub management"),
    );
    const sub = app.slice(
      app.indexOf("function SubManagementView"),
      app.indexOf("// ---------- admin overview"),
    );

    expect(app).toContain("function useAutofillLock()");
    expect(app).toContain("readOnly: locked");
    expect(app).toContain("el.readOnly = false;");
    expect(app).toContain("onPointerDown:");
    expect(app).toContain("onTouchStart:");
    expect(app).toContain("unlock(e.currentTarget)");
    expect(app).not.toContain("onFocus: () => setLocked(false)");
    // 16px input text on phones avoids focus auto-zoom keyboard delay.
    expect(app).toContain("touch-manipulation");
    expect(app).toContain("text-base font-semibold");
    expect(app).toContain('autoCapitalize: "none"');
    expect(app).toContain("spellCheck: false");
    expect(app).toContain('"data-lpignore": "true"');
    expect(app).toContain('"data-1p-ignore": "true"');

    expect(auth).toContain('const [phoneNumber, setPhoneNumber] = useState("");');
    expect(auth).toContain('const [password, setPassword] = useState("");');
    expect(auth).toContain("clearAuthFields();");
    expect(auth).toContain('setPhoneNumber("");');
    expect(auth).toContain('setPassword("");');
    expect(auth).toContain('autoComplete="off"');
    expect(auth).toContain('name="veo-account-mobile"');
    expect(auth).toContain('name="veo-account-secret"');
    expect(auth).toContain('name="veo-account-secret-confirm"');
    expect(auth).toContain('autoComplete="new-password"');
    expect(auth).not.toContain('autoComplete="tel"');
    expect(auth).not.toContain('autoComplete="name"');
    expect(auth).not.toContain('autoComplete="current-password"');
    expect(auth).toContain("setShowPassword");
    expect(auth).toContain("Log In & Open Dashboard");
    expect(auth).toContain("Create Account & Open Dashboard");

    for (const [section, names] of [
      [staff, ["veo-staff-mobile", "veo-staff-secret", "veo-staff-reset-secret"]],
      [sub, ["veo-sub-mobile", "veo-sub-secret"]],
    ] as const) {
      expect(section).toContain('autoComplete="off"');
      expect(section).toContain('autoComplete="new-password"');
      expect(section).not.toContain('autoComplete="tel"');
      expect(section).not.toContain('autoComplete="current-password"');
      for (const name of names) expect(section).toContain(`name="${name}"`);
    }
  });
});

describe("opaque selection references", () => {
  test("ref hides raw session, binds user/kind, expires, replay blocked", () => {
    const now = 1_700_000_000_000;
    const ref = issueSelectionRef(
      {
        kind: "live",
        userId: 7,
        credentialId: 11,
        occupationId: "2061",
        categoryId: 159,
        city: "Dhaka",
        date: "2026-12-22",
        languageCode: "LOABB",
        sessionId: "9001",
      },
      now,
    );
    expect(ref.startsWith("sel_")).toBe(true);
    expect(ref).not.toContain("9001");
    expect(resolveSelectionRef(ref, { userId: 7, kinds: ["live"] }, now + 1000))
      .toMatchObject({ sessionId: "9001", credentialId: 11 });
    expect(() =>
      resolveSelectionRef(ref, { userId: 8, kinds: ["live"] }, now + 1000),
    ).toThrow("expired");
    expect(() =>
      resolveSelectionRef(ref, { userId: 7, kinds: ["loaded"] }, now + 1000),
    ).toThrow("expired");
    expect(() =>
      resolveSelectionRef(ref, { userId: 7, kinds: ["live"] }, now + 16 * 60_000),
    ).toThrow("expired");

    const replay = issueSelectionRef(
      { kind: "live", userId: 7, sessionId: "9002" },
      now,
    );
    markSelectionRefUsed(replay, now + 1000);
    expect(() =>
      resolveSelectionRef(replay, { userId: 7, kinds: ["live"] }, now + 2000),
    ).toThrow("expired");
  });

  test("generic errors, headers, rate limit and array caps", () => {
    expect(
      sanitizeBrowserError(
        "POST https://svp-international-api.pacc.sa/api/v1/individual_labor_space/exam_reservations Bearer abc.def password=x",
      ),
    ).not.toContain("pacc.sa");
    expect(
      sanitizeBrowserError("Qiwa rate limit, try again in 11 minutes"),
    ).toContain("11 minute");
    expect(sanitizeBrowserError("Invalid input")).toBe(
      "Not resolved — abar try koro.",
    );
    expect(browserSecurityHeaders()["cache-control"]).toContain("no-store");
    expect(browserSecurityHeaders()["x-content-type-options"]).toBe("nosniff");

    const limiter = new ActionRateLimiter();
    expect(limiter.check("u|search", 2, 60_000, 1000).allowed).toBe(true);
    expect(limiter.check("u|search", 2, 60_000, 1000).allowed).toBe(true);
    expect(limiter.check("u|search", 2, 60_000, 1000).allowed).toBe(false);
    expect(actionRateLimit("paccoBookingResolveSessions").limit).toBeLessThan(
      actionRateLimit("paccoBookingList").limit,
    );
    expect(capBrowserArrays({ rows: [1, 2, 3] }, 2)).toEqual({ rows: [1, 2] });
  });
});

describe("representative browser responses strip sensitive fields", () => {
  test("login response has no passport/token/source", () => {
    const parsed = Actions.qiwaRealOtp.response.parse({
      status: 200,
      loggedIn: true,
      message: "ok",
      credentialId: 3,
      name: "Candidate",
      passport: "A123",
      token: "secret",
      source: "admin_centre_store",
      sessionId: "9001",
    });
    expectNoSensitiveKeys(parsed);
    expect(parsed).not.toHaveProperty("passport");
  });

  test("candidate list has no token/password/source", () => {
    const parsed = Actions.paccoQiwaList.response.parse({
      credentials: [{
        id: 3,
        email: "candidate@example.com",
        name: "Candidate",
        passportNo: "A123",
        phone: "01",
        passportUrl: "",
        photoUrl: "",
        status: "Active",
        lastLoginAt: null,
        createdAt: "2026-12-17T00:00:00.000Z",
        token: "secret",
        password: "secret",
        source: "admin_centre_store",
        sessionId: "9001",
      }],
    });
    expectNoSensitiveKeys(parsed);
  });

  test("session load status has opaque candidate/loaded refs only", () => {
    const parsed = Actions.adminCentreStoreStatus.response.parse({
      candidates: [{
        candidateRef: "sel_candidate",
        name: "Candidate",
        status: "Active",
        selected: true,
        eligible: true,
        id: 99,
        token: "secret",
      }],
      storedFresh: 1,
      storedStale: 0,
      queueTotal: 1,
      queuePending: 0,
      queueDone: 1,
      queueNoSession: 0,
      queueLock: 0,
      queueRateLimit: 0,
      queueFailed: 0,
      queueExpected: 1,
      queueSaved: 1,
      queueMissing: 0,
      queueMissingCombos: 0,
      running: true,
      workers: 5,
      scope: "all",
      prepareRunning: true,
      prepareScope: "all",
      prepareDone: 4,
      prepareTotal: 40,
      prepareQueued: 120,
      prepareCombos: 300,
      lastRunAt: null,
      note: null,
      loadedSessions: [{
        selectionRef: "sel_loaded",
        occupationName: "Load and Unload Worker",
        searchCity: "Dhaka",
        centreName: "Bangladesh German TTC",
        centreCity: "Dhaka",
        centreAddress: null,
        date: "2026-12-22",
        time: "09:30 AM",
        availableSeats: 5,
        language: "LOABB",
        loadedLabel: "Admin loaded · just now",
        fresh: true,
        key: "admin-loaded:41",
        source: "admin_centre_store",
        sessionId: "9001",
        collectedAt: "2026-12-17",
        ageHours: 1,
      }],
      loadedGroups: [{
        occupationName: "Load and Unload Worker",
        searchCity: "Dhaka",
        date: "2026-12-22",
        count: 1,
        fresh: 1,
        stale: 0,
        occupationId: "2061",
      }],
      persistenceWarning: true,
      selectedIds: [99],
      currentCombo: "secret combo",
      counters: { saved: 1 },
    });
    expectNoSensitiveKeys(parsed);
    expect(JSON.stringify(parsed)).not.toContain("admin-loaded:41");
    expect(JSON.stringify(parsed)).not.toContain('"occupationId"');
  });

  test("booking/search responses expose selectionRef, not raw session/source", () => {
    const booking = Actions.paccoBookingResolveSessions.response.parse({
      sessions: [{
        selectionRef: "sel_live",
        startAt: null,
        time: "09:30 AM - 11:30 AM",
        date: "2026-12-22",
        durationMinutes: null,
        availableSeats: 5,
        testCenterName: "Bangladesh German TTC",
        testCenterAddress: null,
        testCenterCity: "Dhaka",
        resolved: true,
        creditCentreUnknown: false,
        id: "9001",
        sessionId: "9001",
        source: "credit_centre_unknown",
        testCenterId: "55",
        diagnostic: "upstream",
      }],
      resolvedCount: 1,
      unresolvedCount: 0,
      note: null,
      probeBlocked: false,
      probeUnknown: false,
      loadBalancer: true,
      centreStatus: { state: "x" },
      probeBlock: { reservationId: "7001" },
    });
    expectNoSensitiveKeys(booking);

    const search = Actions.takamolCentreSearch.response.parse({
      sessions: [{
        selectionRef: "sel_search",
        centerName: "Bangladesh German TTC",
        centerAddress: null,
        centerCity: "Dhaka",
        date: "2026-12-22",
        time: "09:30 AM",
        availableSeats: 5,
        language: "LOABB",
        collectedOnly: false,
        exactDate: true,
        seatsLabel: null,
        sessionId: "9001",
        source: "pacc_collect",
      }],
      note: "ok",
      publicSource: "database",
      scanNote: "internal",
      counters: { saved: 1 },
    });
    expectNoSensitiveKeys(search);
  });

  test("central dispatch parses responses and sets security headers", () => {
    const index = readFileSync(
      new URL("../index.ts", import.meta.url),
      "utf8",
    );
    expect(index).toContain("def.response.parse(rawData)");
    expect(index).toContain("browserSecurityHeaders()");
    expect(index).toContain("sanitizeBrowserError");
    expect(index).toContain("actionLimiter.check");
    expect(index).not.toContain("Unknown action:");
    // The validation logger runs in catch, so the action name must
    // be declared before try; a try-scoped const would log the
    // runtime global `name` (undefined) instead of the action.
    expect(index).toContain('let actionName = "";');
    expect(index).toContain("[action-validation] ${actionName}");
  });
});
