// Actions for the VEO GLOBAL Dashboard.
//
// Auth model: users register with name + mobile number + password (salted
// SHA-256, never stored in plain text). The FIRST account created becomes
// the admin; later accounts are agents. Login returns a random session
// token the client keeps and passes back on every call; every action
// re-validates the token server-side. Admin-only actions check the role.
//
// Money model (all BDT integers): an agent's balance changes only through
// recorded events — approved payment requests (+), Takamol entry fees and
// completed choice-work bills (−, also counted in Total Billed), admin
// adjustments and loans. Every movement writes a transactions row, which
// powers the Transaction Report and Bill Report.

import { defineAction, z, type ActionsModule, type Ctx } from "./sdk";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import * as schema from "./schema";
import { runOcrImage } from "./passport-ocr";
import { PAYMENT_SUCCESS_LOG_ACTION, isPaymentSuccessLog, paymentSuccessLogDetail } from "./success-logs";
import {
  bookingBalanceGate,
  bookingBalanceGateMessage,
  bookingChargeNote,
  resolveBookingPrice,
  type BookingBalanceFlow,
  type BookingBalanceGate,
} from "./booking-balance";
import {
  AUTO_PAYMENT_FIRST_ENABLE_CHARGE_KEY,
  appPaymentChargeKey,
  resolveServicePrice,
  serviceBalanceGate as evaluateServiceBalanceGate,
  serviceBalanceGateMessage,
  serviceChargeNote,
  type ServiceBalanceGate,
  type ServiceKey,
} from "./service-balance";
import {
  applyBookingInfoPaidEvidence,
  bookingInfoListItems,
  bookingInfoNeedsEvidenceCheck,
  bookingInfoNextPage,
  bookingInfoPaginationState,
  bookingInfoPaidReservationIds,
  bookingInfoDetailPaidEvidence,
  bookingInfoCardPaidProof,
  ticketIssuedForReservation,
  bookingPaymentStateFromPayments,
  dedupeBookingInfoCards,
  filterConfirmedBookingInfoCards,
  candidateIdentityMatches,
  creditApplyMarker,
  creditApplyProvenConfirmed,
  localBookingProvenPaid,
  parseCreditApplyMarker,
  localProvenBookingInfoCard,
  normalizeReservationId,
  mergeBookingInfoCard,
  parseBookingInfoItem,
  nativeRescheduleEligibility,
  sortBookingInfoCards,
} from "./booking-info";
import { qiwaTicketFilename } from "./ticket-filename";
import {
  learnVerifiedSessions,
  parseVerifiedCentersImport,
} from "./verified-import";
import {
  alignedRevealFinderArgs,
  autoRevealNoneNote,
  creditCentreRevealPlan,
  classifyCentreBlocker,
  revealWaitMinutes,
  scanDateOrder,
  shouldSkipCreditResolver,
  centreSearchNote,
  findOccupationForLanguage,
  occupationCategory,
  occupationDisplayName,
  occupationListComplete,
  occupationListItems,
  occupationPaginationState,
  mergeBookingOccupationOptions,
  mergeCityOptions,
  mergeOccupationListRows,
  mergeOccupationOptions,
  mergePublicCentres,
  mergeVerifiedCentresOntoSessions,
  centreSelectionMismatch,
  orderRescheduleRevealCandidates,
  parseTemporarySeatPreview,
  parsePublicTestCenters,
  lockedCandidateNames,
  lockedWaitMinutes,
  pickAutoRevealCandidateRotating,
  shouldProbeScanDate,
  pickProbeLanguageCode,
  probeLanguageNoneNote,
  probeLanguageNote,
  type ProbeLanguagePick,
  rescheduleAutoRevealNoneNote,
  shouldAutoRevealOnLoadSessions,
  buildAvailableDatesParams,
  buildRescheduleOwnSystem,
  buildTemporaryHoldPayload,
  isAuthOrLimitStop,
  isPendingCheckoutLockNote,
  learnedRowFromTemporaryHold,
  mergeLearnedCentresOntoSessions,
  parseAvailableDatesCentres,
  shouldRetryExpiredSeat,
  shouldRunPostProbeCentrePaths,
  shouldRunTemporaryHold,
  shouldRunTemporaryPreview,
  temporaryHoldAssignedCentre,
  type LearnedCentreRow,
  type VerifiedMergeRow,
  splitVerifiedByDate,
  toSessionCards,
  verifiedRowMatchesSearch,
  parseAvailableDatesItems,
  mergeBookingDates,
  orderProbeTargets,
  selectProbeTargets,
  probeCapForRun,
  detailCapForRun,
  sessionsPageHasMore,
  secondPassProbeTargets,
  MAX_DATED_SESSION_RESOLVE,
  type AvailableDatesDiag,
  ADMIN_CENTRE_STORE_POPULAR, ADMIN_CENTRE_STORE_SOURCE,
  ADMIN_CENTRE_STORE_LOCK_MS, filterAdminStoredCentres,
  adminStoredRowFresh, adminStoreCounters, adminStoreCreditGate,
  buildOccupationCityCentreList, filterCentreSessionsByDate,
  normalizeAvailableSeats, freshLearnedSeats, cachedSessionsNeedSeatRefresh,
  sessionNeedsLiveSeatCheck, liveSeatCheckApplies, STATIC_CENTRE_SEARCH_OCCUPATIONS,
} from "./centre-search";
import {
  collectedCentreRows, collectedOccupationNames,
  mergeCollectedOccupationOptions,
} from "./collected-sessions";
import {
  SVP_DEFAULT_EDUCATION,
  SVP_DEFAULT_EXPERIENCE,
  SVP_DEFAULT_INSTITUTE,
  SVP_DEFAULT_REFERENCE,
  svpGeneratePassword,
} from "./svp-registration-method";
import {
  buildCollectPlan, classifyCollectOutcome, collectAvailableKey,
  collectCitiesForScope, collectOccupationsForScope, collectQueueCounters,
  collectRowDue, collectWaitMinutes, orderCollectPrepareGroups,
  pickNextCollectRows,
  COLLECT_SEAT_REFRESH_MS, COLLECT_PACE_MS,
  COLLECT_PREPARE_BATCH_CATEGORIES, COLLECT_PREPARE_DEADLINE_MS,
  COLLECT_PREPARE_FETCH_CONCURRENCY, COLLECT_PREPARE_FETCH_TIMEOUT_MS,
  type CollectScope,
} from "./session-collect";
import {
  createAsyncMutex, mapWithConcurrency, planCollectWorkers,
  runParallelCollectWorkers,
  COLLECT_WORKER_STAGGER_MS,
} from "./session-collect-parallel";
import {
  buildAdminLoadedSessionList, buildLoadedExamSessions,
  groupLoadedSessions,
  type LoadedSessionRowLike,
} from "./session-load";
import {
  issueSelectionRef,
  markSelectionRefUsed,
  resolveSelectionRef,
  sanitizeBrowserError,
} from "./browser-response";
import {
  PHONE_DUPLICATE_ERROR,
  PHONE_FORMAT_ERROR,
  maskPhoneNumber,
  normalizePhoneNumber,
  phoneLoginVariants,
} from "./phone";
import {
  SUB_AGENT_MENUS,
  parseSubSettings,
  validateShareBalance,
} from "./sub-agent";


// ---------- browser response minimization ----------
// Internal resolver/collect objects keep raw Qiwa ids and source
// provenance server-side. Only the transforms below cross to the
// browser: visible centre/time/seats plus a short-lived opaque
// selection reference. A logged-in browser can still inspect the
// visible data it receives; this prevents bulk/source/session-id
// harvesting, it does not make UI data invisible.
const browserNumber = z.number().nullable().catch(null);
// Qiwa exam-engine language codes can exceed 20 chars for some
// occupations (Vehicle Cleaner, live 2026-12-19: sessions/resolve
// accepted the code at max 50 but Reserve rejected it at max 20,
// "Too big: expected string to have <=20 characters"). One shared
// bound everywhere a language code crosses the browser boundary;
// Reserve still requires it to match the server-issued selection.
const examLanguageCode = z.string().trim().min(1).max(50);
const browserSessionShape = z.object({
  selectionRef: z.string(),
  startAt: z.string().nullable().catch(null),
  time: z.string().nullable().catch(null),
  date: z.string().nullable().catch(null),
  durationMinutes: browserNumber,
  availableSeats: browserNumber,
  testCenterName: z.string().nullable(),
  testCenterAddress: z.string().nullable(),
  testCenterCity: z.string().nullable(),
  resolved: z.boolean(),
  creditCentreUnknown: z.boolean(),
});
const browserCentreRowShape = z.object({
  selectionRef: z.string(),
  resolved: z.boolean(),
  creditCentreUnknown: z.boolean(),
  centerName: z.string().nullable(),
  centerAddress: z.string().nullable(),
  centerCity: z.string().nullable(),
  examTime: z.string().nullable(),
  startAt: z.string().nullable(),
  availableSeats: z.number().nullable(),
});
const browserCentreFinderResultShape = z.object({
  sessions: z.array(browserCentreRowShape),
  centers: z.array(z.object({
    name: z.string(), address: z.string(), city: z.string(),
  })),
  resolvedCount: z.number(),
  unresolvedCount: z.number(),
  note: z.string().nullable(),
  probeBlocked: z.boolean(),
  probeUnknown: z.boolean(),
});
const browserVerifiedCentreShape = z.object({
  selectionRef: z.string(),
  centerName: z.string(),
  centerAddress: z.string().nullable(),
  centerCity: z.string().nullable(),
  date: z.string(),
  time: z.string(),
  availableSeats: z.number().nullable(),
  language: z.string().nullable(),
  collectedOnly: z.boolean(),
});
const browserLoadedSessionShape = z.object({
  selectionRef: z.string(),
  occupationName: z.string().nullable(),
  searchCity: z.string(),
  centreName: z.string(),
  centreCity: z.string().nullable(),
  centreAddress: z.string().nullable(),
  date: z.string(),
  time: z.string(),
  availableSeats: z.number().nullable(),
  language: z.string().nullable(),
  loadedLabel: z.string(),
  fresh: z.boolean(),
});
function browserNote(note: string | null | undefined): string | null {
  if (!note) return null;
  const clean = sanitizeBrowserError(note);
  return clean.length > 500 ? `${clean.slice(0, 497).trim()}…` : clean;
}
function loadedAgeLabel(
  ageHours: number | null,
  fresh: boolean,
  availableSeats?: number | null,
): string {
  const stale = fresh && availableSeats !== null && availableSeats !== undefined
    ? ""
    : " · seats stale/unknown";
  if (ageHours === null) return `Admin loaded${stale}`;
  if (ageHours < 1) return `Admin loaded · just now${stale}`;
  if (ageHours < 24) return `Admin loaded · ${Math.round(ageHours)}h ago${stale}`;
  return `Admin loaded · ${Math.round(ageHours / 24)}d ago${stale}`;
}
type BrowserContextArgs = {
  credentialId?: number;
  occupationId?: string;
  categoryId?: number;
  city?: string;
  date?: string;
  languageCode?: string | null;
  countryId?: number | null;
};
function browserLiveSession(
  userId: number,
  args: BrowserContextArgs,
  row: {
    id: string; startAt: string | null; time: string | null;
    date: string | null; durationMinutes?: number | null;
    durationRaw?: number | null; availableSeats: number | null;
    testCenterId?: string | null; testCenterName: string | null;
    testCenterAddress: string | null; testCenterCity: string | null;
    siteId?: string | null; startDateTime?: string | null;
    resolved?: boolean; source?: string;
  },
  flow?: "prometric" | "targeted",
  examId?: string | null,
  loadBalancer?: boolean,
) {
  const resolved = row.resolved ?? Boolean(row.testCenterName && (row.time || row.startAt));
  return {
    selectionRef: issueSelectionRef({
      kind: "live", userId,
      credentialId: args.credentialId,
      occupationId: args.occupationId,
      categoryId: args.categoryId,
      city: args.city,
      date: args.date ?? row.date ?? undefined,
      languageCode: args.languageCode ?? undefined,
      sessionId: row.id,
      flow, examId: examId ?? null,
      siteId: row.siteId ?? row.testCenterId ?? null,
      siteCity: row.testCenterCity,
      durationRaw: row.durationRaw ?? null,
      startAt: row.startAt,
      countryId: args.countryId ?? null,
      testCenterName: row.testCenterName,
      testCenterAddress: row.testCenterAddress,
      testCenterCity: row.testCenterCity,
      availableSeats: row.availableSeats,
      loadBalancer: loadBalancer ?? false,
    }),
    startAt: row.startAt,
    time: row.time,
    date: row.date,
    durationMinutes: row.durationMinutes ?? null,
    availableSeats: row.availableSeats,
    testCenterName: row.testCenterName,
    testCenterAddress: row.testCenterAddress,
    testCenterCity: row.testCenterCity,
    resolved,
    creditCentreUnknown: !resolved && row.source === "credit_centre_unknown",
  };
}
function browserCentreRow(
  userId: number,
  args: BrowserContextArgs,
  row: {
    sessionId: string; resolved: boolean; source: string;
    centerId: string | null; centerName: string | null;
    centerAddress: string | null; centerCity: string | null;
    examTime: string | null; startAt: string | null;
    availableSeats: number | null;
  },
) {
  return {
    selectionRef: issueSelectionRef({
      kind: "live", userId,
      credentialId: args.credentialId,
      occupationId: args.occupationId,
      categoryId: args.categoryId,
      city: args.city,
      date: args.date,
      languageCode: args.languageCode ?? undefined,
      sessionId: row.sessionId,
      flow: "targeted",
      siteId: row.centerId,
      siteCity: row.centerCity,
      startAt: row.startAt,
      countryId: args.countryId ?? null,
      testCenterName: row.centerName,
      testCenterAddress: row.centerAddress,
      testCenterCity: row.centerCity,
      availableSeats: row.availableSeats,
      loadBalancer: true,
    }),
    resolved: row.resolved,
    creditCentreUnknown: !row.resolved && row.source === "credit_centre_unknown",
    centerName: row.centerName,
    centerAddress: row.centerAddress,
    centerCity: row.centerCity,
    examTime: row.examTime,
    startAt: row.startAt,
    availableSeats: row.availableSeats,
  };
}
function browserCentreFinderResult(
  userId: number,
  args: BrowserContextArgs,
  result: {
    sessions: Parameters<typeof browserCentreRow>[2][];
    centers: { name: string; address: string; city: string }[];
    resolvedCount: number; unresolvedCount: number;
    note: string | null;
    probeBlock: { reservationId: string } | null;
  },
) {
  return {
    sessions: result.sessions.slice(0, 100).map((r) => browserCentreRow(userId, args, r)),
    centers: result.centers.slice(0, 100).map((c) => ({
      name: c.name, address: c.address, city: c.city,
    })),
    resolvedCount: result.resolvedCount,
    unresolvedCount: result.unresolvedCount,
    note: browserNote(result.note),
    probeBlocked: result.probeBlock !== null,
    probeUnknown: result.probeBlock?.reservationId === "unknown",
  };
}
function browserVerifiedCentre(
  userId: number,
  args: BrowserContextArgs & { credentialId?: number },
  row: {
    sessionId: string; centerName: string; centerAddress: string | null;
    centerCity: string | null; date: string; time: string;
    availableSeats: number | null; language: string | null;
    source: string | null;
  },
) {
  const collectedOnly = row.sessionId.startsWith("pacc-collect:") || row.source === "pacc_collect";
  return {
    selectionRef: issueSelectionRef({
      kind: "verified", userId,
      credentialId: args.credentialId,
      occupationId: args.occupationId,
      categoryId: args.categoryId,
      city: args.city,
      date: row.date,
      languageCode: row.language ?? args.languageCode ?? undefined,
      sessionId: collectedOnly ? undefined : row.sessionId,
      flow: "targeted",
      testCenterName: row.centerName,
      testCenterAddress: row.centerAddress,
      testCenterCity: row.centerCity,
      availableSeats: row.availableSeats,
      loadBalancer: true,
      collectedOnly,
      centreName: row.centerName,
      time: row.time,
    }),
    centerName: row.centerName,
    centerAddress: row.centerAddress,
    centerCity: row.centerCity,
    date: row.date,
    time: row.time,
    availableSeats: row.availableSeats,
    language: row.language,
    collectedOnly,
  };
}
function browserLoadedSession(
  userId: number,
  row: {
    key: string; occupationId: string | null; occupationName: string | null;
    categoryId: number | null; searchCity: string; centreName: string;
    centreCity: string | null; centreAddress: string | null; date: string;
    time: string; availableSeats: number | null; language: string | null;
    ageHours: number | null; fresh: boolean;
  },
  credentialId?: number,
) {
  const loadedRowId = Number(row.key.replace("admin-loaded:", ""));
  return {
    selectionRef: issueSelectionRef({
      kind: "loaded", userId, credentialId,
      occupationId: row.occupationId ?? undefined,
      categoryId: row.categoryId ?? undefined,
      city: row.searchCity,
      date: row.date,
      languageCode: row.language ?? undefined,
      loadedRowId: Number.isInteger(loadedRowId) ? loadedRowId : undefined,
      centreName: row.centreName,
      time: row.time,
    }),
    occupationName: row.occupationName,
    searchCity: row.searchCity,
    centreName: row.centreName,
    centreCity: row.centreCity,
    centreAddress: row.centreAddress,
    date: row.date,
    time: row.time,
    availableSeats: row.availableSeats,
    language: row.language,
    loadedLabel: loadedAgeLabel(row.ageHours, row.fresh, row.availableSeats),
    fresh: row.fresh,
  };
}

type Db = BunSQLiteDatabase<typeof schema>;

// ---------- helpers ----------

function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

// Normalises DD-MM-YYYY, DD/MM/YYYY or YYYY-MM-DD to YYYY-MM-DD.
// Returns "" when the input is not a valid calendar date.
function toIsoDate(s: string): string {
  const t = s.trim();
  let m = t.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (m) {
    const dd = Number(m[1]);
    const mm = Number(m[2]);
    const yyyy = Number(m[3]);
    if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || yyyy < 1900) return "";
    return `${m[3]}-${m[2]}-${m[1]}`;
  }
  m = t.match(/^(\d{4})[-/](\d{2})[-/](\d{2})$/);
  if (m) {
    const mm = Number(m[2]);
    const dd = Number(m[3]);
    if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return "";
    return `${m[1]}-${m[2]}-${m[3]}`;
  }
  return "";
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

type UserRow = typeof schema.users.$inferSelect;

const userShape = z.object({
  id: z.number(),
  name: z.string(),
  phoneNumber: z.string().nullable(),
  role: z.enum(["admin", "agent", "sub_agent"]),
  parentAgentId: z.number().nullable(),
  status: z.enum(["active", "suspended"]),
  balance: z.number(),
  rate: z.number(),
  loanBalance: z.number(),
  autoPaymentEnabled: z.boolean(),
  createdAt: z.string(),
});

function toUser(u: UserRow): z.infer<typeof userShape> {
  return {
    id: u.id,
    name: u.name,
    phoneNumber: u.phoneNumber ?? null,
    role: u.role,
    parentAgentId: u.parentAgentId ?? null,
    status: u.status,
    balance: u.balance,
    rate: u.rate,
    loanBalance: u.loanBalance,
    autoPaymentEnabled: u.autoPaymentEnabled === 1,
    createdAt: u.createdAt.toISOString(),
  };
}

function requiredPhoneNumber(input: string): string {
  const phoneNumber = normalizePhoneNumber(input);
  if (!phoneNumber) throw new Error(PHONE_FORMAT_ERROR);
  return phoneNumber;
}

async function assertPhoneAvailable(db: Db, phoneNumber: string) {
  const variants = phoneLoginVariants(phoneNumber);
  const existing = await db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(
      or(
        eq(schema.users.phoneNumber, phoneNumber),
        inArray(schema.users.username, variants),
      ),
    )
    .limit(1);
  if (existing[0]) throw new Error(PHONE_DUPLICATE_ERROR);
}

async function findUserByMobileNumber(
  db: Db,
  phoneNumber: string,
): Promise<UserRow | undefined> {
  const rows = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.phoneNumber, phoneNumber))
    .limit(1);
  return rows[0];
}


async function requireUser(ctx: Ctx, token: string): Promise<UserRow> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.sessions)
    .where(eq(schema.sessions.token, token))
    .limit(1);
  const session = rows[0];
  if (!session) throw new Error("Session expired. Please log in again.");
  const users = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.id, session.userId))
    .limit(1);
  const user = users[0];
  if (!user) throw new Error("Account not found. Please log in again.");
  if (user.status === "suspended") {
    throw new Error("This account is suspended. Contact the admin.");
  }
  return user;
}

async function requireAdmin(ctx: Ctx, token: string): Promise<UserRow> {
  const user = await requireUser(ctx, token);
  if (user.role !== "admin") throw new Error("Admin access required.");
  return user;
}

// Sub Management lives in the Agent Panel only (2026-12-15): the
// parent is an agent account. The Admin Panel keeps a read-only
// overview (counts/table) — admin cannot add, manage or share
// balance to sub-agents, and a sub-agent can never manage (or fund)
// other sub-agents.
async function requireParentAgent(ctx: Ctx, token: string): Promise<UserRow> {
  const user = await requireUser(ctx, token);
  if (user.role === "sub_agent") {
    throw new Error(
      "Sub agent accounts cannot add or manage other sub agents.",
    );
  }
  if (user.role !== "agent") {
    throw new Error(
      "Sub Management is in the Agent Panel. Log in with an agent account to add or manage sub agents.",
    );
  }
  return user;
}

async function logActivity(
  db: Db,
  userId: number,
  action: string,
  detail: string,
) {
  await db.insert(schema.activityLogs).values({ userId, action, detail });
}

async function logPaymentSuccess(
  db: Db,
  userId: number,
  booking: typeof schema.examBookings.$inferSelect,
  overrides: { centreName?: string | null; centreCity?: string | null } = {},
) {
  if (!booking.bookingId) return;
  const existing = await db.select().from(schema.activityLogs)
    .where(eq(schema.activityLogs.userId, userId))
    .orderBy(desc(schema.activityLogs.id)).limit(500);
  if (existing.some((l) => isPaymentSuccessLog(l) && l.detail.includes(booking.bookingId as string))) return;
  const cred = booking.credentialId
    ? (await db.select().from(schema.qiwaCredentials).where(eq(schema.qiwaCredentials.id, booking.credentialId)).limit(1))[0]
    : undefined;
  let occupationName: string | null = null;
  if (booking.occupation) {
    const occ = await db.select().from(schema.occupations)
      .where(eq(schema.occupations.paccId, booking.occupation)).limit(1);
    occupationName = occ[0]?.name
      ?? STATIC_CENTRE_SEARCH_OCCUPATIONS.find((o) => o.id === booking.occupation)?.name
      ?? (/^\d+$/.test(booking.occupation) ? null : booking.occupation);
  }
  await logActivity(db, userId, PAYMENT_SUCCESS_LOG_ACTION, paymentSuccessLogDetail({
    candidateName: cred?.name,
    occupationName,
    centreName: overrides.centreName ?? booking.testCenterName,
    centreCity: overrides.centreCity ?? booking.testCenterCity ?? booking.city,
    date: booking.availableDate,
    reservationId: booking.bookingId,
  }));
}

// ---------- SVP Reservation balance gate + fee (2026-12-17) ----------
// Every account balance (admin included) must cover the Price List SVP Reservation
// price before booking/reschedule starts (popup in UI, enforced
// here at Reserve/confirm). The fee deducts exactly once when the
// booking is confirmed / payment succeeds / slip is ready, keyed
// by user + reservation + flow in booking_balance_charges. Admin
// booking gates/deducts the same way (admin has a balance field;
// exempting it made the live admin test show no deduction).

async function bookingBalanceState(
  db: Db,
  user: UserRow,
): Promise<BookingBalanceGate> {
  const rows = await db
    .select()
    .from(schema.priceItems)
    .orderBy(desc(schema.priceItems.id));
  // Fresh balance read: the session user row can be stale after a
  // top-up approval or an earlier deduction in this process.
  const fresh = await db
    .select({ balance: schema.users.balance })
    .from(schema.users)
    .where(eq(schema.users.id, user.id))
    .limit(1);
  return bookingBalanceGate({
    role: user.role,
    balance: fresh[0]?.balance ?? user.balance,
    price: resolveBookingPrice(rows),
  });
}

async function assertBookingBalance(
  db: Db,
  user: UserRow,
  flow: BookingBalanceFlow,
): Promise<BookingBalanceGate> {
  const gate = await bookingBalanceState(db, user);
  if (!gate.allowed) throw new Error(bookingBalanceGateMessage(gate, flow));
  return gate;
}

// In-process mutex per user+reservation so a confirm path and a
// payment-status/ticket discovery path racing each other still
// deduct once (the DB unique index is the durable guard).
const bookingChargeLocks = new Map<string, Promise<unknown>>();

async function chargeBookingBalance(
  db: Db,
  user: UserRow,
  reservationId: string | null,
  flow: BookingBalanceFlow,
): Promise<{ charged: boolean; amount: number; balance: number } | null> {
  if (!reservationId) return null;
  const key = `${user.id}:${reservationId}`;
  const run = async () => {
    const gate = await bookingBalanceState(db, user);
    const amount = gate.required;
    // Claim the charge first: only the insert winner deducts.
    const claimed = await db
      .insert(schema.bookingBalanceCharges)
      .values({ userId: user.id, reservationId, flow, amount })
      .onConflictDoNothing({
        target: [
          schema.bookingBalanceCharges.userId,
          schema.bookingBalanceCharges.reservationId,
          schema.bookingBalanceCharges.flow,
        ],
      })
      .returning({ id: schema.bookingBalanceCharges.id });
    if (!claimed[0]) {
      const fresh = await db
        .select({ balance: schema.users.balance })
        .from(schema.users)
        .where(eq(schema.users.id, user.id))
        .limit(1);
      return {
        charged: false,
        amount,
        balance: fresh[0]?.balance ?? user.balance,
      };
    }
    // Booking already confirmed on Qiwa: deduct even if the balance
    // dropped below the fee after the gate (price change / race) —
    // the debt stays visible instead of silently free. Normal path
    // was gated, so balance covers it.
    const debited = await db
      .update(schema.users)
      .set({ balance: sql`${schema.users.balance} - ${amount}` })
      .where(eq(schema.users.id, user.id))
      .returning({ balance: schema.users.balance });
    const balance = debited[0]?.balance ?? user.balance - amount;
    let transactionId: number | null = null;
    if (amount > 0) {
      const tx = await db
        .insert(schema.transactions)
        .values({
          userId: user.id,
          type: "bill",
          amount,
          note: bookingChargeNote(flow, reservationId),
        })
        .returning({ id: schema.transactions.id });
      transactionId = tx[0]?.id ?? null;
    }
    await db
      .update(schema.bookingBalanceCharges)
      .set({ balanceAfter: balance, transactionId })
      .where(eq(schema.bookingBalanceCharges.id, claimed[0].id));
    return { charged: true, amount, balance };
  };
  const previous = bookingChargeLocks.get(key) ?? Promise.resolve();
  const current = previous.then(run, run);
  bookingChargeLocks.set(key, current);
  try {
    return await current;
  } finally {
    if (bookingChargeLocks.get(key) === current) {
      bookingChargeLocks.delete(key);
    }
  }
}


// ---------- Price List service balance gates (2026-12-17) ----------
// Admin Manage Price List price/enabled controls each real service
// button. Gate before action; deduct exactly once only after the
// service succeeds, keyed user + service + chargeKey in
// service_balance_charges with a bill transaction. Free = no gate
// deduction; disabled blocks. Admin/agent/sub-agent alike.
//
// Safe semantics (2026-12-18): SVP Auto Payment gates/deducts only
// on the first enable ever per user — a fixed charge-key ledger row
// (or a pre-gate "Auto payment enabled" activity log, for users who
// first enabled before this fee existed) means later OFF -> ON is
// never gated or charged again. Only AppPayment gates before the
// checkout opens but deducts only on proven payment success.
async function autoPaymentAlreadyFirstEnabled(
  db: Db,
  user: UserRow,
): Promise<boolean> {
  const charged = await db.select({ id: schema.serviceBalanceCharges.id })
    .from(schema.serviceBalanceCharges)
    .where(and(
      eq(schema.serviceBalanceCharges.userId, user.id),
      eq(schema.serviceBalanceCharges.serviceKey, "svp-auto-payment"),
      eq(schema.serviceBalanceCharges.chargeKey, AUTO_PAYMENT_FIRST_ENABLE_CHARGE_KEY),
    ))
    .limit(1);
  if (charged[0]) return true;
  const priorEnable = await db.select({ id: schema.activityLogs.id })
    .from(schema.activityLogs)
    .where(and(
      eq(schema.activityLogs.userId, user.id),
      eq(schema.activityLogs.action, "Auto payment enabled"),
    ))
    .limit(1);
  return !!priorEnable[0];
}

async function serviceBalanceState(
  db: Db,
  user: UserRow,
  key: ServiceKey,
): Promise<ServiceBalanceGate> {
  const rows = await db.select().from(schema.priceItems).orderBy(desc(schema.priceItems.id));
  const fresh = await db.select({ balance: schema.users.balance }).from(schema.users)
    .where(eq(schema.users.id, user.id)).limit(1);
  const balance = fresh[0]?.balance ?? user.balance;
  const price = resolveServicePrice(key, rows);
  if (key === "svp-auto-payment" && await autoPaymentAlreadyFirstEnabled(db, user)) {
    // First enable already happened (and was charged then, or
    // predates the fee): no gate, no deduction, ever again.
    return {
      allowed: true, required: 0, balance,
      service: price.service, serviceKey: key,
      enabled: price.enabled, reason: "ok",
    };
  }
  return evaluateServiceBalanceGate({ balance, price });
}

async function assertServiceBalance(
  db: Db,
  user: UserRow,
  key: ServiceKey,
): Promise<ServiceBalanceGate> {
  const gate = await serviceBalanceState(db, user, key);
  if (!gate.allowed) throw new Error(serviceBalanceGateMessage(gate));
  return gate;
}

const serviceChargeLocks = new Map<string, Promise<unknown>>();

async function chargeServiceBalance(
  db: Db,
  user: UserRow,
  key: ServiceKey,
  chargeKey: string,
  opts: { recordZero?: boolean; skipIfDisabled?: boolean } = {},
): Promise<{ charged: boolean; amount: number; balance: number }> {
  const lockKey = `${user.id}:${key}:${chargeKey}`;
  const run = async () => {
    const gate = await serviceBalanceState(db, user, key);
    // Only AppPayment disabled in the Price List: the checkout
    // button was blocked, so its fee must not deduct even when
    // payment success is later proven through another route.
    // The SVP Reservation booking fee is separate and still
    // deducts on proven confirm (chargeBookingBalance).
    if (opts.skipIfDisabled && !gate.enabled) {
      return { charged: false, amount: 0, balance: gate.balance };
    }
    const amount = gate.required;
    if (amount <= 0) {
      // recordZero: a free first Auto Payment enable still claims
      // the fixed charge key (amount 0, no debit, no bill row) so
      // a later price rise can never charge that user.
      if (opts.recordZero) {
        await db.insert(schema.serviceBalanceCharges)
          .values({ userId: user.id, serviceKey: key, service: gate.service, chargeKey, amount: 0, balanceAfter: gate.balance })
          .onConflictDoNothing({ target: [
            schema.serviceBalanceCharges.userId,
            schema.serviceBalanceCharges.serviceKey,
            schema.serviceBalanceCharges.chargeKey,
          ] });
      }
      return { charged: false, amount: 0, balance: gate.balance };
    }
    const claimed = await db.insert(schema.serviceBalanceCharges)
      .values({ userId: user.id, serviceKey: key, service: gate.service, chargeKey, amount })
      .onConflictDoNothing({ target: [
        schema.serviceBalanceCharges.userId,
        schema.serviceBalanceCharges.serviceKey,
        schema.serviceBalanceCharges.chargeKey,
      ] })
      .returning({ id: schema.serviceBalanceCharges.id });
    if (!claimed[0]) {
      const fresh = await db.select({ balance: schema.users.balance }).from(schema.users)
        .where(eq(schema.users.id, user.id)).limit(1);
      return { charged: false, amount, balance: fresh[0]?.balance ?? user.balance };
    }
    const debited = await db.update(schema.users)
      .set({ balance: sql`${schema.users.balance} - ${amount}` })
      .where(eq(schema.users.id, user.id))
      .returning({ balance: schema.users.balance });
    const balance = debited[0]?.balance ?? user.balance - amount;
    const tx = await db.insert(schema.transactions)
      .values({ userId: user.id, type: "bill", amount, note: serviceChargeNote(gate.service, chargeKey) })
      .returning({ id: schema.transactions.id });
    await db.update(schema.serviceBalanceCharges)
      .set({ balanceAfter: balance, transactionId: tx[0]?.id ?? null })
      .where(eq(schema.serviceBalanceCharges.id, claimed[0].id));
    return { charged: true, amount, balance };
  };
  const previous = serviceChargeLocks.get(lockKey) ?? Promise.resolve();
  const current = previous.then(run, run);
  serviceChargeLocks.set(lockKey, current);
  try { return await current; }
  finally { if (serviceChargeLocks.get(lockKey) === current) serviceChargeLocks.delete(lockKey); }
}

function bookingFlowOf(
  booking: typeof schema.examBookings.$inferSelect,
): BookingBalanceFlow {
  return booking.balanceFlow === "reschedule" ? "reschedule" : "booking";
}

async function sumTx(
  db: Db,
  userId: number,
  type: string,
): Promise<number> {
  const rows = await db
    .select({
      total: sql<number>`coalesce(sum(${schema.transactions.amount}), 0)`,
    })
    .from(schema.transactions)
    .where(
      and(
        eq(schema.transactions.userId, userId),
        eq(schema.transactions.type, type),
      ),
    );
  return rows[0]?.total ?? 0;
}

const statsShape = z.object({
  balance: z.number(),
  rate: z.number(),
  loanBalance: z.number(),
  totalBilled: z.number(),
  totalPaid: z.number(),
  balanceDue: z.number(),
  paxReady: z.number(),
  autoPaymentEnabled: z.boolean(),
  autoPaymentAmount: z.number(),
  entriesCount: z.number(),
  registrationsCount: z.number(),
  lastWork: z.string(),
});

async function computeStats(
  db: Db,
  user: UserRow,
): Promise<z.infer<typeof statsShape>> {
  const totalBilled = await sumTx(db, user.id, "bill");
  const totalPaid = await sumTx(db, user.id, "payment");
  const autoPaymentAmount = await sumTx(db, user.id, "auto_payment");
  const regs = await db
    .select()
    .from(schema.registrations)
    .where(eq(schema.registrations.userId, user.id));
  const entries = await db
    .select({ total: sql<number>`count(*)` })
    .from(schema.takamolEntries)
    .where(eq(schema.takamolEntries.userId, user.id));
  const claims = await db
    .select()
    .from(schema.workClaims)
    .where(eq(schema.workClaims.userId, user.id))
    .orderBy(desc(schema.workClaims.id))
    .limit(1);
  let lastWork = "No Choice Work yet";
  const claim = claims[0];
  if (claim) {
    const w = await db
      .select()
      .from(schema.works)
      .where(eq(schema.works.id, claim.workId))
      .limit(1);
    if (w[0]) lastWork = w[0].title;
  }
  return {
    balance: user.balance,
    rate: user.rate,
    loanBalance: user.loanBalance,
    totalBilled,
    totalPaid,
    balanceDue: Math.max(totalBilled - totalPaid, 0),
    paxReady: regs.filter((r) => r.status === "ready").length,
    autoPaymentEnabled: user.autoPaymentEnabled === 1,
    autoPaymentAmount,
    entriesCount: entries[0]?.total ?? 0,
    registrationsCount: regs.length,
    lastWork,
  };
}

const tokenArg = z.string().min(10).max(200);

// Menu keys an admin can show/hide for agents (Menu Manager / Roles page).
export const AGENT_MENU_KEYS = [
  "centers",
  "prices",
  "tutorial",
  "registration",
  "examBooking",
  "rescheduleBooking",
  "logs",
  "works",
  "bills",
  "payments",
  "transactions",
  "cards",
  "monitor",
  "sub",
];

async function getAgentMenus(db: Db): Promise<string[]> {
  const rows = await db
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.key, "agent_menus"))
    .limit(1);
  const raw = rows[0]?.value;
  if (!raw) return [...AGENT_MENU_KEYS];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      // Drop keys for menus that no longer exist (e.g. the old
      // Takamol Entry menu, moved inside Exam Booking 2026-12-13).
      const keys = parsed.filter(
        (k): k is string =>
          typeof k === "string" && AGENT_MENU_KEYS.includes(k),
      );
      // Reschedule Booking (separate page, restored 2026-12-19)
      // follows Exam Booking for menus saved before it existed.
      if (keys.includes("examBooking") && !keys.includes("rescheduleBooking"))
        keys.push("rescheduleBooking");
      // Sub Management (2026-12-15) follows the same rule: menus saved
      // before it existed have no "sub" key, which hid the whole Sub
      // Management section (sub agent add hoi ni). Show it unless the
      // admin has saved menus since (setAgentMenus writes the marker,
      // so an explicit untick after that is respected).
      if (!keys.includes("sub")) {
        const marker = await db
          .select()
          .from(schema.settings)
          .where(eq(schema.settings.key, "agent_menus_sub_seen"))
          .limit(1);
        if (!marker[0]) keys.push("sub");
      }
      return keys;
    }
  } catch {
    /* fall through to default */
  }
  return [...AGENT_MENU_KEYS];
}

// ---------- live SVP API (real Qiwa OTP) ----------
//
// The Qiwa login clone used to show an OTP step without ever sending a
// code — only Qiwa's own server sends the OTP, so nothing ever arrived.
// This section ports the proven secure-channel client from the SVP
// Booking Site (verified live 2026-12-02) so VEO really triggers the
// OTP: POST /svp-login {email, password} -> pending token (that step is
// what sends the OTP to the email), POST /svp-otp {otp, email} with the
// pending token as Bearer -> Bearer token.
//
//   base   https://svp-x8ph.onrender.com/api
//   origin https://svp-ochre.vercel.app (sent as Origin/Referer)
//   Every call travels over the API's encrypted secure channel: ECDH
//   P-256 handshake (POST /handshake) -> HKDF-SHA-256 (info
//   "sv-tk-session-v1") -> AES-GCM-256 key; bodies sent as {p, iv},
//   X-Session-Id header on every call. Plain requests are refused with
//   419 SESSION_REQUIRED, so a 419 resets the session, re-handshakes
//   and retries once — the same recovery the official frontend does.
//
// The candidate's Qiwa password is forwarded to the API at login and
// never stored or logged. The pending token and Bearer token live in
// the svp_sessions row for that VEO user, server-side only.

const SVP_API_BASE =
  process.env.SVP_API_BASE ?? "https://svp-x8ph.onrender.com/api";
const SVP_SITE_ORIGIN = "https://svp-ochre.vercel.app";
// The API runs on a free tier that sleeps; a cold start can take ~60s.
const SVP_API_TIMEOUT_MS = 95_000;

type SvpApiResult = { status: number; data: unknown };

function svpFindKey(data: unknown, keys: string[]): string | null {
  if (data === null || typeof data !== "object") return null;
  const obj = data as Record<string, unknown>;
  for (const k of keys) {
    const v = obj[k];
    if ((typeof v === "string" && v !== "") || typeof v === "number")
      return String(v);
  }
  for (const v of Object.values(obj)) {
    const r = svpFindKey(v, keys);
    if (r !== null) return r;
  }
  return null;
}

function svpMessage(data: unknown): string | null {
  const m = svpFindKey(data, ["message", "error", "msg"]);
  return m ? m.slice(0, 200) : null;
}

const SVP_REDACT_KEYS = /token|password|otp|secret|api[_-]?key|authorization/i;

function svpRedact(data: unknown, depth = 0): unknown {
  if (data === null || typeof data !== "object") {
    return typeof data === "string" && data.length > 200
      ? data.slice(0, 200) + "…"
      : data;
  }
  if (depth > 3) return "[…]";
  if (Array.isArray(data))
    return data.slice(0, 10).map((v) => svpRedact(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
    out[k] = SVP_REDACT_KEYS.test(k) ? "[redacted]" : svpRedact(v, depth + 1);
  }
  return out;
}

// Logs the raw API response (tokens/passwords redacted) so a failed
// login can be diagnosed from the server log. The API's own generic
// 500 text ("Something went wrong. Please try again.") says nothing
// about the cause — this log line is what shows the real status + body.
function svpLogApiFailure(where: string, r: SvpApiResult): void {
  try {
    const body = JSON.stringify(svpRedact(r.data)) ?? "?";
    console.error(`[svp] ${where} failed: status=${r.status} data=${body.slice(0, 1000)}`);
  } catch {
    // Logging must never break the login flow.
  }
}

// Turns an /svp-login answer into the message the operator sees.
// The API's own generic 500 text is never shown on its own — it is
// quoted inside a message that says what actually happened (the SVP
// server failed, no code was sent) and what to do instead.
function svpLoginFailureMessage(r: SvpApiResult): string {
  if (r.status === 401) {
    return "Wrong email or password — no code was sent. Check the email and password and try again.";
  }
  if (r.status === 0) {
    return "Could not reach the SVP server — it may still be waking up. Wait a moment and try again, or use Send OTP via Qiwa below.";
  }
  if (r.status === 419) {
    return "The SVP session expired before the code could be sent. Try signing in again, or use Send OTP via Qiwa below.";
  }
  if (r.status >= 500) {
    const apiSaid = svpMessage(r.data);
    return (
      `The SVP server itself failed while sending the code (error ${r.status}` +
      (apiSaid ? `: "${apiSaid}"` : "") +
      `). No code was sent. Use "Send OTP via Qiwa" below to get the code from the real Qiwa site instead.`
    );
  }
  return (
    svpMessage(r.data) ??
    `The SVP server answered ${r.status} and did not send a code. Try again, or use Send OTP via Qiwa below.`
  );
}

const SVP_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

type SvpSecureSession = { id: string; key: CryptoKey };

let svpSecureSession: SvpSecureSession | null = null;
let svpHandshakeInFlight: Promise<SvpSecureSession> | null = null;

function svpB64Encode(buf: ArrayBuffer | Uint8Array): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i] ?? 0);
  return btoa(s);
}

function svpB64Decode(s: string): Uint8Array {
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function svpDoHandshake(): Promise<SvpSecureSession> {
  const kp = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const pubRaw = await crypto.subtle.exportKey("raw", kp.publicKey);
  const res = await fetch(SVP_API_BASE + "/handshake", {
    method: "POST",
    headers: {
      Accept: "application/json, text/plain, */*",
      "Content-Type": "application/json",
      Origin: SVP_SITE_ORIGIN,
      Referer: SVP_SITE_ORIGIN + "/",
      "User-Agent": SVP_USER_AGENT,
    },
    body: JSON.stringify({ publicKey: svpB64Encode(pubRaw) }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`Handshake failed (${res.status})`);
  const j = (await res.json()) as { sessionId?: unknown; publicKey?: unknown };
  if (typeof j.sessionId !== "string" || typeof j.publicKey !== "string") {
    throw new Error("Handshake failed (unexpected response)");
  }
  const serverPub = await crypto.subtle.importKey(
    "raw",
    svpB64Decode(j.publicKey),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "ECDH", public: serverPub },
    kp.privateKey,
    256,
  );
  const hkdfKey = await crypto.subtle.importKey("raw", bits, "HKDF", false, [
    "deriveKey",
  ]);
  const key = await crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(0),
      info: new TextEncoder().encode("sv-tk-session-v1"),
    },
    hkdfKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  return { id: j.sessionId, key };
}

function svpEnsureSession(): Promise<SvpSecureSession> {
  if (svpSecureSession) return Promise.resolve(svpSecureSession);
  if (!svpHandshakeInFlight) {
    svpHandshakeInFlight = svpDoHandshake()
      .then((s) => {
        svpSecureSession = s;
        svpMarkUpstream({ status: 200, data: null });
        return s;
      })
      .finally(() => {
        svpHandshakeInFlight = null;
      });
  }
  return svpHandshakeInFlight;
}

function svpResetSession(): void {
  svpSecureSession = null;
}

async function svpEncryptBody(key: CryptoKey, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(text),
  );
  return JSON.stringify({ p: svpB64Encode(ct), iv: svpB64Encode(iv) });
}

async function svpDecryptData(key: CryptoKey, data: unknown): Promise<unknown> {
  if (
    data &&
    typeof data === "object" &&
    typeof (data as { p?: unknown }).p === "string" &&
    typeof (data as { iv?: unknown }).iv === "string"
  ) {
    const { p, iv } = data as { p: string; iv: string };
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: svpB64Decode(iv) },
      key,
      svpB64Decode(p),
    );
    return JSON.parse(new TextDecoder().decode(pt)) as unknown;
  }
  return data;
}

async function svpCallApiOnce(
  method: string,
  path: string,
  body: unknown = null,
  token: string | null = null,
  timeoutMs: number = SVP_API_TIMEOUT_MS,
): Promise<SvpApiResult> {
  const url = SVP_API_BASE + path;
  let session: SvpSecureSession;
  try {
    session = await svpEnsureSession();
  } catch (err) {
    return {
      status: 0,
      data: {
        error: `Could not open a secure session with the SVP server: ${
          err instanceof Error ? err.message : String(err)
        }`,
      },
    };
  }
  const headers: Record<string, string> = {
    Accept: "application/json, text/plain, */*",
    Origin: SVP_SITE_ORIGIN,
    Referer: SVP_SITE_ORIGIN + "/",
    "User-Agent": SVP_USER_AGENT,
    "X-Session-Id": session.id,
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload: string | undefined;
  if (body !== null) {
    headers["Content-Type"] = "application/json";
    try {
      payload = await svpEncryptBody(session.key, JSON.stringify(body));
    } catch {
      return {
        status: 0,
        data: { error: "Could not encrypt the request for the SVP server." },
      };
    }
  }
  try {
    const res = await fetch(url, {
      method,
      headers,
      body: payload,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
    try {
      data = await svpDecryptData(session.key, data);
    } catch {
      return {
        status: 419,
        data: { code: "SESSION_REQUIRED", message: "Session expired." },
      };
    }
    return { status: res.status, data };
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "TimeoutError";
    return {
      status: 0,
      data: {
        error: timedOut
          ? "The SVP server did not answer in time — it may still be waking up. Wait a moment and try again."
          : `Could not reach the SVP server: ${err instanceof Error ? err.message : String(err)}`,
      },
    };
  }
}

let svpLastUpstreamOkAt = 0;
let svpLastUpstreamStatus = 0;

function svpMarkUpstream(r: SvpApiResult): void {
  if (r.status > 0) {
    svpLastUpstreamOkAt = Date.now();
    svpLastUpstreamStatus = r.status;
  }
}

function svpUpstreamWarm(withinMs: number): boolean {
  return (
    svpLastUpstreamStatus > 0 &&
    Date.now() - svpLastUpstreamOkAt < withinMs
  );
}

async function svpCallApi(
  method: string,
  path: string,
  body: unknown = null,
  token: string | null = null,
  opts: { timeoutMs?: number; retryOnce?: boolean } = {},
): Promise<SvpApiResult> {
  const timeoutMs = opts.timeoutMs ?? SVP_API_TIMEOUT_MS;
  let r = await svpCallApiOnce(method, path, body, token, timeoutMs);
  svpMarkUpstream(r);
  if (r.status === 419) {
    svpResetSession();
    r = await svpCallApiOnce(method, path, body, token, timeoutMs);
    svpMarkUpstream(r);
  }
  if (opts.retryOnce && r.status === 0) {
    await svpWakeApi().catch(() => undefined);
    r = await svpCallApiOnce(method, path, body, token, timeoutMs);
    svpMarkUpstream(r);
  }
  return r;
}

async function svpWakeApi(): Promise<SvpApiResult> {
  if (svpSecureSession && svpUpstreamWarm(30_000)) {
    return { status: svpLastUpstreamStatus, data: { warm: true } };
  }
  try {
    await svpEnsureSession();
    return { status: 200, data: { warm: true } };
  } catch (err) {
    return {
      status: 0,
      data: { error: err instanceof Error ? err.message : String(err) },
    };
  }
}

async function svpEnsureWarmBeforeAuth(): Promise<void> {
  if (svpUpstreamWarm(60_000)) return;
  await svpWakeApi().catch(() => undefined);
}

type SvpSessionRow = typeof schema.svpSessions.$inferSelect;

async function svpLoadSession(
  ctx: Ctx,
  userId: number,
): Promise<SvpSessionRow | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.svpSessions)
    .where(eq(schema.svpSessions.userId, userId))
    .limit(1);
  return rows[0] ?? null;
}

async function svpSaveSession(
  ctx: Ctx,
  userId: number,
  patch: Partial<
    Pick<SvpSessionRow, "pendingToken" | "token" | "loginEmail">
  >,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  const existing = await svpLoadSession(ctx, userId);
  const values = {
    userId,
    pendingToken:
      patch.pendingToken !== undefined
        ? patch.pendingToken
        : (existing?.pendingToken ?? null),
    token:
      patch.token !== undefined ? patch.token : (existing?.token ?? null),
    loginEmail:
      patch.loginEmail !== undefined
        ? patch.loginEmail
        : (existing?.loginEmail ?? null),
    updatedAt: new Date(),
  };
  if (existing) {
    await db
      .update(schema.svpSessions)
      .set(values)
      .where(eq(schema.svpSessions.userId, userId));
  } else {
    await db.insert(schema.svpSessions).values(values);
  }
}

// ---------- real Qiwa login API (svp-international-api.pacc.sa) ----------
//
// Decoded from the main Qiwa site's own JS bundles and verified live
// 2026-12-05 (Vue 2 + Vite SPA). This is Qiwa's OWN login API — unlike
// the SVP panel API it knows real Qiwa labor accounts, so it is tried
// FIRST for labor login; the SVP panel stays as fallback.
//
//   base   https://svp-international-api.pacc.sa/api/v1
//   login  POST /sessions/login {user:{login, password, otp_method:"email", fe_app:"legislator"}}
//          -> success = OTP step (120s timer); that call sends the code
//   otp    POST /sessions/otp  {user:{login, password, otp_attempt, fe_app:"legislator", otp_method:"email"}}
//          -> {data:{user:{...}}, access_payload:{access:"<Bearer>", access_expires_at:...}}
//   resend POST /sessions/resend_otp {user:{fe_app, password, login, otp_method:"email"}}
//   user   GET  /auth/user, refresh GET /auth/refresh, logout POST /auth/logout
//   Every call sends Cache-Control: no-cache, Pragma: no-cache, locale=en.
//
// CORS blocks browser-direct calls from VEO, so ALL of this runs
// server-side here — the client never touches this API.
//
// reCAPTCHA: the token is minted by Google's widget bound to Qiwa's
// sitekey/domain and cannot be minted by VEO, so login is tried WITHOUT
// recaptcha_response first. If the API answers with a recaptcha error,
// the client is told plainly and falls back to the manual flow (solve
// the captcha on the real Qiwa site, then enter the code here).

const QIWA_API_BASE =
  process.env.QIWA_API_BASE ?? "https://svp-international-api.pacc.sa/api/v1";
const QIWA_API_TIMEOUT_MS = 30_000;
const QIWA_OTP_TTL_MS = 120_000;

type QiwaApiResult = { status: number; data: unknown };

function qiwaFindRecaptcha(data: unknown, depth = 0): boolean {
  if (data === null || typeof data !== "object" || depth > 4) return false;
  if (Array.isArray(data))
    return data.some((v) => qiwaFindRecaptcha(v, depth + 1));
  for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
    if (/recaptcha/i.test(k)) return true;
    if (typeof v === "string" && /recaptcha/i.test(v)) return true;
    if (qiwaFindRecaptcha(v, depth + 1)) return true;
  }
  return false;
}

// access_payload.access is the documented shape — check it first so a
// stray "access" string elsewhere in the response cannot win.
function qiwaFindAccess(data: unknown, depth = 0): string | null {
  if (data === null || typeof data !== "object" || depth > 4) return null;
  if (Array.isArray(data)) {
    for (const v of data) {
      const r = qiwaFindAccess(v, depth + 1);
      if (r) return r;
    }
    return null;
  }
  const obj = data as Record<string, unknown>;
  const ap = obj.access_payload;
  if (
    ap &&
    typeof ap === "object" &&
    typeof (ap as Record<string, unknown>).access === "string"
  ) {
    return (ap as Record<string, unknown>).access as string;
  }
  for (const [k, v] of Object.entries(obj)) {
    if (
      (k === "access" || k === "access_token" || k === "token") &&
      typeof v === "string" &&
      v.length > 10
    )
      return v;
  }
  for (const v of Object.values(obj)) {
    const r = qiwaFindAccess(v, depth + 1);
    if (r) return r;
  }
  return null;
}

function qiwaLogApiFailure(where: string, r: QiwaApiResult): void {
  try {
    const body = JSON.stringify(svpRedact(r.data)) ?? "?";
    console.error(
      `[qiwa] ${where} failed: status=${r.status} data=${body.slice(0, 1000)}`,
    );
  } catch {
    // Logging must never break the login flow.
  }
}

async function qiwaCallApi(
  method: string,
  path: string,
  body: unknown = null,
  token: string | null = null,
): Promise<QiwaApiResult> {
  // locale=en goes on with & when the path already carries a query string
  // (the occupations probe uses ?per_page=1).
  const sep = path.includes("?") ? "&" : "?";
  const url = `${QIWA_API_BASE}${path}${sep}locale=en`;
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
    "User-Agent": SVP_USER_AGENT,
  };
  // PACC answers GETs that carry a Content-Type with 529 "something
  // went wrong" (verified live 2026-12-06: same GET returns a real 401
  // without it). Pacco's own code sends Content-Type on POSTs only.
  if (body !== null) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const res = await fetch(url, {
      method,
      headers,
      body: body === null ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(QIWA_API_TIMEOUT_MS),
    });
    const text = await res.text();
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
    return { status: res.status, data };
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "TimeoutError";
    return {
      status: 0,
      data: {
        error: timedOut
          ? "Qiwa did not answer in time. Try again."
          : `Could not reach Qiwa: ${err instanceof Error ? err.message : String(err)}`,
      },
    };
  }
}

function qiwaRealLoginFailureMessage(r: QiwaApiResult): {
  message: string;
  recaptchaRequired: boolean;
} {
  if (qiwaFindRecaptcha(r.data)) {
    return {
      recaptchaRequired: true,
      message:
        "Qiwa asked for the reCAPTCHA check, which can only be solved on the real Qiwa site. Use “Get the code from the real Qiwa site” below to log in there, then enter the code here.",
    };
  }
  if (r.status === 401) {
    return {
      recaptchaRequired: false,
      message:
        "Wrong email or password — no code was sent. Check the email and password and try again.",
    };
  }
  if (r.status === 429) {
    return {
      recaptchaRequired: false,
      message:
        "Too many login attempts — Qiwa is blocking new codes for a while. Wait a few minutes and try again, or get a code from the real Qiwa site.",
    };
  }
  if (r.status === 0) {
    return {
      recaptchaRequired: false,
      message:
        "Could not reach Qiwa. Try again, or use Send OTP via Qiwa below.",
    };
  }
  if (r.status >= 500) {
    return {
      recaptchaRequired: false,
      message: `Qiwa itself failed while sending the code (error ${r.status}). No code was sent. Try again, or use Send OTP via Qiwa below.`,
    };
  }
  return {
    recaptchaRequired: false,
    message:
      svpMessage(r.data) ??
      `Qiwa answered ${r.status} and did not send a code. Try again.`,
  };
}

type QiwaRealSessionRow = typeof schema.qiwaRealSessions.$inferSelect;

async function qiwaRealLoadSession(
  ctx: Ctx,
  userId: number,
): Promise<QiwaRealSessionRow | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.qiwaRealSessions)
    .where(eq(schema.qiwaRealSessions.userId, userId))
    .limit(1);
  return rows[0] ?? null;
}

async function qiwaRealSaveSession(
  ctx: Ctx,
  userId: number,
  patch: Partial<
    Pick<
      QiwaRealSessionRow,
      "loginEmail" | "loginPassword" | "token" | "role" | "expiresAt"
    >
  >,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  const existing = await qiwaRealLoadSession(ctx, userId);
  const values = {
    userId,
    loginEmail:
      patch.loginEmail !== undefined
        ? patch.loginEmail
        : (existing?.loginEmail ?? null),
    loginPassword:
      patch.loginPassword !== undefined
        ? patch.loginPassword
        : (existing?.loginPassword ?? null),
    token:
      patch.token !== undefined ? patch.token : (existing?.token ?? null),
    role: patch.role !== undefined ? patch.role : (existing?.role ?? "labor"),
    expiresAt:
      patch.expiresAt !== undefined
        ? patch.expiresAt
        : (existing?.expiresAt ?? null),
    updatedAt: new Date(),
  };
  if (existing) {
    await db
      .update(schema.qiwaRealSessions)
      .set(values)
      .where(eq(schema.qiwaRealSessions.userId, userId));
  } else {
    await db.insert(schema.qiwaRealSessions).values(values);
  }
}

async function qiwaRealClearSession(ctx: Ctx, userId: number): Promise<void> {
  const db = ctx.db<typeof schema>();
  await db
    .delete(schema.qiwaRealSessions)
    .where(eq(schema.qiwaRealSessions.userId, userId));
}

function qiwaRealUserBody(
  s: QiwaRealSessionRow,
  extra: Record<string, string>,
): { user: Record<string, string> } {
  return {
    user: {
      login: s.loginEmail ?? "",
      password: s.loginPassword ?? "",
      fe_app: "legislator",
      otp_method: "email",
      ...(s.role === "assessor" ? { role: "assessor" } : {}),
      ...extra,
    },
  };
}

// ---------- Pacco Qiwa credentials (Pacco Flow A + B) ----------
//
// Pacco's own Qiwa login system, ported server-side, exactly as it runs
// in the Pacco Laravel project (ExternalApiController + CredentialController):
//
//   Flow A — add a credential: POST /sessions/login {user:{login, password,
//     otp_method:"email"}} sends the OTP, POST /sessions/otp
//     {user:{login, password, otp_attempt}} verifies it and returns the
//     Bearer token (access / access_payload.access / token), which is
//     saved on a qiwa_credentials row together with the password.
//   Flow B — reboot an expired credential: the saved password is
//     decrypted and POST /sessions/login is called again for a fresh OTP.
//   Flow C — DakBox auto-OTP: for @dakbox.net mailboxes the code is read
//     from the inbox (POST dakbox.net/get_messages) instead of typed.
//
// Differences from the existing qiwaRealLogin path, kept on purpose:
// Pacco sends NO fe_app and NO recaptcha_response, and it DOES send the
// `x-tenant-name: svp-international` header. There is no /auth/refresh
// and no /sessions/resend_otp anywhere in Pacco — a dead token is
// renewed by a full re-login, and "resend" is a fresh /sessions/login.
//
// Passwords are AES-GCM encrypted with a server key (env QIWA_CRED_KEY,
// base64 32 bytes, or a key generated once and kept in the settings
// table). Tokens are stored in plain text, like Pacco. Nothing secret
// is ever returned to the client or written to the logs.

const PACCO_API_TIMEOUT_MS = 120_000;
const PACCO_TENANT = "svp-international";

type PaccoApiResult = { status: number; data: unknown };

async function paccoCallApi(
  method: string,
  path: string,
  body: unknown = null,
  token: string | null = null,
  options?: { retries?: number; timeoutMs?: number },
): Promise<PaccoApiResult> {
  // locale=en goes on with & when the path already carries a query string
  // (the occupations probe uses ?per_page=1).
  const sep = path.includes("?") ? "&" : "?";
  const url = `${QIWA_API_BASE}${path}${sep}locale=en`;
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
    "User-Agent": SVP_USER_AGENT,
    "x-tenant-name": PACCO_TENANT,
  };
  // See qiwaCallApi above: Content-Type on a GET makes PACC answer 529.
  if (body !== null) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  // Pacco retries 3x with a 1s gap on connection failures (not on HTTP
  // answers) — same here, so a dropped connection does not fail a login.
  let last: PaccoApiResult = {
    status: 0,
    data: { error: "Could not reach Qiwa." },
  };
  const attempts = Math.max(1, (options?.retries ?? 2) + 1);
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1000));
    try {
      const res = await fetch(url, {
        method,
        headers,
        body: body === null ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(options?.timeoutMs ?? PACCO_API_TIMEOUT_MS),
      });
      const text = await res.text();
      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch {
        data = { raw: text };
      }
      return { status: res.status, data };
    } catch (err) {
      const timedOut = err instanceof Error && err.name === "TimeoutError";
      last = {
        status: 0,
        data: {
          error: timedOut
            ? "Qiwa did not answer in time. Try again."
            : `Could not reach Qiwa: ${err instanceof Error ? err.message : String(err)}`,
        },
      };
    }
  }
  return last;
}

function paccoLogApiFailure(where: string, r: PaccoApiResult): void {
  qiwaLogApiFailure(where, r);
}

// JWT payloads are base64url, not plain base64 — atob() alone chokes on
// the '-' / '_' characters and the missing padding.
function paccoB64UrlDecode(s: string): Uint8Array {
  const padded = s.replace(/-/g, "+").replace(/_/g, "/");
  return svpB64Decode(padded + "=".repeat((4 - (padded.length % 4)) % 4));
}

// Expiry of a PACC Bearer token, read from its JWT `exp` claim
// (milliseconds since epoch), like Pacco's Credential::isTokenExpired.
function paccoTokenExp(token: string): number | null {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return null;
    const payloadPart = parts[1];
    if (!payloadPart) return null;
    const payload = JSON.parse(
      new TextDecoder().decode(paccoB64UrlDecode(payloadPart)),
    ) as { exp?: unknown };
    return typeof payload.exp === "number" ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

function paccoToArrayBuffer(u: Uint8Array): ArrayBuffer {
  return u.buffer.slice(
    u.byteOffset,
    u.byteOffset + u.byteLength,
  ) as ArrayBuffer;
}

async function paccoCredKey(ctx: Ctx): Promise<CryptoKey> {
  const envKey = process.env.QIWA_CRED_KEY;
  if (envKey) {
    try {
      const raw = Buffer.from(envKey, "base64");
      if (raw.length === 32) {
        return await crypto.subtle.importKey(
          "raw",
          paccoToArrayBuffer(raw),
          "AES-GCM",
          false,
          ["encrypt", "decrypt"],
        );
      }
    } catch {
      // Fall through to the stored key below.
    }
  }
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.settings)
    .where(eq(schema.settings.key, "qiwa_cred_key"))
    .limit(1);
  let b64 = rows[0]?.value;
  if (!b64) {
    const raw = new Uint8Array(32);
    crypto.getRandomValues(raw);
    b64 = Buffer.from(raw).toString("base64");
    await db.insert(schema.settings).values({ key: "qiwa_cred_key", value: b64 });
  }
  const raw = Buffer.from(b64, "base64");
  return await crypto.subtle.importKey(
    "raw",
    paccoToArrayBuffer(raw),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}

async function paccoEncryptPassword(
  key: CryptoKey,
  plain: string,
): Promise<string> {
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plain),
  );
  return `v1:${svpB64Encode(iv)}:${svpB64Encode(ct)}`;
}

async function paccoDecryptPassword(
  key: CryptoKey,
  enc: string,
): Promise<string | null> {
  try {
    const parts = enc.split(":");
    if (parts.length !== 3 || parts[0] !== "v1") return null;
    const ivB64 = parts[1];
    const ctB64 = parts[2];
    if (!ivB64 || !ctB64) return null;
    const iv = svpB64Decode(ivB64);
    const ct = svpB64Decode(ctB64);
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      paccoToArrayBuffer(ct),
    );
    return new TextDecoder().decode(pt);
  } catch {
    return null;
  }
}

type QiwaCredentialRow = typeof schema.qiwaCredentials.$inferSelect;
type PaccoPendingRow = typeof schema.paccoPendingLogins.$inferSelect;

function paccoCredentialStatus(r: QiwaCredentialRow): "Active" | "Expired" {
  if (!r.token) return "Expired";
  const expMs = r.tokenExpiresAt
    ? r.tokenExpiresAt.getTime()
    : paccoTokenExp(r.token);
  if (expMs !== null && expMs < Date.now()) return "Expired";
  return r.status;
}

function paccoCredentialPublic(r: QiwaCredentialRow) {
  return {
    id: r.id,
    email: r.email,
    name: r.name,
    passportNo: r.passportNo,
    phone: r.phone,
    passportUrl: r.passportUrl,
    photoUrl: r.photoUrl,
    status: paccoCredentialStatus(r),
    lastLoginAt: r.lastLoginAt ? r.lastLoginAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
  };
}

async function paccoLoadCredential(
  ctx: Ctx,
  userId: number,
  id: number,
): Promise<QiwaCredentialRow | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.qiwaCredentials)
    .where(
      and(
        eq(schema.qiwaCredentials.id, id),
        eq(schema.qiwaCredentials.userId, userId),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

// Upsert by (user_id, email): a re-login for an already-saved email
// refreshes its token instead of creating a duplicate row.
async function paccoSaveCredential(
  ctx: Ctx,
  userId: number,
  email: string,
  passwordEnc: string,
  token: string,
  profile: {
    name: string;
    passportNo: string;
    phone: string;
    passportUrl: string;
    photoUrl: string;
  } | null,
): Promise<QiwaCredentialRow> {
  const db = ctx.db<typeof schema>();
  const normalizedEmail = email.trim().toLowerCase();
  const userCreds = await db
    .select()
    .from(schema.qiwaCredentials)
    .where(eq(schema.qiwaCredentials.userId, userId));
  const existing = userCreds.filter(
    (r) =>
      r.email.trim().toLowerCase() === normalizedEmail ||
      candidateIdentityMatches(r, { email: normalizedEmail, passportNo: profile?.passportNo }),
  );
  const values = {
    passwordEnc,
    token,
    status: "Active" as const,
    name: profile?.name || existing[0]?.name || "",
    passportNo: profile?.passportNo || existing[0]?.passportNo || "",
    phone: profile?.phone || existing[0]?.phone || "",
    passportUrl: profile?.passportUrl || existing[0]?.passportUrl || "",
    photoUrl: profile?.photoUrl || existing[0]?.photoUrl || "",
    tokenExpiresAt:
      paccoTokenExp(token) !== null
        ? new Date(paccoTokenExp(token) as number)
        : null,
    lastLoginAt: new Date(),
  };
  if (existing[0]) {
    await db
      .update(schema.qiwaCredentials)
      .set(values)
      .where(eq(schema.qiwaCredentials.id, existing[0].id));
    return { ...existing[0], ...values };
  }
  const inserted = await db
    .insert(schema.qiwaCredentials)
    .values({ userId, email: normalizedEmail, ...values })
    .returning();
  const row = inserted[0];
  if (!row) throw new Error("Could not save the credential. Try again.");
  return row;
}

async function paccoLoadPending(
  ctx: Ctx,
  userId: number,
): Promise<PaccoPendingRow | null> {
  const db = ctx.db<typeof schema>();
  const rows = await db
    .select()
    .from(schema.paccoPendingLogins)
    .where(eq(schema.paccoPendingLogins.userId, userId))
    .limit(1);
  return rows[0] ?? null;
}

async function paccoSavePending(
  ctx: Ctx,
  userId: number,
  email: string,
  passwordEnc: string,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  const existing = await paccoLoadPending(ctx, userId);
  const values = {
    email,
    passwordEnc,
    expiresAt: Date.now() + QIWA_OTP_TTL_MS,
    createdAt: new Date(),
  };
  if (existing) {
    await db
      .update(schema.paccoPendingLogins)
      .set(values)
      .where(eq(schema.paccoPendingLogins.userId, userId));
  } else {
    await db.insert(schema.paccoPendingLogins).values({ userId, ...values });
  }
}

async function paccoClearPending(ctx: Ctx, userId: number): Promise<void> {
  const db = ctx.db<typeof schema>();
  await db
    .delete(schema.paccoPendingLogins)
    .where(eq(schema.paccoPendingLogins.userId, userId));
}

// Profile sync after a successful login — failures only logged, never
// fatal, exactly like Pacco's Credential::refreshProfile try/catch.
async function paccoRefreshProfile(
  token: string,
): Promise<{
  name: string;
  passportNo: string;
  phone: string;
  passportUrl: string;
  photoUrl: string;
} | null> {
  try {
    const r = await paccoCallApi(
      "GET",
      "/individual_labor_space/profile",
      null,
      token,
    );
    if (r.status < 200 || r.status >= 300) return null;
    const d = r.data as Record<string, unknown>;
    return {
      name: typeof d.full_name === "string" ? d.full_name : "",
      passportNo:
        typeof d.passport_number === "string" ? d.passport_number : "",
      phone: typeof d.phone_number === "string" ? d.phone_number : "",
      // Same profile response Pacco reads: passport_url +
      // personal_photo_url. Stored as URLs only; never fetched here.
      passportUrl: typeof d.passport_url === "string" ? d.passport_url : "",
      photoUrl:
        typeof d.personal_photo_url === "string"
          ? d.personal_photo_url
          : "",
    };
  } catch {
    return null;
  }
}

// ---------- DakBox auto-OTP (Pacco Flow C) ----------
//
// Pacco's fetchOtpFromDakBox, ported: the CSRF `_token` is scraped from
// the DakBox homepage (it is not a stored secret), then
// POST dakbox.net/get_messages {_token, mailbox} returns the inbox; the
// PACC "Two-Factor" mail holds the 6-digit code. Up to 12 tries, 5s
// apart. Only works for @dakbox.net mailboxes — DakBox can only read
// its own inbox.

async function paccoDakBoxToken(): Promise<string | null> {
  try {
    const res = await fetch("https://dakbox.net/", {
      headers: {
        "User-Agent": SVP_USER_AGENT,
        Accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const m =
      html.match(/name=["']_token["']\s+value=["']([^"']+)/) ??
      html.match(/_token["']?\s*[:=]\s*["']([^"']+)/);
    return m?.[1] ?? null;
  } catch {
    return null;
  }
}

async function paccoDakBoxOtp(email: string): Promise<string | null> {
  let token = await paccoDakBoxToken();
  for (let attempt = 0; attempt < 12; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 5000));
    if (!token) token = await paccoDakBoxToken();
    if (!token) continue;
    try {
      const res = await fetch("https://dakbox.net/get_messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": SVP_USER_AGENT,
          Referer: "https://dakbox.net/",
        },
        body: JSON.stringify({ _token: token, mailbox: email }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) {
        token = null; // stale token — scrape a fresh one next round
        continue;
      }
      const data = (await res.json()) as {
        status?: boolean;
        messages?: Array<{
          from_email?: string;
          subject?: string;
          body?: string;
          preview?: string;
          content?: string;
        }>;
      };
      if (!data.status) {
        token = null;
        continue;
      }
      for (const msg of data.messages ?? []) {
        const from = msg.from_email ?? "";
        const subject = msg.subject ?? "";
        const isPacc =
          from.toLowerCase().includes("pacc.sa") ||
          /two-factor/i.test(subject) ||
          /verification/i.test(subject) ||
          subject.includes("رمز التحقق");
        if (!isPacc) continue;
        const plain = (msg.body ?? msg.preview ?? msg.content ?? "").replace(
          /<[^>]*>/g,
          " ",
        );
        const m =
          plain.match(/\b(\d{6})\b/) ?? plain.match(/\b(\d{4,6})\b/);
        if (m?.[1]) return m[1];
      }
    } catch {
      // Network hiccup — try again next round.
    }
  }
  return null;
}

// ---------- exam booking flow (Pacco) ----------
//
// Step order: credential -> occupation -> city -> date -> language ->
// test center -> session -> review/reserve. Centre/session resolution
// is rebuilt from the uploaded zip's live paths only; see the centre/
// session resolution core below for the exact order and dead paths
// deliberately excluded. All PACC calls are server-side with the
// operator's own saved credential, x-tenant-name: svp-international,
// locale=en, and no Content-Type on GET.
//
// POST /payments is ported only as Pacco's fetchTestCenterViaPayment
// centre reveal: it creates a payment/checkout object, then GET
// /payments/{id} is read. VEO does not render a checkout widget, enter
// a card, or charge anything.

type PaccObj = Record<string, unknown>;

function paccObj(v: unknown): PaccObj | null {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as PaccObj)
    : null;
}

function paccStr(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

// Ids from the Rails API are usually INTEGERS, not strings — paccStr
// returns null for a number, so every numeric id read as "missing".
// That is what broke the load-balancer assign live: Qiwa's temporary
// reservation returns the assigned exam_session_id as a number, and
// the assigned session itself carries a numeric id, so the assign
// dropped the id it was given and reported "did not assign a
// session" even though the hold was created (and burned). Pacco (PHP)
// never noticed because it is type-agnostic. Ids accept a finite
// integer or a non-empty string; names, dates and other text still
// go through paccStr.
function paccIdStr(v: unknown): string | null {
  if (typeof v === "number" && Number.isInteger(v)) return String(v);
  if (typeof v === "string" && v.length > 0) return v;
  return null;
}

function paccNum(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v)))
    return Number(v);
  return null;
}

function paccArr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

// Error text from a PACC error body, exactly like the live site's
// getServerErrors (BookingAppointment): it joins EVERY string under
// `errors`, whatever the keys are — not just errors.reservation.
// Falls back to message | error, then to an honest "no reason" line.
// The old version only read errors.reservation, so a 422 like
// {errors:{exam_session_id:[...]}} surfaced as the generic
// "Qiwa gave no reason".
function paccSafeUpstreamText(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9._~+\/-]+/gi, "Bearer [removed]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email removed]")
    .replace(/\b[A-Z]\d{8}\b/g, "[passport removed]")
    .replace(/\+?\d[\d\s-]{9,}\d/g, "[number removed]")
    .slice(0, 300)
    .trim();
}

function paccBookingMessage(data: unknown): string {
  const o = paccObj(data);
  if (!o) return "Qiwa did not answer clearly. Try again.";
  const m = paccStr(o.message) ?? paccStr(o.error);
  if (m) return paccSafeUpstreamText(m);
  const parts: string[] = [];
  const walk = (v: unknown): void => {
    if (typeof v === "string" && v.trim() !== "") parts.push(v.trim());
    else if (Array.isArray(v)) v.forEach(walk);
    else if (typeof v === "object" && v !== null)
      Object.values(v as Record<string, unknown>).forEach(walk);
  };
  walk(o.errors);
  const joined = parts.join(" ").trim();
  if (joined) return paccSafeUpstreamText(joined);
  const raw = paccStr(o.raw);
  if (raw) return paccSafeUpstreamText(raw);
  return "Qiwa gave no reason — try again.";
}

// Paginated GET of /individual_labor_space/exam_sessions, like Pacco's
// getCities/getAvailableDates/getSessions (per_page 100, next page while
// a full page comes back). Capped at 10 pages (1,000 sessions) so one
// slow occupation cannot hang the server.
async function paccoFetchSessions(
  token: string,
  params: Record<string, string | number>,
  opts?: { maxPages?: number; maxSessions?: number },
): Promise<PaccObj[]> {
  const all: PaccObj[] = [];
  const maxPages = opts?.maxPages ?? 10;
  const maxSessions = opts?.maxSessions ?? Number.POSITIVE_INFINITY;
  let page = 1;
  while (page <= maxPages && all.length < maxSessions) {
    const qs = new URLSearchParams({
      ...Object.fromEntries(
        Object.entries(params).map(([k, v]) => [k, String(v)]),
      ),
      per_page: "100",
      page: String(page),
      locale: "en",
    }).toString();
    const r = await paccoCallApi(
      "GET",
      `/individual_labor_space/exam_sessions?${qs}`,
      null,
      token,
    );
    if (r.status < 200 || r.status >= 300) {
      // A 404 here means "no sessions for these filters" (the live
      // site shows its no-sessions note for such dates instead of an
      // error) — return what was collected so far instead of throwing
      // and blanking the step. Any other failure still throws.
      if (r.status === 404) return all;
      if (all.length > 0) break;
      throw new Error(
        r.status === 401 || r.status === 403
          ? "This Qiwa token is expired — reboot the credential for a fresh code."
          : `Qiwa answered ${r.status}. ${paccBookingMessage(r.data)}`,
      );
    }
    const sessions = paccArr(paccObj(r.data)?.exam_sessions);
    const seenIds = new Set(all.map((o) => paccIdStr(o.id)).filter(Boolean));
    let added = 0;
    for (const s of sessions) {
      const o = paccObj(s);
      if (!o) continue;
      const id = paccIdStr(o.id);
      if (id && seenIds.has(id)) continue;
      if (id) seenIds.add(id);
      all.push(o);
      added++;
    }
    // Qiwa may cap per_page below 100: a short page is not proof
    // of the last page. Page until the pagination block says
    // done, a page is empty, or a page adds no new session ids.
    if (added === 0) break;
    if (!sessionsPageHasMore({ data: r.data, page, returned: sessions.length, uniqueSoFar: all.length })) break;
    page++;
  }
  return all.slice(0, maxSessions);
}

// Dated exam_sessions with filter-shape fallback. Live 2026-12-13
// (Water Tanks Cleaner / Feni): the full Pacco shape
// (category_id+city+exam_date+methodology+country_id) answered
// "Invalid input", while the bare shape (category_id+city+exam_date,
// the centres call's first attempt) answered placeholder sessions.
// The sessions action threw, the client never learned this was a
// load-balancer country, the probe resolver never ran, and the step
// showed two red errors with no centres. One rejected filter must
// not blank the flow when a reduced shape answers: try full, then
// drop methodology, then drop country_id, then bare. Auth failures
// rethrow immediately (a reduced shape cannot fix a dead token).
// The diagnostic names the rejected shape and Qiwa's real message.
async function paccoFetchSessionsResilient(
  token: string,
  params: Record<string, string | number>,
  opts?: { maxPages?: number; maxSessions?: number; retryEmpty?: boolean },
): Promise<{ sessions: PaccObj[]; diagnostic: string | null }> {
  const shapes: { label: string; params: Record<string, string | number> }[] =
    [{ label: "full filters", params }];
  if ("methodology" in params) {
    const p = { ...params };
    delete p.methodology;
    shapes.push({ label: "no methodology", params: p });
  }
  if ("country_id" in params) {
    const p = { ...params };
    delete p.country_id;
    shapes.push({ label: "no country_id", params: p });
  }
  if ("methodology" in params && "country_id" in params) {
    const p = { ...params };
    delete p.methodology;
    delete p.country_id;
    shapes.push({ label: "bare category/city/date", params: p });
  }
  let firstError: string | null = null;
  for (let i = 0; i < shapes.length; i++) {
    const shape = shapes[i]!;
    try {
      const sessions = await paccoFetchSessions(token, shape.params, opts);
      if (
        sessions.length === 0 &&
        opts?.retryEmpty &&
        i < shapes.length - 1
      ) {
        if (!firstError)
          firstError = "the full session filters returned no sessions";
        continue;
      }
      return {
        sessions,
        diagnostic:
          i === 0
            ? null
            : `Qiwa rejected ${firstError ?? "the full session filters"}; sessions loaded with reduced filters (${shape.label}). Centre/time/seats still come from the session data or probe resolution, never from the filters.`,
      };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Qiwa did not answer.";
      if (/token is expired/i.test(msg) || i === shapes.length - 1) throw e;
      if (!firstError) firstError = msg;
    }
  }
  return { sessions: [], diagnostic: null };
}

// ---------- Prometric (non-targeted) booking flow, from the live site ----------
// The live site branches on the country's `targeted` flag
// (BookingAppointment: selectedCountry = country lookup by country_id).
// Non-targeted countries (Bangladesh) book Prometric slots, NOT
// exam_sessions directly:
//   1. GET prometric_scheduling/sites_availabilities
//      {prometric_code, city, start_date, end_date, country_id?}
//      -> {sites: [{site_id, test_center: {name, address:
//      {locality, formattedAddress}}, available_dates}], exam_id}
//   2. GET prometric_scheduling/slots_availabilities
//      {site_ids[], exam_id, start_date, end_date}
//      -> [{site_id, slots: [{id, startDateTime, duration, ...}]}]
//      Slots are merged with the sites list by site_id (live
//      getSortedSlots): site_name / site_city / site_address come from
//      the site, never from the slot itself.
//   3. POST prometric_scheduling/slots_availabilities
//      {slot_id, site_id} -> slot hold {id} (createSlotHold, on moving
//      from the session step to the summary step; no hold id = no seats)
//   4. POST /individual_labor_space/temporary_seats
//      {exam_session_id: holdId, country_id, category_id}
//      -> temporary reservation {expired_at} (BookingSummary on mount)
//   5. POST exam_reservations
//      {exam_session_id: examId, occupation_id, language_code,
//       site_id, site_city, hold_id, duration, start_at, country_id}
// Targeted countries skip 1-3 and send exam_session_id = the selected
// session's id with hold_id null (plus the same temporary reservation).

// Country flags, cached 10 minutes per country (the flags are the same
// for every user). Null when the lookup fails — callers fall back to
// shape detection instead of guessing.
const paccoCountryCache = new Map<
  number,
  { at: number; value: { targeted: boolean; loadBalancer: boolean } | null }
>();

async function paccoFetchCountry(
  token: string,
  countryId: number,
): Promise<{ targeted: boolean; loadBalancer: boolean } | null> {
  const cached = paccoCountryCache.get(countryId);
  if (cached && Date.now() - cached.at < 10 * 60_000) return cached.value;
  let value: { targeted: boolean; loadBalancer: boolean } | null = null;
  try {
    const r = await paccoCallApi(
      "GET",
      `/individual_labor_space/countries/${countryId}`,
      null,
      token,
    );
    if (r.status >= 200 && r.status < 300) {
      const data = paccObj(r.data);
      const c = paccObj(data?.country) ?? data;
      if (c && typeof c.targeted === "boolean") {
        value = {
          targeted: c.targeted,
          loadBalancer: c.load_balancer === true,
        };
      }
    }
  } catch {
    value = null;
  }
  paccoCountryCache.set(countryId, { at: Date.now(), value });
  return value;
}

// Prometric sites + exam id for one city + date range (live
// fetchSessionDates / refreshSitesForDate). Returns empty sites (not
// an error) when the endpoint answers empty, so callers can fall back
// to the exam_sessions path.
async function paccoFetchPrometricSites(
  token: string,
  args: {
    prometricCode: string;
    city: string;
    startDate: string;
    endDate: string;
    countryId?: number | null;
  },
): Promise<{ sites: PaccObj[]; examId: string | null }> {
  const qs = new URLSearchParams({
    prometric_code: args.prometricCode,
    city: args.city,
    start_date: args.startDate,
    end_date: args.endDate,
  });
  if (args.countryId !== null && args.countryId !== undefined) {
    qs.set("country_id", String(args.countryId));
  }
  const r = await paccoCallApi(
    "GET",
    `/individual_labor_space/prometric_scheduling/sites_availabilities?${qs.toString()}`,
    null,
    token,
  );
  if (r.status < 200 || r.status >= 300) {
    throw new Error(
      r.status === 401 || r.status === 403
        ? "This Qiwa token is expired — reboot the credential for a fresh code."
        : `Qiwa answered ${r.status}. ${paccBookingMessage(r.data)}`,
    );
  }
  const data = paccObj(r.data) ?? {};
  const sites = paccArr(data.sites)
    .map((s) => paccObj(s))
    .filter((s): s is PaccObj => s !== null);
  return { sites, examId: paccIdStr(data.exam_id) };
}

// Prometric slots for one day (live getAvailableSlots). site_ids is
// sent as repeated site_ids[] params, the way axios serializes the
// live site's {site_ids: [...]} object.
async function paccoFetchSlots(
  token: string,
  args: {
    siteIds: string[];
    examId: string | null;
    startDate: string;
    endDate: string;
  },
): Promise<PaccObj[]> {
  const qs = new URLSearchParams();
  for (const id of args.siteIds) qs.append("site_ids[]", id);
  if (args.examId) qs.set("exam_id", args.examId);
  qs.set("start_date", args.startDate);
  qs.set("end_date", args.endDate);
  const r = await paccoCallApi(
    "GET",
    `/individual_labor_space/prometric_scheduling/slots_availabilities?${qs.toString()}`,
    null,
    token,
  );
  if (r.status < 200 || r.status >= 300) {
    throw new Error(
      r.status === 401 || r.status === 403
        ? "This Qiwa token is expired — reboot the credential for a fresh code."
        : `Qiwa answered ${r.status}. ${paccBookingMessage(r.data)}`,
    );
  }
  const list = paccArr(r.data);
  const out: PaccObj[] = [];
  for (const group of list) {
    const g = paccObj(group);
    if (!g) continue;
    const siteId = paccIdStr(g.site_id);
    for (const slot of paccArr(g.slots)) {
      const s = paccObj(slot);
      if (!s) continue;
      // The slot itself carries no site info — the site_id comes from
      // its group (live getSortedSlots does the same flattening).
      out.push({ ...s, site_id: siteId ?? paccIdStr(s.site_id) });
    }
  }
  return out;
}

// One Prometric slot merged with its site, in VEO's session shape
// (live getSortedSlots + ExamSessionItem). The title time range and
// the center name both come from this merge — never the slot id.
function paccoSlotToSession(
  slot: PaccObj,
  site: PaccObj | null,
): {
  id: string;
  startAt: string | null;
  time: string | null;
  date: string | null;
  durationMinutes: number | null;
  durationRaw: number | null;
  availableSeats: number | null;
  testCenterId: string | null;
  testCenterName: string | null;
  testCenterAddress: string | null;
  testCenterCity: string | null;
  siteId: string | null;
  startDateTime: string | null;
} {
  const siteTestCenter = site ? paccObj(site.test_center) : null;
  const siteId =
    paccIdStr(slot.site_id) ?? paccIdStr(site?.site_id) ?? null;
  const name =
    (siteTestCenter ? paccStr(siteTestCenter.name) : null) ??
    paccStr(slot.site_name) ??
    null;
  const address = siteTestCenter
    ? paccoTestCenterAddress(siteTestCenter)
    : null;
  // The live site reads the city off the site's address locality
  // (getSortedSlots: site_city = test_center.address.locality).
  const city =
    (siteTestCenter
      ? paccStr(paccObj(siteTestCenter.address)?.locality)
      : null) ??
    paccStr(slot.site_city) ??
    null;
  const merged = { ...slot };
  if (name && !merged.site_name) merged.site_name = name;
  if (address && !merged.site_address) merged.site_address = address;
  if (city && !merged.site_city) merged.site_city = city;
  return {
    id: paccIdStr(slot.id) ?? "",
    startAt: paccoSessionStartAt(merged),
    time: paccoSessionTimeRange(merged),
    date: paccoSessionDate(merged),
    durationMinutes: paccoSessionDurationMinutes(merged),
    durationRaw: paccoSessionDurationRaw(merged),
    availableSeats: paccoAvailableSeats(merged),
    testCenterId: siteId,
    testCenterName: name,
    testCenterAddress: address ?? paccStr(slot.site_address) ?? null,
    testCenterCity: city,
    siteId,
    startDateTime: paccStr(slot.startDateTime),
  };
}

// One session in VEO's list shape, shared by the sessions list and
// the load-balancer assign step (both read plain exam_session
// objects). Null when the object carries no usable id.
type PaccoSessionOut = {
  id: string;
  startAt: string | null;
  time: string | null;
  date: string | null;
  durationMinutes: number | null;
  durationRaw: number | null;
  availableSeats: number | null;
  testCenterId: string | null;
  testCenterName: string | null;
  testCenterAddress: string | null;
  testCenterCity: string | null;
  siteId: string | null;
  startDateTime: string | null;
};

function paccoSessionToOut(s: PaccObj): PaccoSessionOut | null {
  const id = paccIdStr(s.id);
  if (!id) return null;
  const tc = paccoSessionTestCenter(s);
  return {
    id,
    startAt: paccoSessionStartAt(s),
    time: paccoSessionTimeRange(s),
    date: paccoSessionDate(s),
    durationMinutes: paccoSessionDurationMinutes(s),
    durationRaw: paccoSessionDurationRaw(s),
    availableSeats: paccoAvailableSeats(s),
    testCenterId: tc.id,
    testCenterName: tc.name,
    testCenterAddress: tc.address,
    testCenterCity: tc.city,
    siteId: tc.id,
    startDateTime: paccStr(s.startDateTime),
  };
}

// Slot hold (live createSlotHold, step 3 -> 4 for non-targeted):
// POST prometric_scheduling/slots_availabilities {slot_id, site_id}
// -> hold {id}. A missing id means no seat is left.
async function paccoCreateSlotHold(
  token: string,
  args: { slotId: string; siteId: string | null },
): Promise<string | null> {
  const r = await paccoCallApi(
    "POST",
    "/individual_labor_space/prometric_scheduling/slots_availabilities",
    { slot_id: args.slotId, site_id: args.siteId },
    token,
  );
  if (r.status < 200 || r.status >= 300) {
    if (r.status === 401 || r.status === 403) {
      throw new Error(
        "This Qiwa token is expired — reboot the credential for a fresh code.",
      );
    }
    throw new Error(
      `Qiwa answered ${r.status} on the slot hold. ${paccBookingMessage(r.data)}`,
    );
  }
  return paccIdStr(paccObj(r.data)?.id) ?? null;
}

// Temporary reservation (live BookingSummary on mount):
// POST /individual_labor_space/temporary_seats
// {exam_session_id, country_id, category_id} -> {expired_at, ...}.
// For non-targeted the exam_session_id is the slot-hold id; for
// targeted it is the selected session's id. For LOAD-BALANCER
// countries the live site sends the WHOLE list of placeholder
// session ids as an array, and the response carries the ASSIGNED
// session id in `exam_session_id` — that assigned id is the real
// session (with time + test center); the placeholders have neither.
// The caller must read exam_session_id off the response, never
// assume the id it sent is the bookable one. The response may also
// embed the assigned session object itself (exam_session) —
// returned as examSession so the caller can use it directly when
// the GET-by-id 404s while Qiwa propagates the assignment.
async function paccoCreateTemporaryReservation(
  token: string,
  args: {
    examSessionId: string | string[];
    countryId: number | null;
    categoryId: number;
  },
): Promise<{
  expiredAt: string | null;
  examSessionId: string | null;
  examSession: PaccObj | null;
}> {
  const r = await paccoCallApi(
    "POST",
    "/individual_labor_space/temporary_seats?locale=en",
    {
      exam_session_id: args.examSessionId,
      country_id: args.countryId,
      category_id: args.categoryId,
    },
    token,
  );
  if (r.status < 200 || r.status >= 300) {
    if (r.status === 401 || r.status === 403) {
      throw new Error(
        "This Qiwa token is expired — reboot the credential for a fresh code.",
      );
    }
    throw new Error(
      `Qiwa answered ${r.status} on the temporary reservation. ${paccBookingMessage(r.data)}`,
    );
  }
  const data = paccObj(r.data) ?? {};
  const nested = paccObj(data.data) ?? paccObj(data.temporary_seat) ?? {};
  // The assigned id is usually a Rails INTEGER, not a string — read
  // it with paccIdStr, and look deeper than the top level: the live
  // site reads n.exam_session_id off the body, but the id has also
  // been seen nested as data.exam_session.id and
  // data.temporary_seat.exam_session.id. A null here used to mean
  // "did not assign a session" even though the hold was created.
  const dataEx = paccObj(data.data);
  // The temp response can also embed the assigned session object
  // itself (data.exam_session, data.data.exam_session or
  // data.temporary_seat.exam_session). The caller uses it directly
  // when it carries real assignment data, instead of a GET that can
  // 404 while Qiwa propagates the assignment.
  const embeddedExamSession =
    paccObj(data.exam_session) ?? paccObj(nested.exam_session) ?? null;
  return {
    expiredAt: paccStr(data.expired_at) ?? paccStr(nested.expired_at) ?? null,
    examSessionId:
      paccIdStr(data.exam_session_id) ??
      paccIdStr(nested.exam_session_id) ??
      paccIdStr(dataEx?.exam_session_id) ??
      paccIdStr(paccObj(dataEx?.exam_session)?.id) ??
      paccIdStr(paccObj(nested.exam_session)?.id) ??
      paccIdStr(paccObj(data.temporary_seat)?.exam_session_id) ??
      paccIdStr(paccObj(paccObj(data.temporary_seat)?.exam_session)?.id) ??
      paccIdStr(paccObj(data.exam_session)?.id) ??
      null,
    examSession: embeddedExamSession,
  };
}

// Dates the live site shows: GET /individual_labor_space/
// exam_sessions/available_dates (BookingAppointment
// fetchAvailableDatesForCity). The live call sends category_id,
// country_id, start_at_date_from (today, UTC), available_seats
// "greater_than::0" and status "scheduled", per_page 1000, and reads
// the `available_dates` array — each item is session-shaped and
// carries test_center.city plus start_date_in_tc_time_zone /
// start_at_in_tc_time_zone. Capped at 3 pages.
async function paccoFetchAvailableDates(
  token: string,
  params: Record<string, string | number>,
  opts?: { timeoutMs?: number; retries?: number; maxPages?: number },
): Promise<PaccObj[]> {
  const all: PaccObj[] = [];
  let page = 1;
  while (page <= (opts?.maxPages ?? 3)) {
    const qs = new URLSearchParams({
      ...Object.fromEntries(
        Object.entries(params).map(([k, v]) => [k, String(v)]),
      ),
      per_page: "1000",
      page: String(page),
      locale: "en",
    }).toString();
    const r = await paccoCallApi(
      "GET",
      `/individual_labor_space/exam_sessions/available_dates?${qs}`,
      null,
      token,
      { retries: opts?.retries ?? 2, timeoutMs: opts?.timeoutMs ?? PACCO_API_TIMEOUT_MS },
    );
    if (r.status < 200 || r.status >= 300) {
      if (all.length > 0) break;
      throw new Error(
        r.status === 401 || r.status === 403
          ? "This Qiwa token is expired — reboot the credential for a fresh code."
          : `Qiwa answered ${r.status}. ${paccBookingMessage(r.data)}`,
      );
    }
    const dates = paccArr(paccObj(r.data)?.available_dates);
    for (const d of dates) {
      const o = paccObj(d);
      if (o) all.push(o);
    }
    if (dates.length < 1000) break;
    page++;
  }
  return all;
}

// Cities the live site shows: GET /individual_labor_space/
// test_centers/cities (BookingAppointment getCitiesList, store adds
// per_page 10000). Returns {cities: [{city, country_id, ...}]} — the
// country_id is what the available_dates call needs next.
async function paccoFetchCities(
  token: string,
  categoryId: number,
): Promise<PaccObj[]> {
  const r = await paccoCallApi(
    "GET",
    `/individual_labor_space/test_centers/cities?category_id=${categoryId}&per_page=10000&page=1`,
    null,
    token,
  );
  if (r.status < 200 || r.status >= 300) {
    throw new Error(
      r.status === 401 || r.status === 403
        ? "This Qiwa token is expired — reboot the credential for a fresh code."
        : `Qiwa answered ${r.status}. ${paccBookingMessage(r.data)}`,
    );
  }
  const data = paccObj(r.data);
  const list = paccArr(data?.cities ?? data?.data);
  const out: PaccObj[] = [];
  for (const c of list) {
    const o = paccObj(c);
    if (o) out.push(o);
  }
  return out;
}

// Paginated GET of /individual_labor_space/occupations, like Pacco's
// getOccupations (per_page 100, pagination block, up to 100 pages).
// locale=en so names are searchable English (Private Car Driver -
// Musaned), and pagination continues until count/pages are actually
// reached — Qiwa may cap per_page below the requested size, and a
// short first page must not truncate the occupation list.
async function paccoFetchOccupations(token: string): Promise<PaccObj[]> {
  let all: PaccObj[] = [];
  let page = 1;
  while (page <= 100) {
    const r = await paccoCallApi(
      "GET",
      `/individual_labor_space/occupations?per_page=100&page=${page}&locale=en`,
      null,
      token,
    );
    if (r.status < 200 || r.status >= 300) {
      if (all.length > 0) break;
      throw new Error(
        r.status === 401 || r.status === 403
          ? "This Qiwa token is expired — reboot the credential for a fresh code."
          : `Qiwa answered ${r.status}. ${paccBookingMessage(r.data)}`,
      );
    }
    const data = paccObj(r.data);
    const dataData = paccObj(data?.data);
    const list = paccArr(
      data?.occupations ?? dataData?.occupations ?? data?.data,
    );
    const objs: PaccObj[] = [];
    for (const o of list) {
      const p = paccObj(o);
      if (p) objs.push(p);
    }
    if (objs.length === 0) break;
    const before = all.length;
    all = mergeOccupationListRows(all, objs);
    if (all.length === before) break; // no progress: same page again
    const { count, pages, current } = occupationPaginationState(r.data, page);
    if (occupationListComplete(all, count)) break;
    if (pages !== null && current >= pages) break;
    if (count === null && pages === null && objs.length < 100) break;
    page++;
  }
  return all;
}

// Session date: browser TZ first, then test-center TZ, then start_at
// (Pacco getAvailableDates, line 777-781; the live site also reads
// start_date / exam_date / date on the available_dates items).
// Prometric slots carry startDateTime instead.
function paccoSessionDate(s: PaccObj): string | null {
  return (
    paccStr(s.start_date_in_browser_time_zone) ??
    paccStr(s.start_date_in_tc_time_zone) ??
    paccStr(s.start_date) ??
    paccStr(s.exam_date) ??
    paccStr(s.test_date) ??
    paccStr(s.date) ??
    paccStr(s.start_at)?.slice(0, 10) ??
    paccStr(s.startDateTime)?.slice(0, 10) ??
    null
  );
}

// Duration of one session, in MINUTES, for display. The live site
// reads duration in seconds for targeted exam_sessions and in minutes
// for Prometric slots — the two shapes are told apart by which start
// field the session carries (start_at* = targeted seconds,
// startDateTime = Prometric minutes).
function paccoSessionDurationMinutes(s: PaccObj): number | null {
  const raw = paccNum(s.duration);
  if (raw === null) return null;
  const isSlot = paccStr(s.startDateTime) !== null;
  return isSlot ? raw : Math.round(raw / 60);
}

// The raw duration value as the API gave it — the reservation POST
// sends it back unchanged (the live site sends selectedSession.duration
// as-is: minutes for slots, seconds for targeted sessions).
function paccoSessionDurationRaw(s: PaccObj): number | null {
  return paccNum(s.duration);
}

// "10:00 AM" style time for display + the exam_sessions.time column.
// The live site reads the explicit start_time fields first (Pacco's
// getSessionsList), then falls back to the start_at datetimes.
// Prometric slots carry startDateTime instead.
function paccoSessionTime(s: PaccObj): string | null {
  // Test-centre zone first (learnedSessionTime order). Never
  // format through the server timezone: Railway runs UTC, so
  // toLocaleTimeString on a Dhaka start_at shifted the shown
  // time by hours. Naive values are shown as Qiwa gave them;
  // timezone-bearing instants are converted to Asia/Dhaka.
  const explicit =
    paccStr(s.start_time_in_tc_time_zone) ??
    paccStr(s.start_time_in_browser_time_zone) ??
    paccStr(s.start_time) ??
    paccStr(s.test_time) ??
    paccStr(s.exam_time) ??
    paccStr(s.time);
  const format = (h: number, min: string) => {
    const suffix = h >= 12 ? "PM" : "AM";
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    return `${String(hour12).padStart(2, "0")}:${min} ${suffix}`;
  };
  const fromValue = (v: string | null): string | null => {
    if (!v) return null;
    const bare = v.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
    if (bare) {
      let h = Number(bare[1]);
      if (bare[3]) {
        h = h % 12;
        if (bare[3].toUpperCase() === "PM") h += 12;
      }
      return h <= 23 ? format(h, bare[2]!) : v;
    }
    if (/(Z|[+-]\d{2}:?\d{2})$/i.test(v.trim())) {
      const d = new Date(v);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleTimeString("en-US", {
          hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka",
        });
      }
    }
    const dt = v.match(/[T ](\d{2}):(\d{2})/);
    return dt ? format(Number(dt[1]), dt[2]!) : null;
  };
  return (
    fromValue(explicit) ??
    fromValue(paccStr(s.start_at_in_tc_time_zone)) ??
    fromValue(paccStr(s.start_at_in_browser_time_zone)) ??
    fromValue(paccStr(s.start_date_in_tc_time_zone)) ??
    fromValue(paccStr(s.start_date_in_browser_time_zone)) ??
    fromValue(paccStr(s.start_at)) ??
    fromValue(paccStr(s.startDateTime))
  );
}

// Time RANGE for a session card title, exactly like the live site's
// ExamSessionItem ("10:00 AM - 12:00 PM"): start plus duration.
// Targeted sessions give start_at + end_at; Prometric slots give
// startDateTime + duration (minutes). Null when no start is known.
function paccoSessionTimeRange(s: PaccObj): string | null {
  const start =
    paccoSessionTime(s) ??
    null;
  if (!start) return null;
  const end = paccoSessionTime({
    start_time_in_tc_time_zone: s.end_time_in_tc_time_zone,
    start_at_in_tc_time_zone: s.end_at_in_tc_time_zone,
    start_at: s.end_at,
  } as PaccObj);
  if (end) return `${start} - ${end}`;
  const mins = paccoSessionDurationMinutes(s);
  if (mins !== null) {
    const at =
      paccStr(s.start_at_in_tc_time_zone) ??
      paccStr(s.start_at_in_browser_time_zone) ??
      paccStr(s.start_at) ??
      paccStr(s.startDateTime);
    if (at) {
      const d = new Date(at);
      if (!Number.isNaN(d.getTime())) {
        const end = new Date(d.getTime() + mins * 60_000);
        return `${start} - ${end.toLocaleTimeString("en-US", {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Asia/Dhaka",
        })}`;
      }
    }
  }
  return start;
}

function paccoSessionStartAt(s: PaccObj): string | null {
  return (
    paccStr(s.start_at_in_tc_time_zone) ??
    paccStr(s.start_at_in_browser_time_zone) ??
    paccStr(s.start_at) ??
    paccStr(s.startDateTime) ??
    null
  );
}

// Test center nested in a session / reservation (several shapes in
// Pacco: test_center, exam_session.test_center).
function paccoTestCenterOf(v: PaccObj): PaccObj | null {
  return (
    paccObj(v.test_center) ??
    paccObj(paccObj(v.exam_session)?.test_center) ??
    null
  );
}

// A test-center address can be a plain string (Pacco) or an object
// (the live site's Prometric-style centers: {formattedAddress,
// locality, ...}). Returns a display string or null.
function paccoTestCenterAddress(tc: PaccObj): string | null {
  const a = tc.address;
  if (typeof a === "string" && a.length > 0) return a;
  const o = paccObj(a);
  if (o) {
    return (
      paccStr(o.formattedAddress) ??
      paccStr(o.formatted_address) ??
      paccStr(o.locality) ??
      paccStr(o.address_line) ??
      null
    );
  }
  return paccStr(tc.address_line);
}

// Merged test-center info for one session: the nested test_center
// object first, then the flat test_center_* fields the live API also
// puts on the session itself (Pacco's getSessionsList reads
// $session['test_center_id'] the same way), then the flat site_*
// fields the live site merges onto Prometric slots (getSortedSlots in
// BookingDateAndSession: site_name / site_address / site_city /
// site_id, taken from the sites list by site_id). Never invents a center.
function paccoSessionTestCenter(s: PaccObj): {
  id: string | null;
  name: string | null;
  address: string | null;
  city: string | null;
} {
  const tc = paccoTestCenterOf(s);
  return {
    id:
      (tc ? (paccIdStr(tc.test_center_id) ?? paccIdStr(tc.id)) : null) ??
      paccIdStr(s.test_center_id) ??
      paccIdStr(s.site_id) ??
      paccIdStr(s.siteId),
    name:
      (tc ? (paccStr(tc.name) ?? paccStr(tc.test_center_name)) : null) ??
      paccStr(s.test_center_name) ??
      paccStr(s.site_name) ??
      paccStr(s.siteName),
    address:
      (tc ? paccoTestCenterAddress(tc) : null) ??
      paccStr(s.test_center_address) ??
      paccStr(s.site_address) ??
      paccStr(s.siteAddress),
    city:
      (tc ? (paccStr(tc.city) ?? paccStr(tc.test_center_city)) : null) ??
      paccStr(s.test_center_city) ??
      paccStr(s.site_city) ??
      paccStr(s.siteCity),
  };
}

// Available seats: the live API filters on `available_seats` and
// Pacco reads `available_seats` then `seats`. Null when the API gives
// neither — the client shows "—" instead of inventing 0. (The live
// site never displays a seat count for Prometric slots — availability
// there is the slot itself plus the hold — so slots usually report null
// here, honestly.)
function paccoAvailableSeats(s: PaccObj): number | null {
  return (
    normalizeAvailableSeats(s.available_seats) ??
    normalizeAvailableSeats(s.available_seat_count) ??
    normalizeAvailableSeats(s.seats_available) ??
    normalizeAvailableSeats(s.seats) ??
    normalizeAvailableSeats(s.remaining_seats) ??
    normalizeAvailableSeats(s.remaining_seat_count) ??
    normalizeAvailableSeats(s.seats_remaining) ??
    normalizeAvailableSeats(s.available_count) ??
    normalizeAvailableSeats(s.exam_session) ??
    normalizeAvailableSeats(s.session) ??
    normalizeAvailableSeats(s.data)
  );
}

// Upsert one learned test centre. Pacco matches by centre id first,
// then by name; VEO also scopes the name match by city and never
// invents a random centre id when Qiwa did not provide one.
async function paccoUpsertTestCenter(
  db: Db,
  tc: PaccObj,
): Promise<number | null> {
  const centerId = paccIdStr(tc.test_center_id) ?? paccIdStr(tc.id);
  const name = paccStr(tc.name) ?? paccStr(tc.test_center_name);
  if (!name || !paccoValidCentreName(name)) return null;
  const address = paccoTestCenterAddress(tc);
  const city = paccStr(tc.city) ?? paccStr(tc.test_center_city);
  const latitude = paccNum(tc.latitude);
  const longitude = paccNum(tc.longitude);

  let existing: (typeof schema.testCenters.$inferSelect)[] = [];
  if (centerId) {
    existing = await db
      .select()
      .from(schema.testCenters)
      .where(eq(schema.testCenters.centerId, centerId))
      .limit(1);
  }
  if (!existing[0]) {
    const byName = await db
      .select()
      .from(schema.testCenters)
      .where(eq(schema.testCenters.name, name));
    const match =
      byName.find(
        (row) =>
          !city ||
          !row.city ||
          row.city.toLowerCase() === city.toLowerCase(),
      ) ?? null;
    if (match) existing = [match];
  }

  if (existing[0]) {
    const row = existing[0];
    await db
      .update(schema.testCenters)
      .set({
        centerId: centerId ?? row.centerId,
        name,
        address: address || row.address,
        city: city || row.city,
        latitude: latitude ?? row.latitude,
        longitude: longitude ?? row.longitude,
      })
      .where(eq(schema.testCenters.id, row.id));
    return row.id;
  }

  const inserted = await db
    .insert(schema.testCenters)
    .values({
      centerId,
      name,
      address: address ?? "",
      city: city ?? "",
      latitude,
      longitude,
    })
    .returning();
  return inserted[0]?.id ?? null;
}

// Save one live session into the shared Pacco-style database. The
// numeric Qiwa session id belongs in `session`; the encrypted
// placeholder/bookable token belongs in `token`. (The previous VEO
// version stored those the other way round.)
async function paccoSaveSession(
  db: Db,
  s: PaccObj,
  sessionId: string,
  occupationPaccId: string | null,
  languageCode: string | null,
  numericId: string | null,
  categoryId: number | null = null,
  searchCity: string | null = null,
): Promise<void> {
  const merged = paccoSessionTestCenter(s);
  await paccoLearnCentreSession(db, {
    numericSessionId:
      numericId ?? (/^\d+$/.test(sessionId) ? sessionId : null),
    placeholderToken: /^\d+$/.test(sessionId) ? null : sessionId,
    centre: merged.name
      ? {
          id: merged.id,
          name: merged.name,
          address: merged.address,
          city: merged.city,
          latitude: paccNum(paccoTestCenterOf(s)?.latitude),
          longitude: paccNum(paccoTestCenterOf(s)?.longitude),
        }
      : null,
    coords: paccoCoordsFromReservationShape(s),
    categoryId,
    occupationId: occupationPaccId,
    city: searchCity ?? merged.city,
    date: paccoSessionDate(s),
    time: paccoSessionTime(s),
    seats: paccoAvailableSeats(s),
    languageCode,
  });
}

type ExamBookingRow = typeof schema.examBookings.$inferSelect;

// Public shape of one exam booking (token-free, safe for the client).
const paccoBookingShape = z.object({
  id: z.number(),
  bookingId: z.string().nullable(),
  credentialId: z.number().nullable(),
  // Occupation id is UI-required to reopen reschedule/rebook for
  // this booking; raw session/centre ids are not returned.
  occupation: z.string().nullable(),
  occupationName: z.string().nullable(),
  city: z.string().nullable(),
  availableDate: z.string().nullable(),
  examLanguage: z.string().nullable(),
  testCenterName: z.string().nullable(),
  testCenterAddress: z.string().nullable(),
  testCenterCity: z.string().nullable(),
  examTime: z.string().nullable(),
  availableSeats: z.number().nullable(),
  verificationCode: z.string().nullable(),
  paymentStatus: z.string(),
  amount: z.number().nullable(),
  // True when a HyperPay checkout already exists for this booking
  // (centre-reveal draft or payment init). The checkout id itself is
  // only returned by paccoBookingPaymentInit, never in lists.
  hasCheckout: z.boolean(),
  createdAt: z.string(),
});

async function paccoBookingPublic(
  db: Db,
  b: ExamBookingRow,
): Promise<z.infer<typeof paccoBookingShape>> {
  let occupationName: string | null = null;
  if (b.occupation) {
    const occ = await db
      .select()
      .from(schema.occupations)
      .where(eq(schema.occupations.paccId, b.occupation))
      .limit(1);
    occupationName = occ[0]?.name ?? null;
  }
  // Centre-name fallback (2026-12-13 organizing pass): never surface
  // Pacco's "No Name Found" placeholder. Resolve from the shared
  // test_centers DB by centre id, then the learned exam_sessions DB
  // by session/token; otherwise say honestly Qiwa gave no name.
  let testCenterName = b.testCenterName;
  let testCenterAddress = b.testCenterAddress;
  if (!testCenterName || testCenterName === "No Name Found") {
    testCenterName = null;
    if (b.testCenterId) {
      const c = await db
        .select()
        .from(schema.testCenters)
        .where(eq(schema.testCenters.centerId, b.testCenterId))
        .limit(1);
      if (c[0]?.name && c[0].name !== "No Name Found") {
        testCenterName = c[0].name;
        if (!testCenterAddress) testCenterAddress = c[0].address;
      }
    }
    if (!testCenterName && b.examSession) {
      const s = await db
        .select()
        .from(schema.examSessions)
        .where(
          or(
            eq(schema.examSessions.session, b.examSession),
            eq(schema.examSessions.token, b.examSession),
          ),
        )
        .orderBy(desc(schema.examSessions.id))
        .limit(1);
      if (
        s[0]?.testCenterName &&
        s[0].testCenterName !== "No Name Found"
      )
        testCenterName = s[0].testCenterName;
    }
    if (!testCenterName)
      testCenterName = "Centre name not provided by Qiwa";
  }
  return {
    id: b.id,
    bookingId: b.bookingId,
    credentialId: b.credentialId,
    occupation: b.occupation,
    occupationName,
    city: b.city,
    availableDate: b.availableDate,
    examLanguage: b.examLanguage,
    testCenterName,
    testCenterAddress,
    testCenterCity: b.testCenterCity,
    examTime: b.examTime,
    availableSeats: b.availableSeats,
    verificationCode: b.verificationCode,
    paymentStatus: b.paymentStatus,
    amount: b.amount,
    hasCheckout: paccoValidCheckoutId(b.checkoutId),
    createdAt: b.createdAt.toISOString(),
  };
}

// Pacco PaymentController $isValidCheckoutId: a real HyperPay
// checkout id is a long non-numeric string, never a numeric PACC
// payment id and never a UUID.
function paccoValidCheckoutId(cid: string | null | undefined): boolean {
  if (typeof cid !== "string") return false;
  const t = cid.trim();
  if (t.length < 20 || /^\d+$/.test(t)) return false;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t))
    return false;
  return true;
}

function paccoCheckoutIdFromShape(data: unknown): string | null {
  const root = paccObj(data) ?? {};
  const raw =
    paccStr(paccObj(root.response)?.id) ??
    paccStr(root.checkout_id) ??
    paccStr(paccObj(root.prepared_checkout)?.id) ??
    paccStr(paccObj(root.prepared_checkout)?.checkout_id);
  return paccoValidCheckoutId(raw) ? (raw as string).trim() : null;
}

// Binary variant for the ticket PDF (show_pdf). No Content-Type on
// the GET (PACC WAF 529 rule); Accept asks for PDF.
async function paccoCallApiBinary(
  path: string,
  token: string,
): Promise<{ status: number; bytes: Uint8Array; contentType: string; contentDisposition: string | null }> {
  const sep = path.includes("?") ? "&" : "?";
  const url = `${QIWA_API_BASE}${path}${sep}locale=en`;
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/pdf",
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
        "User-Agent": SVP_USER_AGENT,
        "x-tenant-name": PACCO_TENANT,
        Authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(30_000),
    });
    const buf = new Uint8Array(await res.arrayBuffer());
    return {
      status: res.status,
      bytes: buf,
      contentType: res.headers.get("content-type") ?? "",
      contentDisposition: res.headers.get("content-disposition"),
    };
  } catch {
    return { status: 0, bytes: new Uint8Array(), contentType: "", contentDisposition: null };
  }
}

// Draft bookings kept from centre-reveal probes for one combo. These
// are OUR unpaid reservations: the pre-probe guard must exempt them
// (they are adoptable, not pile-up), and Exam Booking resolution
// uses them to decide whether a resolved session still needs a
// draft-creating probe before Reserve can adopt it.
async function paccoDraftRowsForCombo(
  db: Db,
  userId: number,
  credentialId: number,
  date: string,
  city?: string,
): Promise<ExamBookingRow[]> {
  const rows = await db
    .select()
    .from(schema.examBookings)
    .where(
      and(
        eq(schema.examBookings.veoUserId, userId),
        eq(schema.examBookings.credentialId, credentialId),
        eq(schema.examBookings.paymentStatus, "draft"),
        eq(schema.examBookings.availableDate, date),
      ),
    )
    .orderBy(desc(schema.examBookings.id));
  // A draft for another city on the same date must not block this
  // city's scan/resolution (it previously skipped the date as
  // "kept draft holds that date" for every city).
  if (!city) return rows;
  const wanted = city.trim().toLowerCase();
  return rows.filter(
    (r) => !r.city || r.city.trim().toLowerCase() === wanted,
  );
}

type PaccoPaymentState = {
  state: "paid" | "pending" | "failed" | "unknown";
  found: boolean;
  paymentId: string | null;
  amount: number | null;
  transactionStatus: string | null;
  reservationStatus: string | null;
  paid: boolean | null;
  listStatus: number;
};

// Pacco PaymentController::status, read-only: paginated GET
// /payments (never payable_type/payable_id params — PACC WAF 529),
// transaction_status successful/success/paid/completed means paid;
// fallback GET exam_reservations/{id} paid/confirmed. Paid is only
// ever claimed from a live read like this.
async function paccoPaymentStateForBooking(
  token: string,
  reservationId: string,
): Promise<PaccoPaymentState> {
  // Payments can paginate and one reservation can carry several
  // attempts; scan bounded pages and every matching row, paid
  // evidence wins (see bookingPaymentStateFromPayments). The old
  // first-page/first-match read could miss the successful payment
  // and leave a confirmed booking "pending" forever.
  let best = bookingPaymentStateFromPayments(null, reservationId);
  let listStatus = 0;
  const rank = { unknown: 0, failed: 1, pending: 2, paid: 3 } as const;
  for (let page = 1; page <= 5; page++) {
    const r = await paccoCallApi(
      "GET",
      `/individual_labor_space/payments?per_page=100&page=${page}`,
      null,
      token,
      { retries: 0, timeoutMs: 20_000 },
    );
    listStatus = r.status;
    if (r.status < 200 || r.status >= 300) break;
    const candidate = bookingPaymentStateFromPayments(r.data, reservationId);
    if (rank[candidate.state] > rank[best.state]) best = candidate;
    if (best.state === "paid") break;
    const pageCount = bookingInfoListItems(r.data).length;
    const paymentsRoot = paccObj(r.data);
    const paymentsCount = paccArr(paymentsRoot?.payments).length;
    if (Math.max(pageCount, paymentsCount) < 100) break;
  }
  let { state, found, paymentId, amount, transactionStatus, reservationStatus, paid: paidFlag } = best;
  if (listStatus >= 200 && listStatus < 300 && !found) state = "pending";
  if (state !== "paid") {
    const detail = await paccoFetchReservation(token, reservationId);
    if (detail) {
      const root = paccoReservationRoot(detail);
      if (reservationStatus === null) {
        reservationStatus =
          paccStr(root.reservation_status) ?? paccStr(root.status);
      }
      if (paidFlag === null && typeof root.paid === "boolean") {
        paidFlag = root.paid;
      }
      if (
        root.paid === true ||
        // Booked/scheduled/confirmed status alone is not payment
        // proof (free-booking bug 2026-12-19); detail proof needs
        // paid flag, issued ticket, result or completed exam.
        bookingInfoDetailPaidEvidence(detail)
      ) {
        state = "paid";
        found = true;
      } else if (state === "unknown") {
        state = "pending";
      }
    }
  }
  if (state === "paid") paidFlag = true;
  return {
    state,
    found,
    paymentId,
    amount,
    transactionStatus,
    reservationStatus,
    paid: paidFlag,
    listStatus,
  };
}


// Pacco checkCredit: PACC user id is the JWT user_id claim; credit
// balance from GET /users/{id}/balance?methodology_type=in_person
// (+occupation_id when known). Read-only; null when unanswered.
async function paccoReservationCredits(
  token: string,
  occupationId?: string,
): Promise<{ credits: number | null; note: string | null }> {
  let paccUserId: string | null = null;
  try {
    const parts = token.split(".");
    if (parts.length >= 2) {
      const b64 = (parts[1] ?? "").replace(/-/g, "+").replace(/_/g, "/");
      const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
      const payload = JSON.parse(
        Buffer.from(padded, "base64").toString("utf8"),
      ) as PaccObj;
      paccUserId = paccIdStr(payload.user_id);
    }
  } catch {
    paccUserId = null;
  }
  if (!paccUserId) {
    return { credits: null, note: "Could not read the Qiwa user id from the saved token — reboot the credential." };
  }
  const q = new URLSearchParams({ methodology_type: "in_person" });
  if (occupationId && /^\d+$/.test(occupationId))
    q.set("occupation_id", occupationId);
  const r = await paccoCallApi(
    "GET",
    `/users/${encodeURIComponent(paccUserId)}/balance?${q.toString()}`,
    null,
    token,
    { retries: 0, timeoutMs: 20_000 },
  );
  if (r.status < 200 || r.status >= 300) {
    return {
      credits: null,
      note: `Qiwa did not return the credit balance (HTTP ${r.status}): ${paccBookingMessage(r.data)}`,
    };
  }
  const data = paccObj(r.data) ?? {};
  const nested = paccObj(data.data) ?? {};
  const credits =
    paccNum(data.reservation_credits) ??
    paccNum(nested.reservation_credits) ??
    paccNum(data.credits) ??
    paccNum(data.balance);
  return {
    credits: credits === null ? null : Math.trunc(credits),
    note: credits === null ? "Qiwa answered without a credit count." : null,
  };
}

// Credit-consumed proof for a local row whose credit-apply was
// started/accepted (durable marker), or whose watcher knows the
// credit call was accepted (hint from the credit watch — covers
// rows stuck before the marker existed). Proof still requires
// consumed/0 credit + reservation + centre, never a bare pending
// row or a card-payment watch. Used by the payment-status
// watcher, Booking Info reconciliation and ticket download so
// credit used always lands on candidate Booking Info with the
// card/ticket and one balance deduction.
async function paccoCreditProofForRow(
  token: string,
  row: {
    bookingId: string | null;
    occupation: string | null;
    testCenterName: string | null;
    notes: string | null;
    paymentStatus: string;
  },
  opts: { creditAcceptedHint?: boolean; creditsNow?: number | null } = {},
): Promise<{ proven: boolean; centreName: string | null; creditsAfter: number | null }> {
  const marker = parseCreditApplyMarker(row.notes);
  // Only a durable accepted marker (written after Qiwa's 2xx
  // credit-use answer) counts as acceptance. A "started" marker
  // or the client-supplied creditAccepted hint proves nothing by
  // itself — with a zero-credit account it confirmed bookings
  // free. Started/hint rows can still prove via a real credit
  // DROP against the marker's pre-apply balance below.
  const accepted = marker?.state === "accepted";
  const attempted = accepted || marker?.state === "started" || Boolean(opts.creditAcceptedHint);
  if (!attempted || marker?.state === "failed" || row.paymentStatus === "cancelled")
    return { proven: false, centreName: row.testCenterName, creditsAfter: null };
  const creditsAfter =
    opts.creditsNow !== undefined
      ? opts.creditsNow
      : (
          await paccoReservationCredits(
            token,
            marker?.occupationId ?? row.occupation ?? undefined,
          )
        ).credits;
  const consumed =
    creditsAfter !== null &&
    ((marker?.creditsBefore !== null &&
      marker?.creditsBefore !== undefined &&
      creditsAfter < marker.creditsBefore) ||
      // Accepted call + balance now 0 with no readable pre-apply
      // balance; never for started/hint or known 0 -> 0.
      (accepted &&
        (marker?.creditsBefore === null || marker?.creditsBefore === undefined) &&
        creditsAfter === 0));
  if (!consumed)
    return { proven: false, centreName: row.testCenterName, creditsAfter };
  // Centre + not-cancelled evidence from the live reservation
  // detail; local/marker centre is the fallback when detail lags.
  let centreName = marker?.centreName ?? row.testCenterName;
  let cancelled = false;
  if (row.bookingId) {
    const detail = await paccoFetchReservation(token, row.bookingId);
    if (detail) {
      const card = parseBookingInfoItem(detail);
      cancelled = card.cancelled;
      centreName =
        card.testCenter ??
        paccoCentreFromReservationShape(detail)?.name ??
        centreName;
    }
  }
  return {
    proven: creditApplyProvenConfirmed({
      // Started/hint + real drop proves (timeout acceptance);
      // started/hint without a drop cannot reach here (consumed
      // gate above), and known 0 -> 0 never proves.
      accepted: true,
      creditsBefore: marker?.creditsBefore ?? null,
      creditsAfter,
      reservationId: row.bookingId,
      centreName,
      cancelled,
    }),
    centreName,
    creditsAfter,
  };
}

// Issued-ticket evidence for one reservation (tickets list): a
// credit booking can keep reserved/paid=false on detail/list
// while Qiwa already issued the slip. An issued ticket matching
// the reservation is booking-done proof for card/redirect.
async function paccoTicketIssued(
  token: string,
  reservationId: string,
): Promise<boolean> {
  const list = await paccoCallApi(
    "GET",
    `/individual_labor_space/tickets?reservation_id=${encodeURIComponent(reservationId)}`,
    null,
    token,
    { retries: 0, timeoutMs: 15_000 },
  );
  if (list.status < 200 || list.status >= 300) return false;
  const root = paccObj(list.data);
  const items = [
    ...paccArr(root?.data),
    ...paccArr(root?.tickets),
    ...paccArr(paccObj(root?.data)?.tickets),
    ...(Array.isArray(list.data) ? list.data : []),
  ].map(paccObj).filter((x): x is PaccObj => x !== null);
  // Exact reservation match only: the tickets endpoint can
  // ignore the filter and return older tickets, and an item
  // without a reservation id proved a new unpaid booking free.
  return ticketIssuedForReservation(items, reservationId);
}

// Load one saved credential the operator owns, with a usable token.
async function paccoBookingCredential(
  ctx: Ctx,
  userId: number,
  credentialId: number,
): Promise<QiwaCredentialRow> {
  const cred = await paccoLoadCredential(ctx, userId, credentialId);
  if (!cred) throw new Error("Credential not found.");
  if (!cred.token)
    throw new Error(
      "This credential has no saved token — reboot it for a fresh code first.",
    );
  return cred;
}

// Fetch one reservation from PACC (bookSingleSession step 9).
async function paccoFetchReservation(
  token: string,
  reservationId: string,
): Promise<PaccObj | null> {
  const r = await paccoCallApi(
    "GET",
    `/individual_labor_space/exam_reservations/${reservationId}`,
    null,
    token,
  );
  if (r.status < 200 || r.status >= 300) return null;
  return paccObj(r.data);
}

// Ticket PDF for an already paid/confirmed reservation: detail
// ticket.id (fallback tickets list), then show_pdf. Callers verify
// paid/confirmed first — this never starts a checkout or charges.
async function paccoTicketPdf(
  token: string,
  reservationId: string,
  fallbackCandidate?: { name?: string | null; passportNo?: string | null },
): Promise<{ filename: string; contentType: string; pdfBase64: string }> {
  // Detail can lag/fail right after payment while tickets list
  // already carries the issued ticket; do not strand Download
  // Ticket on the detail read alone.
  const detail = await paccoFetchReservation(token, reservationId);
  const root = detail ? paccoReservationRoot(detail) : {};
  // Original Qiwa/Pacco filename identity: live reservation
  // labor.full_name + labor.passport_number, saved candidate as
  // fallback when Qiwa omits either field.
  const labor =
    paccObj(root.labor) ??
    paccObj(detail?.labor) ??
    paccObj(root.individual_labor) ??
    paccObj(detail?.individual_labor) ??
    {};
  const liveName =
    paccStr(labor.full_name) ??
    paccStr(labor.name) ??
    ([paccStr(labor.first_name), paccStr(labor.last_name)]
      .filter(Boolean)
      .join(" ") || null);
  const livePassport =
    paccStr(labor.passport_number) ??
    paccStr(labor.passport_no) ??
    paccStr(labor.passport);
  // Qiwa ticket title/filename candidates (2026-12-17): a real
  // upstream title wins; generic ticket.pdf does not.
  const ticketObjects: unknown[] = [root.ticket, detail?.ticket];
  let ticketId =
    paccIdStr(paccObj(root.ticket)?.id) ??
    paccIdStr(root.ticket_id) ??
    paccIdStr(paccObj(detail?.ticket)?.id) ??
    paccIdStr(detail?.ticket_id);
  if (!ticketId) {
    const list = await paccoCallApi(
      "GET",
      `/individual_labor_space/tickets?reservation_id=${encodeURIComponent(reservationId)}`,
      null,
      token,
      { retries: 0, timeoutMs: 20_000 },
    );
    if (list.status >= 200 && list.status < 300) {
      const listRoot = paccObj(list.data);
      const items = [
        ...paccArr(listRoot?.data),
        ...paccArr(listRoot?.tickets),
        ...paccArr(paccObj(listRoot?.data)?.tickets),
        ...(Array.isArray(list.data) ? list.data : []),
      ].map(paccObj).filter((x): x is PaccObj => x !== null);
      const wanted = normalizeReservationId(reservationId);
      const first =
        items.find((item) => {
          const rid = normalizeReservationId(
            paccIdStr(item.reservation_id) ??
              paccIdStr(item.exam_reservation_id) ??
              paccIdStr(paccObj(item.reservation)?.id) ??
              paccIdStr(paccObj(item.exam_reservation)?.id),
          );
          return rid === wanted;
        }) ?? null;
      if (first) ticketObjects.push(first);
      ticketId = paccIdStr(first?.id) ?? paccIdStr(first?.ticket_id);
    }
    ticketId = ticketId ?? paccIdStr(root.id);
  }
  if (!ticketId) {
    throw new Error(
      "Qiwa returned no ticket id for this reservation yet — check again shortly after payment.",
    );
  }
  const pdf = await paccoCallApiBinary(
    `/individual_labor_space/tickets/${encodeURIComponent(ticketId)}/show_pdf`,
    token,
  );
  const isPdf =
    pdf.bytes.length > 4 &&
    pdf.bytes[0] === 0x25 &&
    pdf.bytes[1] === 0x50 &&
    pdf.bytes[2] === 0x44 &&
    pdf.bytes[3] === 0x46;
  if (pdf.status < 200 || pdf.status >= 300 || !isPdf) {
    throw new Error(
      `Qiwa did not return the slip PDF (HTTP ${pdf.status}) — try again shortly.`,
    );
  }
  return {
    filename: qiwaTicketFilename({
      contentDisposition: pdf.contentDisposition,
      ticketObjects,
      reservationId,
      candidateName: liveName ?? fallbackCandidate?.name,
      passportNumber: livePassport ?? fallbackCandidate?.passportNo,
    }),
    contentType: "application/pdf",
    pdfBase64: Buffer.from(pdf.bytes).toString("base64"),
  };
}

// Pull the test-center / session details Pacco saves from a reservation
// response (bookSingleSession steps 10-12).
function paccoReservationDetails(
  full: PaccObj,
  fallbackCity: string,
): {
  testCenterId: string | null;
  testCenterName: string | null;
  testCenterAddress: string;
  testCenterCity: string;
  startAt: string | null;
  time: string | null;
  availableSeats: number;
  verificationCode: string | null;
  paid: boolean;
  reservationStatus: string;
  sessionObj: PaccObj;
} {
  const root = paccoReservationRoot(full);
  const examSession = paccoExamSessionFromReservationShape(full);
  const centre = paccoCentreFromReservationShape(full);
  const startAt = paccoSessionStartAt(examSession);
  return {
    testCenterId: centre?.id ?? null,
    testCenterName: centre?.name ?? null,
    testCenterAddress: centre?.address ?? "",
    testCenterCity: centre?.city ?? fallbackCity,
    startAt,
    time: paccoSessionTime(examSession),
    availableSeats: paccoAvailableSeats(examSession) ?? 0,
    verificationCode:
      paccStr(examSession.verification_code) ??
      paccStr(root.verification_code),
    paid: root.paid === true || full.paid === true,
    reservationStatus:
      paccStr(root.reservation_status) ??
      paccStr(root.status) ??
      paccStr(full.reservation_status) ??
      paccStr(full.status) ??
      "reserved",
    sessionObj: examSession,
  };
}

// ---------- actions ----------

  // ----- Full Qiwa registration run (Takamol model) helpers -----

  // The real Qiwa register page (operator opens this when VEO's run
  // stops at the submit step — the captcha can only be solved there).
  const QIWA_REGISTER_URL =
    "https://svp-international.qiwa.sa/auth/register?role=labor";

  // ----- Real Qiwa registration API (confirmed 2026-12-09) -----
  //
  // Endpoints (from the live register page's own JS bundles
  // Register-DqNG6V9h.js + registration-BZDu8D7K.js, verified against
  // /tmp/qiwa-reg/ and live probes with fake data only):
  //   POST individual_labor_space/registrations/validate     (per step, FormData)
  //   POST individual_labor_space/registrations/resend_otp   (FormData)
  //   POST individual_labor_space/registrations              (final create, FormData)
  //   POST individual_labor_space/registrations/recognize_passport (passport OCR, FormData {passport: file})
  //   GET  visitor_space/countries?per_page=300              (public, no token)
  //   GET  visitor_space/nationalities?per_page=300          (public, no token)
  //   GET  visitor_space/feature_flags                       (public, no token)
  // Every call needs header x-tenant-name: svp-international.
  // The labor flow is 4 steps (the site's own step values):
  //   passport_info -> other_details -> contact_info ->
  //   contact_confirmation (OTP). Each step is validated server-side
  // via /validate before proceeding; the contact_info validate SENDS
  // the OTP and returns a Qiwa-issued confirmation_id; the OTP is
  // verified via /validate with step=contact_confirmation +
  // otp_attempt; the final create is a separate POST.
  //
  // reCAPTCHA (decided limit): the live site enforces reCAPTCHA on
  // /validate (live probe 2026-12-09: a complete fake payload got ONLY
  // {"errors":{"individual_labor":{"recaptcha":[{"en":"Recaptcha is not
  // solved"}]}}}). A token is minted by Google's widget bound to Qiwa's
  // sitekey/domain and VEO cannot mint one. VEO therefore calls
  // validate WITHOUT recaptcha_response (exactly what the site's own
  // code does when its widget is not ready — it deletes the field) and,
  // when Qiwa answers with a recaptcha error, stops honestly as blocked
  // with the real register-page link. The operator then finishes the
  // registration on the real Qiwa site and records the Confirmation ID
  // Qiwa issued. Before spending any validate call, makeRegistration
  // also checks the public feature flag the live page itself reads
  // (GET /visitor_space/feature_flags — see qiwaRegSkipRecaptcha): when
  // the flag is off the run stops as blocked at once, and when it is on
  // the run proceeds exactly as above, because the live site skips its
  // captcha step in that state too. A reCAPTCHA *verification* snippet (siteverify with a
  // secret) was shared with the project: it only VERIFIES a token, it
  // does not solve a challenge, and the secret in it is Google's public
  // TEST secret, which only verifies tokens for Google's test sitekey —
  // never real tokens from Qiwa's real sitekey. It is NOT used anywhere
  // in VEO: no captcha-solving bypass, no hard-coded token, no fake
  // verification.
  const QIWA_REG_VALIDATE =
    "/individual_labor_space/registrations/validate";
  const QIWA_REG_CREATE = "/individual_labor_space/registrations";
  const QIWA_REG_RESEND_OTP =
    "/individual_labor_space/registrations/resend_otp";
  const QIWA_REG_RECOGNIZE =
    "/individual_labor_space/registrations/recognize_passport";

  // Bangladesh ids, probed live 2026-12-09 from the public
  // visitor_space lists (country id 78, nationality id 261). Used only
  // as a fallback when the lists cannot be fetched.
  const BD_COUNTRY_ID = 78;
  const BD_NATIONALITY_ID = 261;

  type QiwaRegResult = { status: number; data: unknown };

  // Multipart POST to the PACC API. Never sets Content-Type by hand —
  // fetch adds multipart/form-data with the boundary. Retries once on
  // connection failure only when `retry` is true; the final create is
  // never retried (it could double-create).
  async function qiwaRegCallForm(
    path: string,
    form: FormData,
    retry: boolean,
  ): Promise<QiwaRegResult> {
    const url = `${QIWA_API_BASE}${path}?locale=en`;
    const headers: Record<string, string> = {
      Accept: "application/json",
      "Cache-Control": "no-cache",
      Pragma: "no-cache",
      "User-Agent": SVP_USER_AGENT,
      "x-tenant-name": PACCO_TENANT,
    };
    let last: QiwaRegResult = {
      status: 0,
      data: { error: "Could not reach Qiwa." },
    };
    for (let attempt = 0; attempt < (retry ? 2 : 1); attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 1000));
      try {
        const res = await fetch(url, {
          method: "POST",
          headers,
          body: form,
          signal: AbortSignal.timeout(QIWA_API_TIMEOUT_MS),
        });
        const text = await res.text();
        let data: unknown;
        try {
          data = JSON.parse(text);
        } catch {
          data = { raw: text };
        }
        return { status: res.status, data };
      } catch (err) {
        const timedOut = err instanceof Error && err.name === "TimeoutError";
        last = {
          status: 0,
          data: {
            error: timedOut
              ? "Qiwa did not answer in time. Try again."
              : `Could not reach Qiwa: ${err instanceof Error ? err.message : String(err)}`,
          },
        };
      }
    }
    return last;
  }

  // Flattens Qiwa's registration error shape
  // {errors:{individual_labor:{field:[{en, ar}]}}} (or a plain
  // {error: "..."}) into one plain-words line. Returns null when there
  // is nothing readable to show.
  function regErrorText(data: unknown): string | null {
    if (!data || typeof data !== "object") return null;
    const d = data as Record<string, unknown>;
    const errs = d.errors;
    if (errs && typeof errs === "object") {
      const parts: string[] = [];
      const il = (errs as Record<string, unknown>).individual_labor;
      const src =
        il && typeof il === "object"
          ? (il as Record<string, unknown>)
          : (errs as Record<string, unknown>);
      for (const [field, msgs] of Object.entries(src)) {
        if (Array.isArray(msgs)) {
          for (const m of msgs) {
            if (m && typeof m === "object" && typeof (m as Record<string, unknown>).en === "string")
              parts.push(`${field}: ${String((m as Record<string, unknown>).en)}`);
            else if (typeof m === "string") parts.push(`${field}: ${m}`);
          }
        } else if (typeof msgs === "string") parts.push(`${field}: ${msgs}`);
      }
      if (parts.length > 0) return parts.slice(0, 5).join(" ");
    }
    if (typeof d.error === "string" && d.error) return d.error.slice(0, 300);
    if (typeof d.raw === "string" && d.raw) return d.raw.slice(0, 300);
    return null;
  }

  // Whether Qiwa's error payload reports the passport as already
  // registered. Evidence from the live register page's own JS
  // (Register-DqNG6V9h.js, fetched 2026-12-09): on a failed validate
  // the site reads `errors.individual_labor` (field -> message
  // array) and shows the first message per field, and the locale
  // bundle carries a dedicated duplicate string for phone numbers
  // ("This phone number is already in use with another account").
  // The backend's own uniqueness message ("has already been taken")
  // is server-generated, so it is NOT in the bundles — match on the
  // passport_number field with "already" in the message so any
  // wording variant ("already taken", "already registered", "already
  // exists") is caught. Any other passport error (format, missing)
  // is NOT a duplicate and keeps Qiwa's real text.
  function qiwaDuplicatePassport(data: unknown): boolean {
    if (!data || typeof data !== "object") return false;
    const errs = (data as Record<string, unknown>).errors;
    if (!errs || typeof errs !== "object") return false;
    const il = (errs as Record<string, unknown>).individual_labor;
    const src =
      il && typeof il === "object"
        ? (il as Record<string, unknown>)
        : (errs as Record<string, unknown>);
    const msgs = src.passport_number;
    const list = Array.isArray(msgs)
      ? msgs
      : typeof msgs === "string"
        ? [msgs]
        : [];
    return list.some((m) => {
      if (typeof m === "string") return /already/i.test(m);
      if (
        m &&
        typeof m === "object" &&
        typeof (m as Record<string, unknown>).en === "string"
      )
        return /already/i.test(String((m as Record<string, unknown>).en));
      return false;
    });
  }

  const QIWA_DUPLICATE_DETAIL =
    "This passport is already registered on the main Qiwa site — it already has an account there, so it cannot be registered again.";

  // A real Qiwa registration Confirmation ID is UUID-shaped (the
  // shape t2hub shows after a finished registration). An email
  // address, a short code, or anything else is never one.
  const UUID_RE =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  function isUuid(value: string): boolean {
    return UUID_RE.test(value.trim());
  }

  // The OTP-step confirmation identifier Qiwa returns from the
  // contact_info validate — the contact being confirmed for the OTP
  // step (on the live site it is the contact itself, e.g. the email
  // address). Evidence from the live site's own JS
  // (Register-DqNG6V9h.js, fetched 2026-12-09): `retrieveOtpData()`
  // stores the validate response's `confirmation_id` into the request
  // payload and sends it back with the later steps — it is an
  // OTP-session identifier, never a registration ID. It lives in
  // `otpConfirmationId`, never in `confirmationId`.
  function findOtpConfirmationId(data: unknown, depth = 0): string | null {
    if (data === null || typeof data !== "object" || depth > 3) return null;
    if (Array.isArray(data)) {
      for (const v of data) {
        const r = findOtpConfirmationId(v, depth + 1);
        if (r) return r;
      }
      return null;
    }
    const obj = data as Record<string, unknown>;
    if (typeof obj.confirmation_id === "string" && obj.confirmation_id.trim())
      return obj.confirmation_id.trim();
    for (const v of Object.values(obj)) {
      const r = findOtpConfirmationId(v, depth + 1);
      if (r) return r;
    }
    return null;
  }

  // The registration Confirmation ID — read ONLY from the final
  // create response, and ONLY when it is UUID-shaped. Evidence from
  // the live site's own JS: `successRegistration()` reads NOTHING
  // from the create response (it shows a thank-you message and routes
  // to login), so VEO must not invent an ID from anything else either.
  // An email address, an empty value, or any non-UUID string returns
  // null here, and the run ends blocked, never success.
  function findRegistrationConfirmationId(
    data: unknown,
    depth = 0,
  ): string | null {
    if (data === null || typeof data !== "object" || depth > 3) return null;
    if (Array.isArray(data)) {
      for (const v of data) {
        const r = findRegistrationConfirmationId(v, depth + 1);
        if (r) return r;
      }
      return null;
    }
    const obj = data as Record<string, unknown>;
    if (
      typeof obj.confirmation_id === "string" &&
      isUuid(obj.confirmation_id)
    )
      return obj.confirmation_id.trim();
    for (const v of Object.values(obj)) {
      const r = findRegistrationConfirmationId(v, depth + 1);
      if (r) return r;
    }
    return null;
  }

  // Public country/nationality lists (no token needed — the register
  // page fetches them as a visitor). Cached 24h in memory.
  let regListsCache: {
    at: number;
    countries: Record<string, unknown>[];
    nationalities: Record<string, unknown>[];
  } | null = null;

  async function qiwaRegLists(): Promise<{
    countries: Record<string, unknown>[];
    nationalities: Record<string, unknown>[];
  }> {
    if (regListsCache && Date.now() - regListsCache.at < 24 * 3600 * 1000)
      return regListsCache;
    const [c, n] = await Promise.all([
      paccoCallApi("GET", "/visitor_space/countries?per_page=300"),
      paccoCallApi("GET", "/visitor_space/nationalities?per_page=300"),
    ]);
    const countries = Array.isArray(
      (c.data as Record<string, unknown> | null)?.countries,
    )
      ? ((c.data as Record<string, unknown>).countries as Record<string, unknown>[])
      : [];
    const nationalities = Array.isArray(
      (n.data as Record<string, unknown> | null)?.nationalities,
    )
      ? ((n.data as Record<string, unknown>).nationalities as Record<string, unknown>[])
      : [];
    if (countries.length === 0 || nationalities.length === 0)
      throw new Error(
        "Could not read Qiwa's country list. Try again — if it keeps failing, check the connection to the main Qiwa site.",
      );
    regListsCache = { at: Date.now(), countries, nationalities };
    return regListsCache;
  }

  // Feature flags the live register page reads as a visitor
  // (GET /visitor_space/feature_flags, public, no token). The page
  // skips its reCAPTCHA step when `skip_recaptcha_step` is true — in
  // that state it deletes recaptcha_response from the payload and
  // calls validate with no token, exactly what VEO already does, so a
  // run can go through in full from VEO. Probed live 2026-12-09: the
  // endpoint returns {"feature_flags":[{"name","state":"true"|"false"}]}
  // (13 flags); skip_recaptcha_step is currently ABSENT, i.e. off, so
  // complete fake-payload validates answer 422 recaptcha at every
  // step. Cached 10 minutes in memory. A fetch failure is treated as
  // OFF, never as on — failing open would pretend the captcha is gone
  // and burn a validate call Qiwa will only refuse.
  let regFeatureFlagsCache: {
    at: number;
    skipRecaptcha: boolean;
  } | null = null;

  async function qiwaRegSkipRecaptcha(force = false): Promise<boolean> {
    if (
      !force &&
      regFeatureFlagsCache &&
      Date.now() - regFeatureFlagsCache.at < 10 * 60 * 1000
    )
      return regFeatureFlagsCache.skipRecaptcha;
    let skip = false;
    try {
      const r = await paccoCallApi("GET", "/visitor_space/feature_flags");
      const flags = (r.data as Record<string, unknown> | null)
        ?.feature_flags;
      if (r.status >= 200 && r.status < 300 && Array.isArray(flags)) {
        skip = flags.some(
          (f) =>
            typeof f === "object" &&
            f !== null &&
            (f as Record<string, unknown>).name ===
              "skip_recaptcha_step" &&
            ((f as Record<string, unknown>).state === "true" ||
              (f as Record<string, unknown>).state === true),
        );
      }
    } catch {
      skip = false;
    }
    regFeatureFlagsCache = { at: Date.now(), skipRecaptcha: skip };
    return skip;
  }

  // Resolves a residence/nationality value to the numeric ids Qiwa's
  // API wants. VEO stores the alpha-3 code ("BGD" — what the MRZ
  // parser returns and what the form shows) as often as the name
  // ("Bangladesh"), so the live lists are matched on english_name OR
  // any code field the entries carry (country_code / nationality_code,
  // probed live 2026-12-09: countries carry country_code, nationalities
  // carry nationality_code; Bangladesh is country 78 / nationality 261).
  // When a Bangladesh value (name or "BGD") is not found in a fetched
  // list, the live-probed Bangladesh ids are used instead of failing;
  // the fallback also applies when the lists cannot be fetched at all.
  // An unknown non-Bangladesh value still fails honestly with the same
  // plain message.
  async function qiwaRegResolveGeo(
    residence: string,
    nationality: string,
  ): Promise<{ countryId: number; nationalityId: number }> {
    const norm = (s: string) => s.trim().toLowerCase();
    const isBD = (s: string) => norm(s) === "bangladesh" || norm(s) === "bgd";
    const codeOf = (e: Record<string, unknown>): string[] => {
      const out: string[] = [];
      for (const k of [
        "country_code",
        "nationality_code",
        "code",
        "iso",
        "alpha3",
        "alpha_3",
      ]) {
        const v = e[k];
        if (typeof v === "string" && v.trim()) out.push(v.trim().toLowerCase());
      }
      return out;
    };
    const findId = (
      list: Record<string, unknown>[],
      value: string,
    ): number | null => {
      const want = norm(value);
      const hit = list.find((e) => {
        if (
          typeof e.english_name === "string" &&
          norm(e.english_name) === want
        )
          return true;
        return codeOf(e).includes(want);
      });
      return hit && typeof hit.id === "number" ? hit.id : null;
    };
    try {
      const { countries, nationalities } = await qiwaRegLists();
      let countryId = findId(countries, residence);
      let nationalityId = findId(nationalities, nationality);
      if (countryId === null && isBD(residence)) countryId = BD_COUNTRY_ID;
      if (nationalityId === null && isBD(nationality))
        nationalityId = BD_NATIONALITY_ID;
      if (countryId === null)
        throw new Error(
          `Could not find the country "${residence}" in Qiwa's list — fix the country of residence and try again.`,
        );
      if (nationalityId === null)
        throw new Error(
          `Could not find the nationality "${nationality}" in Qiwa's list — fix the nationality and try again.`,
        );
      return { countryId, nationalityId };
    } catch (err) {
      if (isBD(residence) && isBD(nationality))
        return { countryId: BD_COUNTRY_ID, nationalityId: BD_NATIONALITY_ID };
      throw err;
    }
  }

  // VEO's free-text education level -> Qiwa's education_level enum
  // (registration-BZDu8D7K.js). Best-effort keyword map of what the
  // candidate stated; the operator reviews the education field in the
  // modal before running. Unknown text maps to "learned".
  function mapEducationLevel(education: string): string {
    const e = education.toLowerCase();
    // Empty (never filled in) defaults to Primary — the t2hub
    // registration default — not "learned". Values the operator
    // actually entered still map by keyword below.
    if (!e.trim()) return "between_6_and_8";
    if (/bachelor|degree|honou?rs|masters?|mba|msc|bsc|bba|b\.?com|b\.?a\b/.test(e))
      return "bachelors_degree_or_more";
    if (/diploma/.test(e)) return "educational_diploma";
    if (/secondary \(12|hsc|intermediate|higher secondary|12th|class 12|a-?level/.test(e))
      return "more_than_12";
    if (/ssc|matric|10th|class 10|o-?level/.test(e))
      return "between_10_and_12";
    if (/jsc|8th|class 8/.test(e)) return "between_6_and_8";
    if (/primary|psc|class [1-5]\b/.test(e)) return "between_6_and_8";
    if (/none|no education|illiterate|unlearned|no school/.test(e))
      return "no_educational_qualification";
    return "learned";
  }

  function normalizeRegPhone(raw: string): string {
    let d = raw.replace(/\D/g, "");
    if (d.startsWith("880") && d.length === 13) d = d.slice(3);
    else if (d.startsWith("0") && d.length === 11) d = d.slice(1);
    return d;
  }

  function dataUrlToFile(url: string): { blob: Blob; mime: string } | null {
    const m = url.match(/^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)$/);
    if (!m || !m[1] || !m[2]) return null;
    const bytes = Buffer.from(m[2], "base64");
    if (bytes.length === 0) return null;
    return {
      blob: new Blob([bytes], { type: m[1] }),
      mime: m[1],
    };
  }

  // Builds the registration FormData exactly like the live register
  // page does (Register-DqNG6V9h.js): one accumulated payload, `step`
  // set to the step being validated, fields for that step and earlier
  // steps only. `extra` adds/overrides fields (otp_attempt,
  // contact_to_confirm, confirmation_type). No recaptcha_response is
  // ever added — VEO cannot mint one; the site's own code deletes the
  // field when its widget is not ready.
  async function buildRegFormData(
    ctx: Ctx,
    reg: RegistrationRow,
    step: "passport_info" | "other_details" | "contact_info" | "contact_confirmation",
    extra?: Record<string, string>,
  ): Promise<FormData> {
    const key = await paccoCredKey(ctx);
    const password = await paccoDecryptPassword(key, reg.passwordEnc);
    if (!password)
      throw new Error(
        "Could not read the saved Qiwa password — open Manage Registration, re-enter the password and save, then run again.",
      );
    const geo = await qiwaRegResolveGeo(reg.residence, reg.nationality);
    const passportFile = dataUrlToFile(reg.passportDocUrl);
    if (!passportFile)
      throw new Error(
        "Attach the passport document first — the passport image is required for step 1.",
      );
    const firstName = reg.firstName.trim();
    const lastName = reg.lastName.trim();
    const form = new FormData();
    form.set("step", step);
    form.set("file", passportFile.blob, "passport.jpg");
    form.set("country_id", String(geo.countryId));
    form.set("sex", /^female/i.test(reg.sex) ? "female" : "male");
    form.set("passport_expiration_date", reg.passportExpiry);
    form.set("passport_number", reg.passportNo);
    form.set("first_name", firstName);
    form.set("first_name_not_specified", firstName ? "false" : "true");
    form.set("last_name", lastName);
    form.set("last_name_not_specified", lastName ? "false" : "true");
    form.set("nationality_id", String(geo.nationalityId));
    form.set("date_of_birth", reg.dob);
    form.set("country_code", "+880");
    const order = ["passport_info", "other_details", "contact_info", "contact_confirmation"];
    const at = order.indexOf(step);
    if (at >= 1) {
      const photoFile = dataUrlToFile(reg.pictureDocUrl);
      if (!photoFile)
        throw new Error(
          "Attach the candidate's personal photo first — it is required for step 2 (Other Details).",
        );
      form.set("image", photoFile.blob, "photo.jpg");
      form.set("education_level", mapEducationLevel(reg.education));
      // knowledge_level on the live site is derived from experience /
      // institutes ("erudite" when neither is given) — VEO collects
      // neither, so it is always "erudite".
      form.set("knowledge_level", "erudite");
      form.set("password", password);
      form.set("password_confirmation", password);
      form.set("data_accuracy_acknowledged", "true");
      form.set("terms_and_privacy_accepted", "true");
      if (reg.nid.trim()) form.set("national_id", reg.nid.trim());
    }
    if (at >= 2) {
      form.set("preferable_contact", "email");
      form.set("email", reg.email);
      const phone = normalizeRegPhone(reg.mobile || reg.phone);
      if (phone) form.set("phone_number", phone);
    }
    // The OTP-step confirmation identifier (the contact being
    // confirmed) is sent back with the later steps, exactly like the
    // live site's payload does. This is NOT the registration
    // Confirmation ID — that lives only in reg.confirmationId and is
    // never sent as an input.
    if (reg.otpConfirmationId)
      form.set("confirmation_id", reg.otpConfirmationId);
    if (extra) for (const [k, v] of Object.entries(extra)) form.set(k, v);
    return form;
  }

  type RegistrationRow = typeof schema.registrations.$inferSelect;

  // Rows with this passport number that the user can see (own rows
  // for an agent, all rows for an admin). Used by the "already
  // registered" check: the live site tells the operator when a
  // passport already has an account, and VEO must not create a
  // second row for the same passport.
  async function findVisiblePassportRows(
    db: Db,
    user: UserRow,
    passport: string,
  ): Promise<{ id: number }[]> {
    return user.role === "admin"
      ? await db
          .select({ id: schema.registrations.id })
          .from(schema.registrations)
          .where(eq(schema.registrations.passportNo, passport))
          .limit(5)
      : await db
          .select({ id: schema.registrations.id })
          .from(schema.registrations)
          .where(
            and(
              eq(schema.registrations.passportNo, passport),
              eq(schema.registrations.userId, user.id),
            ),
          )
          .limit(5);
  }

  async function loadRegistrationFor(
    ctx: Ctx,
    token: string,
    id: number,
  ): Promise<{ user: UserRow; reg: RegistrationRow }> {
    const db = ctx.db<typeof schema>();
    const user = await requireUser(ctx, token);
    const rows = await db
      .select()
      .from(schema.registrations)
      .where(eq(schema.registrations.id, id))
      .limit(1);
    const reg = rows[0];
    if (!reg) throw new Error("Registration not found.");
    if (reg.userId !== user.id && user.role !== "admin")
      throw new Error("You can only open your own registrations.");
    return { user, reg };
  }

  async function logRegEvent(
    db: Db,
    registrationId: number,
    step: number,
    event: string,
    detail: string,
  ): Promise<void> {
    await db.insert(schema.registrationEvents).values({
      registrationId,
      step,
      event,
      detail,
    });
  }

  function validateRegPayload(reg: RegistrationRow): string[] {
    const errors: string[] = [];
    if (!reg.firstName.trim()) errors.push("First name is missing.");
    if (!reg.lastName.trim() && !reg.candidateName.trim().split(/\s+/).slice(1).join(" "))
      errors.push("Surname is missing (tick 'I do not have a last name' if there is none).");
    if (!/^[A-Z0-9]{4,20}$/.test(reg.passportNo))
      errors.push("Passport number looks wrong.");
    if (!reg.dob) errors.push("Date of birth is missing.");
    if (!reg.passportExpiry) errors.push("Passport expiry is missing.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reg.email))
      errors.push("Email is missing or invalid.");
    if (!reg.sex) errors.push("Sex is missing.");
    if (!reg.passportDocUrl)
      errors.push("Passport document is missing — attach the passport image.");
    return errors;
  }

// ---------- centre/session resolution core (rebuilt from Pacco) ----------
//
// This replaces the accumulated VEO resolution patches. The live,
// actually-called Pacco mechanism in the uploaded zip is:
//
//   1. getSessionsList: dated exam_sessions
//      (category_id, city, per_page=100, country_id=78,
//      methodology=in_person, locale=en, exam_date, page; max 200),
//      undated category+city fallback filtered by date when the dated
//      call is empty, then verified DB sessions when Qiwa is empty.
//      Each live session is enriched only by getTestCenterFromDatabase:
//      exact exam_sessions.session/token, exact exam_bookings session,
//      coordinates, then a strictly single-centre city.
//   2. SessionScannerController::scanByCity: undated category+city
//      exam_sessions (per_page=100, page, locale=en, max 10 pages),
//      learning named sessions into exam_sessions/test_centers.
//   3. revealDateCenters/bookSingleSession: reserve the exact dated
//      session, read create-response centre/time/seats, override from
//      DB by numeric session id, then exact-token DB / coordinates /
//      single-centre city, then fetchTestCenterViaPayment
//      (POST /payments, GET /payments/{id}) when the centre is still
//      unknown. Learned centre/session rows are saved for every user.
//   4. bookVerifiedSession: a verified numeric DB session is booked by
//      GET exam_sessions/{numericId} for a fresh encrypted token, then
//      the same reservation POST.
//
// Deliberately NOT used: resolveAndSaveTestCenter and buildTestCenterMap
// (zero callers), getTestCenterBySession's reservations-list centre
// lookup (route exists, no UI caller; bookSingleSession explicitly
// skips the list), reservation detail GET as a centre source
// (bookSingleSession explicitly skips it as 404 while unpaid), the
// public availability checker's parallel master-credential probes that
// never cancel, invented seats/centre ids, and hard-coded session fixes.
//
// VEO safety is part of the design, not bolted on: only the operator's
// own credential, sequential probes capped at ten per date (unresolved first), pre-probe unpaid
// guard, cancel-first release, persistent probe block + cleanup, honest
// Not-resolved rows, upstream status/message, and sanitized UI
// diagnostics. POST /payments creates a Qiwa payment/checkout object so
// its detail can be read; it does not enter a card or charge anything.

// One dated run resolves every session on the date (cap 25,
// sequential creates, stop on lock/auth/limit). The old shared
// budget of 5 left part of a 4-session date centre-unknown when
// earlier scan dates had spent it (2026-12-19).
const PROBE_RESERVATION_MAX_PER_RUN = MAX_DATED_SESSION_RESOLVE;
const PROBE_CANCEL_REASON = "Probe reservation released by VEO";

type PaccoCentreInfo = {
  id: string | null;
  name: string;
  address: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
};

type ProbeReservationResult = {
  resolved: boolean;
  session: PaccoSessionOut | null;
  centreSource:
    | "probe_create"
    | "probe_database"
    | "probe_coordinates"
    | "probe_payment"
    | "probe_reservation_list"
    | "probe_ticket"
    | "session_detail"
    | "probe_temporary_preview"
    | "credit_centre_unknown"
    | null;
  reservationId: string | null;
  released: boolean | null;
  releaseVia: "cancel" | "list_gone" | null;
  warning: string | null;
  status: number;
  message: string;
  limitReached: boolean;
  pendingTransaction: boolean;
  paymentCreated: boolean;
  checkoutId: string | null;
  keptDraft: boolean;
  authExpired: boolean;
  unknownCreation: boolean;
  // Qiwa refused payment creation because the account holds
  // reservation credit (live 2026-12-13 21:45) — the payment-detail
  // centre reveal cannot work until the credit is spent on the
  // operator's chosen Reserve.
  creditBlocked: boolean;
  diagnostic: string;
};

function paccProbeLimitReached(status: number, message: string): boolean {
  return (
    status === 429 ||
    /rate.?limit|too many|maximum number|exceeded the (allowed|maximum)|try again in/i.test(
      message,
    )
  );
}

// Zip guide + live 2026-12-13: a POST /payments checkout stays in
// pending status and locks the category for ~8-10 minutes; PACC then
// answers reservation/payment creation with this 422. There is no
// payment-cancel endpoint anywhere in the zip.
function paccPendingTransaction(message: string): boolean {
  return /already a transaction with pending status|pending transaction/i.test(message);
}

// Live 2026-12-13 (Water Tanks Cleaner, Bengali): probe create
// answered HTTP 422 "Exam engine code not found" — the language_code
// sent is not a registered exam-engine code for this category.
// Retrying the same code on the next session only burns Qiwa's
// rate limit (the next probe answered 429), so probing stops at
// the first such answer.
function paccExamEngineCodeNotFound(status: number, message: string): boolean {
  return status === 422 && /exam engine code/i.test(message);
}

// Live 2026-12-13 21:45 (reschedule rebook, credit given): probe
// create HTTP 200, but POST /payments answered HTTP 400 "There are
// available reservation credits in your account". Qiwa refuses
// card-payment creation while reservation credit exists, so the
// payment-detail centre reveal cannot work in reschedule state.
// Zip evidence: Pacco's credit reschedule (ExamBookingController
// rescheduleBookAllSessions/rescheduleKeepOneCancelRest) has no
// other reveal either — DB or payment detail, else "Test Center
// Unknown", and its view still lets the operator click the Unknown
// card, confirm, spend the credit, then read the official centre
// from the reservation detail. VEO mirrors that honestly and never
// spends credit on a probe/draft to reveal a centre.
function paccCreditBlockedPayment(message: string): boolean {
  return /available reservation credits/i.test(message);
}

// Pacco PaccCatalogService::extractInPersonLanguages, mirrored
// exactly: exam_engine_codes ONLY, methodology strictly in_person,
// code + language_code required; pool = targeted + the category's
// primary exam_engine (exam_engine_name match), else targeted,
// else any in-person; dedup by language_code; Bengali first.
// VEO previously read prometric_codes first, allowed a missing
// methodology, and ignored the primary engine — for categories
// where the prometric entry differs from the registered exam
// engine code, probe/reserve then sent a code Qiwa does not know
// ("Exam engine code not found", Water Tanks Cleaner 2026-12-13).
type PaccExamLanguage = {
  code: string;
  languageCode: string;
  name: string;
};

const PACC_LANGUAGE_PRIORITY: Record<string, number> = {
  bn: 1,
  en: 2,
  ar: 3,
  hi: 4,
  ur: 5,
  ne: 6,
};

function paccSortExamLanguages(
  langs: PaccExamLanguage[],
): PaccExamLanguage[] {
  return [...langs].sort((a, b) => {
    const pa = PACC_LANGUAGE_PRIORITY[a.languageCode] ?? 99;
    const pb = PACC_LANGUAGE_PRIORITY[b.languageCode] ?? 99;
    if (pa !== pb) return pa - pb;
    return a.name.localeCompare(b.name, undefined, {
      sensitivity: "base",
    });
  });
}

function paccLanguageIsoFromName(name: string | null): string | null {
  const n = (name ?? "").trim().toLowerCase();
  const map: Record<string, string> = {
    bengali: "bn", bangla: "bn", english: "en", arabic: "ar",
    hindi: "hi", urdu: "ur", nepali: "ne",
  };
  return map[n] ?? null;
}

function paccExtractInPersonLanguages(
  engineCodes: unknown,
  preferredEngine: string | null,
): PaccExamLanguage[] {
  type Entry = PaccExamLanguage & {
    nonTargeted: boolean;
    engineName: string | null;
  };
  const inPerson: Entry[] = [];
  for (const c of paccArr(engineCodes)) {
    const o = paccObj(c);
    if (!o) continue;
    if (
      paccStr(o.methodology)
        ?.toLowerCase()
        .replace(/[\s-]+/g, "_") !== "in_person"
    )
      continue;
    const code = paccStr(o.code);
    const languageCode =
      paccStr(o.language_code)?.toLowerCase() ??
      paccLanguageIsoFromName(paccStr(o.english_name));
    if (!code || !languageCode) continue;
    inPerson.push({
      code,
      languageCode,
      name:
        paccStr(o.english_name) ??
        paccStr(o.arabic_name) ??
        languageCode.toUpperCase(),
      nonTargeted: o.non_targeted === true,
      engineName: paccStr(o.exam_engine_name)?.toLowerCase() ?? null,
    });
  }
  if (inPerson.length === 0) return [];
  const preferred = preferredEngine?.toLowerCase() ?? null;
  let pool = inPerson.filter(
    (c) =>
      !c.nonTargeted &&
      (!preferred || !c.engineName || c.engineName === preferred),
  );
  if (pool.length === 0) pool = inPerson.filter((c) => !c.nonTargeted);
  if (pool.length === 0) pool = inPerson;
  const byLang = new Map<string, PaccExamLanguage>();
  for (const c of pool) {
    if (!byLang.has(c.languageCode)) {
      byLang.set(c.languageCode, {
        code: c.code,
        languageCode: c.languageCode,
        name: c.name,
      });
    }
  }
  return paccSortExamLanguages([...byLang.values()]);
}

// Resolve the language_code a centre-reveal probe may send.
// Find Exam Center / no-login centre search pick no language, and
// Exam Booking's defaults fallback hands over bare ISO "en"/"bn";
// sending either to reservation create answers HTTP 422 "Exam
// engine code not found" and the centre name never shows (live
// 2026-12-13 23:57 +06, Dhaka Car Driver category 52: probe sent
// "en", 422, probing stopped, 0 resolved). Sources, in order:
// occupation detail nested category, the occupations LIST payload
// (the source booking/zip sync exam_engine_codes from — detail
// alone read no code live 2026-12-14 00:05 +06), then the synced
// occupation_languages table. Returns null when no exam-engine
// code exists anywhere: the caller stops honestly instead of
// probing with bare ISO.
async function paccoResolveProbeLanguage(
  db: Db,
  token: string,
  args: {
    categoryId: number;
    occupationId: string;
    languageCode?: string | null;
  },
): Promise<ProbeLanguagePick | null> {
  const requested = args.languageCode ?? null;
  // An exam-engine code was already chosen (Exam Booking language
  // list) — keep it, no extra Qiwa call.
  const direct = pickProbeLanguageCode([], requested);
  if (direct) return direct;

  // Languages from one category object: exam_engine_codes first
  // (Pacco extractInPersonLanguages, Bengali first), then the
  // live-site prometric_codes fallback (in-person entries, one
  // per language, Bengali first).
  const langsFromCategory = (cat: PaccObj | null): PaccExamLanguage[] => {
    if (!cat) return [];
    const engine = paccExtractInPersonLanguages(
      cat.exam_engine_codes,
      paccStr(cat.exam_engine),
    );
    if (engine.length > 0) return engine;
    const byLang = new Map<string, PaccExamLanguage>();
    for (const c of paccArr(cat.prometric_codes)) {
      const o = paccObj(c);
      if (!o) continue;
      const methodology = paccStr(o.methodology)
        ?.toLowerCase()
        .replace(/[\s-]+/g, "_");
      if (methodology && methodology !== "in_person") continue;
      const code = paccStr(o.code);
      const languageCode =
        paccStr(o.language_code)?.toLowerCase() ??
        paccLanguageIsoFromName(paccStr(o.english_name));
      if (!code || !languageCode || byLang.has(languageCode)) continue;
      byLang.set(languageCode, {
        code,
        languageCode,
        name:
          paccStr(o.english_name) ??
          paccStr(o.arabic_name) ??
          languageCode.toUpperCase(),
      });
    }
    return paccSortExamLanguages([...byLang.values()]);
  };

  // Keep the synced table fresh for later searches, like the
  // occupations sync does (best effort only).
  const syncLangs = async (langs: PaccExamLanguage[]) => {
    if (langs.length === 0) return;
    try {
      await db
        .delete(schema.occupationLanguages)
        .where(eq(schema.occupationLanguages.categoryId, args.categoryId));
      await db.insert(schema.occupationLanguages).values(
        langs.map((l) => ({
          categoryId: args.categoryId,
          prometricCode: l.code,
          languageName: l.name,
          languageCode: l.languageCode,
          isActive: 1,
          updatedAt: new Date(),
        })),
      );
    } catch {
      // Language sync must never block centre resolution.
    }
  };

  let langs: PaccExamLanguage[] = [];

  // 1) Occupation detail (nested category when it carries codes).
  try {
    const r = await paccoCallApi(
      "GET",
      `/individual_labor_space/occupations/${encodeURIComponent(args.occupationId)}?locale=en`,
      null,
      token,
      { retries: 0, timeoutMs: 20_000 },
    );
    if (r.status >= 200 && r.status < 300) {
      const data = paccObj(r.data) ?? {};
      const occ = paccObj(data.occupation) ?? paccObj(data.data) ?? data;
      langs = langsFromCategory(
        occ ? (occupationCategory(occ) as PaccObj | null) : null,
      );
    }
  } catch {
    // Fall through to the list payload below.
  }

  // 2) Occupations LIST payload — the source booking actually
  // syncs exam_engine_codes from (zip PaccCatalogService::
  // fetchOccupationsAndSyncLanguages, locale=en). The detail
  // endpoint does not reliably carry the codes: live 2026-12-14
  // 00:05 +06 (Dhaka Car Driver category 52) detail + empty
  // synced table read no code and probing stopped before it
  // started. Fetch the list once with the reveal/auto-picked
  // credential's token (count first, one fetch — booking's own
  // pattern), match occupation id / category, sync languages.
  if (langs.length === 0) {
    try {
      let raw: PaccObj[] = [];
      const countRes = await paccoCallApi(
        "GET",
        "/individual_labor_space/occupations?per_page=1&page=1&locale=en",
        null,
        token,
        { retries: 0, timeoutMs: 20_000 },
      );
      const count = occupationPaginationState(countRes.data, 1).count;
      if (
        countRes.status >= 200 &&
        countRes.status < 300 &&
        count !== null &&
        count > 0 &&
        count <= 2000
      ) {
        const one = await paccoCallApi(
          "GET",
          `/individual_labor_space/occupations?per_page=${count}&page=1&locale=en`,
          null,
          token,
          { retries: 0, timeoutMs: 30_000 },
        );
        if (one.status >= 200 && one.status < 300) {
          raw = occupationListItems(one.data) as PaccObj[];
        }
      }
      const langsFromRaw = (rows: PaccObj[]) => {
        const hit = findOccupationForLanguage(
          rows,
          args.occupationId,
          args.categoryId,
        );
        return hit
          ? langsFromCategory(occupationCategory(hit) as PaccObj | null)
          : [];
      };
      // Booking's exact completeness rule: Qiwa may cap
      // per_page=count at 100, so a non-empty one-fetch can still
      // miss Load and Unload Worker / its category codes. The old
      // collect resolver only paged when raw was EMPTY, hence
      // Session Load failed saved 0 while Exam Booking (which
      // tops up incomplete lists) resolved LOABB. Top up whenever
      // incomplete OR the target category still has no code.
      if (!occupationListComplete(raw, count) || langsFromRaw(raw).length === 0) {
        try {
          raw = mergeOccupationListRows(
            raw,
            await paccoFetchOccupations(token),
          );
        } catch {
          // Keep whatever the one-fetch returned; synced table next.
        }
      }
      langs = langsFromRaw(raw);
      // Mirror Pacco fetchOccupationsAndSyncLanguages: sync every
      // category in the live list, not only this combo, so the
      // next collect combos hit occupation_languages instead of
      // re-failing on an empty table (fresh VPS).
      const syncedCategories = new Set<number>();
      for (const occ of raw) {
        const cat = occupationCategory(occ) as PaccObj | null;
        const categoryId =
          paccNum(paccObj(occ.category)?.id) ?? paccNum(occ.category_id);
        if (!cat || categoryId === null || syncedCategories.has(categoryId))
          continue;
        const catLangs = langsFromCategory(cat);
        if (catLangs.length === 0) continue;
        syncedCategories.add(categoryId);
        try {
          await db
            .delete(schema.occupationLanguages)
            .where(eq(schema.occupationLanguages.categoryId, categoryId));
          await db.insert(schema.occupationLanguages).values(
            catLangs.map((l) => ({
              categoryId,
              prometricCode: l.code,
              languageName: l.name,
              languageCode: l.languageCode,
              isActive: 1,
              updatedAt: new Date(),
            })),
          );
        } catch {
          // Best effort only.
        }
      }
    } catch {
      // Fall through to the synced table below.
    }
  }

  if (langs.length > 0) await syncLangs(langs);

  // 3) Synced occupation_languages table (booking list sync).
  if (langs.length === 0) {
    const rows = await db
      .select()
      .from(schema.occupationLanguages)
      .where(
        and(
          eq(schema.occupationLanguages.categoryId, args.categoryId),
          eq(schema.occupationLanguages.isActive, 1),
        ),
      );
    langs = paccSortExamLanguages(
      rows
        .map((r) => ({
          code: r.prometricCode ?? "",
          languageCode: (r.languageCode ?? "").toLowerCase(),
          name: r.languageName ?? "",
        }))
        .filter((l) => l.code && l.languageCode && l.name),
    );
  }
  return pickProbeLanguageCode(langs, requested);
}

function paccYesNo(v: boolean): string {
  return v ? "yes" : "no";
}

function paccShapeKeyNames(data: unknown): string {
  if (Array.isArray(data)) return `array(${data.length})`;
  const o = paccObj(data);
  if (!o) return typeof data;
  const keys = Object.keys(o)
    .filter((k) => /^[A-Za-z0-9_]{1,60}$/.test(k))
    .slice(0, 30);
  return `[${keys.join(",")}]`;
}

// Sanitized key-structure logging only: key names/types, never values.
function paccKeyStructure(data: unknown, depth = 0): string {
  if (data === null) return "null";
  if (Array.isArray(data)) {
    return depth >= 3 || data.length === 0
      ? `array(${data.length})`
      : `array(${data.length})[${paccKeyStructure(data[0], depth + 1)}]`;
  }
  if (typeof data === "object") {
    if (depth >= 3) return "object";
    const entries = Object.entries(data as Record<string, unknown>)
      .slice(0, 40)
      .map(([k, v]) => `${k}:${paccKeyStructure(v, depth + 1)}`);
    return `{${entries.join(",")}}`;
  }
  return typeof data;
}

function probeLog(what: string, data: unknown): void {
  console.log(`[probe] ${what} keys: ${paccKeyStructure(data)}`);
}

function paccoValidCentreName(name: string | null | undefined): boolean {
  if (!name) return false;
  return ![
    "no name found",
    "unknown",
    "pending auto-reserve",
    "n/a",
    "test center unknown",
    "",
  ].includes(name.trim().toLowerCase());
}

// Exact reservation shapes Pacco's live booking/payment code reads.
// No arbitrary wrapper walk: a candidate/profile id must never be
// mistaken for a reservation/session id.
function paccoReservationRoot(data: unknown): PaccObj {
  const root = paccObj(data) ?? {};
  return paccObj(root.reservation) ?? paccObj(root.data) ?? root;
}

function paccoReservationIdFromShape(data: unknown): string | null {
  const root = paccObj(data) ?? {};
  const nested = paccObj(root.data);
  const reservation = paccObj(root.reservation);
  return (
    paccIdStr(root.id) ??
    paccIdStr(root.reservation_id) ??
    paccIdStr(root.exam_reservation_id) ??
    paccIdStr(nested?.id) ??
    paccIdStr(nested?.reservation_id) ??
    // List/detail items can wrap the reservation: {reservation:{id}}.
    // Missing this made a kept draft "not in list" live 2026-12-13.
    paccIdStr(reservation?.id) ??
    paccIdStr(reservation?.reservation_id)
  );
}

function paccoExamSessionFromReservationShape(data: unknown): PaccObj {
  const root = paccObj(data) ?? {};
  return (
    paccObj(root.exam_session) ??
    paccObj(paccObj(root.reservation)?.exam_session) ??
    paccObj(paccObj(root.data)?.exam_session) ??
    {}
  );
}

function paccoCentreFromReservationShape(
  data: unknown,
): PaccoCentreInfo | null {
  const root = paccObj(data) ?? {};
  const reservation = paccObj(root.reservation) ?? {};
  const nested = paccObj(root.data) ?? {};
  const session = paccoExamSessionFromReservationShape(data);
  const tc =
    paccObj(session.test_center) ??
    paccObj(root.test_center) ??
    paccObj(reservation.test_center) ??
    paccObj(nested.test_center) ??
    null;
  const name =
    (tc ? (paccStr(tc.name) ?? paccStr(tc.test_center_name)) : null) ??
    paccStr(session.test_center_name) ??
    paccStr(root.test_center_name) ??
    paccStr(reservation.test_center_name);
  if (!paccoValidCentreName(name)) return null;
  return {
    id: tc
      ? (paccIdStr(tc.test_center_id) ?? paccIdStr(tc.id))
      : (paccIdStr(session.test_center_id) ??
        paccIdStr(root.test_center_id)),
    name: name!.trim(),
    address: tc
      ? paccoTestCenterAddress(tc)
      : (paccStr(session.test_center_address) ??
        paccStr(root.test_center_address)),
    city: tc
      ? (paccStr(tc.city) ?? paccStr(tc.test_center_city))
      : (paccStr(session.test_center_city) ??
        paccStr(root.test_center_city)),
    latitude: tc ? paccNum(tc.latitude) : null,
    longitude: tc ? paccNum(tc.longitude) : null,
  };
}

// Pacco resolveTestCenterFromResponse: location_link q=lat,lng first,
// then test_center latitude/longitude. No other URL guessing.
function paccoCoordsFromReservationShape(
  data: unknown,
): { lat: number; lng: number } | null {
  const root = paccObj(data) ?? {};
  const session = paccoExamSessionFromReservationShape(data);
  const link =
    paccStr(session.location_link) ??
    paccStr(root.location_link) ??
    paccStr(paccObj(root.reservation)?.location_link);
  if (link) {
    const m = link.match(/q=([\d.\-]+),([\d.\-]+)/);
    if (m) return { lat: Number(m[1]), lng: Number(m[2]) };
  }
  const centre = paccoCentreFromReservationShape(data);
  if (centre?.latitude !== null && centre?.latitude !== undefined &&
      centre.longitude !== null && centre.longitude !== undefined) {
    return { lat: centre.latitude, lng: centre.longitude };
  }
  const tc =
    paccObj(session.test_center) ?? paccObj(root.test_center) ?? null;
  const lat = tc ? paccNum(tc.latitude) : null;
  const lng = tc ? paccNum(tc.longitude) : null;
  return lat !== null && lng !== null ? { lat, lng } : null;
}

function paccoProbeFieldPresence(data: unknown): {
  centre: boolean;
  time: boolean;
  seats: boolean;
} {
  const session = paccoExamSessionFromReservationShape(data);
  const parsed = paccoSessionToOut({ ...session, id: "diagnostic" });
  return {
    centre: paccoCentreFromReservationShape(data) !== null,
    time: Boolean(parsed?.time || parsed?.startAt),
    seats:
      parsed?.availableSeats !== null &&
      parsed?.availableSeats !== undefined,
  };
}

type PaccoDbCentreMatch = {
  centre: PaccoCentreInfo | null;
  time: string | null;
  seats: number | null;
  numericSessionId: string | null;
  placeholderToken: string | null;
  source:
    | "database"
    | "database_booking"
    | "database_coordinates"
    | "single_city_center";
};

async function paccoCentreInfoFromDbRow(
  db: Db,
  name: string,
  fallback: {
    id?: string | null;
    address?: string | null;
    city?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  },
): Promise<PaccoCentreInfo> {
  const rows = await db
    .select()
    .from(schema.testCenters)
    .where(eq(schema.testCenters.name, name));
  const row =
    rows.find(
      (r) =>
        !fallback.city ||
        !r.city ||
        r.city.toLowerCase() === fallback.city.toLowerCase(),
    ) ?? rows[0];
  return {
    id: row?.centerId ?? fallback.id ?? null,
    name,
    address: row?.address || fallback.address || null,
    city: row?.city || fallback.city || null,
    latitude: row?.latitude ?? fallback.latitude ?? null,
    longitude: row?.longitude ?? fallback.longitude ?? null,
  };
}

// Pacco getTestCenterFromDatabase, in its exact order. A partial exact
// session row (time/seats learned, centre still unknown) is retained
// while the later coordinate/single-city passes run.
async function paccoCentreFromDatabase(
  db: Db,
  args: {
    sessionId: string;
    coords?: { lat: number; lng: number } | null;
    city?: string | null;
    // Pacco assumes its accumulated DB is complete enough for the
    // single-centre-city pass. A fresh VEO DB is not: after learning
    // one Dhaka centre it would falsely call Dhaka single-centre.
    // VEO therefore allows this pass only after a complete scanner
    // backfill proves one distinct named centre for the city.
    allowSingleCity?: boolean;
  },
): Promise<PaccoDbCentreMatch | null> {
  let partial: PaccoDbCentreMatch | null = null;

  const sessionRows = await db
    .select()
    .from(schema.examSessions)
    .where(
      or(
        eq(schema.examSessions.session, args.sessionId),
        eq(schema.examSessions.token, args.sessionId),
      ),
    );
  // Same session/token learned with two different centres is
  // ambiguous (token reuse / stale mapping) — never guess one.
  const distinctSessionCentres = new Set(
    sessionRows
      .filter((r) => paccoValidCentreName(r.testCenterName))
      .map((r) => r.testCenterName!.trim().toLowerCase()),
  );
  const sessionCentreAmbiguous = distinctSessionCentres.size > 1;
  for (const row of sessionRows) {
    const numericSessionId = /^\d+$/.test(row.session)
      ? row.session
      : null;
    const placeholderToken =
      row.token && !/^\d+$/.test(row.token)
        ? row.token
        : !/^\d+$/.test(row.session)
          ? row.session
          : null;
    if (!sessionCentreAmbiguous && paccoValidCentreName(row.testCenterName)) {
      return {
        centre: await paccoCentreInfoFromDbRow(db, row.testCenterName!, {
          city: row.city ?? args.city ?? null,
        }),
        time: row.time ?? "—",
        seats: freshLearnedSeats(row.availableSeats, row.seatsUpdatedAt ?? row.updatedAt, Date.now()),
        numericSessionId,
        placeholderToken,
        source: "database",
      };
    }
    if (!partial && (row.time || row.availableSeats !== null)) {
      partial = {
        centre: null,
        time: row.time ?? "—",
        seats: freshLearnedSeats(row.availableSeats, row.seatsUpdatedAt ?? row.updatedAt, Date.now()),
        numericSessionId,
        placeholderToken,
        source: "database",
      };
    }
  }

  const bookings = await db
    .select()
    .from(schema.examBookings)
    .where(eq(schema.examBookings.examSession, args.sessionId))
    .orderBy(desc(schema.examBookings.id));
  const distinctBookingCentres = new Set(
    bookings
      .filter((b) => paccoValidCentreName(b.testCenterName))
      .map((b) => b.testCenterName!.trim().toLowerCase()),
  );
  const booking =
    distinctBookingCentres.size === 1
      ? bookings.find((b) => paccoValidCentreName(b.testCenterName))
      : undefined;
  if (booking?.testCenterName) {
    return {
      centre: await paccoCentreInfoFromDbRow(db, booking.testCenterName, {
        id: booking.testCenterId,
        address: booking.testCenterAddress,
        city: booking.testCenterCity ?? args.city ?? null,
      }),
      time:
        partial?.time ??
        (booking.examTime
          ? paccoSessionTime({ start_at: booking.examTime })
          : null),
      seats:
        partial?.seats ??
        freshLearnedSeats(booking.availableSeats, booking.createdAt, Date.now()),
      numericSessionId: partial?.numericSessionId ?? null,
      placeholderToken: partial?.placeholderToken ?? null,
      source: "database_booking",
    };
  }

  if (args.coords) {
    const centres = await db.select().from(schema.testCenters);
    const withCoords = centres.filter(
      (c) =>
        c.latitude !== null &&
        c.longitude !== null &&
        paccoValidCentreName(c.name),
    );
    // Pacco booking helper: exact 0.0002 box first, then nearest
    // within 0.005 degrees.
    let match =
      withCoords.find(
        (c) =>
          Math.abs(c.latitude! - args.coords!.lat) <= 0.0002 &&
          Math.abs(c.longitude! - args.coords!.lng) <= 0.0002,
      ) ?? null;
    if (!match) {
      let bestDist = Number.POSITIVE_INFINITY;
      for (const c of withCoords) {
        const d =
          (c.latitude! - args.coords.lat) ** 2 +
          (c.longitude! - args.coords.lng) ** 2;
        if (d < bestDist) {
          bestDist = d;
          match = c;
        }
      }
      if (bestDist > 0.005 ** 2) match = null;
    }
    if (match) {
      return {
        centre: {
          id: match.centerId,
          name: match.name,
          address: match.address,
          city: match.city,
          latitude: match.latitude,
          longitude: match.longitude,
        },
        time: partial?.time ?? null,
        seats: partial?.seats ?? null,
        numericSessionId: partial?.numericSessionId ?? null,
        placeholderToken: partial?.placeholderToken ?? null,
        source: "database_coordinates",
      };
    }
  }

  if (args.city && args.allowSingleCity) {
    const centres = await db.select().from(schema.testCenters);
    const cityCentres = centres.filter(
      (c) =>
        (c.city ?? "").trim().toLowerCase() ===
          args.city!.trim().toLowerCase() &&
        paccoValidCentreName(c.name),
    );
    const distinctNames = [
      ...new Set(cityCentres.map((c) => c.name.trim().toLowerCase())),
    ];
    if (distinctNames.length === 1 && cityCentres[0]) {
      const c = cityCentres[0];
      return {
        centre: {
          id: c.centerId,
          name: c.name,
          address: c.address,
          city: c.city,
          latitude: c.latitude,
          longitude: c.longitude,
        },
        time: partial?.time ?? null,
        seats: partial?.seats ?? null,
        numericSessionId: partial?.numericSessionId ?? null,
        placeholderToken: partial?.placeholderToken ?? null,
        source: "single_city_center",
      };
    }
  }

  return partial;
}

// Pacco saveTestCenterAndSessionToDatabase, without its random centre
// id / invented date / hard-coded session fix. Every verified centre
// and numeric<->placeholder mapping is shared by all VEO operators.
async function paccoLearnCentreSession(
  db: Db,
  args: {
    numericSessionId: string | null;
    placeholderToken: string | null;
    centre: PaccoCentreInfo | null;
    coords?: { lat: number; lng: number } | null;
    categoryId?: number | null;
    occupationId?: string | null;
    city?: string | null;
    date?: string | null;
    time?: string | null;
    seats?: number | null;
    // False when seats/centre came from VEO's own DB or a saved
    // draft, not this live Qiwa read: retaining them must not
    // refresh the seat observation time.
    seatsLive?: boolean;
    centreLive?: boolean;
    languageCode?: string | null;
    source?: string | null;
  },
): Promise<void> {
  const sessionKey = args.numericSessionId ?? args.placeholderToken;
  if (!sessionKey) return;
  let testCenterId: number | null = null;
  if (args.centre && paccoValidCentreName(args.centre.name)) {
    testCenterId = await paccoUpsertTestCenter(db, {
      id: args.centre.id,
      name: args.centre.name,
      address: args.centre.address,
      city: args.centre.city ?? null,
      latitude: args.centre.latitude ?? args.coords?.lat,
      longitude: args.centre.longitude ?? args.coords?.lng,
    });
  }

  const candidates = await db
    .select()
    .from(schema.examSessions)
    .where(
      or(
        eq(schema.examSessions.session, sessionKey),
        args.placeholderToken
          ? eq(schema.examSessions.token, args.placeholderToken)
          : eq(schema.examSessions.session, sessionKey),
        args.placeholderToken
          ? eq(schema.examSessions.session, args.placeholderToken)
          : eq(schema.examSessions.session, sessionKey),
      ),
    );
  const existing =
    [...candidates].sort(
      (a, b) =>
        (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0),
    )[0] ?? null;
  const centreLearned = Boolean(
    args.centre && paccoValidCentreName(args.centre.name),
  );
  const centreChanged =
    centreLearned &&
    existing?.testCenterName &&
    existing.testCenterName.trim().toLowerCase() !==
      args.centre!.name.trim().toLowerCase();
  const values = {
    session: sessionKey,
    token:
      args.numericSessionId && args.placeholderToken
        ? args.placeholderToken
        : (existing?.token ?? null),
    testCenterId: testCenterId ?? existing?.testCenterId ?? null,
    testCenterName:
      args.centre && paccoValidCentreName(args.centre.name)
        ? args.centre.name
        : (existing?.testCenterName ?? null),
    occupationId: args.occupationId ?? existing?.occupationId ?? null,
    categoryId: args.categoryId ?? existing?.categoryId ?? null,
    // city/searchCity = Qiwa SEARCH city (Cumilla); centre city
    // (Brahmanbaria) lives in test_centers, display only.
    city: args.city ?? existing?.city ?? args.centre?.city ?? null,
    searchCity: args.city ?? existing?.searchCity ?? null,
    date: args.date ?? existing?.date ?? null,
    // A newly learned centre with no time must not keep the old
    // centre's time/seats pairing.
    time: args.time ?? (centreChanged ? null : (existing?.time ?? null)),
    language: args.languageCode ?? existing?.language ?? null,
    // Live seat count wins and stamps seatsUpdatedAt. A live
    // centre read with no seat count clears the old count (it
    // may belong to a fuller session). DB/draft-derived learns
    // retain the old count WITH its old observation time, so
    // they can never make stale seats look fresh again.
    availableSeats:
      args.seatsLive !== false && normalizeAvailableSeats(args.seats) !== null
        ? normalizeAvailableSeats(args.seats)
        : centreLearned && args.centreLive !== false
          ? null
          : normalizeAvailableSeats(existing?.availableSeats),
    seatsUpdatedAt:
      args.seatsLive !== false && normalizeAvailableSeats(args.seats) !== null
        ? Date.now()
        : centreLearned && args.centreLive !== false
          ? null
          : (existing?.seatsUpdatedAt ??
            (existing?.availableSeats !== null && existing?.availableSeats !== undefined
              ? (existing.updatedAt?.getTime() ?? null)
              : null)),
    source: args.source ?? existing?.source ?? null,
    // Freshness must move on re-learn (drizzle default only
    // fires on insert, so age/fresh checks used creation time).
    updatedAt: new Date(),
  };
  if (existing) {
    await db
      .update(schema.examSessions)
      .set(values)
      .where(eq(schema.examSessions.id, existing.id));
  } else {
    await db.insert(schema.examSessions).values(values);
  }
}

// SessionScannerController::scanByCity, bounded exactly as Pacco:
// undated category+city, per_page=100, page, locale=en, max 10 pages.
// Only named sessions are learned; unnamed placeholders prove nothing.
async function paccoScanCitySessions(
  db: Db,
  token: string,
  args: CenterFinderArgs,
): Promise<{
  status: number;
  pages: number;
  found: number;
  named: number;
  learned: number;
  complete: boolean;
  distinctCentreNames: string[];
}> {
  let status = 0;
  let pages = 0;
  let found = 0;
  let named = 0;
  let learned = 0;
  let complete = false;
  const distinctCentreNames = new Set<string>();
  for (let page = 1; page <= 10; page++) {
    const qs = new URLSearchParams({
      category_id: String(args.categoryId),
      city: args.city,
      per_page: "100",
      page: String(page),
      locale: "en",
    });
    const r = await paccoCallApi(
      "GET",
      `/individual_labor_space/exam_sessions?${qs.toString()}`,
      null,
      token,
      { retries: 0, timeoutMs: 20_000 },
    );
    status = r.status;
    if (r.status < 200 || r.status >= 300) break;
    pages++;
    const sessions = paccArr(paccObj(r.data)?.exam_sessions)
      .map((s) => paccObj(s))
      .filter((s): s is PaccObj => s !== null);
    found += sessions.length;
    for (const s of sessions) {
      const sessionId = paccIdStr(s.id);
      const centre = paccoCentreFromReservationShape(s);
      if (!sessionId || !centre) continue;
      named++;
      distinctCentreNames.add(centre.name.trim().toLowerCase());
      const tokenValue = paccStr(s.token);
      await paccoLearnCentreSession(db, {
        numericSessionId: /^\d+$/.test(sessionId) ? sessionId : null,
        placeholderToken: /^\d+$/.test(sessionId)
          ? tokenValue
          : sessionId,
        centre,
        coords: paccoCoordsFromReservationShape(s),
        categoryId: args.categoryId,
        occupationId: args.occupationId,
        city: args.city,
        date: paccoSessionDate(s),
        time: paccoSessionTime(s),
        seats: paccoAvailableSeats(s),
        languageCode: args.languageCode ?? null,
      });
      learned++;
    }
    if (!sessionsPageHasMore({ data: r.data, page, returned: sessions.length, uniqueSoFar: found })) {
      complete = true;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  return {
    status,
    pages,
    found,
    named,
    learned,
    complete,
    distinctCentreNames: [...distinctCentreNames],
  };
}

// Pacco getVerifiedCenters/getSessionsList DB fallback: future/date
// verified numeric sessions for category or occupation + city. Seats
// are never invented (Pacco's DB fallback hard-codes 10; VEO does not).
async function paccoVerifiedDbSessions(
  db: Db,
  args: CenterFinderArgs,
): Promise<CenterFinderRow[]> {
  const rows = await db
    .select()
    .from(schema.examSessions)
    .where(eq(schema.examSessions.date, args.date));
  const out: CenterFinderRow[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!/^\d+$/.test(row.session)) continue;
    // Live data only, same as every other verified read: imported
    // rows must not resurface through the Qiwa-empty fallback.
    if (row.source === "imported_database" || row.source === "verified_import")
      continue;
    if (!paccoValidCentreName(row.testCenterName)) continue;
    if (
      !verifiedRowMatchesSearch(row, {
        categoryId: args.categoryId,
        occupationId: args.occupationId,
        city: args.city,
      })
    ) {
      continue;
    }
    if (seen.has(row.session)) continue;
    seen.add(row.session);
    const centre = await paccoCentreInfoFromDbRow(
      db,
      row.testCenterName!,
      { city: null },
    );
    out.push({
      sessionId: row.token ?? row.session,
      resolved: Boolean(row.time),
      source: "verified_database",
      centerId: centre.id,
      centerName: centre.name,
      centerAddress: centre.address,
      centerCity: centre.city ?? null,
      examTime: row.time,
      startAt: null,
      availableSeats: freshLearnedSeats(row.availableSeats, row.seatsUpdatedAt ?? row.updatedAt, Date.now()),
      reservationId: null,
    });
    if (out.length >= 60) break;
  }
  return out;
}

// Learned verified centres (shared exam_sessions DB) with a proved
// centre + time for this occupation/category + city. User
// 2026-12-14 01:05 +06 removed the separate Verified Test Centers
// UI section: these rows now merge directly onto Sessions rows
// (exact session/token match only) so the centre
// shows before Reserve/slip. Server learning/auto reveal stays.
// Seats are as last learned and may have changed.
function paccoDhakaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

const paccoVerifiedCentreShape = z.object({
  sessionId: z.string(),
  centerName: z.string(),
  centerAddress: z.string().nullable(),
  centerCity: z.string().nullable(),
  date: z.string(),
  time: z.string(),
  availableSeats: z.number().nullable(),
  language: z.string().nullable(),
  // verified_import = operator-pasted verified-centers response;
  // null/other = learned from a real Qiwa reveal in VEO.
  source: z.string().nullable(),
});

// Zip getVerifiedCenters (ExamBookingController.php:1465): future
// exam_sessions, numeric session, valid centre name, category OR
// occupation, city exact (case-insensitive), date filters only when
// given (reschedule blade passes '' = all future dates), order date
// asc then centre name asc, limit 60, dedup by session, address/city
// from test_centers by name, time '—' when unknown.
async function paccoVerifiedCentreRows(
  db: Db,
  args: {
    categoryId: number;
    occupationId: string;
    city?: string;
    date?: string;
  },
): Promise<z.infer<typeof paccoVerifiedCentreShape>[]> {
  const today = paccoDhakaToday();
  const rows = await db.select().from(schema.examSessions);
  const out: z.infer<typeof paccoVerifiedCentreShape>[] = [];
  const seen = new Set<string>();
  // Newest learning first so dedup keeps the freshest row per session.
  const sorted = [...rows].sort((a, b) => (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0) || b.id - a.id);
  for (const row of sorted) {
    if (!/^\d+$/.test(row.session)) continue;
    // Live data only: never serve imported/old database rows.
    if (row.source === "imported_database" || row.source === "verified_import")
      continue;
    if (row.source === ADMIN_CENTRE_STORE_SOURCE && !adminStoredRowFresh(row, Date.now(), today)) continue;
    if (!paccoValidCentreName(row.testCenterName)) continue;
    if (!row.date || row.date < today) continue;
    if (args.date && row.date !== args.date) continue;
    // Occupation mapping: category OR occupation id OR
    // occupation_key alias (Load and Unload Worker id 2061 /
    // key 933301 / category 159); city case-insensitive.
    if (
      !verifiedRowMatchesSearch(row, {
        categoryId: args.categoryId,
        occupationId: args.occupationId,
        city: args.city,
      })
    )
      continue;
    if (seen.has(row.session)) continue;
    seen.add(row.session);
    const centre = await paccoCentreInfoFromDbRow(
      db,
      row.testCenterName!,
      { city: null },
    );
    out.push({
      sessionId: row.session,
      centerName: centre.name,
      centerAddress: centre.address,
      centerCity: centre.city ?? null,
      date: row.date,
      time: row.time ?? "—",
      availableSeats: freshLearnedSeats(row.availableSeats, row.seatsUpdatedAt ?? row.updatedAt, Date.now()),
      language: row.language,
      source: row.source ?? null,
    });
    if (out.length >= 60) break;
  }
  return out.sort((a, b) =>
    a.date !== b.date
      ? a.date < b.date
        ? -1
        : 1
      : a.centerName !== b.centerName
        ? a.centerName < b.centerName
          ? -1
          : 1
        : a.time < b.time
          ? -1
          : a.time > b.time
            ? 1
            : 0,
  );
}


// Zip single_center_city: exactly one distinct centre name in
// test_centers for the city -> {is_single,name,address,city}, else
// null. Blade shows a banner naming that centre.
const paccoSingleCenterCityShape = z
  .object({
    isSingle: z.boolean(),
    name: z.string(),
    address: z.string(),
    city: z.string(),
  })
  .nullable();

async function paccoSingleCenterCity(
  db: Db,
  city?: string,
): Promise<z.infer<typeof paccoSingleCenterCityShape>> {
  const wanted = (city ?? "").trim().toLowerCase();
  if (wanted === "") return null;
  const rows = await db.select().from(schema.testCenters);
  const inCity = rows.filter(
    (r) => (r.city ?? "").trim().toLowerCase() === wanted && r.name,
  );
  const names = [...new Set(inCity.map((r) => r.name))];
  if (names.length !== 1) return null;
  const first = inCity[0]!;
  return {
    isSingle: true,
    name: first.name,
    address: first.address ?? "",
    city: first.city ?? (city as string),
  };
}

// Multi-date Verified scan (user 2026-12-13 22:38 +06: not just
// two dates — whichever date has a session, its centre
// shows for that date, like the booking system resolves per
// date). Reads ALL available dates for occupation+city, then
// resolves each date that has no verified card yet through the
// same resolver as booking (DB → scanner → bounded probe+payment
// reveal where Qiwa allows), learning every resolved centre into
// the shared verified DB. Safety unchanged: sequential dates, ONE
// shared probe budget for the whole run (never multiplied per
// date), stop on credit-block / pending lock / auth / limit /
// probe block, never spend credit, probe reservations released
// (not kept as drafts here). A credit-holding account is detected
// up front: Qiwa refuses the payment reveal while credit exists,
// so no probe is even attempted — DB/scanner learning still runs
// and the note says centres populate from booking searches on
// accounts without credit, or Import.
const VERIFIED_SCAN_MAX_DATES = 12;

async function paccoVerifiedAvailableDatesDiag(
  token: string,
  args: { categoryId: number; city: string; countryId?: number | null },
): Promise<{ dates: string[]; proven: boolean; source: string; diag: AvailableDatesDiag }> {
  const today = paccoDhakaToday();
  // Live-site params (fetchAvailableDatesForCity): category_id,
  // country_id, start_at_date_from, available_seats
  // greater_than::0, status scheduled (+ per_page/page/locale=en
  // in paccoFetchAvailableDates). No city param exists — items
  // are filtered by test_center.city, parsed robustly (string or
  // nested/localized object) in parseAvailableDatesItems.
  const params: Record<string, string | number> = {
    category_id: args.categoryId,
    start_at_date_from: today,
    available_seats: "greater_than::0",
    status: "scheduled",
  };
  if (args.countryId !== null && args.countryId !== undefined) {
    params.country_id = args.countryId;
  }
  let diag: AvailableDatesDiag = {
    itemsSeen: 0, cityMatched: 0, cityOther: 0, cityMissing: 0,
    dateParsed: 0, dateUnparsed: 0, dates: [], sampleDates: [], proven: false,
  };
  try {
    const items = await paccoFetchAvailableDates(token, params);
    diag = parseAvailableDatesItems(items, { city: args.city, today });
    if (diag.dates.length > 0)
      return { dates: diag.dates, proven: diag.proven, source: "available_dates", diag };
  } catch {
    // Uncertain — fall through to the sessions-derived list,
    // which is never treated as proven for skipping.
  }
  const dates = new Set<string>(diag.dates);
  try {
    const sessions = await paccoFetchSessions(token, {
      category_id: args.categoryId,
      city: args.city,
    });
    for (const sess of sessions) {
      const d = paccoSessionDate(sess);
      if (d && d >= today) dates.add(d.slice(0, 10));
    }
  } catch { /* uncertain stays uncertain */ }
  const sorted = [...dates].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  return {
    dates: sorted, proven: false,
    source: diag.itemsSeen > 0 ? "available_dates_uncertain+sessions" : "sessions_fallback",
    diag: { ...diag, dates: sorted, sampleDates: sorted.slice(0, 6) },
  };
}

async function paccoVerifiedAvailableDates(
  token: string,
  args: { categoryId: number; city: string; countryId?: number | null },
): Promise<string[]> {
  return (await paccoVerifiedAvailableDatesDiag(token, args)).dates;
}

async function paccoRevealCandidateId(db: Db, userId: number): Promise<number | null> {
  const rows = await db.select().from(schema.settings).where(eq(schema.settings.key, `reveal_candidate:${userId}`)).limit(1);
  const n = Number(rows[0]?.value);
  return Number.isInteger(n) && n > 0 ? n : null;
}
// Auto-pick a reveal candidate for centre reveal: configured
// candidate preferred, otherwise ANY saved Active candidate of this
// operator with zero reservation credit (balance checks bounded,
// probe-block checked), excluding the credit credential itself.
// Shared by no-login centre search (exclude null), the verified
// scan, and Reschedule Load Sessions — previously only centre
// search auto-picked, so reschedule scan/Load Sessions with no
// configured candidate and credit on the account revealed nothing
// forever (probe budget 0). Probes on the picked candidate are
// released by the resolver; no credit/card on either account.
async function paccoAutoPickRevealCandidate(
  db: Db,
  userId: number,
  args: {
    occupationId: string;
    excludeCredentialId: number | null;
    categoryId?: number | null;
  },
): Promise<{
  configuredId: number | null;
  pick: Awaited<ReturnType<typeof pickAutoRevealCandidateRotating>>;
  cred: QiwaCredentialRow | null;
}> {
  const configuredId = await paccoRevealCandidateId(db, userId);
  const saved = await db
    .select()
    .from(schema.qiwaCredentials)
    .where(eq(schema.qiwaCredentials.userId, userId));
  const ordered = orderRescheduleRevealCandidates(
    saved.map((r) => ({
      id: r.id,
      name: r.name,
      status: r.status,
      hasToken: Boolean(r.token),
    })),
    configuredId,
    args.excludeCredentialId,
  );
  const byId = new Map(saved.map((r) => [r.id, r]));
  // Rotation (2026-12-14 01:52): Qiwa's pending-checkout lock is
  // server-side per candidate+category and cannot be removed, so
  // a lock-tracked candidate is skipped and the next saved
  // zero-credit candidate is tried (bounded). Lock expiry is
  // pruned here; wait is reported only when all are locked.
  const pick = await pickAutoRevealCandidateRotating(ordered, async (c) => {
    if (args.categoryId !== null && args.categoryId !== undefined) {
      const key = revealLockKey(userId, c.id, args.categoryId);
      const wait = revealWaitMinutes(
        revealCheckoutLockUntil.get(key),
        Date.now(),
      );
      if (wait > 0)
        return { credits: 0, blocked: false, lockedWaitMinutes: wait };
      revealCheckoutLockUntil.delete(key);
    }
    const cred = byId.get(c.id)!;
    const rc = await paccoReservationCredits(
      cred.token as string,
      args.occupationId,
    );
    return {
      credits: rc.credits,
      blocked:
        rc.credits === 0
          ? Boolean(await probeBlockCheck(db, userId, cred))
          : false,
    };
  });
  return {
    configuredId,
    pick,
    cred: pick.kind === "picked" ? (byId.get(pick.candidate.id) ?? null) : null,
  };
}

// Load Sessions auto-reveal guard: one bounded auto reveal scan per
// user+credit credential+category+city+date per 5 minutes, on top
// of the scan's own per-date rerun guards. Prevents Load Sessions
// re-probing another candidate on every click while credit blocks
// the reveal on the booking account.
const rescheduleRevealScanLastRun = new Map<string, number>();
// Pending-checkout lock expiry per reveal candidate+category
// (8-10 min, no payment-cancel endpoint). Probing inside the
// lock only burns Qiwa 429s, so Scan All reports the wait
// instead of probing (proper check 2026-12-14 01:40).
const revealCheckoutLockUntil = new Map<string, number>();
function revealLockKey(userId:number, credentialId:number, categoryId:number){return `${userId}|${credentialId}|${categoryId}`;}

// Live-learned rows for the merge, token-aware. LIVE DATA ONLY
// (user 2026-12-14 01:38 +06): exact date only, imported/old
// database sources excluded — centres come from live Qiwa
// reveals (Exam Booking resolver / Scan All on a zero-credit
// candidate) learned into this DB, never nearest-date mapping.
async function paccoVerifiedMergeRows(
  db: Db,
  args: {
    categoryId: number;
    occupationId: string;
    city: string;
    date: string;
  },
): Promise<VerifiedMergeRow[]> {
  const rows = await db.select().from(schema.examSessions);
  const seen = new Set<string>();
  // Newest learning first so dedup keeps the freshest row per session.
  const candidates = [...rows]
    .sort((a, b) => (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0) || b.id - a.id)
    .filter((row) => {
      if (!/^\d+$/.test(row.session)) return false;
      if (row.source === "imported_database" || row.source === "verified_import")
        return false;
      // Admin-loaded exact session/token centre+time evidence is
      // still exact live-read evidence after 24h (loaded display
      // already shows it, seats stale-labelled). Excluding it here
      // left credit rows Centre-after-Reserve while the loaded
      // centre existed. Seat freshness is filtered separately
      // below; date is exact/future via the caller + row.date.
      if (row.source === ADMIN_CENTRE_STORE_SOURCE && (!row.date || row.date < paccoDhakaToday())) return false;
      if (!paccoValidCentreName(row.testCenterName)) return false;
      if (row.date !== args.date) return false;
      if (
        !verifiedRowMatchesSearch(row, {
          categoryId: args.categoryId,
          occupationId: args.occupationId,
          city: args.city,
        })
      )
        return false;
      if (seen.has(row.session)) return false;
      seen.add(row.session);
      return true;
    })
    .slice(0, 80);
  const out: VerifiedMergeRow[] = [];
  for (const row of candidates) {
    const centre = await paccoCentreInfoFromDbRow(db, row.testCenterName!, {
      city: row.city ?? args.city,
    });
    out.push({
      sessionId: row.session,
      token: row.token ?? null,
      centerName: centre.name,
      centerAddress: centre.address,
      centerCity: centre.city ?? null,
      date: row.date as string,
      time: row.time ?? "—",
      availableSeats: freshLearnedSeats(row.availableSeats, row.seatsUpdatedAt ?? row.updatedAt, Date.now()),
      language: row.language,
      source: row.source ?? null,
      categoryId: row.categoryId ?? null,
      occupationId: row.occupationId ?? null,
      city: row.city ?? null,
      searchCity: row.searchCity ?? null,
    });
  }
  return out;
}

// Cache recheck: unresolved / credit_centre_unknown rows
// re-check live-learned rows before serving (exact session/token,
// exact session/token only, never borrowed by date+city). Returns
// merge + exact-date counts for the honest note.
async function paccoMergeVerifiedIntoResult(
  db: Db,
  userId: number,
  args: CenterFinderArgs,
  result: z.infer<typeof centerFinderResultShape>,
): Promise<{
  mergedCount: number;
  exactDateVerifiedCount: number;
}> {
  if (!result.sessions.some((row) => !row.resolved)) {
    return { mergedCount: 0, exactDateVerifiedCount: 0 };
  }
  const verified = await paccoVerifiedMergeRows(db, args);
  const before = new Map(result.sessions.map((row) => [row.sessionId, row]));
  const merged = mergeVerifiedCentresOntoSessions(
    result.sessions,
    verified,
    args.date,
    {
      city: args.city,
      categoryId: args.categoryId,
      occupationId: args.occupationId,
    },
  );
  result.sessions = merged.sessions;
  result.resolvedCount = result.sessions.filter((row) => row.resolved).length;
  result.unresolvedCount = result.sessions.filter(
    (row) => !row.resolved,
  ).length;
  if (merged.mergedCount > 0) {
    for (const row of result.sessions) {
      const prev = before.get(row.sessionId);
      if (
        !prev ||
        (prev.centerName === row.centerName &&
          prev.resolved === row.resolved &&
          prev.source === row.source)
      )
        continue;
      await db
        .update(schema.centerFinderSessions)
        .set({
          centerId: row.centerId,
          centerName: row.centerName,
          centerAddress: row.centerAddress,
          centerCity: row.centerCity,
          examTime: row.examTime,
          availableSeats: row.availableSeats,
          resolved: row.resolved ? 1 : 0,
          source: row.source,
        })
        .where(
          and(
            eq(schema.centerFinderSessions.veoUserId, userId),
            eq(schema.centerFinderSessions.credentialId, args.credentialId),
            eq(schema.centerFinderSessions.categoryId, args.categoryId),
            eq(schema.centerFinderSessions.city, args.city),
            eq(schema.centerFinderSessions.examDate, args.date),
            eq(schema.centerFinderSessions.sessionId, row.sessionId),
          ),
        );
    }
  }
  return {
    mergedCount: merged.mergedCount,
    exactDateVerifiedCount: merged.exactDateVerifiedCount,
  };
}

async function paccoVerifiedMultiDateScan(
  db: Db,
  userId: number,
  cred: QiwaCredentialRow,
  revealCred: QiwaCredentialRow | null,
  args: {
    credentialId: number;
    occupationId: string;
    categoryId: number;
    city: string;
    countryId?: number | null;
    languageCode?: string | null;
    date?: string;
    force?: boolean;
    // Merge-first: session rows on the selected date still
    // unresolved after learned centres merged. Covered dates
    // are not probed (no new checkout) unless this is > 0.
    selectedUnresolvedCount?: number;
  },
): Promise<{
  availableDates: string[];
  scannedDates: string[];
  creditBlocked: boolean;
  note: string;
  stoppedReason: string | null;
  skippedDates: string[];
}> {
  const token = cred.token as string;
  const before = await paccoVerifiedCentreRows(db, args);
  const coveredBefore = new Set(before.map((c) => c.date));
  let availableDates: string[] = [];
  try {
    availableDates = await paccoVerifiedAvailableDates(token, args);
  } catch (e) {
    const centers = await paccoVerifiedCentreRows(db, args);
    return {
      availableDates,
      scannedDates: [],
      creditBlocked: false,
      stoppedReason: "available-dates list did not answer",
      skippedDates: [],
      note: `Qiwa did not answer the available-dates list (${e instanceof Error ? e.message : "unknown error"}), so no dates were scanned. ${centers.length} previously verified centre(s) are learned for ${args.city} and show in session rows.`,
    };
  }
  const missing = availableDates.filter((d) => !coveredBefore.has(d));
  // Selected date first ALWAYS (even when Qiwa's available-dates
  // list omits it — dropping it revealed other dates while the
  // date on screen stayed centre-unknown, live 2026-12-14).
  const ordered = scanDateOrder(availableDates, args.date, coveredBefore);
  const credits = await paccoReservationCredits(token, args.occupationId);
  const creditBlocked = (credits.credits ?? 0) > 0;
  // Credit process (zip): centre-before-slip comes from the verified
  // DB bridge; Qiwa refuses payment reveal on the credit account.
  // Reveal candidate (configured preferred, otherwise auto-picked
  // saved candidate WITHOUT credit — see paccoAutoPickRevealCandidate)
  // auto-runs the booking resolver probes, released, centres learned
  // into shared DB. No credit/card.
  let probeCred = cred;
  let revealNote: string | null = null;
  if (creditBlocked && revealCred && revealCred.id !== cred.id) {
    const rc = await paccoReservationCredits(revealCred.token as string, args.occupationId);
    if (rc.credits === 0 && !(await probeBlockCheck(db, userId, revealCred))) {
      probeCred = revealCred;
      revealNote = "Centre reveal ran automatically on a saved candidate without credit (configured candidate preferred, otherwise auto-picked); probe reservations were released and centres learned into the shared verified database. No credit or card was used on either account; a reveal checkout may lock that category on the reveal candidate for about 8-10 minutes.";
    } else {
      revealNote = rc.credits === null
        ? "Reveal candidate could not be confirmed credit-free, so no reveal probe ran."
        : rc.credits > 0
          ? "Reveal candidate also holds reservation credit, so no reveal probe ran — login a candidate without credit once in Exam Booking."
          : "Reveal candidate is probe-blocked, so no reveal probe ran — clean up its held reservation first.";
    }
  }
  // Lock-tracked probe candidate: probing inside Qiwa's pending-
  // checkout lock only burns 429s. Callers rotate to an unlocked
  // candidate first; this is the last-resort guard.
  const probeLockWait = revealWaitMinutes(
    revealCheckoutLockUntil.get(revealLockKey(userId, probeCred.id, args.categoryId)),
    Date.now(),
  );
  if (probeLockWait > 0 && !(creditBlocked && probeCred.id === cred.id)) {
    revealNote = `Reveal candidate (${probeCred.name}) er category te pending checkout lock ache — aro ~${probeLockWait} minute wait, ba credit chara arekta candidate login korle reveal rotate kore oitay cholbe. Probing ekhon korle Qiwa 429 dibe, tai probe kori nai.`;
  }
  const probeBudget = {
    remaining:
      (creditBlocked && probeCred.id === cred.id) || probeLockWait > 0
        ? 0
        : PROBE_RESERVATION_MAX_PER_RUN,
  };
  const scannedDates: string[] = [];
  const skipped: string[] = [];
  let stoppedReason: string | null = null;
  for (const date of ordered.slice(0, VERIFIED_SCAN_MAX_DATES)) {
    // Merge-first: centre already learned for this date — do not
    // create a reveal checkout for it. Selected date probes only
    // while its session rows are still unresolved after merge.
    if (
      !shouldProbeScanDate({
        date,
        selectedDate: args.date,
        coveredDates: coveredBefore,
        selectedUnresolvedCount: args.selectedUnresolvedCount,
      })
    ) {
      skipped.push(date);
      continue;
    }
    // Shared probe budget spent: probing more dates would run the
    // resolver with zero probes, set their rerun guards, and count
    // them as scanned — centre would stay unknown behind a guard.
    if (probeBudget.remaining <= 0) {
      stoppedReason =
        "the shared probe budget for this scan was used — wait for the pending checkout lock (about 8-10 minutes), then Scan All Sessions once";
      break;
    }
    const finderArgs: CenterFinderArgs = {
      credentialId: probeCred.id,
      categoryId: args.categoryId,
      occupationId: args.occupationId,
      city: args.city,
      date,
      countryId: args.countryId ?? null,
      languageCode: args.languageCode ?? null,
      keepProbeDrafts: false,
      probeBudget,
    };
    const lastRun =
      centerFinderLastRun.get(centerFinderKey(userId, finderArgs)) ?? 0;
    if (!args.force && Date.now() - lastRun < CENTER_FINDER_MIN_RERUN_MS) {
      skipped.push(date);
      continue;
    }
    // Never probe a date where the operator already holds a kept
    // draft — the pre-probe guard would engage the probe block on
    // their own booking. That date resolves via the draft/booking.
    const drafts = await paccoDraftRowsForCombo(
      db,
      userId,
      probeCred.id,
      date,
      args.city,
    );
    if (drafts.length > 0) {
      skipped.push(date);
      continue;
    }
    let result: z.infer<typeof centerFinderResultShape>;
    try {
      result = await centerFinderRunFixSearch(db, userId, probeCred, finderArgs);
    } catch (e) {
      stoppedReason =
        e instanceof Error ? e.message : "Session resolution failed.";
      break;
    }
    scannedDates.push(date);
    const note = result.note ?? "";
    if (
      result.sessions.some((s) => s.source === "credit_centre_unknown") ||
      note.includes("holds reservation credit")
    ) {
      stoppedReason =
        "Qiwa refused the centre reveal because this account holds reservation credit";
      break;
    }
    if (result.probeBlock) {
      stoppedReason =
        "probing is blocked for this account until the held reservation is cleaned up";
      break;
    }
    if (note.includes("Centre reveal created a Qiwa payment checkout")) {
      // The reveal itself created the pending checkout: this
      // category is now locked ~8-10 min on the probe candidate.
      // Record it and stop — probing the next date (or an
      // immediate Scan All retry) only burns Qiwa 429s.
      stoppedReason =
        "a pending Qiwa checkout locks this category for about 8-10 minutes";
      revealCheckoutLockUntil.set(revealLockKey(userId, probeCred.id, args.categoryId), Date.now() + 10*60*1000);
      break;
    }
    if (
      note.includes("pending") &&
      (note.includes("checkout") || note.includes("locks this category"))
    ) {
      stoppedReason =
        "a pending Qiwa checkout locks this category for about 8-10 minutes";
      revealCheckoutLockUntil.set(revealLockKey(userId, probeCred.id, args.categoryId), Date.now() + 10*60*1000);
      break;
    }
    if (/HTTP 40[13]\b/.test(note)) {
      stoppedReason = "Qiwa rejected the credential (reboot it for a fresh code)";
      break;
    }
    if (/HTTP 429\b/.test(note)) {
      stoppedReason = "Qiwa rate limit (HTTP 429) — wait 2-10 minutes, then Scan All Sessions once";
      revealCheckoutLockUntil.set(revealLockKey(userId, probeCred.id, args.categoryId), Date.now() + 10*60*1000);
      break;
    }
    if (note.includes("exam code") || note.includes("probe limit")) {
      stoppedReason = "Qiwa's probe/exam-code limit for this run was reached";
      break;
    }
  }
  const centers = await paccoVerifiedCentreRows(db, args);
  const coveredNow = new Set(centers.map((c) => c.date));
  const found = Math.max(0, centers.length - before.length);
  const parts: string[] = [
    `Auto scan: ${availableDates.length} date(s) with sessions in ${args.city}, scanned ${scannedDates.length} date(s)${scannedDates.length ? ` (${scannedDates.join(", ")})` : ""}, found ${found} new verified centre(s), ${centers.length} verified centre(s) learned across ${coveredNow.size} date(s) for session rows. No credit was used.`,
  ];
  if (skipped.length > 0) {
    parts.push(
      `Skipped ${skipped.join(", ")} (resolved less than 5 minutes ago or a kept draft already holds that date).`,
    );
  }
  if (ordered.length > VERIFIED_SCAN_MAX_DATES) {
    parts.push(
      `${ordered.length - VERIFIED_SCAN_MAX_DATES} more date(s) will populate on the next scan or booking search (bounded scan).`,
    );
  }
  if (revealNote) parts.push(revealNote);
  if (creditBlocked && probeCred.id === cred.id) {
    parts.push(
      "This account holds reservation credit, so Qiwa refuses the payment lookup that reveals centres — no probe was attempted on it and no credit spent. Login a candidate without credit once in Exam Booking and centre reveal will auto-pick that candidate on the next Load Sessions (a configured reveal candidate is preferred when set); learned centres still show in session rows.",
    );
  } else if (stoppedReason) {
    parts.push(
      `Scan stopped: ${stoppedReason}. Centres already learned show in session rows; the remaining dates populate on a later scan or booking search.`,
    );
  } else if (missing.length === 0 && availableDates.length > 0) {
    parts.push("Every available date already has a verified centre.");
  }
  return {
    availableDates,
    scannedDates,
    creditBlocked: creditBlocked || Boolean(stoppedReason?.includes("reservation credit")),
    note: parts.join(" "),
    stoppedReason,
    skippedDates: skipped,
  };
}

type PaccoReservationsList = {
  status: number;
  items: PaccObj[];
  pagesFetched: number;
  complete: boolean;
};

// Safety-only reservations list. It is never a centre source in the
// rebuilt flow. Pacco sends per_page=100&locale=en; VEO adds page=
// solely so absence can be proven before a block auto-clears.
async function paccoFetchReservationsList(
  token: string,
): Promise<PaccoReservationsList> {
  const items: PaccObj[] = [];
  let status = 0;
  let pagesFetched = 0;
  for (let page = 1; page <= 5; page++) {
    const r = await paccoCallApi(
      "GET",
      `/individual_labor_space/exam_reservations?per_page=100&page=${page}&locale=en`,
      null,
      token,
      { retries: 0, timeoutMs: 15_000 },
    );
    status = r.status;
    if (r.status < 200 || r.status >= 300) {
      return { status, items, pagesFetched, complete: false };
    }
    pagesFetched++;
    const pageItems = paccArr(paccObj(r.data)?.exam_reservations)
      .map((item) => paccObj(item))
      .filter((item): item is PaccObj => item !== null);
    items.push(...pageItems);
    if (pageItems.length < 100) {
      return { status, items, pagesFetched, complete: true };
    }
  }
  return { status, items, pagesFetched, complete: false };
}

function paccoReservationItemId(item: PaccObj): string | null {
  return paccoReservationIdFromShape(item);
}

function paccoReservationItemGone(item: PaccObj): boolean {
  const root = paccoReservationRoot(item);
  const status = (
    paccStr(root.reservation_status) ??
    paccStr(root.status) ??
    paccStr(item.reservation_status) ??
    paccStr(item.status) ??
    ""
  ).toLowerCase();
  return (
    status.includes("cancel") ||
    status.includes("withdraw") ||
    status.includes("expired")
  );
}

async function paccoReservationGoneCheck(
  token: string,
  reservationId: string,
): Promise<{ gone: boolean; list: PaccoReservationsList }> {
  const list = await paccoFetchReservationsList(token);
  if (list.status < 200 || list.status >= 300) return { gone: false, list };
  const item = list.items.find(
    (i) => paccoReservationItemId(i) === reservationId,
  );
  if (!item) return { gone: list.complete, list };
  return { gone: paccoReservationItemGone(item), list };
}

async function paccoReservationConfirmedGone(
  token: string,
  reservationId: string,
): Promise<boolean> {
  return (await paccoReservationGoneCheck(token, reservationId)).gone;
}

// Pre-probe guard: never pile a probe onto an existing unpaid live
// reservation for the same category + date. Exact list-item fields
// only; numeric reservation ids are coerced like PHP.
function paccoExistingUnpaidReservation(
  items: PaccObj[],
  args: CenterFinderArgs,
  ownDraftIds?: Set<string>,
): string | null {
  for (const item of items) {
    if (paccoReservationItemGone(item)) continue;
    // Our own kept centre-reveal drafts are adoptable reservations,
    // not pile-up: exempt them or every re-search after an Exam
    // Booking reveal would block probing on its own draft.
    const itemId = paccoReservationItemId(item);
    if (itemId && ownDraftIds?.has(itemId)) continue;
    const root = paccoReservationRoot(item);
    if (root.paid === true || item.paid === true) continue;
    const status = (
      paccStr(root.reservation_status) ??
      paccStr(root.status) ??
      ""
    ).toLowerCase();
    if (status.includes("complet")) continue;
    const session = paccoExamSessionFromReservationShape(item);
    const date =
      paccStr(session.start_date_in_tc_time_zone)?.slice(0, 10) ??
      paccStr(session.start_date_in_browser_time_zone)?.slice(0, 10) ??
      paccStr(session.start_at)?.slice(0, 10) ??
      paccStr(session.test_date)?.slice(0, 10) ??
      null;
    if (date !== args.date) continue;
    const categoryIds: number[] = [];
    for (const c of paccArr(session.categories)) {
      const id = paccNum(paccObj(c)?.id);
      if (id !== null) categoryIds.push(id);
    }
    const categoryId =
      paccNum(paccObj(session.category)?.id) ??
      paccNum(session.category_id);
    if (categoryId !== null) categoryIds.push(categoryId);
    if (
      categoryIds.length > 0 &&
      !categoryIds.includes(args.categoryId)
    ) {
      continue;
    }
    const id = paccoReservationItemId(item);
    if (id) return id;
  }
  return null;
}

// Release via Pacco's official POST /cancel first; DELETE only on
// 403/404/422. Released means cancel 2xx or a complete list check
// showing gone/cancelled. DELETE 404 is never assumed gone.
async function paccoReleaseProbeReservation(
  token: string,
  reservationId: string,
  opts?: { cancelReason?: string; probe?: boolean },
): Promise<{
  released: boolean;
  via: "cancel" | "list_gone" | null;
  warning: string | null;
  cancelStatus: number;
  deleteStatus: number | null;
  listStatus: number | null;
  listComplete: boolean | null;
}> {
  const cancel = await paccoCallApi(
    "POST",
    `/individual_labor_space/exam_reservations/${encodeURIComponent(reservationId)}/cancel`,
    { cancellation_reason: opts?.cancelReason ?? PROBE_CANCEL_REASON },
    token,
    { retries: 0, timeoutMs: 15_000 },
  );
  console.log(
    `[probe] cancel reservation ${reservationId} -> HTTP ${cancel.status}`,
  );
  if (cancel.status >= 200 && cancel.status < 300) {
    return {
      released: true,
      via: "cancel",
      warning: null,
      cancelStatus: cancel.status,
      deleteStatus: null,
      listStatus: null,
      listComplete: null,
    };
  }
  const attempts = [
    `cancel answered HTTP ${cancel.status}: ${paccBookingMessage(cancel.data)}`,
  ];
  let deleteStatus: number | null = null;
  if ([403, 404, 422].includes(cancel.status)) {
    const del = await paccoCallApi(
      "DELETE",
      `/individual_labor_space/exam_reservations/${encodeURIComponent(reservationId)}`,
      null,
      token,
      { retries: 0, timeoutMs: 10_000 },
    );
    deleteStatus = del.status;
    console.log(
      `[probe] delete fallback reservation ${reservationId} -> HTTP ${del.status}`,
    );
    attempts.push(
      `delete answered HTTP ${del.status}: ${paccBookingMessage(del.data)}`,
    );
  }
  const goneCheck = await paccoReservationGoneCheck(token, reservationId);
  if (goneCheck.gone) {
    return {
      released: true,
      via: "list_gone",
      warning: null,
      cancelStatus: cancel.status,
      deleteStatus,
      listStatus: goneCheck.list.status,
      listComplete: goneCheck.list.complete,
    };
  }
  return {
    released: false,
    via: null,
    cancelStatus: cancel.status,
    deleteStatus,
    listStatus: goneCheck.list.status,
    listComplete: goneCheck.list.complete,
    warning:
      opts?.probe === false
        ? `Warning: VEO could not confirm releasing reservation ${reservationId} (${attempts.join("; ")}). An unpaid reservation may remain on this Qiwa account — check it on Qiwa before booking again.`
        : `Warning: VEO could not confirm releasing probe reservation ${reservationId} (${attempts.join("; ")}). An unpaid reservation may remain on this Qiwa account. Probing is blocked for this account until it is cleaned up — use "Cancel probe reservation" below, or cancel it on Qiwa and confirm here.`,
  };
}

// Pacco fetchTestCenterViaPayment: POST /payments creates the payment
// object, GET /payments/{id} reveals reservation.exam_session.
// test_center. No card is entered and nothing is charged here.
//
// Live 2026-12-13 21:38 (reschedule rebook, credit given): POST
// /payments answered HTTP 400 {errors} for both fresh probe
// reservations while the same combo had resolved via payment detail
// earlier that day. Pacco's PaymentController::initiate survives
// exactly this failure with pending-recovery (GET /payments matched
// by reservation, read the existing payment's detail/checkout), so
// the reveal does the same, then falls back to the reservation
// detail. The sanitized upstream error text is surfaced in
// diagnostics — keys alone never named the cause.
async function paccoFetchCentreViaPayment(
  token: string,
  reservationId: string,
  opts?: { knownCredits?: number | null },
): Promise<{
  centre: PaccoCentreInfo | null;
  numericSessionId: string | null;
  time: string | null;
  startAt: string | null;
  seats: number | null;
  coords: { lat: number; lng: number } | null;
  checkoutId: string | null;
  paymentCreated: boolean;
  creditBlocked: boolean;
  readSource: "probe_reservation_list" | "probe_ticket" | null;
  diagnostic: string;
}> {
  type RevealOut = {
    centre: PaccoCentreInfo | null;
    numericSessionId: string | null;
    time: string | null;
    startAt: string | null;
    seats: number | null;
    coords: { lat: number; lng: number } | null;
    checkoutId: string | null;
    paymentCreated: boolean;
    creditBlocked: boolean;
    readSource: "probe_reservation_list" | "probe_ticket" | null;
    diagnostic: string;
  };
  const empty: RevealOut = {
    centre: null,
    numericSessionId: null,
    time: null,
    startAt: null,
    seats: null,
    coords: null,
    checkoutId: null,
    paymentCreated: false,
    creditBlocked: false,
    readSource: null,
    diagnostic: "",
  };
  // Parse centre/time/seats/checkout out of one reservation shape
  // (payment detail, payments-list item, or reservation detail).
  const fromReservation = (
    reservation: unknown,
    checkoutSources: unknown[],
  ): Omit<RevealOut, "paymentCreated" | "creditBlocked" | "readSource" | "diagnostic"> => {
    const session = paccoExamSessionFromReservationShape(reservation);
    const parsed = paccoSessionToOut({ ...session, id: "diagnostic" });
    let checkoutId: string | null = null;
    for (const src of checkoutSources) {
      checkoutId = paccoCheckoutIdFromShape(src);
      if (checkoutId) break;
    }
    return {
      centre: paccoCentreFromReservationShape(reservation),
      numericSessionId:
        paccIdStr(session.id) ??
        paccIdStr(paccObj(reservation)?.exam_session_id),
      time: parsed?.time ?? null,
      startAt: parsed?.startAt ?? null,
      seats:
        parsed?.availableSeats ??
        paccoAvailableSeats(paccObj(reservation) ?? {}),
      coords: paccoCoordsFromReservationShape(reservation),
      checkoutId,
    };
  };
  const readPaymentDetail = async (
    paymentId: string,
    extraCheckoutSources: unknown[],
  ): Promise<{
    out: Omit<RevealOut, "paymentCreated" | "creditBlocked" | "readSource" | "diagnostic">;
    diag: string;
  }> => {
    const detail = await paccoCallApi(
      "GET",
      `/individual_labor_space/payments/${encodeURIComponent(paymentId)}?locale=en`,
      null,
      token,
      { retries: 0, timeoutMs: 25_000 },
    );
    probeLog(`payment detail HTTP ${detail.status}`, detail.data);
    const ok = detail.status >= 200 && detail.status < 300;
    const reservation = ok ? paccObj(detail.data)?.reservation : undefined;
    const presence = ok
      ? paccoProbeFieldPresence(reservation)
      : { centre: false, time: false, seats: false };
    return {
      out: ok
        ? fromReservation(reservation, [...extraCheckoutSources, detail.data])
        : { ...empty },
      diag:
        `payment detail HTTP ${detail.status}, detail keys ${paccShapeKeyNames(detail.data)}, ` +
        `detail centre ${paccYesNo(presence.centre)}, detail time ${paccYesNo(presence.time)}, ` +
        `detail seats ${paccYesNo(presence.seats)}`,
    };
  };

  // Credit-safe logic (2026-12-14): known credit > 0 skips the
  // card payment POST Qiwa would refuse (HTTP 400) — centre is
  // read from existing payment/reservation/ticket only and
  // credit is spent only at operator preview Confirm.
  const revealPlan = creditCentreRevealPlan(opts?.knownCredits);
  const post = revealPlan.skipCardPaymentCreate
    ? null
    : await paccoCallApi(
    "POST",
    "/individual_labor_space/payments?locale=en",
    {
      payment: {
        payment_method: "card",
        payable_type: "Reservation",
        payable_id: /^\d+$/.test(reservationId)
          ? Number(reservationId)
          : reservationId,
      },
    },
    token,
    { retries: 0, timeoutMs: 25_000 },
  );
  if (post) probeLog(`payment create HTTP ${post.status}`, post.data);
  const paymentId = post ? paccIdStr(paccObj(post.data)?.id) : null;
  if (post && post.status >= 200 && post.status < 300 && paymentId) {
    const { out, diag } = await readPaymentDetail(paymentId, [post.data]);
    return {
      ...out,
      paymentCreated: true,
      creditBlocked: false,
      readSource: null,
      diagnostic:
        `payment create HTTP ${post.status}, payment id parsed yes, ${diag}`,
    };
  }

  // Payment create failed (or answered without an id). Surface the
  // sanitized upstream reason, then pending-recovery like Pacco
  // PaymentController::initiate fallback 2: an existing payment for
  // this reservation (pending transaction from an earlier reveal, a
  // duplicate create, credit-covered reservation) still reveals the
  // centre through its detail. Never payable params (WAF 529).
  const errText = post ? paccBookingMessage(post.data) : "";
  let diag = post
    ? `payment create HTTP ${post.status}, payment id parsed ${paccYesNo(Boolean(paymentId))}, ` +
      `payment keys ${paccShapeKeyNames(post.data)}, payment error: ${errText}`
    : revealPlan.note;
  const list = await paccoCallApi(
    "GET",
    "/individual_labor_space/payments?per_page=25&page=1",
    null,
    token,
    { retries: 0, timeoutMs: 15_000 },
  );
  probeLog(`payment recovery list HTTP ${list.status}`, list.data);
  let recovered: Omit<RevealOut, "paymentCreated" | "creditBlocked" | "readSource" | "diagnostic"> | null =
    null;
  if (list.status >= 200 && list.status < 300) {
    for (const p of paccArr(paccObj(list.data)?.payments)) {
      const po = paccObj(p);
      if (!po) continue;
      const resId =
        paccIdStr(paccObj(po.reservation)?.id) ?? paccIdStr(po.payable_id);
      if (resId !== reservationId) continue;
      const existingId = paccIdStr(po.id);
      if (existingId) {
        const { out, diag: detailDiag } = await readPaymentDetail(
          existingId,
          [po],
        );
        recovered = out;
        diag += `; payment recovery: existing payment found, ${detailDiag}`;
      } else {
        recovered = fromReservation(po.reservation, [po]);
        diag +=
          "; payment recovery: existing payment found in list (no payment id, read list reservation)";
      }
      break;
    }
  }
  if (!recovered) {
    diag += `; payment recovery list HTTP ${list.status}, no existing payment for this reservation`;
    // Last resort: the reservation detail itself (Pacco status
    // fallback). It 404s for some pending reservations, which the
    // diagnostic records honestly.
    const detail = await paccoFetchReservation(token, reservationId);
    if (detail) {
      const root = paccoReservationRoot(detail);
      recovered = fromReservation(root, []);
      diag += `; reservation detail read, centre ${paccYesNo(Boolean(recovered.centre))}`;
    } else {
      diag += "; reservation detail not available";
    }
  }
  // Credit state (live 2026-12-13 21:45): Qiwa refused payment
  // creation because reservation credit exists. Exhaust the zip's
  // remaining non-consuming reads before giving up on the centre —
  // the reservations list (Pacco slipDownloaderReservations /
  // getTestCenterBySession shapes carry test_center) and the ticket
  // list (slipDownloaderTicket). Neither spends the credit; credit
  // is only ever applied to the operator's chosen Reserve.
  const creditBlocked = revealPlan.creditBlocked || paccCreditBlockedPayment(errText);
  let readSource: RevealOut["readSource"] = null;
  if (creditBlocked && !recovered?.centre) {
    const resList = await paccoFetchReservationsList(token);
    const item = resList.items.find(
      (i) => paccoReservationItemId(i) === reservationId,
    );
    if (item) {
      const fromList = fromReservation(item, []);
      diag +=
        `; credit state: reservations list HTTP ${resList.status}, ` +
        `reservation in list yes, centre ${paccYesNo(Boolean(fromList.centre))}`;
      if (fromList.centre || fromList.time || fromList.seats !== null) {
        recovered = {
          centre: fromList.centre ?? recovered?.centre ?? null,
          numericSessionId:
            fromList.numericSessionId ?? recovered?.numericSessionId ?? null,
          time: fromList.time ?? recovered?.time ?? null,
          startAt: fromList.startAt ?? recovered?.startAt ?? null,
          seats: fromList.seats ?? recovered?.seats ?? null,
          coords: fromList.coords ?? recovered?.coords ?? null,
          checkoutId: recovered?.checkoutId ?? null,
        };
        if (fromList.centre) readSource = "probe_reservation_list";
      }
    } else {
      diag +=
        `; credit state: reservations list HTTP ${resList.status}, ` +
        `reservation in list no (fresh unpaid reservations are omitted from the list)`;
    }
  }
  if (creditBlocked && !recovered?.centre) {
    const tickets = await paccoCallApi(
      "GET",
      `/individual_labor_space/tickets?reservation_id=${encodeURIComponent(reservationId)}&locale=en`,
      null,
      token,
      { retries: 0, timeoutMs: 15_000 },
    );
    probeLog(`ticket list HTTP ${tickets.status}`, tickets.data);
    const ticketItems = (
      paccArr(paccObj(tickets.data)?.tickets).length > 0
        ? paccArr(paccObj(tickets.data)?.tickets)
        : paccArr(paccObj(tickets.data)?.data)
    )
      .map((t) => paccObj(t))
      .filter((t): t is PaccObj => t !== null);
    let ticketCentre = false;
    for (const t of ticketItems) {
      const fromTicket = fromReservation(
        paccObj(t.reservation) ?? t,
        [],
      );
      if (fromTicket.centre || fromTicket.time || fromTicket.seats !== null) {
        recovered = {
          centre: fromTicket.centre ?? recovered?.centre ?? null,
          numericSessionId:
            fromTicket.numericSessionId ??
            recovered?.numericSessionId ??
            null,
          time: fromTicket.time ?? recovered?.time ?? null,
          startAt: fromTicket.startAt ?? recovered?.startAt ?? null,
          seats: fromTicket.seats ?? recovered?.seats ?? null,
          coords: fromTicket.coords ?? recovered?.coords ?? null,
          checkoutId: recovered?.checkoutId ?? null,
        };
        ticketCentre = Boolean(fromTicket.centre);
        if (ticketCentre) readSource = "probe_ticket";
        break;
      }
    }
    diag +=
      `; credit state: ticket list HTTP ${tickets.status}, ` +
      `tickets ${ticketItems.length}, centre ${paccYesNo(ticketCentre)}`;
  }
  return {
    ...(recovered ?? empty),
    // A recovered payment/checkout is a real pending checkout on
    // Qiwa even though this call did not create it.
    paymentCreated: Boolean(recovered?.checkoutId),
    creditBlocked,
    readSource,
    diagnostic: diag,
  };
}


// Session-detail centre read (zip bookVerifiedSession GET
// exam_sessions/{numericId}; ReservedExamBookingController
// previewSession GET exam_sessions/{tempSessionId} then reads
// test_center / location_link coordinates). Read-only: no
// reservation, payment, hold, or credit. The dated list for
// load-balancer Bangladesh is placeholders, but the detail shape
// is a legitimate Qiwa read and is tried before probing, and
// again with the numeric id a probe create returns.
async function paccoFetchSessionDetailCentre(
  token: string,
  sessionId: string,
): Promise<{
  status: number;
  message: string;
  centre: PaccoCentreInfo | null;
  numericSessionId: string | null;
  placeholderToken: string | null;
  time: string | null;
  startAt: string | null;
  seats: number | null;
  coords: { lat: number; lng: number } | null;
  date: string | null;
  diagnostic: string;
}> {
  const r = await paccoCallApi(
    "GET",
    `/individual_labor_space/exam_sessions/${encodeURIComponent(sessionId)}?locale=en`,
    null,
    token,
    { retries: 0, timeoutMs: 20_000 },
  );
  probeLog(`session detail HTTP ${r.status}`, r.data);
  const root = paccObj(r.data) ?? {};
  const session =
    paccObj(root.exam_session) ?? paccObj(root.data) ?? root;
  const detailId =
    paccIdStr(session.id) ?? paccIdStr(root.exam_session_id);
  const parsed = paccoSessionToOut({
    ...session,
    id: detailId ?? sessionId,
  });
  const centre =
    r.status >= 200 && r.status < 300
      ? paccoCentreFromReservationShape(r.data)
      : null;
  const coords =
    r.status >= 200 && r.status < 300
      ? paccoCoordsFromReservationShape(r.data)
      : null;
  const tokenValue = paccStr(session.token);
  return {
    status: r.status,
    message: paccBookingMessage(r.data),
    centre,
    numericSessionId:
      detailId && /^\d+$/.test(detailId) ? detailId : null,
    placeholderToken:
      tokenValue && !/^\d+$/.test(tokenValue)
        ? tokenValue
        : detailId && !/^\d+$/.test(detailId)
          ? detailId
          : null,
    time: parsed?.time ?? null,
    startAt: parsed?.startAt ?? null,
    seats: parsed?.availableSeats ?? null,
    coords,
    date: parsed?.date ?? paccoSessionDate(session),
    diagnostic:
      `session detail HTTP ${r.status}, centre ${paccYesNo(Boolean(centre))}, ` +
      `time ${paccYesNo(Boolean(parsed?.time || parsed?.startAt))}, ` +
      `seats ${paccYesNo(parsed?.availableSeats !== null && parsed?.availableSeats !== undefined)}, ` +
      `coordinates ${paccYesNo(Boolean(coords))}` +
      (r.status >= 200 && r.status < 300
        ? ""
        : `, error: ${paccBookingMessage(r.data)}`),
  };
}

// Temporary-seat preview (zip ReservedExamBookingController::
// previewSession, the native reschedule system): POST
// temporary_seats {exam_session_id:[id], methodology:'in_person'}
// then GET exam_sessions/{assignedId} and read test_center /
// coordinates. Credit reschedule in the zip does NOT use this —
// it is added here only as a bounded fallback after Qiwa refuses
// the payment reveal under credit, because it spends no credit
// and creates no payment. The centre is applied ONLY when the
// assigned/detail session is exactly the session being resolved
// (numeric id or placeholder token match); a load-balancer
// assignment to a different session is never shown on this row.
// The zip has no temporary-seat release call; the hold expires.
async function paccoTemporaryPreviewCentre(
  token: string,
  args: { placeholderId: string; numericSessionId: string | null; categoryId: number; countryId?: number | null },
): Promise<{
  status: number;
  message: string;
  centre: PaccoCentreInfo | null;
  numericSessionId: string | null;
  time: string | null;
  startAt: string | null;
  seats: number | null;
  coords: { lat: number; lng: number } | null;
  exactMatch: boolean;
  // Assigned-session centre even when Qiwa assigned a DIFFERENT
  // session than the placeholder row (live 2026-12-14): never
  // shown on this row, but learned so the date-city merge can
  // use it, labelled temporary_preview_assigned.
  assignedCentre: PaccoCentreInfo | null;
  assignedCoords: { lat: number; lng: number } | null;
  assignedNumericSessionId: string | null;
  assignedTime: string | null;
  assignedSeats: number | null;
  assignedDate: string | null;
  diagnostic: string;
}> {
  const post = await paccoCallApi(
    "POST",
    "/individual_labor_space/temporary_seats?locale=en",
    // Live Qiwa summary hold payload (19:59 countdown) + zip
    // previewSession: category_id/country_id required — without
    // them Qiwa answered HTTP 400 category_id missing (live
    // 2026-12-14). Same credit credential, no credit spent.
    {
      exam_session_id: [args.placeholderId],
      methodology: "in_person",
      category_id: args.categoryId,
      country_id: args.countryId ?? 78,
    },
    token,
    { retries: 0, timeoutMs: 20_000 },
  );
  probeLog(`temporary preview HTTP ${post.status}`, post.data);
  // Parse the temporary_seats RESPONSE itself for centre /
  // coordinate fields (nested temporary_seat.exam_session.
  // test_center, flat test_center_name, location_link, lat/lng)
  // — live, the assigned session detail carried none of these.
  const parsedResponse = parseTemporarySeatPreview(post.data);
  const assignedId = parsedResponse.assignedId;
  const responseCentre =
    parsedResponse.centre &&
    paccoValidCentreName(parsedResponse.centre.name)
      ? parsedResponse.centre
      : null;
  const responseSession = parsedResponse.session
    ? paccoSessionToOut({
        ...parsedResponse.session,
        id: assignedId ?? args.placeholderId,
      })
    : null;
  const keysDiag =
    parsedResponse.keys.length > 0
      ? `; temporary response keys [${parsedResponse.keys.join(", ")}]`
      : "";
  const baseDiag =
    `temporary preview HTTP ${post.status}, assigned session parsed ${paccYesNo(Boolean(assignedId))}, ` +
    `response centre ${paccYesNo(Boolean(responseCentre))}, ` +
    `response coordinates ${paccYesNo(Boolean(parsedResponse.coords))}` +
    (post.status >= 200 && post.status < 300
      ? ""
      : `, error: ${paccBookingMessage(post.data)}`);
  const emptyAssigned = {
    assignedCentre: null,
    assignedCoords: null,
    assignedNumericSessionId: null,
    assignedTime: null,
    assignedSeats: null,
    assignedDate: null,
  };
  if (post.status < 200 || post.status >= 300 || !assignedId) {
    return {
      status: post.status,
      message: paccBookingMessage(post.data),
      centre: null,
      numericSessionId: null,
      time: null,
      startAt: null,
      seats: null,
      coords: null,
      exactMatch: false,
      ...emptyAssigned,
      diagnostic: baseDiag + (responseCentre ? "" : keysDiag),
    };
  }
  const detail = await paccoFetchSessionDetailCentre(token, assignedId);
  const exactMatch =
    assignedId === args.placeholderId ||
    (args.numericSessionId !== null &&
      (assignedId === args.numericSessionId ||
        detail.numericSessionId === args.numericSessionId)) ||
    detail.placeholderToken === args.placeholderId;
  const assignedCentre = responseCentre ?? detail.centre;
  const assignedCoords = parsedResponse.coords ?? detail.coords;
  const assignedTime = responseSession?.time ?? detail.time;
  const assignedSeats = responseSession?.availableSeats ?? detail.seats;
  const assignedDate = responseSession?.date ?? detail.date;
  const assignedNumericSessionId =
    detail.numericSessionId ??
    (/^\d+$/.test(assignedId) ? assignedId : null);
  return {
    status: detail.status,
    message: detail.message,
    centre: exactMatch ? assignedCentre : null,
    numericSessionId: detail.numericSessionId,
    time: exactMatch ? assignedTime : null,
    startAt: exactMatch ? detail.startAt : null,
    seats: exactMatch ? assignedSeats : null,
    coords: exactMatch ? assignedCoords : null,
    exactMatch,
    assignedCentre,
    assignedCoords,
    assignedNumericSessionId,
    assignedTime,
    assignedSeats,
    assignedDate,
    diagnostic:
      `${baseDiag}; ${detail.diagnostic}; exact session match ${paccYesNo(exactMatch)}` +
      (exactMatch
        ? ""
        : " (assigned a different session — centre not shown on this row)") +
      (assignedCentre || assignedCoords ? "" : keysDiag),
  };
}

// Probe phases, following revealDateCenters exactly: PHASE 1 reserves
// every session first (zero POST /payments), PHASE 2 creates payment
// checkouts in parallel, PHASE 3 learns + keeps/releases. Sequential
// reserve->payment->reserve is what hit the live pending-transaction
// 422 on the second probe (2026-12-13): the first checkout stays
// pending ~8-10 min and locks the category.
type ProbeState = {
  args: {
    db: Db; token: string; credentialId: number; categoryId: number;
    occupationId: string; languageCode?: string | null;
    placeholder: PaccoSessionOut; city: string; date: string;
    userId: number;
    // Exam Booking keeps the probe as a draft: its checkout must be
    // created even when the centre is already known, so Reserve can
    // adopt + pay without a new POST hitting the pending lock.
    keepDraft?: boolean;
    knownCredits?: number | null;
  };
  postStatus: number; postData: unknown;
  reservationId: string | null;
  centre: PaccoCentreInfo | null;
  centreSource: ProbeReservationResult["centreSource"];
  numericSessionId: string | null;
  time: string | null; startAt: string | null; seats: number | null;
  // True only when seats came from a live Qiwa read in this probe
  // (create/detail/payment/temporary), not the learned DB.
  seatsLive: boolean;
  coords: { lat: number; lng: number } | null;
  durationMinutes: number | null; durationRaw: number | null;
  createPresence: { centre: boolean; time: boolean; seats: boolean };
  dbDiagnostic: string; exactDbDiagnostic: string;
  paymentDiagnostic: string;
  detailDiagnostic: string;
  temporaryDiagnostic: string;
  paymentCreated: boolean; checkoutId: string | null;
  creditBlocked: boolean;
};

async function paccoProbeCreatePhase(args: ProbeState["args"]): Promise<ProbeState> {
  const post = await paccoCallApi(
    "POST",
    "/individual_labor_space/exam_reservations?locale=en",
    {
      exam_session_id: args.placeholder.id,
      language_code: args.languageCode || "en",
      methodology: "in_person",
      credential_id: args.credentialId,
      occupation_id: Number(args.occupationId),
    },
    args.token,
    { retries: 0, timeoutMs: 20_000 },
  );
  probeLog(`create HTTP ${post.status}`, post.data);
  const reservationId = paccoReservationIdFromShape(post.data);
  const createPresence = paccoProbeFieldPresence(post.data);
  const examSession = paccoExamSessionFromReservationShape(post.data);
  const parsedCreate = paccoSessionToOut({
    ...examSession,
    id: args.placeholder.id,
  });
  let centre = paccoCentreFromReservationShape(post.data);
  let centreSource: ProbeReservationResult["centreSource"] = centre
    ? "probe_create"
    : null;
  let numericSessionId =
    paccIdStr(examSession.id) ??
    paccIdStr(paccObj(post.data)?.exam_session_id);
  let time = parsedCreate?.time ?? null;
  let startAt = parsedCreate?.startAt ?? null;
  let seats = parsedCreate?.availableSeats ?? null;
  let seatsLive = normalizeAvailableSeats(seats) !== null;
  let coords = paccoCoordsFromReservationShape(post.data);

  // Priority 1: DB by numeric session id fills an unknown centre
  // only — a live create-response centre must never be replaced
  // by a learned DB centre (that showed one centre, booked another).
  let dbDiagnostic = "database numeric lookup not checked (no numeric session parsed)";
  if (numericSessionId) {
    const dbMatch = await paccoCentreFromDatabase(args.db, {
      sessionId: numericSessionId,
      city: args.city,
    });
    dbDiagnostic =
      `database numeric lookup centre ${paccYesNo(Boolean(dbMatch?.centre))}, ` +
      `time ${paccYesNo(Boolean(dbMatch?.time))}, seats ${paccYesNo(dbMatch?.seats !== null && dbMatch?.seats !== undefined)}`;
    if (!centre && dbMatch?.centre) {
      centre = dbMatch.centre;
      centreSource = "probe_database";
    }
    time = time ?? dbMatch?.time ?? null;
    if (seats === null && dbMatch?.seats !== null && dbMatch?.seats !== undefined) {
      seats = dbMatch.seats;
      seatsLive = false;
    }
  }

  // Priority 2: exact placeholder token / bookings / coordinates /
  // strictly single-centre city.
  let exactDbDiagnostic = "database exact lookup not checked (centre already read)";
  if (!centre) {
    const dbMatch = await paccoCentreFromDatabase(args.db, {
      sessionId: args.placeholder.id,
      coords,
      city: args.city,
    });
    exactDbDiagnostic =
      `database exact lookup centre ${paccYesNo(Boolean(dbMatch?.centre))}, ` +
      `source ${dbMatch?.source ?? "none"}, time ${paccYesNo(Boolean(dbMatch?.time))}, ` +
      `seats ${paccYesNo(dbMatch?.seats !== null && dbMatch?.seats !== undefined)}`;
    if (dbMatch?.centre) {
      centre = dbMatch.centre;
      centreSource =
        dbMatch.source === "database_coordinates"
          ? "probe_coordinates"
          : "probe_database";
    }
    time = time ?? dbMatch?.time ?? null;
    if (seats === null && dbMatch?.seats !== null && dbMatch?.seats !== undefined) {
      seats = dbMatch.seats;
      seatsLive = false;
    }
    numericSessionId = numericSessionId ?? dbMatch?.numericSessionId ?? null;
  }

  return {
    args,
    postStatus: post.status,
    postData: post.data,
    reservationId,
    centre,
    centreSource,
    numericSessionId,
    time,
    startAt,
    seats,
    seatsLive,
    coords,
    durationMinutes: parsedCreate?.durationMinutes ?? null,
    durationRaw: parsedCreate?.durationRaw ?? null,
    createPresence,
    dbDiagnostic,
    exactDbDiagnostic,
    paymentDiagnostic:
      "payment lookup not checked (centre already read or create did not succeed)",
    detailDiagnostic: "session detail not checked yet",
    temporaryDiagnostic: "temporary preview not checked",
    paymentCreated: false,
    checkoutId: null,
    creditBlocked: false,
  };
}

// Session-detail read with the numeric id the probe create
// returned, before any payment object is created.
async function paccoProbeDetailPhase(state: ProbeState): Promise<void> {
  if (state.centre && state.seats !== null && state.time) {
    state.detailDiagnostic =
      "session detail not checked (centre already read)";
    return;
  }
  if (!state.numericSessionId) {
    state.detailDiagnostic =
      "session detail not checked (no numeric session parsed)";
    return;
  }
  const detail = await paccoFetchSessionDetailCentre(
    state.args.token,
    state.numericSessionId,
  );
  state.detailDiagnostic = detail.diagnostic;
  if (detail.centre) {
    state.centre = detail.centre;
    state.centreSource = "session_detail";
  } else if (detail.coords) {
    const dbMatch = await paccoCentreFromDatabase(state.args.db, {
      sessionId: state.args.placeholder.id,
      coords: detail.coords,
      city: state.args.city,
    });
    if (dbMatch?.centre) {
      state.centre = dbMatch.centre;
      state.centreSource = "probe_coordinates";
      state.detailDiagnostic +=
        "; coordinates matched a known centre in the shared database";
    }
  }
  state.time = detail.time ?? state.time;
  state.startAt = detail.startAt ?? state.startAt;
  if (normalizeAvailableSeats(detail.seats) !== null) {
    state.seats = normalizeAvailableSeats(detail.seats);
    state.seatsLive = true;
  }
  state.coords = state.coords ?? detail.coords;
}

// Temporary-preview fallback after a credit-blocked payment
// reveal. Returns true when probing must stop (auth/limit).
async function paccoProbeTemporaryPhase(
  state: ProbeState,
): Promise<boolean> {
  if (
    !shouldRunTemporaryPreview({
      centreKnown: Boolean(state.centre),
      hasReservation: Boolean(state.reservationId),
      paymentCreated: state.paymentCreated,
      creditBlocked: state.creditBlocked,
    })
  ) {
    state.temporaryDiagnostic = state.centre
      ? "temporary preview not checked (centre already read)"
      : state.paymentCreated && !state.creditBlocked
        ? "temporary preview not checked (payment reveal already created the pending checkout — no extra hold against the lock)"
        : "temporary preview not checked (no reservation)";
    return false;
  }
  const preview = await paccoTemporaryPreviewCentre(state.args.token, {
    placeholderId: state.args.placeholder.id,
    numericSessionId: state.numericSessionId,
    categoryId: state.args.categoryId,
  });
  state.temporaryDiagnostic = preview.diagnostic;
  // Learn the ASSIGNED session centre even when Qiwa assigned a
  // different session than this placeholder row: the row itself
  // never claims it, but the learned row (source
  // temporary_preview_assigned) feeds the same occupation/
  // category+city+date merge, and Reserve preview still verifies
  // Qiwa's booked centre before credit. Coordinates with no
  // centre name are matched against the test_centers directory.
  if (
    !preview.exactMatch &&
    preview.assignedNumericSessionId &&
    (preview.assignedCentre || preview.assignedCoords)
  ) {
    let learnedCentre = preview.assignedCentre;
    if (!learnedCentre && preview.assignedCoords) {
      const dbMatch = await paccoCentreFromDatabase(state.args.db, {
        sessionId: preview.assignedNumericSessionId,
        coords: preview.assignedCoords,
        city: state.args.city,
      });
      learnedCentre = dbMatch?.centre ?? null;
      if (learnedCentre) {
        state.temporaryDiagnostic +=
          "; assigned coordinates matched a known centre in the test_centers directory";
      }
    }
    if (learnedCentre) {
      await paccoLearnCentreSession(state.args.db, {
        numericSessionId: preview.assignedNumericSessionId,
        placeholderToken: null,
        centre: learnedCentre,
        coords: preview.assignedCoords,
        categoryId: state.args.categoryId,
        occupationId: state.args.occupationId,
        city: state.args.city,
        date: preview.assignedDate ?? state.args.date,
        time: preview.assignedTime,
        seats: preview.assignedSeats,
        languageCode: state.args.languageCode ?? null,
        source: "temporary_preview_assigned",
      });
      state.temporaryDiagnostic +=
        "; assigned session centre learned for date-city merge (temporary-seat preview, different session)";
    }
  }
  if (preview.centre && preview.exactMatch) {
    state.centre = preview.centre;
    state.centreSource = "probe_temporary_preview";
  } else if (preview.coords && preview.exactMatch) {
    const dbMatch = await paccoCentreFromDatabase(state.args.db, {
      sessionId: state.args.placeholder.id,
      coords: preview.coords,
      city: state.args.city,
    });
    if (dbMatch?.centre) {
      state.centre = dbMatch.centre;
      state.centreSource = "probe_coordinates";
      state.temporaryDiagnostic +=
        "; coordinates matched a known centre in the shared database";
    }
  }
  state.numericSessionId =
    state.numericSessionId ?? preview.numericSessionId;
  state.time = state.time ?? preview.time;
  state.startAt = state.startAt ?? preview.startAt;
  if (normalizeAvailableSeats(preview.seats) !== null) {
    state.seats = normalizeAvailableSeats(preview.seats);
    state.seatsLive = true;
  }
  state.coords = state.coords ?? preview.coords;
  return (
    preview.status === 401 ||
    preview.status === 403 ||
    paccProbeLimitReached(preview.status, preview.message)
  );
}

// PHASE 2 (parallel across probes, Pacco Http::pool): session
// detail first, then payment-detail centre reveal. Creates the
// pending checkout; never a card/charge.
async function paccoProbePaymentPhase(state: ProbeState): Promise<void> {
  if ((state.centre && !state.args.keepDraft) || !state.reservationId) return;
  if (state.postStatus < 200 || state.postStatus >= 300) return;
  await paccoProbeDetailPhase(state);
  const viaPayment = await paccoFetchCentreViaPayment(
    state.args.token,
    state.reservationId,
    { knownCredits: state.args.knownCredits ?? null },
  );
  state.paymentDiagnostic = viaPayment.diagnostic;
  // Retry-safe: a second reveal attempt must not erase proof a
  // checkout was already created / credit already blocked.
  state.paymentCreated = state.paymentCreated || viaPayment.paymentCreated;
  state.checkoutId = viaPayment.checkoutId ?? state.checkoutId;
  state.creditBlocked = state.creditBlocked || viaPayment.creditBlocked;
  // Payment detail is the live reservation session: it wins
  // over centre/time/seats filled earlier from the learned DB
  // (stale centre or seat count must not override live data).
  if (viaPayment.centre) {
    state.centre = viaPayment.centre;
    state.centreSource = viaPayment.readSource ?? "probe_payment";
  }
  state.numericSessionId = state.numericSessionId ?? viaPayment.numericSessionId;
  state.time = viaPayment.time ?? state.time;
  state.startAt = viaPayment.startAt ?? state.startAt;
  if (normalizeAvailableSeats(viaPayment.seats) !== null) {
    state.seats = normalizeAvailableSeats(viaPayment.seats);
    state.seatsLive = true;
  }
  state.coords = state.coords ?? viaPayment.coords;
}

// PHASE 3: learn shared DB, then keep as an adoptable draft booking
// (Exam Booking, Pacco revealDateCenters semantics: cards are already
// reserved with checkout ready; Reserve keeps one and cancels the
// rest, so no new reservation/payment POST hits the pending lock) or
// confirmed-cancel release (Find Exam Center).
async function paccoProbeFinishPhase(
  state: ProbeState,
  opts: { keepDraft: boolean },
): Promise<ProbeReservationResult> {
  const { args } = state;
  const post = { status: state.postStatus, data: state.postData };
  const reservationId = state.reservationId;
  const centre = state.centre;
  let centreSource = state.centreSource;
  const numericSessionId = state.numericSessionId;
  const time = state.time;
  const startAt = state.startAt;
  const seats = state.seats;
  const coords = state.coords;
  const createPresence = state.createPresence;
  const dbDiagnostic = state.dbDiagnostic;
  const exactDbDiagnostic = state.exactDbDiagnostic;
  const paymentDiagnostic = state.paymentDiagnostic;
  // Learn every verified mapping/centre for all operators, including
  // a failed create that nevertheless carried test_center.
  if (centre || numericSessionId || time || seats !== null) {
    await paccoLearnCentreSession(args.db, {
      numericSessionId,
      placeholderToken: args.placeholder.id,
      centre,
      coords,
      categoryId: args.categoryId,
      occupationId: args.occupationId,
      city: args.city,
      date: args.date,
      time,
      seats,
      seatsLive: state.seatsLive,
      centreLive: centreSource !== "probe_database",
      languageCode: args.languageCode ?? null,
    });
  }

  const session: PaccoSessionOut = {
    id: args.placeholder.id,
    startAt,
    time,
    date: args.date,
    durationMinutes: state.durationMinutes,
    durationRaw: state.durationRaw,
    availableSeats: seats,
    testCenterId: centre?.id ?? null,
    testCenterName: centre?.name ?? null,
    testCenterAddress: centre?.address ?? null,
    testCenterCity: centre?.city ?? null,
    siteId: centre?.id ?? null,
    startDateTime: null,
  };
  const resolved = Boolean(centre && (time || startAt));
  const message = paccBookingMessage(post.data);

  let released: boolean | null = null;
  let releaseVia: ProbeReservationResult["releaseVia"] = null;
  let warning: string | null = null;
  let keptDraft = false;
  let releaseDiagnostic = "cancel not attempted (no reservation id parsed)";
  if (reservationId && opts.keepDraft) {
    // Keep the probe reservation as a draft booking (Pacco keeps
    // every revealed card reserved). Reserve adopts it and cancels
    // the other drafts; abandoning it leaves a visible draft row the
    // operator can cancel, and the pre-probe guard blocks piling up.
    try {
      const existingDraft = await args.db
        .select()
        .from(schema.examBookings)
        .where(eq(schema.examBookings.bookingId, reservationId))
        .limit(1);
      if (!existingDraft[0]) {
        await args.db.insert(schema.examBookings).values({
          veoUserId: args.userId,
          credentialId: args.credentialId,
          bookingId: reservationId,
          checkoutId: state.checkoutId,
          checkoutCreatedAt: state.checkoutId ? Date.now() : null,
          occupation: args.occupationId,
          city: args.city,
          availableDate: args.date,
          examLanguage: args.languageCode ?? "en",
          examSession: args.placeholder.id,
          testCenterId: centre?.id ?? null,
          testCenterName: centre?.name ?? null,
          testCenterAddress: centre?.address ?? "",
          testCenterCity: centre?.city ?? null,
          examTime: startAt,
          availableSeats: seats ?? 0,
          verificationCode: null,
          cardId: null,
          paymentStatus: "draft",
          amount: null,
        });
      }
      keptDraft = true;
      releaseDiagnostic =
        "kept as draft booking (Reserve adopts it and reuses its checkout; other drafts are cancelled then)";
    } catch (e) {
      warning = `Warning: VEO could not save probe reservation ${reservationId} as a draft booking (${e instanceof Error ? e.message : "unknown error"}). Probing is blocked for this account until it is cleaned up.`;
      released = false;
      releaseDiagnostic = "draft save failed; release not confirmed";
    }
  } else if (reservationId) {
    const rel = await paccoReleaseProbeReservation(
      args.token,
      reservationId,
    );
    released = rel.released;
    releaseVia = rel.via;
    warning = rel.warning;
    releaseDiagnostic =
      `cancel HTTP ${rel.cancelStatus}, ` +
      `delete ${rel.deleteStatus === null ? "not attempted" : `HTTP ${rel.deleteStatus}`}, ` +
      `release list ${rel.listStatus === null ? "not checked" : `HTTP ${rel.listStatus}, complete ${paccYesNo(rel.listComplete === true)}`}, ` +
      `release confirmed ${paccYesNo(rel.released)}${rel.via ? ` via ${rel.via}` : ""}` +
      (state.paymentCreated
        ? "; payment checkout was created and stays pending on Qiwa for about 8-10 minutes (no payment-cancel endpoint exists), so new reservations in this category may answer pending-transaction until it expires — resolved sessions are learned in the shared database"
        : "");
  } else if (post.status === 0) {
    released = false;
    warning =
      "Warning: Qiwa did not answer the probe reservation request, so VEO could not confirm whether a reservation was created. Probing is blocked for this account until you check it on Qiwa and confirm here.";
  } else if (post.status >= 200 && post.status < 300) {
    released = false;
    warning =
      "Warning: Qiwa answered the probe reservation request successfully but VEO could not parse a reservation id, so it could not confirm release. An unpaid reservation may remain on this Qiwa account. Probing is blocked for this account until you check it on Qiwa and confirm here.";
  }

  // Credit state with no centre from any non-consuming read: the
  // kept draft is still the operator's adoptable reservation (zip
  // credit-reschedule lets the operator pick the "Test Center
  // Unknown" card and confirm; the centre is read after credit).
  // Label it distinctly so Exam Booking can offer exactly that
  // honest flow — never as a resolved centre.
  if (state.creditBlocked && !centre && keptDraft) {
    centreSource = "credit_centre_unknown";
  }

  const diagnostic =
    `Probe diagnostics: language code sent ${args.languageCode || "en"}, ` +
    `create HTTP ${post.status}, ` +
    `reservation id parsed ${paccYesNo(Boolean(reservationId))}, ` +
    `create keys ${paccShapeKeyNames(post.data)}, ` +
    `create centre ${paccYesNo(createPresence.centre)}, ` +
    `create time ${paccYesNo(createPresence.time)}, ` +
    `create seats ${paccYesNo(createPresence.seats)}, ` +
    `numeric session parsed ${paccYesNo(Boolean(numericSessionId))}; ` +
    `${dbDiagnostic}; ${exactDbDiagnostic}; ${state.detailDiagnostic}; ${paymentDiagnostic}; ${state.temporaryDiagnostic}; ` +
    `coordinates present ${paccYesNo(Boolean(coords))}; ` +
    `parsed centre ${paccYesNo(Boolean(centre))}, ` +
    `parsed time ${paccYesNo(Boolean(time || startAt))}, ` +
    `parsed seats ${paccYesNo(seats !== null)}; ${releaseDiagnostic}.`;

  return {
    resolved,
    session,
    centreSource,
    reservationId,
    released,
    releaseVia,
    warning,
    status: post.status,
    message,
    limitReached: paccProbeLimitReached(post.status, message),
    pendingTransaction: paccPendingTransaction(message),
    paymentCreated: state.paymentCreated,
    checkoutId: state.checkoutId,
    keptDraft,
    authExpired: post.status === 401 || post.status === 403,
    unknownCreation:
      !reservationId &&
      (post.status === 0 || (post.status >= 200 && post.status < 300)),
    creditBlocked: state.creditBlocked,
    diagnostic,
  };
}

// ---------- persistent probe block ----------
//
// One active block per VEO user + credential. While blocked, no
// probes run for that credential (booking resolve + Fix Search);
// read-only resolution (live list, own reservation/booking, fresh
// cache) still works. The block clears only by: the operator's
// "Cancel probe reservation" action confirming release, the
// operator confirming they cancelled it on Qiwa, or a list check
// showing the reservation gone/cancelled (auto-clear). An "unknown"
// r// ---------- persistent probe block ----------
//
// One active block per VEO user + credential. While blocked, no
// probes run for that credential (booking resolve + Fix Search);
// read-only resolution (live list, own reservation/booking, fresh
// cache) still works. The block clears only by: the operator's
// "Cancel probe reservation" action confirming release, the
// operator confirming they cancelled it on Qiwa, or a list check
// showing the reservation gone/cancelled (auto-clear). An "unknown"
// reservation id (Qiwa never answered the probe POST) never
// auto-clears.

type ProbeBlockInfo = {
  reservationId: string;
  createdAt: number;
  reason: "release_failed" | "existing_unpaid";
};

const probeBlockShape = z
  .object({
    reservationId: z.string(),
    createdAt: z.number(),
    reason: z.enum(["release_failed", "existing_unpaid"]),
  })
  .nullable();

async function probeBlockActiveRow(
  db: Db,
  userId: number,
  credentialId: number,
): Promise<typeof schema.probeReservationBlocks.$inferSelect | null> {
  const rows = await db
    .select()
    .from(schema.probeReservationBlocks)
    .where(
      and(
        eq(schema.probeReservationBlocks.veoUserId, userId),
        eq(schema.probeReservationBlocks.credentialId, credentialId),
        isNull(schema.probeReservationBlocks.clearedAt),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

async function probeBlockEngage(
  db: Db,
  userId: number,
  credentialId: number,
  reservationId: string,
): Promise<void> {
  const existing = await probeBlockActiveRow(db, userId, credentialId);
  if (existing) return;
  await db.insert(schema.probeReservationBlocks).values({
    veoUserId: userId,
    credentialId,
    reservationId,
    createdAt: Date.now(),
    clearedAt: null,
    clearReason: null,
  });
}

async function probeBlockClear(
  db: Db,
  blockId: number,
  reason: string,
): Promise<void> {
  await db
    .update(schema.probeReservationBlocks)
    .set({ clearedAt: Date.now(), clearReason: reason })
    .where(eq(schema.probeReservationBlocks.id, blockId));
}

// The active block for this credential, auto-clearing it first when
// a reservations-list check proves the probe reservation is gone.
// Returns null when probing may proceed.
async function probeBlockCheck(
  db: Db,
  userId: number,
  cred: QiwaCredentialRow,
): Promise<ProbeBlockInfo | null> {
  const row = await probeBlockActiveRow(db, userId, cred.id);
  if (!row) return null;
  if (
    row.reservationId !== "unknown" &&
    cred.token &&
    (await paccoReservationConfirmedGone(
      cred.token as string,
      row.reservationId,
    ))
  ) {
    await probeBlockClear(db, row.id, "list_gone");
    return null;
  }
  return {
    reservationId: row.reservationId,
    createdAt: row.createdAt,
    reason: "release_failed",
  };
}

// ---------- centre/session resolver: one clean flow ----------
//
// Exam Booking and Find Exam Center/Fix Search call this same resolver.
// center_finder_sessions is only the per-combo result/run cache; the
// shared source of truth is Pacco's exam_sessions/test_centers database.
//
// Flow:
//   1. Pacco getSessionsList dated call (max 200), then undated
//      category+city fallback filtered by date, then verified DB rows
//      when Qiwa returns no dated sessions.
//   2. Live centre+time rows resolve as live_list and are learned.
//   3. DB enrichment in Pacco order: exact session/token, exact
//      booking, coordinates, strictly single-centre city.
//   4. Scanner backfill (scanByCity, max 10 pages) for still-unresolved
//      load-balancer rows, then DB enrichment again.
//   5. Sequential capped probes for remaining placeholders:
//      create -> numeric DB -> exact DB/coords/single -> payment detail
//      -> learn shared DB -> confirmed cancel release.
//   6. Anything not proved centre+time stays Not resolved; real partial
//      centre/time/seats are shown, never invented or borrowed by a
//      1:1 city+date guess.

const CENTER_FINDER_STALE_MS = 3 * 60 * 60 * 1000;
const CENTER_FINDER_MIN_RERUN_MS = 5 * 60 * 1000;
const centerFinderLastRun = new Map<string, number>();
// No-login centre search auto-scan guard: one reveal-candidate
// scan per user+occupation+city+date per 5 minutes (the scan's
// own per-date guards also apply inside).
const centreSearchScanLastRun = new Map<string, number>();

function centerFinderClearRerunGuards(
  userId: number,
  credentialId: number,
) {
  const prefix = `${userId}|${credentialId}|`;
  for (const key of [...centerFinderLastRun.keys()]) {
    if (key.startsWith(prefix)) centerFinderLastRun.delete(key);
  }
}
const centerFinderRunning = new Set<string>();

type CenterFinderArgs = {
  credentialId: number;
  categoryId: number;
  occupationId: string;
  city: string;
  date: string;
  countryId?: number | null;
  languageCode?: string | null;
  // Exam Booking keeps probe reservations as adoptable drafts
  // (Pacco reveal semantics); Find Exam Center releases them.
  keepProbeDrafts?: boolean;
  // Select/view/collect seat refresh: re-read resolved rows'
  // seats live even when a count is already known, so a drop
  // since load replaces the load-time count.
  refreshSeats?: boolean;
  // Multi-date Verified scan shares ONE probe budget across every
  // date in the run, so scanning many dates can never multiply the
  // per-run probe cap (5 total, sequential).
  probeBudget?: { remaining: number };
};

function centerFinderKey(userId: number, args: CenterFinderArgs): string {
  return [
    userId,
    args.credentialId,
    args.categoryId,
    args.city,
    args.date,
  ].join("|");
}

type CenterFinderRow = {
  sessionId: string;
  resolved: boolean;
  source: string;
  centerId: string | null;
  centerName: string | null;
  centerAddress: string | null;
  centerCity: string | null;
  examTime: string | null;
  startAt: string | null;
  availableSeats: number | null;
  reservationId: string | null;
};

type CenterFinderCenter = {
  id: string | null;
  name: string;
  address: string;
  city: string;
};

const centerFinderRowShape = z.object({
  sessionId: z.string(),
  resolved: z.boolean(),
  source: z.string(),
  centerId: z.string().nullable(),
  centerName: z.string().nullable(),
  centerAddress: z.string().nullable(),
  centerCity: z.string().nullable(),
  examTime: z.string().nullable(),
  startAt: z.string().nullable(),
  availableSeats: z.number().nullable(),
  reservationId: z.string().nullable(),
});

const centerFinderCenterShape = z.object({
  id: z.string().nullable(),
  name: z.string(),
  address: z.string(),
  city: z.string(),
});

const centerFinderResultShape = z.object({
  loadBalancer: z.boolean(),
  sessions: z.array(centerFinderRowShape),
  centers: z.array(centerFinderCenterShape),
  resolvedCount: z.number(),
  unresolvedCount: z.number(),
  resolvedAt: z.number().nullable(),
  stale: z.boolean(),
  fixSearchRan: z.boolean(),
  fixSearchSkipped: z.boolean(),
  note: z.string().nullable(),
  probeBlock: probeBlockShape,
});

const centerFinderRequestShape = {
  token: z.string(),
  credentialId: z.number().int().positive(),
  categoryId: z.number().int(),
  occupationId: z.string().trim().min(1).max(50),
  city: z.string().trim().min(1).max(100),
  date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  countryId: z.number().int().nullable().optional(),
  languageCode: examLanguageCode.optional(),
};

async function centerFinderReadCenters(
  db: Db,
  city: string,
): Promise<CenterFinderCenter[]> {
  const rows = await db.select().from(schema.testCenters);
  const seen = new Set<string>();
  const out: CenterFinderCenter[] = [];
  for (const c of rows) {
    if ((c.city ?? "").trim().toLowerCase() !== city.trim().toLowerCase()) {
      continue;
    }
    if (!paccoValidCentreName(c.name)) continue;
    const key = c.name.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: c.centerId,
      name: c.name,
      address: c.address ?? "",
      city: c.city ?? city,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

async function centerFinderReadCache(
  db: Db,
  userId: number,
  args: CenterFinderArgs,
): Promise<(typeof schema.centerFinderSessions.$inferSelect)[]> {
  return db
    .select()
    .from(schema.centerFinderSessions)
    .where(
      and(
        eq(schema.centerFinderSessions.veoUserId, userId),
        eq(schema.centerFinderSessions.credentialId, args.credentialId),
        eq(schema.centerFinderSessions.categoryId, args.categoryId),
        eq(schema.centerFinderSessions.city, args.city),
        eq(schema.centerFinderSessions.examDate, args.date),
      ),
    );
}

async function centerFinderToResult(
  db: Db,
  userId: number,
  cred: QiwaCredentialRow,
  args: CenterFinderArgs,
  rows: (typeof schema.centerFinderSessions.$inferSelect)[],
  opts: {
    stale: boolean;
    fixSearchRan: boolean;
    fixSearchSkipped: boolean;
    note: string | null;
  },
): Promise<z.infer<typeof centerFinderResultShape>> {
  const country =
    args.countryId != null
      ? await paccoFetchCountry(cred.token as string, args.countryId)
      : null;
  let loadBalancer = country?.loadBalancer === true;
  const sessions: CenterFinderRow[] = rows.map((r) => ({
    sessionId: r.sessionId,
    resolved: r.resolved === 1,
    source: r.source,
    centerId: r.centerId,
    centerName: r.centerName,
    centerAddress: r.centerAddress,
    centerCity: r.centerCity,
    examTime: r.examTime,
    startAt: r.startAt,
    // Cached resolver seats are only current inside the seat
    // freshness window; older cache shows centre/time with
    // seats stale/unknown until a live resolve updates them.
    availableSeats: freshLearnedSeats(r.availableSeats, r.resolvedAt, Date.now()),
    reservationId: r.reservationId,
  }));
  if (
    !loadBalancer &&
    sessions.length > 0 &&
    sessions.every(
      (s) => !s.resolved && !s.centerName && !s.examTime && !s.startAt,
    )
  ) {
    loadBalancer = true;
  }
  return {
    loadBalancer,
    sessions,
    centers: await centerFinderReadCenters(db, args.city),
    resolvedCount: sessions.filter((s) => s.resolved).length,
    unresolvedCount: sessions.filter((s) => !s.resolved).length,
    resolvedAt:
      rows.reduce((m, r) => Math.max(m, r.resolvedAt ?? 0), 0) || null,
    stale: opts.stale,
    fixSearchRan: opts.fixSearchRan,
    fixSearchSkipped: opts.fixSearchSkipped,
    note: opts.note,
    probeBlock: await probeBlockCheck(db, userId, cred),
  };
}

async function centerFinderApplyDatabase(
  db: Db,
  args: CenterFinderArgs,
  rows: CenterFinderRow[],
  rawById: Map<string, PaccObj>,
  allowSingleCity = false,
): Promise<void> {
  for (const row of rows) {
    if (row.resolved) continue;
    const raw = rawById.get(row.sessionId) ?? {};
    const match = await paccoCentreFromDatabase(db, {
      sessionId: row.sessionId,
      coords: paccoCoordsFromReservationShape(raw),
      city: args.city,
      allowSingleCity,
    });
    if (!match) continue;
    if (match.centre) {
      row.centerId = match.centre.id;
      row.centerName = match.centre.name;
      row.centerAddress = match.centre.address;
      row.centerCity = match.centre.city ?? null;
      row.source =
        match.source === "database_coordinates"
          ? "database_coordinates"
          : match.source === "single_city_center"
            ? "single_city_center"
            : "database";
    } else if (match.time || match.seats !== null) {
      row.source = "database";
    }
    row.examTime = row.examTime ?? match.time;
    row.availableSeats = normalizeAvailableSeats(row.availableSeats) ?? match.seats;
    row.resolved = Boolean(
      row.centerName && (row.examTime || row.startAt),
    );
  }
}

async function centerFinderRunFixSearchOnce(
  db: Db,
  userId: number,
  cred: QiwaCredentialRow,
  args: CenterFinderArgs,
): Promise<z.infer<typeof centerFinderResultShape>> {
  const key = centerFinderKey(userId, args);
  if (centerFinderRunning.has(key)) {
    const rows = await centerFinderReadCache(db, userId, args);
    return centerFinderToResult(db, userId, cred, args, rows, {
      stale: false,
      fixSearchRan: false,
      fixSearchSkipped: true,
      note: "Live Search is already running — showing the cached result.",
    });
  }
  centerFinderRunning.add(key);
  try {
    centerFinderLastRun.set(key, Date.now());
    const token = cred.token as string;
    const country =
      args.countryId != null
        ? await paccoFetchCountry(token, args.countryId)
        : null;
    let loadBalancer = country?.loadBalancer === true;

    // 1. Pacco getSessionsList dated call.
    const datedParams: Record<string, string | number> = {
      category_id: args.categoryId,
      city: args.city,
      exam_date: args.date,
      methodology: "in_person",
    };
    if (args.countryId != null) datedParams.country_id = args.countryId;
    // Filter-shape fallback: one occupation's category can reject
    // methodology/country_id ("Invalid input", Water Tanks Cleaner /
    // Feni live 2026-12-13) while the bare shape answers placeholders
    // that probing then resolves. Without this the resolver threw
    // before ever probing.
    const dated = await paccoFetchSessionsResilient(token, datedParams, {
      maxPages: 10,
      maxSessions: 200,
      retryEmpty: true,
    });
    let list = dated.sessions;
    const datedDiagnostic = dated.diagnostic;

    // 2. Pacco undated fallback, filtered by date in code.
    if (list.length === 0) {
      const undated = await paccoFetchSessions(
        token,
        { category_id: args.categoryId, city: args.city },
        { maxPages: 10, maxSessions: 200 },
      );
      list = undated.filter((s) => {
        const date =
          paccStr(s.start_date_in_browser_time_zone)?.slice(0, 10) ??
          paccStr(s.start_date_in_tc_time_zone)?.slice(0, 10) ??
          paccStr(s.start_at)?.slice(0, 10);
        return date === args.date;
      });
    }

    const rawById = new Map<string, PaccObj>();
    const mapped: PaccoSessionOut[] = [];
    for (const raw of list) {
      const out = paccoSessionToOut(raw);
      if (!out || rawById.has(out.id)) continue;
      rawById.set(out.id, raw);
      mapped.push(out);
    }
    if (
      !loadBalancer &&
      mapped.length > 0 &&
      mapped.every((m) => m.time === null && m.testCenterName === null)
    ) {
      loadBalancer = true;
    }

    const rows: CenterFinderRow[] = [];
    for (const m of mapped) {
      const row: CenterFinderRow = {
        sessionId: m.id,
        resolved: Boolean(m.testCenterName && (m.time || m.startAt)),
        source:
          m.testCenterName && (m.time || m.startAt)
            ? "live_list"
            : "unresolved",
        centerId: m.testCenterId,
        centerName: m.testCenterName,
        centerAddress: m.testCenterAddress,
        centerCity: m.testCenterCity,
        examTime: m.time,
        startAt: m.startAt,
        availableSeats: m.availableSeats,
        reservationId: null,
      };
      rows.push(row);
      if (m.testCenterName) {
        await paccoLearnCentreSession(db, {
          numericSessionId: /^\d+$/.test(m.id) ? m.id : null,
          placeholderToken: /^\d+$/.test(m.id) ? null : m.id,
          centre: {
            id: m.testCenterId,
            name: m.testCenterName,
            address: m.testCenterAddress,
            city: m.testCenterCity,
            latitude: null,
            longitude: null,
          },
          coords: paccoCoordsFromReservationShape(rawById.get(m.id)),
          categoryId: args.categoryId,
          occupationId: args.occupationId,
          city: args.city,
          date: args.date,
          time: m.time,
          seats: m.availableSeats,
          languageCode: args.languageCode ?? null,
        });
      }
    }

    // Qiwa empty: verified DB sessions are the Pacco fallback.
    if (rows.length === 0) {
      rows.push(...(await paccoVerifiedDbSessions(db, args)));
    }

    // 3. Shared DB enrichment.
    await centerFinderApplyDatabase(db, args, rows, rawById);

    // 4. Scanner backfill, then DB enrichment again.
    let scannerDiagnostic = "scanner not checked (no unresolved load-balancer session)";
    if (loadBalancer && rows.some((r) => !r.resolved)) {
      const scan = await paccoScanCitySessions(db, token, args);
      scannerDiagnostic =
        `scanner HTTP ${scan.status}, pages ${scan.pages}, found ${scan.found}, ` +
        `named ${scan.named}, learned ${scan.learned}, complete ${paccYesNo(scan.complete)}, ` +
        `distinct centres ${scan.distinctCentreNames.length}`;
      await centerFinderApplyDatabase(
        db,
        args,
        rows,
        rawById,
        scan.complete && scan.distinctCentreNames.length === 1,
      );
    }

    // 4b. Session-detail read for still-unresolved placeholders
    // AND resolved rows with no current seat count (live seat
    // check: centre learned from DB/cache/probe, seats stale or
    // never read). Zip exam_sessions/{id} detail: real Qiwa
    // centre/time/seats with no reservation, payment, hold, or
    // credit. Bounded to the probe cap, sequential, unresolved
    // first, stop on auth/limit. Coordinates from the detail are
    // matched against known centres only. A detail naming a
    // different centre than the row proves nothing about this
    // row's seats and is never applied to it.
    let detailDiagnostic: string | null = null;
    if (loadBalancer && rows.some((r) => sessionNeedsLiveSeatCheck(r, args.refreshSeats === true))) {
      const detailDiags: string[] = [];
      let checked = 0;
      const detailTargets = [
        ...rows.filter((r) => !r.resolved),
        ...rows.filter((r) => r.resolved && sessionNeedsLiveSeatCheck(r, args.refreshSeats === true)),
      ];
      // Detail reads are read-only (no probe/hold/credit), so a
      // seat refresh may check more rows than the probe cap.
      const detailCap = detailCapForRun(detailTargets.length);
      for (const row of detailTargets) {
        if (checked >= detailCap) break;
        checked++;
        const detail = await paccoFetchSessionDetailCentre(
          token,
          row.sessionId,
        );
        detailDiags.push(detail.diagnostic);
        const seatCheckApplies = liveSeatCheckApplies(
          row.centerName, detail.centre?.name,
        );
        if (detail.centre && seatCheckApplies) {
          row.centerId = detail.centre.id;
          row.centerName = detail.centre.name;
          row.centerAddress = detail.centre.address;
          row.centerCity = detail.centre.city ?? null;
          row.source = "session_detail";
        } else if (detail.coords && !row.centerName) {
          const dbMatch = await paccoCentreFromDatabase(db, {
            sessionId: row.sessionId,
            coords: detail.coords,
            city: args.city,
          });
          if (dbMatch?.centre) {
            row.centerId = dbMatch.centre.id;
            row.centerName = dbMatch.centre.name;
            row.centerAddress = dbMatch.centre.address;
            row.centerCity = dbMatch.centre.city ?? null;
            row.source = "database_coordinates";
          }
        }
        if (seatCheckApplies) {
          row.examTime = row.examTime ?? detail.time;
          row.startAt = row.startAt ?? detail.startAt;
          // Live count wins (a drop shows); a successful live
          // read with no count leaves seats unknown, never the
          // stale count. A failed read proves nothing and keeps
          // any still-fresh DB count.
          if (detail.status >= 200 && detail.status < 300)
            row.availableSeats = normalizeAvailableSeats(detail.seats);
          else
            row.availableSeats =
              normalizeAvailableSeats(detail.seats) ?? row.availableSeats;
        }
        row.resolved = Boolean(
          row.centerName && (row.examTime || row.startAt),
        );
        if (seatCheckApplies && (row.centerName || detail.numericSessionId)) {
          await paccoLearnCentreSession(db, {
            numericSessionId: detail.numericSessionId,
            placeholderToken: /^\d+$/.test(row.sessionId)
              ? detail.placeholderToken
              : row.sessionId,
            centre: row.centerName
              ? {
                  id: row.centerId,
                  name: row.centerName,
                  address: row.centerAddress,
                  city: row.centerCity,
                  latitude: detail.coords?.lat ?? null,
                  longitude: detail.coords?.lng ?? null,
                }
              : null,
            coords: detail.coords,
            categoryId: args.categoryId,
            occupationId: args.occupationId,
            city: args.city,
            date: args.date,
            time: row.examTime,
            seats: detail.seats,
            seatsLive: true,
            centreLive: Boolean(detail.centre),
            languageCode: args.languageCode ?? null,
          });
        }
        if (
          detail.status === 401 ||
          detail.status === 403 ||
          paccProbeLimitReached(detail.status, detail.message)
        ) {
          detailDiags.push(
            `session detail stopped: Qiwa answered HTTP ${detail.status}: ${detail.message}`,
          );
          break;
        }
      }
      if (checked > 0 && rows.some((r) => !r.resolved)) {
        detailDiagnostic = `Session detail diagnostics: ${detailDiags.join("; ")}.`;
      }
    }

    // Same-credential centre paths (available_dates read-only
    // learn; whole-list temporary_seats hold fallback) run AFTER
    // the zip probe order below, never before it. Regression
    // (live 2026-12-14 13:46 +06, Dhaka 31 Dec, 2 sessions,
    // 0 resolved): they ran before the probe, available_dates
    // answered city-only, the whole-list hold consumed/expired
    // the placeholder ids, and the probe then answered HTTP 422
    // pending-transaction. Zip order restored: sessions -> probe
    // reserve ALL -> payment reveal -> centre merge; only then,
    // if still unresolved and no pending lock/auth stop, the
    // read-only learn (and, outside Exam Booking, the hold
    // fallback). learnAndMergeNewPath is defined here so both
    // post-probe paths merge exactly like a reveal.
    const learnAndMergeNewPath = async (
      learned: LearnedCentreRow[],
      source: string,
    ): Promise<{ learnedCount: number; mergedCount: number }> => {
      let learnedCount = 0;
      for (const r of learned) {
        if (!r.learnable) continue;
        const numeric = /^\d+$/.test(r.sessionId);
        await paccoLearnCentreSession(db, {
          numericSessionId: numeric ? r.sessionId : null,
          placeholderToken: r.token ?? (numeric ? null : r.sessionId),
          centre: {
            id: r.centerId,
            name: r.centerName,
            address: r.centerAddress,
            city: r.centerCity,
            latitude: r.latitude,
            longitude: r.longitude,
          },
          coords:
            r.latitude !== null && r.longitude !== null
              ? { lat: r.latitude, lng: r.longitude }
              : null,
          categoryId: args.categoryId,
          occupationId: args.occupationId,
          city: args.city,
          date: r.date,
          time: r.time,
          seats: r.availableSeats,
          languageCode: args.languageCode ?? null,
          source,
        });
        learnedCount++;
      }
      const merged = mergeLearnedCentresOntoSessions(
        rows,
        learned,
        args.date,
        {
          city: args.city,
          categoryId: args.categoryId,
          occupationId: args.occupationId,
        },
        source,
      );
      rows.splice(0, rows.length, ...merged.sessions);
      return { learnedCount, mergedCount: merged.mergedCount };
    };


    // 5. Sequential capped probes with integrated safety. Exam
    // Booking (keepProbeDrafts) also probes resolved rows that have
    // no kept draft yet — e.g. centre learned by an earlier Find
    // Exam Center search whose probes were cancelled, or served
    // from cache — because Reserve can only adopt a draft; without
    // one it falls through to a fresh POST and hits the pending
    // checkout lock (proven live 2026-12-13 16:07).
    const notes: string[] = [];
    if (datedDiagnostic) notes.push(datedDiagnostic);
    if (detailDiagnostic) notes.push(detailDiagnostic);
    let probeBlock: ProbeBlockInfo | null = null;
    const ownDrafts = args.keepProbeDrafts
      ? await paccoDraftRowsForCombo(db, userId, cred.id, args.date, args.city)
      : [];
    const ownDraftIds = new Set(
      ownDrafts
        .map((d) => d.bookingId)
        .filter((id): id is string => Boolean(id)),
    );
    const draftSessionIds = new Set(
      ownDrafts
        .map((d) => d.examSession)
        .filter((s): s is string => Boolean(s)),
    );
    const placeholderIds = new Set(mapped.map((m) => m.id));
    const needsProbe = (r: CenterFinderRow) =>
      placeholderIds.has(r.sessionId) &&
      (!r.resolved ||
        (args.keepProbeDrafts === true && !draftSessionIds.has(r.sessionId)));
    // Probe outcome flags for the post-probe gate: a pending
    // checkout lock or auth/rate-limit stop must not be followed
    // by available_dates/hold calls into the same wall.
    let probePendingLock = false;
    let probeAuthOrLimitStop = false;
    // A checkout the reveal itself created stays pending ~8-10
    // min: the post-probe whole-list hold must not be placed
    // against it (read-only available_dates learn still may).
    let probeCheckoutCreated = false;
    if (loadBalancer && rows.some(needsProbe)) {
      probeBlock = await probeBlockCheck(db, userId, cred);
      let safetyListDiagnostic = "safety list not checked";
      if (!probeBlock) {
        const safetyList = await paccoFetchReservationsList(token);
        safetyListDiagnostic =
          `safety list HTTP ${safetyList.status}, pages ${safetyList.pagesFetched}, ` +
          `items ${safetyList.items.length}, complete ${paccYesNo(safetyList.complete)}`;
        const existingUnpaidId = paccoExistingUnpaidReservation(
          safetyList.items,
          args,
          ownDraftIds,
        );
        if (existingUnpaidId) {
          await probeBlockEngage(db, userId, cred.id, existingUnpaidId);
          probeBlock = {
            reservationId: existingUnpaidId,
            createdAt: Date.now(),
            reason: "existing_unpaid",
          };
          notes.push(
            `Probing skipped: this Qiwa account already holds unpaid reservation ${existingUnpaidId} for this occupation on ${args.date}. Clean it up below (or cancel it on Qiwa and confirm here) before probing again, so reservations do not pile up. Diagnostics: ${scannerDiagnostic}; ${safetyListDiagnostic}.`,
          );
        }
      } else if (probeBlock.reason === "release_failed") {
        notes.push(
          `Probing is blocked for this Qiwa account: probe reservation ${probeBlock.reservationId} could not be confirmed released. Clean it up below (or cancel it on Qiwa and confirm here) — database/live results above are still shown. Diagnostics: ${scannerDiagnostic}.`,
        );
      }

      if (!probeBlock) {
        // Pacco revealDateCenters phases: reserve ALL first (zero
        // POST /payments), payment reveals in parallel, then
        // keep-as-draft (Exam Booking) or confirmed release
        // (Find Exam Center). Sequential reserve->payment->reserve
        // hit Qiwa's pending-transaction 422 live on 2026-12-13.
        const placeholderById = new Map(mapped.map((m) => [m.id, m]));
        // Exam-engine language code, never bare ISO: Find Exam
        // Center / centre search select no language and the old
        // default sent "en", which Qiwa rejects with HTTP 422
        // "Exam engine code not found" (live 2026-12-13 23:57
        // +06, Car Driver/Dhaka — centre name never showed).
        // Resolve the category's in-person code (Bengali first)
        // before probing; no code anywhere = honest stop, no
        // probe sent.
        const probeLanguage = await paccoResolveProbeLanguage(db, token, {
          categoryId: args.categoryId,
          occupationId: args.occupationId,
          languageCode: args.languageCode ?? null,
        });
        if (!probeLanguage) {
          notes.push(probeLanguageNoneNote(args.languageCode));
        }
        // Unresolved first + cap covers every unresolved dated
        // session (max 25): resolved-no-draft rows must not eat
        // the cap and leave centre-unknown sessions Not resolved
        // (22 Dec Cumilla; 2026-12-19 4 sessions, 2 centre).
        // Two passes: pass 2 probes rows still unresolved that
        // pass 1 never attempted (cap/budget truncation), only
        // when no lock/auth/limit/exam-code/probe-block wall was
        // hit. Attempted rows are never re-created.
        let stopNote: string | null = null;
        let examCodeStop = false;
        let paymentLockNoted = false;
        const attemptedIds = new Set<string>();
        let knownCredits: number | null = null;
        let knownCreditsRead = false;
        for (let pass = 0; pass < 2; pass++) {
        const probeCap = probeCapForRun({
          unresolvedCount: rows.filter((r) => !r.resolved).length,
          budgetRemaining: args.probeBudget?.remaining ?? null,
        });
        const targets = !probeLanguage
          ? []
          : pass === 0
            ? selectProbeTargets(orderProbeTargets(rows.filter(needsProbe)), probeCap)
            : secondPassProbeTargets({
                rows,
                attemptedIds,
                placeholderIds,
                pendingLock: probePendingLock,
                authOrLimitStop: probeAuthOrLimitStop,
                examCodeStop,
                probeBlocked: probeBlock !== null,
              }).slice(0, probeCap);
        if (targets.length === 0) break;
        if (pass === 0) notes.push(probeLanguageNote(probeLanguage!));
        const probesUsed = targets.length;
        if (args.probeBudget) args.probeBudget.remaining -= probesUsed;
        // Refunded below for targets never attempted (create-phase
        // stop), so a multi-date scan does not burn its whole
        // shared budget on sessions it never probed.
        if (!knownCreditsRead) {
          knownCredits = (await paccoReservationCredits(token, args.occupationId)).credits;
          knownCreditsRead = true;
        }
        const states: { row: CenterFinderRow; state: ProbeState }[] = [];
        for (const row of targets) {
          const state = await paccoProbeCreatePhase({
            db,
            token,
            credentialId: cred.id,
            categoryId: args.categoryId,
            occupationId: args.occupationId,
            languageCode: probeLanguage!.code,
            placeholder: placeholderById.get(row.sessionId)!,
            city: args.city,
            date: args.date,
            userId,
            keepDraft: args.keepProbeDrafts === true,
            knownCredits,
          });
          states.push({ row, state });
          attemptedIds.add(row.sessionId);
          const msg = paccBookingMessage(state.postData);
          if (paccPendingTransaction(msg)) {
            probePendingLock = true;
            stopNote =
              `Qiwa answered HTTP ${state.postStatus}: ${msg} ` +
              "A payment checkout from an earlier reveal is still pending on this Qiwa account and locks this category for about 8-10 minutes (there is no payment-cancel endpoint). Sessions already resolved are kept and learned in the shared database; wait for the lock to expire, then search again.";
            break;
          }
          if (state.postStatus === 401 || state.postStatus === 403) {
            probeAuthOrLimitStop = true;
            stopNote = `Qiwa answered HTTP ${state.postStatus}: ${msg} Reboot this Qiwa credential for a fresh code, then run Live Search again.`;
            break;
          }
          if (paccExamEngineCodeNotFound(state.postStatus, msg)) {
            // Same code would fail identically on every remaining
            // session and only burn Qiwa's rate limit (live
            // 2026-12-13: 422 exam-code, then 429). Stop now and
            // say plainly what is wrong.
            examCodeStop = true;
            stopNote =
              `Qiwa answered HTTP ${state.postStatus}: ${msg} ` +
              `Qiwa has no exam code '${probeLanguage!.code}' for this occupation in the selected language, so no session can be probed or booked in it — probing stopped instead of repeating the same failure. Pick another exam language above and search again; if every language answers this, Qiwa has not registered an in-person exam code for this occupation category. Sessions already resolved are kept.`;
            break;
          }
          if (paccProbeLimitReached(state.postStatus, msg)) {
            probeAuthOrLimitStop = true;
            stopNote = `Qiwa answered HTTP ${state.postStatus}: ${msg} Live Search stopped; sessions already resolved are kept.`;
            break;
          }
          if (
            !state.reservationId &&
            (state.postStatus === 0 ||
              (state.postStatus >= 200 && state.postStatus < 300))
          ) {
            break; // unknown creation: finish/release what exists, block below
          }
        }
        if (args.probeBudget && states.length < targets.length)
          args.probeBudget.remaining += targets.length - states.length;
        // PHASE 2 (zip order): payment-detail reveal first,
        // parallel across probes. A zero-credit credential always
        // reaches this reveal — the credit-safe skip applies only
        // when credit is KNOWN > 0 (creditCentreRevealPlan).
        await Promise.all(
          states.map(({ state }) => paccoProbePaymentPhase(state)),
        );
        // Parallel payment reveals can collide (pending-transaction
        // / recovery-list miss) and leave some rows centre-unknown
        // while others resolve — the 2-of-4 pattern. One sequential
        // retry of the read/recovery path for still-unknown rows
        // (never credit-blocked, never into an auth/limit wall)
        // exhausts the reveal before honest Not resolved.
        for (const { state } of states) {
          if (probeAuthOrLimitStop) break;
          if (state.centre || !state.reservationId || state.creditBlocked) continue;
          if (state.postStatus < 200 || state.postStatus >= 300) continue;
          await paccoProbePaymentPhase(state);
        }
        // PHASE 2b: temporary-seat preview only as a post-payment
        // fallback (credit-blocked centre-unknown probes; skipped
        // when the reveal created the pending checkout). Detail
        // read first for any state the payment phase skipped.
        for (const { state } of states) {
          await paccoProbeDetailPhase(state);
          if (await paccoProbeTemporaryPhase(state)) {
            probeAuthOrLimitStop = true;
            break;
          }
        }
        // PHASE 3: learn + keep/release each, in order.
        for (const { row, state } of states) {
          const probe = await paccoProbeFinishPhase(state, {
            keepDraft: args.keepProbeDrafts === true,
          });
          if (probe.pendingTransaction) probePendingLock = true;
          if (probe.paymentCreated) probeCheckoutCreated = true;
          if (probe.authExpired || probe.limitReached)
            probeAuthOrLimitStop = true;
          if (probe.session) {
            if (
              probe.reservationId ||
              probe.session.testCenterName ||
              probe.session.time ||
              probe.session.startAt ||
              probe.session.availableSeats !== null
            ) {
              row.source = probe.centreSource ?? "probe_reservation";
            }
            if (probe.session.testCenterName) {
              row.centerId = probe.session.testCenterId;
              row.centerName = probe.session.testCenterName;
              row.centerAddress = probe.session.testCenterAddress;
              row.centerCity = probe.session.testCenterCity;
            }
            row.examTime = probe.session.time ?? row.examTime;
            row.startAt = probe.session.startAt ?? row.startAt;
            row.availableSeats =
              normalizeAvailableSeats(probe.session.availableSeats) ??
              row.availableSeats;
          }
          row.resolved = Boolean(
            row.centerName && (row.examTime || row.startAt),
          );
          // Credit-blocked kept draft: label the row explicitly,
          // independent of the session-data condition above, so
          // the client box is the selectable credit draft (zip
          // "Test Center Unknown" card), never a plain
          // Not-resolved box (live 2026-12-13 22:06).
          if (probe.creditBlocked && probe.keptDraft && !row.resolved) {
            row.source = "credit_centre_unknown";
          }
          row.reservationId =
            probe.keptDraft || probe.released === false
              ? probe.reservationId
              : null;
          const diagnostic =
            `${probe.diagnostic} Run diagnostics: ${scannerDiagnostic}; ${safetyListDiagnostic}.`;
          if (probe.warning) {
            notes.push(probe.warning);
            if (!row.resolved) notes.push(diagnostic);
          }
          if (probe.released === false) {
            await probeBlockEngage(
              db,
              userId,
              cred.id,
              probe.reservationId ?? "unknown",
            );
            probeBlock = {
              reservationId: probe.reservationId ?? "unknown",
              createdAt: Date.now(),
              reason: "release_failed",
            };
          }
          if (
            probe.paymentCreated &&
            !probe.keptDraft &&
            !paymentLockNoted
          ) {
            paymentLockNoted = true;
            notes.push(
              "Centre reveal created a Qiwa payment checkout, which stays pending for about 8-10 minutes and locks this category (no payment-cancel endpoint exists). Resolved sessions are learned in the shared database, so repeat searches resolve without probing; a brand-new reservation in this category may need to wait for the lock to expire.",
            );
          }
          if (probe.creditBlocked && !row.resolved) {
            // Qiwa refuses payment creation while reservation
            // credit exists (live 2026-12-13 21:45), so no
            // non-consuming read could name the centre. The draft
            // is kept; in credit rebook the operator can still pick
            // this session, confirm, and the centre is verified
            // after Reserve + credit (zip credit-reschedule flow).
            notes.push(
              `Qiwa would not show this session's test centre: this account holds reservation credit, and Qiwa refuses the payment lookup VEO uses to reveal centres while credit is available. No credit was used. ${probe.keptDraft ? "The session is kept as a draft — in reschedule rebook (Use credit on) you can still select it, confirm, and VEO verifies the centre right after Reserve applies the credit." : "Search again from Exam Booking in reschedule rebook to book it with the credit."} ${diagnostic}`,
            );
          } else if (
            examCodeStop &&
            paccExamEngineCodeNotFound(probe.status, probe.message)
          ) {
            // stopNote below explains it in plain language; keep
            // the raw diagnostics once, skip the generic
            // per-session failure note.
            notes.push(diagnostic);
          } else if (
            !row.resolved &&
            !probe.warning &&
            !probe.pendingTransaction &&
            probe.status !== 0
          ) {
            notes.push(
              row.centerName || row.examTime || row.startAt
                ? `One session stayed Not resolved (real partial data is shown) — Qiwa answered HTTP ${probe.status}: ${probe.message} ${diagnostic}`
                : `One session stayed Not resolved — Qiwa answered HTTP ${probe.status}: ${probe.message} ${diagnostic}`,
            );
          }
        }
        if (
          pass === 1 &&
          rows.some((r) => !r.resolved) &&
          probeCap > 0 &&
          probesUsed >= probeCap &&
          !notes.some((n) => n.includes("probe limit"))
        ) {
          notes.push(
            `Live Search used its ${probeCap}-probe limit for this run — remaining sessions stay Not resolved and may resolve on a later run. Diagnostics: ${scannerDiagnostic}; ${safetyListDiagnostic}.`,
          );
        }
        } // end probe passes
        if (stopNote) notes.push(stopNote);
        // Probes learned numeric/token/centre mappings into the
        // shared DB; re-run exact DB enrichment + read-only
        // session detail for rows still unresolved, so a mapping
        // learned by one probe resolves its exact sibling row in
        // the same run instead of the next search. Exact match
        // only — no centre borrowing.
        if (rows.some((r) => !r.resolved) && !probeAuthOrLimitStop) {
          await centerFinderApplyDatabase(db, args, rows, rawById);
          for (const row of rows.filter((r) => !r.resolved)) {
            const detail = await paccoFetchSessionDetailCentre(token, row.sessionId);
            if (detail.centre && liveSeatCheckApplies(row.centerName, detail.centre.name)) {
              row.centerId = detail.centre.id;
              row.centerName = detail.centre.name;
              row.centerAddress = detail.centre.address;
              row.centerCity = detail.centre.city ?? null;
              row.source = "session_detail";
            }
            if (liveSeatCheckApplies(row.centerName, detail.centre?.name)) {
              row.examTime = row.examTime ?? detail.time;
              row.startAt = row.startAt ?? detail.startAt;
              if (detail.status >= 200 && detail.status < 300)
                row.availableSeats = normalizeAvailableSeats(detail.seats) ?? row.availableSeats;
            }
            row.resolved = Boolean(row.centerName && (row.examTime || row.startAt));
            if (detail.status === 401 || detail.status === 403 || paccProbeLimitReached(detail.status, detail.message)) {
              probeAuthOrLimitStop = true;
              break;
            }
          }
          await centerFinderApplyDatabase(db, args, rows, rawById);
        }
      }
    }


    // 6. Post-probe same-credential centre paths (see header
    // above learnAndMergeNewPath). Runs only after sessions ->
    // probe reserve all -> payment reveal -> centre merge, only
    // while rows are still unresolved, and never into a pending
    // checkout lock or auth/rate-limit stop. Exam Booking never
    // runs the whole-list hold (kept drafts); the read-only
    // available_dates learn is the only post-probe extra there.
    const postProbePaths = shouldRunPostProbeCentrePaths({
      loadBalancer,
      unresolvedCount: rows.filter((r) => !r.resolved).length,
      pendingLock: probePendingLock,
      authOrLimitStop: probeAuthOrLimitStop,
    });
    let postProbeStop = false;
    if (
      loadBalancer &&
      rows.some((r) => !r.resolved) &&
      !postProbePaths &&
      (probePendingLock || probeAuthOrLimitStop)
    ) {
      notes.push(
        probePendingLock
          ? "Centre paths after probe skipped: pending Qiwa payment checkout locks this category for about 8-10 minutes (no payment-cancel endpoint) — available_dates/temporary hold were not run before or after the probe, so nothing extra was held or delayed. Wait for the lock to expire, then search again; sessions already resolved are kept."
          : "Centre paths after probe skipped: Qiwa answered auth/rate-limit during probing, so no available_dates/temporary hold call was made. Reboot the credential or wait, then search again.",
      );
    }
    if (postProbePaths) {
      try {
        const items = await paccoFetchAvailableDates(
          token,
          buildAvailableDatesParams({
            categoryId: args.categoryId,
            countryId: args.countryId ?? null,
            date: args.date,
            today: paccoDhakaToday(),
          }),
        );
        const parsed = parseAvailableDatesCentres(items, {
          date: args.date,
          city: args.city,
          categoryId: args.categoryId,
          occupationId: args.occupationId,
        });
        const { learnedCount, mergedCount } =
          parsed.rows.length > 0
            ? await learnAndMergeNewPath(parsed.rows, "available_dates")
            : { learnedCount: 0, mergedCount: 0 };
        notes.push(
          `available_dates centre read after probe (same credential, read-only, no credit/payment; never blocks/delays probing): ` +
            `${parsed.itemsSeen} item(s), ${parsed.forDateCity} for ${args.date} in ${args.city}, ` +
            `${parsed.namedTotal} named centre(s), test_center present on ${parsed.testCenterPresent}, city-only (no centre name sent) ${parsed.cityOnly}` +
            (parsed.cityUnconfirmed > 0
              ? ` (${parsed.cityUnconfirmed} city-unconfirmed)`
              : "") +
            `, learned ${learnedCount}, merged onto ${mergedCount} session row(s)` +
            (parsed.rows.length === 0 && parsed.keys.length > 0
              ? `; item keys [${parsed.keys.join(", ")}]`
              : "") +
            `.`,
        );
      } catch (e) {
        const msg =
          e instanceof Error ? e.message : "Qiwa did not answer.";
        const statusMatch = msg.match(/answered (\d{3})/);
        if (
          isAuthOrLimitStop(
            statusMatch ? Number(statusMatch[1]) : 0,
            msg,
          )
        ) {
          postProbeStop = true;
        }
        notes.push(
          `available_dates centre read failed: ${msg} No credit was used.`,
        );
      }
    }

    let temporaryHoldRan = false;
    const mappedIds = new Set(mapped.map((m) => m.id));
    const unresolvedPlaceholderIds = rows
      .filter((r) => !r.resolved && mappedIds.has(r.sessionId))
      .map((r) => r.sessionId);
    if (
      loadBalancer &&
      shouldRunTemporaryHold({
        unresolvedPlaceholderCount: unresolvedPlaceholderIds.length,
        alreadyRan: temporaryHoldRan,
        stopped: postProbeStop,
        phase: "post_probe",
        keepProbeDrafts: args.keepProbeDrafts === true,
        pendingLock: probePendingLock || probeCheckoutCreated,
        probeBlocked: probeBlock !== null,
      })
    ) {
      temporaryHoldRan = true;
      const payload = buildTemporaryHoldPayload({
        placeholderIds: unresolvedPlaceholderIds,
        categoryId: args.categoryId,
        countryId: args.countryId ?? null,
      });
      if (payload) {
        const post = await paccoCallApi(
          "POST",
          "/individual_labor_space/temporary_seats?locale=en",
          payload,
          token,
          { retries: 0, timeoutMs: 20_000 },
        );
        probeLog(
          `temporary hold whole-list HTTP ${post.status}`,
          post.data,
        );
        const parsedResponse = parseTemporarySeatPreview(post.data);
        let detail: {
          centre: PaccoCentreInfo | null;
          coords: { lat: number; lng: number } | null;
          time: string | null;
          seats: number | null;
          date: string | null;
        } | null = null;
        let detailDiag = "";
        if (
          post.status >= 200 &&
          post.status < 300 &&
          parsedResponse.assignedId
        ) {
          const d = await paccoFetchSessionDetailCentre(
            token,
            parsedResponse.assignedId,
          );
          detail = {
            centre: d.centre,
            coords: d.coords,
            time: d.time,
            seats: d.seats,
            date: d.date,
          };
          detailDiag = `; ${d.diagnostic}`;
          if (isAuthOrLimitStop(d.status, d.message)) {
            postProbeStop = true;
          }
        }
        const assigned = temporaryHoldAssignedCentre(
          parsedResponse,
          detail,
          args.date,
        );
        let learnedRow = learnedRowFromTemporaryHold({
          assigned,
          city: args.city,
          categoryId: args.categoryId,
          occupationId: args.occupationId,
        });
        let coordsNote = "";
        if (!learnedRow && assigned.assignedId && assigned.coords) {
          const dbMatch = await paccoCentreFromDatabase(db, {
            sessionId: assigned.assignedId,
            coords: assigned.coords,
            city: args.city,
          });
          if (dbMatch?.centre) {
            learnedRow = learnedRowFromTemporaryHold({
              assigned,
              city: args.city,
              categoryId: args.categoryId,
              occupationId: args.occupationId,
              centreOverride: dbMatch.centre,
            });
            coordsNote =
              "; assigned coordinates matched a known centre in the test_centers directory";
          }
        }
        let mergedCount = 0;
        if (learnedRow) {
          mergedCount = (
            await learnAndMergeNewPath(
              [learnedRow],
              "temporary_hold_assigned",
            )
          ).mergedCount;
        }
        if (
          isAuthOrLimitStop(post.status, paccBookingMessage(post.data))
        ) {
          postProbeStop = true;
        }
        notes.push(
          `temporary hold whole-list after probe (${payload.exam_session_id.length} placeholder id(s), ` +
            `summary shape, no methodology, no credit/payment; hold expires on its own): ` +
            `HTTP ${post.status}, assigned session ${paccYesNo(Boolean(assigned.assignedId))}, ` +
            `centre ${paccYesNo(Boolean(learnedRow))}, ` +
            `coordinates ${paccYesNo(Boolean(assigned.coords))}, ` +
            `merged onto ${mergedCount} session row(s)` +
            coordsNote +
            detailDiag +
            (post.status < 200 || post.status >= 300
              ? `, error: ${paccBookingMessage(post.data)}`
              : "") +
            (!learnedRow && assigned.keys.length > 0
              ? `; response keys [${assigned.keys.join(", ")}]`
              : "") +
            `.`,
        );
      }
    }

    // Last exact-match chance: anything learned by post-probe
    // paths (available_dates / temporary hold) merges onto its
    // exact session/token row before the result is cached.
    if (loadBalancer && rows.some((r) => !r.resolved)) {
      await centerFinderApplyDatabase(db, args, rows, rawById);
    }
    const now = Date.now();
    await db
      .delete(schema.centerFinderSessions)
      .where(
        and(
          eq(schema.centerFinderSessions.veoUserId, userId),
          eq(schema.centerFinderSessions.credentialId, args.credentialId),
          eq(schema.centerFinderSessions.categoryId, args.categoryId),
          eq(schema.centerFinderSessions.city, args.city),
          eq(schema.centerFinderSessions.examDate, args.date),
        ),
      );
    for (const row of rows) {
      await db.insert(schema.centerFinderSessions).values({
        veoUserId: userId,
        credentialId: args.credentialId,
        categoryId: args.categoryId,
        occupationId: args.occupationId,
        city: args.city,
        examDate: args.date,
        sessionId: row.sessionId,
        centerId: row.centerId,
        centerName: row.centerName,
        centerAddress: row.centerAddress,
        centerCity: row.centerCity,
        examTime: row.examTime,
        startAt: row.startAt,
        availableSeats: row.availableSeats,
        resolved: row.resolved ? 1 : 0,
        source: row.source,
        reservationId: row.reservationId,
        resolvedAt: now,
      });
    }
    return {
      loadBalancer,
      sessions: rows,
      centers: await centerFinderReadCenters(db, args.city),
      resolvedCount: rows.filter((r) => r.resolved).length,
      unresolvedCount: rows.filter((r) => !r.resolved).length,
      resolvedAt: now,
      stale: false,
      fixSearchRan: true,
      fixSearchSkipped: false,
      note: notes.length > 0 ? notes.join(" ") : null,
      probeBlock,
    };
  } finally {
    centerFinderRunning.delete(key);
  }
}


// Expired-seat retry (live 2026-12-14 13:37 +06, Dhaka 29 Dec):
// probe create answered HTTP 422 "Your seat reservation has
// expired. Please select a session again." — the placeholder
// ids were stale after the temporary hold. Refetch fresh
// sessions once (the resolver's first step) and retry the
// whole probe/reserve path; clear the stale placeholder cache
// for the combo first so the expired rows can never be served
// again. Exactly one retry — a second expired answer is
// reported honestly, no loop, no credit spent either way
// (credit-safe reveal logic inside is unchanged). The retry
// never re-probes into a pending checkout lock / auth /
// rate-limit stop (shouldRetryExpiredSeat gates on the note):
// that category is locked ~8-10 minutes and the lock diagnostic
// already tells the operator to wait.
async function centerFinderRunFixSearch(
  db: Db,
  userId: number,
  cred: QiwaCredentialRow,
  args: CenterFinderArgs,
): Promise<z.infer<typeof centerFinderResultShape>> {
  const first = await centerFinderRunFixSearchOnce(db, userId, cred, args);
  if (!shouldRetryExpiredSeat({ note: first.note, attempt: 0 })) {
    return first;
  }
  await db
    .delete(schema.centerFinderSessions)
    .where(
      and(
        eq(schema.centerFinderSessions.veoUserId, userId),
        eq(schema.centerFinderSessions.credentialId, args.credentialId),
        eq(schema.centerFinderSessions.categoryId, args.categoryId),
        eq(schema.centerFinderSessions.city, args.city),
        eq(schema.centerFinderSessions.examDate, args.date),
      ),
    );
  const retry = await centerFinderRunFixSearchOnce(db, userId, cred, args);
  retry.note = [
    "Qiwa seat reservation expired (HTTP 422) — stale session cache cleared, fresh sessions refetched and the centre search retried once. No credit was used.",
    retry.note,
  ]
    .filter(Boolean)
    .join(" ");
  return retry;
}


// ---------- all-session backend collect (2026-12-16) ----------
// Admin-selected candidate IDs only (agents never see them).
// Available dates first, small popular/Dhaka phase proves rows,
// then every occupation/city/available-date combo queues in
// session_collect_queue. Parallel workers (one per selected
// credit-less candidate, cap 30) claim combos atomically, rest
// checkout locks per candidate, wait out rate limits per
// worker, and record expected/saved/missing per combo so a
// partial combo retries instead of silently missing sessions.
// Live rows land in exam_sessions source=admin_centre_store
// with searchCity/language/seats/updatedAt provenance and
// power candidate-free search. Exam Booking date-select live
// resolver is unchanged and never gated on this queue.
const ADMIN_STORE_SETTING = "admin_centre_store_candidates";
type AdminStorePrepareState = {
  running: boolean; scope: CollectScope;
  doneCategories: number; totalCategories: number;
  queued: number; combos: number; startedAt: number | null;
};
const adminStoreState = {
  running: false, workers: 0, generation: 0, processed: 0, saved: 0,
  lastNote: "", currentCombo: "", lastUsedId: null as number | null,
  scope: "small" as CollectScope, lastRunAt: null as number | null,
  // Background prepare progress (2026-12-19): Prepare All used
  // to block the request (and every button) for >5 minutes.
  prepare: {
    running: false, scope: "small", doneCategories: 0,
    totalCategories: 0, queued: 0, combos: 0, startedAt: null,
  } as AdminStorePrepareState,
};
async function adminStoreSelectedIds(db: Db): Promise<number[]> {
  const rows = await db.select().from(schema.settings).where(eq(schema.settings.key, ADMIN_STORE_SETTING)).limit(1);
  try { const v = JSON.parse(rows[0]?.value ?? "[]"); return Array.isArray(v) ? v.filter((n: unknown) => Number.isInteger(n) && (n as number) > 0) : []; } catch { return []; }
}
async function adminStoreOwnCandidates(db: Db, adminId: number) {
  const selectedIds = await adminStoreSelectedIds(db);
  const own = (await db.select().from(schema.qiwaCredentials).where(eq(schema.qiwaCredentials.userId, adminId)))
    .filter(c => selectedIds.includes(c.id) && c.status === "Active" && c.token);
  return { selectedIds, own };
}
async function loadedSessionRows(
  db: Db,
  filter?: { adminLoadedFutureFrom?: string },
): Promise<LoadedSessionRowLike[]> {
  const [examRows, centreRows, occupationRows, queueRows] = await Promise.all([
    filter?.adminLoadedFutureFrom
      ? db.select().from(schema.examSessions).where(and(
          eq(schema.examSessions.source, ADMIN_CENTRE_STORE_SOURCE),
          gte(schema.examSessions.date, filter.adminLoadedFutureFrom),
        ))
      : db.select().from(schema.examSessions),
    db.select().from(schema.testCenters),
    db.select().from(schema.occupations),
    db.select().from(schema.sessionCollectQueue),
  ]);
  const centreById = new Map(centreRows.map(c => [c.id, c]));
  const centreByUniqueName = new Map<string, (typeof centreRows)[number] | null>();
  for (const c of centreRows) {
    const key = (c.name ?? "").trim().toLowerCase();
    centreByUniqueName.set(key, centreByUniqueName.has(key) ? null : c);
  }
  const occupationNameById = new Map<string, string>();
  for (const o of occupationRows) if (o.paccId && o.name) occupationNameById.set(o.paccId, o.name);
  for (const o of ADMIN_CENTRE_STORE_POPULAR) if (!occupationNameById.has(o.id)) occupationNameById.set(o.id, o.name);
  for (const q of queueRows) if (!occupationNameById.has(q.occupationId)) occupationNameById.set(q.occupationId, q.occupationName);
  return examRows.map(r => {
    const centre = (r.testCenterId ? centreById.get(r.testCenterId) : null)
      ?? centreByUniqueName.get((r.testCenterName ?? "").trim().toLowerCase()) ?? null;
    return {
      ...r,
      centreCity: centre?.city?.trim() || null,
      centreAddress: centre?.address?.trim() || null,
      occupationName: r.occupationId ? occupationNameById.get(r.occupationId) ?? null : null,
    };
  });
}
async function adminStoreStatusData(db: Db, adminId: number) {
  const selectedIds = await adminStoreSelectedIds(db);
  const own = await db.select().from(schema.qiwaCredentials).where(eq(schema.qiwaCredentials.userId, adminId));
  const today = paccoDhakaToday();
  const loadedRows = await loadedSessionRows(db, { adminLoadedFutureFrom: today });
  const counters = adminStoreCounters(loadedRows, Date.now(), today);
  const queue = await db.select().from(schema.sessionCollectQueue);
  const q = collectQueueCounters(queue.map(r => ({ ...r, date: r.examDate })), Date.now());
  const loaded = buildAdminLoadedSessionList(loadedRows, Date.now(), today);
  return {
    // Admin sees aggregate load progress and candidate names only.
    // Backend candidate ids travel as opaque refs; collect queue
    // internals/source/provenance never reach the browser.
    candidates: own.map(c => ({
      candidateRef: issueSelectionRef({ kind: "candidate", userId: adminId, credentialId: c.id }),
      name: c.name, status: c.status,
      selected: selectedIds.includes(c.id),
      eligible: c.status === "Active" && Boolean(c.token),
    })),
    storedFresh: counters.storedFresh,
    storedStale: counters.storedStale,
    queueTotal: q.queueTotal, queuePending: q.queuePending,
    queueDone: q.queueDone, queueNoSession: q.queueNoSession,
    queueLock: q.queueLock, queueRateLimit: q.queueRateLimit,
    queueFailed: q.queueFailed, queueExpected: q.queueExpected,
    queueSaved: q.queueSaved, queueMissing: q.queueMissing,
    queueMissingCombos: q.queueMissingCombos,
    running: adminStoreState.running,
    workers: adminStoreState.workers,
    prepareRunning: adminStoreState.prepare.running,
    prepareScope: adminStoreState.prepare.scope,
    prepareDone: adminStoreState.prepare.doneCategories,
    prepareTotal: adminStoreState.prepare.totalCategories,
    prepareQueued: adminStoreState.prepare.queued,
    prepareCombos: adminStoreState.prepare.combos,
    scope: adminStoreState.scope,
    lastRunAt: adminStoreState.lastRunAt,
    note: browserNote(adminStoreState.lastNote),
    loadedSessions: loaded.slice(0, 200).map((r) => browserLoadedSession(adminId, r)),
    loadedGroups: groupLoadedSessions(loaded).slice(0, 200).map((g) => ({
      occupationName: g.occupationName, searchCity: g.searchCity,
      date: g.date, count: g.count, fresh: g.fresh, stale: g.stale,
    })),
    persistenceWarning: true,
  };
}
// Prepare as a background job in small batches (2026-12-19).
// Root cause of the >5min hang: the old prepare walked every
// occupation category x 9 cities SEQUENTIALLY on one candidate,
// each read repeating the same category available-dates fetch
// (items carry every city) plus a sessions fallback, with the
// default 120s timeout x3 retries — then wrote thousands of
// queue rows one await at a time. The request (and, via the
// client's shared busy flag, Start) blocked the whole time.
//
// Now: the action returns immediately. Popular categories queue
// first in small batches (phase 1, nearest dates first) so
// collect can start and saved rows show quickly; the long tail
// expands behind them. One available-dates fetch per category
// covers all cities, fetches run with bounded concurrency
// across the selected candidates with a 10s no-retry timeout,
// queue writes are batched multi-row inserts with no-op updates
// skipped, and a deadline bounds the whole job. Progress lives
// in adminStoreState.prepare and shows in the status poll.
type AdminStorePrepareResult = {
  note: string; queued: number; combos: number;
  waitMinutes: number; preparing: boolean;
};
let adminStorePrepareJob: {
  promise: Promise<AdminStorePrepareResult>;
  firstBatch: Promise<void>;
} | null = null;

async function adminStorePrepareQueueJob(
  db: Db,
  adminId: number,
  scope: CollectScope,
  markFirstBatch: () => void,
): Promise<AdminStorePrepareResult> {
  const prep = adminStoreState.prepare;
  const deadline = Date.now() + COLLECT_PREPARE_DEADLINE_MS;
  let waitMinutes = 0;
  let rateLimited = false;
  try {
    const { own } = await adminStoreOwnCandidates(db, adminId);
    if (own.length === 0) {
      const note = "Collect: candidate select kora nai ba Active nai — candidate login kore select koro.";
      adminStoreState.lastNote = note;
      return { note, queued: 0, combos: 0, waitMinutes: 0, preparing: false };
    }
    adminStoreState.scope = scope;
    const cached = await db.select().from(schema.occupations);
    const occupations = mergeOccupationOptions(
      cached.filter(r => r.paccId && r.name).map(r => ({ id: r.paccId as string, name: r.name, categoryId: r.categoryId })),
      [],
    );
    const scopedOccupations = collectOccupationsForScope(occupations, scope);
    const cities = collectCitiesForScope(scope);
    const today = paccoDhakaToday();
    const groups = orderCollectPrepareGroups(scopedOccupations);
    prep.totalCategories = groups.length;

    // Preload queue + fresh-loaded map once; batches diff
    // against these instead of re-reading whole tables.
    const existing = await db.select().from(schema.sessionCollectQueue);
    const byCombo = new Map(existing.map(r => [`${r.occupationId}|${r.city.toLowerCase()}|${r.examDate}`, r]));
    const freshLoaded = new Map<string, { count: number; newest: number }>();
    const loadedRows = await db.select().from(schema.examSessions)
      .where(eq(schema.examSessions.source, ADMIN_CENTRE_STORE_SOURCE));
    for (const r of loadedRows) {
      if (!r.occupationId || !r.date) continue;
      if (!r.testCenterName?.trim() || !r.time) continue;
      // Fresh-skip only while the SEAT count itself was read
      // live recently; centre/time age or a row touch must not
      // skip the seat refresh for a day.
      const at = r.seatsUpdatedAt ?? r.updatedAt?.getTime() ?? 0;
      if (normalizeAvailableSeats(r.availableSeats) === null) continue;
      if (Date.now() - at > COLLECT_SEAT_REFRESH_MS) continue;
      const key = `${r.occupationId}|${(r.searchCity ?? r.city ?? "").toLowerCase()}|${r.date}`;
      const cur = freshLoaded.get(key) ?? { count: 0, newest: 0 };
      cur.count++; cur.newest = Math.max(cur.newest, at);
      freshLoaded.set(key, cur);
    }

    let priorityOffset = 0;
    let firstBatchDone = false;
    for (let start = 0; start < groups.length; start += COLLECT_PREPARE_BATCH_CATEGORIES) {
      if (rateLimited || Date.now() > deadline) break;
      const batch = groups.slice(start, start + COLLECT_PREPARE_BATCH_CATEGORIES);
      // One fetch per category covers every city; rotate across
      // selected candidates so no single account takes the burst.
      const fetched = await mapWithConcurrency(
        batch,
        Math.min(COLLECT_PREPARE_FETCH_CONCURRENCY, own.length),
        async (group, i) => {
          const cred = own[(start + i) % own.length]!;
          const datesByCity = new Map<string, string[]>();
          try {
            const items = await paccoFetchAvailableDates(
              cred.token as string,
              {
                category_id: group.categoryId,
                country_id: 78,
                start_at_date_from: today,
                available_seats: "greater_than::0",
                status: "scheduled",
              },
              { timeoutMs: COLLECT_PREPARE_FETCH_TIMEOUT_MS, retries: 0, maxPages: 3 },
            );
            for (const city of cities) {
              datesByCity.set(city, parseAvailableDatesItems(items, { city, today }).dates);
            }
          } catch (e) {
            const msg = e instanceof Error ? e.message : "";
            if (/429|rate.?limit|too many/i.test(msg)) rateLimited = true;
            // Timeout/auth/empty for one category never blocks the
            // batch; its combos simply queue on a later prepare.
          }
          return { group, datesByCity };
        },
      );
      const availableDates: Record<string, string[]> = {};
      const batchOccupations = batch.flatMap(g => g.occupations);
      for (const { group, datesByCity } of fetched) {
        for (const occ of group.occupations) {
          for (const city of cities) {
            availableDates[collectAvailableKey(occ.id, city)] =
              datesByCity.get(city) ?? [];
          }
        }
      }
      const plan = buildCollectPlan({
        occupations: batchOccupations, cities, availableDates, today,
        // buildCollectPlan caps small scope at 24; batching is
        // the cap here, so plan in "all" shape and assign phase
        // by batch: popular/first batches claim before the tail.
        scope: "all",
      });
      // Small scope keeps its prove-first cap across batches.
      const cappedPlan = scope === "small"
        ? plan.slice(0, Math.max(0, 24 - prep.combos))
        : plan;
      const phase = scope === "small" || batch.some(g => g.popular) ? 1 : 2;
      const now = Date.now();
      const inserts: (typeof schema.sessionCollectQueue.$inferInsert)[] = [];
      const updates: { id: number; set: Partial<typeof schema.sessionCollectQueue.$inferInsert> }[] = [];
      for (const combo of cappedPlan) {
        const key = `${combo.occupationId}|${combo.city.toLowerCase()}|${combo.date}`;
        const row = byCombo.get(key);
        const loaded = freshLoaded.get(key);
        const priority = priorityOffset + combo.priority;
        if (!row) {
          inserts.push({
            occupationId: combo.occupationId, occupationName: combo.occupationName,
            categoryId: combo.categoryId, city: combo.city, examDate: combo.date,
            phase, priority,
            ...(loaded
              ? { status: "skipped_fresh", savedCount: loaded.count, expectedCount: loaded.count, missingCount: 0, collectedAt: loaded.newest, nextRunAt: loaded.newest + COLLECT_SEAT_REFRESH_MS }
              : { status: "pending" }),
          });
          if (!loaded) prep.queued++;
          // Reserve the key so a later batch never re-inserts it.
          byCombo.set(key, { id: -1 } as unknown as (typeof existing)[number]);
        } else if (row.id > 0 && row.status !== "running") {
          // Only write when something actually changes; the old
          // prepare updated every existing row on every run.
          if (loaded && row.missingCount === 0 && (row.status === "pending" || row.status === "done" || row.status === "skipped_fresh")) {
            if (row.status !== "skipped_fresh" || row.phase > phase) {
              updates.push({ id: row.id, set: { status: "skipped_fresh", savedCount: Math.max(row.savedCount, loaded.count), collectedAt: Math.max(row.collectedAt ?? 0, loaded.newest), nextRunAt: loaded.newest + COLLECT_SEAT_REFRESH_MS, phase: Math.min(row.phase, phase), priority, updatedAt: new Date() } });
            }
          } else if (row.status === "done" && row.collectedAt && now - row.collectedAt < COLLECT_SEAT_REFRESH_MS && row.missingCount === 0) {
            updates.push({ id: row.id, set: { status: "skipped_fresh", phase: Math.min(row.phase, phase), priority, updatedAt: new Date() } });
          } else if (row.status === "failed") {
            // Re-Prepare is the operator retry: failed combos
            // become due now instead of waiting out the backoff.
            updates.push({ id: row.id, set: { status: "pending", nextRunAt: null, lastError: "", occupationName: combo.occupationName, categoryId: combo.categoryId, phase: Math.min(row.phase, phase), priority, updatedAt: new Date() } });
          } else if (row.phase > phase) {
            updates.push({ id: row.id, set: { phase, priority, updatedAt: new Date() } });
          }
        }
      }
      for (let i = 0; i < inserts.length; i += 200) {
        await db.insert(schema.sessionCollectQueue).values(inserts.slice(i, i + 200));
      }
      for (const u of updates) {
        await db.update(schema.sessionCollectQueue).set(u.set)
          .where(eq(schema.sessionCollectQueue.id, u.id));
      }
      priorityOffset += cappedPlan.length;
      prep.combos += cappedPlan.length;
      prep.doneCategories += batch.length;
      adminStoreState.lastNote =
        `Prepare cholche (${scope}): ${prep.doneCategories}/${prep.totalCategories} category, ` +
        `${prep.combos} combo queue, ${prep.queued} new — popular age, Start ekhoni dite paro.`;
      if (!firstBatchDone) { firstBatchDone = true; markFirstBatch(); }
      if (scope === "small" && prep.combos >= 24) break;
      // Yield so status polls / collect claims interleave.
      await new Promise(r => setTimeout(r, 50));
    }
    if (rateLimited) waitMinutes = collectWaitMinutes("rate_limit");
    const partial = prep.doneCategories < prep.totalCategories;
    const note = prep.combos
      ? `Collect queue ready (${scope}): ${prep.combos} available combo, ${prep.queued} new${partial ? ` — ${prep.doneCategories}/${prep.totalCategories} category hoice, baki pore Prepare dile expand hobe` : ""}. Missing combo retry hobe.`
      : `Collect queue (${scope}): Qiwa available date pai nai — combo queue hoi nai, pore retry.`;
    adminStoreState.lastNote = note;
    return { note, queued: prep.queued, combos: prep.combos, waitMinutes, preparing: false };
  } catch (e) {
    const note = `Prepare error: ${e instanceof Error ? e.message : "unknown"} — queue te ja ache tai diye Start dite paro.`;
    adminStoreState.lastNote = note;
    return { note, queued: prep.queued, combos: prep.combos, waitMinutes, preparing: false };
  } finally {
    prep.running = false;
    markFirstBatch();
  }
}

/**
 * Kick prepare off in the background and return immediately —
 * Start Collect never waits on prepare. A second Prepare while
 * one runs just reports progress. Internal callers that need
 * combos (Run 1 Combo / workers on an empty queue) await only
 * the first small batch, bounded, via the returned job.
 */
function adminStorePrepareQueue(
  db: Db,
  adminId: number,
  scope: CollectScope,
): AdminStorePrepareResult & { firstBatch: Promise<void> } {
  adminStoreState.lastRunAt = Date.now();
  const prep = adminStoreState.prepare;
  if (prep.running && adminStorePrepareJob) {
    return {
      note: `Prepare cholche (${prep.scope}): ${prep.doneCategories}/${prep.totalCategories} category, ${prep.combos} combo queue — Start ekhoni dite paro.`,
      queued: prep.queued, combos: prep.combos, waitMinutes: 0,
      preparing: true, firstBatch: adminStorePrepareJob.firstBatch,
    };
  }
  prep.running = true;
  prep.scope = scope;
  prep.doneCategories = 0;
  prep.totalCategories = 0;
  prep.queued = 0;
  prep.combos = 0;
  prep.startedAt = Date.now();
  let markFirstBatch!: () => void;
  const firstBatch = new Promise<void>(resolve => { markFirstBatch = resolve; });
  const promise = adminStorePrepareQueueJob(db, adminId, scope, markFirstBatch)
    .finally(() => { adminStorePrepareJob = null; });
  adminStorePrepareJob = { promise, firstBatch };
  adminStoreState.lastNote =
    `Prepare start (${scope}) — popular small batch age queue hocche, ` +
    `background e expand hobe. Start ekhoni dite paro.`;
  return {
    note: adminStoreState.lastNote,
    queued: 0, combos: 0, waitMinutes: 0, preparing: true, firstBatch,
  };
}

/** Wait (bounded) for prepare's first batch to queue combos. */
async function adminStoreAwaitFirstPrepareBatch(
  job: { firstBatch: Promise<void> },
  timeoutMs = 25_000,
): Promise<void> {
  await Promise.race([
    job.firstBatch,
    new Promise<void>(r => setTimeout(r, timeoutMs)),
  ]);
}
const adminStoreClaimMutex = createAsyncMutex();


// Parallel collect (2026-12-18): one worker per selected Active
// credit-less candidate (cap 30), each claiming its own combo.
// Claim = mutex + conditional update (status must still be the
// due status read), so no combo is ever run twice. Lock/rate on
// one candidate waits only that worker; combos that candidate
// cannot run (category lock / has credit) stay pending for the
// other workers instead of being marked lock/failed.
type CollectQueueRow = typeof schema.sessionCollectQueue.$inferSelect;
type CollectCreditCache = Map<string, { credits: number | null; at: number }>;

async function adminStoreClaimForCandidate(
  db: Db,
  adminId: number,
  cred: QiwaCredentialRow,
  creditCache: CollectCreditCache,
): Promise<
  | { combo: CollectQueueRow; reason: "claimed"; waitMinutes: number }
  | { combo: null; reason: "none" | "locked" | "credit"; waitMinutes: number }
> {
  const today = paccoDhakaToday();
  const exclude = new Set<number>();
  let reason: "none" | "locked" | "credit" = "none";
  let waitMinutes = 0;
  for (let attempt = 0; attempt < 12; attempt++) {
    const queue = await db.select().from(schema.sessionCollectQueue)
      .where(and(
        gt(schema.sessionCollectQueue.examDate, today),
        ne(schema.sessionCollectQueue.status, "running"),
        or(
          isNull(schema.sessionCollectQueue.nextRunAt),
          lte(schema.sessionCollectQueue.nextRunAt, Date.now()),
          // Seat-refresh due rows from before this fix carry a
          // 24h nextRunAt; collectedAt age decides, not that.
          and(
            or(
              eq(schema.sessionCollectQueue.status, "done"),
              eq(schema.sessionCollectQueue.status, "skipped_fresh"),
            ),
            lte(schema.sessionCollectQueue.collectedAt, Date.now() - COLLECT_SEAT_REFRESH_MS),
          ),
        ),
      ))
      .orderBy(asc(schema.sessionCollectQueue.phase), asc(schema.sessionCollectQueue.priority))
      .limit(1000);
    const due = pickNextCollectRows(
      queue.map((r) => ({ ...r, date: r.examDate })),
      Date.now(),
      today,
      200,
      exclude,
    );
    if (due.length === 0) return { combo: null, reason, waitMinutes };
    // Skip combos this candidate is checkout-locked for; another
    // candidate (or another category) can still run now.
    const now = Date.now();
    const unlocked = due.filter((r) => {
      const lockedUntil = revealCheckoutLockUntil.get(
        revealLockKey(adminId, cred.id, r.categoryId),
      );
      if (lockedUntil && lockedUntil > now) {
        reason = "locked";
        const wait = Math.max(1, Math.ceil((lockedUntil - now) / 60000));
        waitMinutes = waitMinutes === 0 ? wait : Math.min(waitMinutes, wait);
        return false;
      }
      return true;
    });
    const combo = unlocked[0];
    if (!combo) return { combo: null, reason, waitMinutes };
    // Credit check before claim, per worker candidate + occupation
    // (cached 5 min per worker). Credit/unknown = this worker
    // skips the combo; it stays pending for a credit-less worker.
    const cached = creditCache.get(combo.occupationId);
    let credits: number | null;
    if (cached && now - cached.at < 5 * 60 * 1000) {
      credits = cached.credits;
    } else {
      credits = (await paccoReservationCredits(cred.token as string, combo.occupationId)).credits;
      creditCache.set(combo.occupationId, { credits, at: now });
    }
    if (credits !== 0) {
      reason = "credit";
      exclude.add(combo.id);
      continue;
    }
    const claimed = await adminStoreClaimMutex(async () => {
      const fresh = (
        await db
          .select()
          .from(schema.sessionCollectQueue)
          .where(eq(schema.sessionCollectQueue.id, combo.id))
          .limit(1)
      )[0];
      if (!fresh || fresh.examDate <= today) return null;
      if (!collectRowDue({ ...fresh, date: fresh.examDate }, Date.now())) return null;
      const lockedUntil = revealCheckoutLockUntil.get(
        revealLockKey(adminId, cred.id, fresh.categoryId),
      );
      if (lockedUntil && lockedUntil > Date.now()) return null;
      const updated = await db
        .update(schema.sessionCollectQueue)
        .set({ status: "running", attempts: fresh.attempts + 1, updatedAt: new Date() })
        .where(
          and(
            eq(schema.sessionCollectQueue.id, fresh.id),
            eq(schema.sessionCollectQueue.status, fresh.status),
          ),
        )
        .returning();
      return updated[0] ?? null;
    });
    if (claimed) return { combo: claimed, reason: "claimed", waitMinutes: 0 };
    exclude.add(combo.id);
  }
  return { combo: null, reason, waitMinutes };
}

// Exam-engine language per category, cached: resolving it can
// walk occupation detail + the full occupations list, and every
// worker combo in the same category paid that cost. Positive
// 30 min, negative 5 min (a fresher candidate may still find it
// after the negative window; the probe itself is unchanged).
const collectLanguageCache = new Map<number, { pick: ProbeLanguagePick | null; at: number }>();

async function adminStoreRunClaimedCombo(
  db: Db,
  adminId: number,
  cred: QiwaCredentialRow,
  own: QiwaCredentialRow[],
  combo: CollectQueueRow,
): Promise<{ note: string; saved: number; combo: string; waitMinutes: number }> {
  adminStoreState.lastRunAt = Date.now();
  const comboLabel = `${combo.occupationName} · ${combo.city} · ${combo.examDate}`;
  adminStoreState.currentCombo = comboLabel;
  adminStoreState.lastUsedId = cred.id;
  // Loaded rows carry the exact exam-engine language they were
  // read with (Bengali first when Qiwa lists it), so Agent Booking
  // can match occupation/searchCity/date/language exactly. No
  // code anywhere = honest stop, no bare-ISO probe.
  const langCached = collectLanguageCache.get(combo.categoryId);
  const langCacheFresh = langCached &&
    Date.now() - langCached.at < (langCached.pick ? 30 * 60_000 : 5 * 60_000);
  let probeLanguage = langCacheFresh ? langCached.pick : null;
  if (!langCacheFresh) {
    probeLanguage = await paccoResolveProbeLanguage(db, cred.token as string, {
      categoryId: combo.categoryId, occupationId: combo.occupationId, languageCode: null,
    });
  }
  if (!probeLanguage) {
    // Language-code read is read-only: another selected Active
    // backend candidate may have a fresher token/context. Probe
    // itself still runs only on the picked credit-less candidate.
    for (const other of own) {
      if (other.id === cred.id || !other.token) continue;
      probeLanguage = await paccoResolveProbeLanguage(db, other.token as string, {
        categoryId: combo.categoryId, occupationId: combo.occupationId, languageCode: null,
      });
      if (probeLanguage) break;
    }
  }
  collectLanguageCache.set(combo.categoryId, { pick: probeLanguage, at: Date.now() });
  if (!probeLanguage) {
    const note = `Collect: ${comboLabel} — in-person exam-engine language code paoa jai nai, probe hoi nai. Missing combo retry queue te ache.`;
    await db.update(schema.sessionCollectQueue).set({
      status: "pending", lastError: "no exam-engine language code",
      nextRunAt: Date.now() + 5 * 60 * 1000, updatedAt: new Date(),
    }).where(eq(schema.sessionCollectQueue.id, combo.id));
    adminStoreState.lastNote = note;
    return { note, saved: 0, combo: comboLabel, waitMinutes: 0 };
  }
  const result = await centerFinderRunFixSearch(db, adminId, cred, {
    credentialId: cred.id, categoryId: combo.categoryId, occupationId: combo.occupationId,
    city: combo.city, date: combo.examDate, countryId: 78, keepProbeDrafts: false,
    refreshSeats: true,
    languageCode: probeLanguage.code,
  });
  const expected = result.sessions.length;
  const resolvedRows = result.sessions.filter(r => r.resolved && r.centerName && (r.examTime || r.startAt));
  const resolvedById = new Map(resolvedRows.map(r => [r.sessionId, r]));
  let saved = 0;
  // Only this combo's resolved rows — the old full-table scan
  // ran per combo per worker and grew with every saved session.
  const resolvedIds = [...resolvedById.keys()];
  const rowsNow = resolvedIds.length
    ? await db.select().from(schema.examSessions).where(or(
        inArray(schema.examSessions.session, resolvedIds),
        inArray(schema.examSessions.token, resolvedIds),
      ))
    : [];
  for (const row of rowsNow) {
    const live = resolvedById.get(row.session) ?? (row.token ? resolvedById.get(row.token) : undefined);
    if (!live || !/^\d+$/.test(row.session)) continue;
    // Save only what this live run actually read, with full
    // provenance. Centre city stays in test_centers; searchCity
    // is the Qiwa search hub and never filters by centre city.
    const seatsFromDb =
      live.source === "database" ||
      live.source === "database_coordinates" ||
      live.source === "database_booking" ||
      live.source === "verified_database" ||
      live.source === "verified_database_date_city" ||
      live.source === "single_city_center";
    const liveSeats = normalizeAvailableSeats(live.availableSeats);
    await db.update(schema.examSessions).set({
      source: ADMIN_CENTRE_STORE_SOURCE,
      occupationId: combo.occupationId, categoryId: combo.categoryId,
      city: combo.city, searchCity: combo.city, date: combo.examDate,
      testCenterName: live.centerName, time: live.examTime ?? live.startAt,
      // A count this run read live replaces the stored count
      // (seat drop shows) and stamps seatsUpdatedAt. A count
      // borrowed from the DB keeps its old observation time;
      // a live centre read with no count clears stale seats.
      availableSeats: seatsFromDb
        ? normalizeAvailableSeats(row.availableSeats)
        : liveSeats,
      seatsUpdatedAt: seatsFromDb
        ? (row.seatsUpdatedAt ??
          (row.availableSeats !== null
            ? (row.updatedAt?.getTime() ?? null)
            : null))
        : liveSeats !== null
          ? Date.now()
          : null,
      language: probeLanguage.code, updatedAt: new Date(),
    }).where(eq(schema.examSessions.id, row.id));
    saved++;
  }
  // Resolved in the response but no numeric DB row learned =
  // missing, never counted saved. Partial combo stays retry.
  revealCheckoutLockUntil.set(revealLockKey(adminId, cred.id, combo.categoryId), Date.now() + ADMIN_CENTRE_STORE_LOCK_MS);
  const outcome = classifyCollectOutcome({ saved, expected, note: result.note });
  await db.update(schema.sessionCollectQueue).set({
    status: outcome.status, expectedCount: expected, savedCount: saved,
    missingCount: outcome.missing, lastError: outcome.missing ? (result.note ?? "missing sessions").slice(0, 500) : "",
    collectedAt: saved > 0 ? Date.now() : combo.collectedAt,
    nextRunAt: Date.now() + outcome.retryMs, updatedAt: new Date(),
  }).where(eq(schema.sessionCollectQueue.id, combo.id));
  adminStoreState.processed++; adminStoreState.saved += saved;
  const note = `Collect: ${comboLabel} — expected ${expected}, saved ${saved}, missing ${outcome.missing}. ${outcome.missing ? "Missing combo retry queue te ache." : "Search e sob saved session show korbe."}`;
  adminStoreState.lastNote = note;
  return { note, saved, combo: comboLabel, waitMinutes: collectWaitMinutes(outcome.status) };
}

async function adminStoreRunOnce(db: Db, adminId: number): Promise<{ note: string; saved: number; combo: string; waitMinutes: number }> {
  adminStoreState.lastRunAt = Date.now();
  const { own } = await adminStoreOwnCandidates(db, adminId);
  if (own.length === 0) return { note: "Collect: candidate select kora nai ba Active nai — candidate login kore select koro.", saved: 0, combo: "", waitMinutes: 0 };
  // Manual Run 1 Combo: first candidate (rotation order) that can
  // claim a due combo runs it; safe alongside parallel workers.
  const ordered = [...own].sort((a, b) => (a.id === adminStoreState.lastUsedId ? 1 : 0) - (b.id === adminStoreState.lastUsedId ? 1 : 0));
  let waitMinutes = 0;
  let blockedReason: "none" | "locked" | "credit" = "none";
  for (let round = 0; round < 2; round++) {
    for (const cred of ordered) {
      const claim = await adminStoreClaimForCandidate(db, adminId, cred, new Map());
      if (claim.combo) return adminStoreRunClaimedCombo(db, adminId, cred, own, claim.combo);
      if (claim.reason !== "none") blockedReason = claim.reason;
      if (claim.waitMinutes > 0) waitMinutes = waitMinutes === 0 ? claim.waitMinutes : Math.min(waitMinutes, claim.waitMinutes);
    }
    if (blockedReason !== "none") break;
    // Nothing due: kick background prepare and wait only for
    // its first small (popular) batch, bounded — never the
    // whole Prepare All walk.
    const prep = adminStorePrepareQueue(db, adminId, adminStoreState.scope);
    await adminStoreAwaitFirstPrepareBatch(prep);
  }
  const note = blockedReason === "locked"
    ? `Collect wait: sob candidate lock e ache, aro ~${Math.max(waitMinutes, 1)} minute por retry.`
    : blockedReason === "credit"
      ? "Collect: credit-charai candidate pai nai — onno candidate select koro."
      : "Collect: due combo nai — fresh row skip, lock/missing retry time e asbe.";
  adminStoreState.lastNote = note;
  return { note, saved: 0, combo: "", waitMinutes };
}

function adminStoreStartWorkers(db: Db, adminId: number) {
  const generation = ++adminStoreState.generation;
  const creditCaches = new Map<number, CollectCreditCache>();
  void (async () => {
    try {
      // Restart/resume safe: no worker of this process is running
      // yet, so any `running` row is stale from a restart/crash —
      // make it due again instead of losing the combo forever.
      await db.update(schema.sessionCollectQueue)
        .set({ status: "pending", nextRunAt: null, updatedAt: new Date() })
        .where(eq(schema.sessionCollectQueue.status, "running"));
      const { own } = await adminStoreOwnCandidates(db, adminId);
      const candidateIds = planCollectWorkers(own.map((c) => c.id));
      if (candidateIds.length === 0) {
        adminStoreState.lastNote = "Collect: candidate select kora nai ba Active nai — candidate login kore select koro.";
        adminStoreState.running = false;
        return;
      }
      adminStoreState.workers = candidateIds.length;
      let ownCache: { at: number; own: QiwaCredentialRow[] } | null = null;
      let ownCachePromise: Promise<QiwaCredentialRow[]> | null = null;
      const freshOwnCandidates = async (): Promise<QiwaCredentialRow[]> => {
        if (ownCache && Date.now() - ownCache.at < 15_000) return ownCache.own;
        ownCachePromise ??= adminStoreOwnCandidates(db, adminId)
          .then(({ own: list }) => { ownCache = { at: Date.now(), own: list }; return list; })
          .finally(() => { ownCachePromise = null; });
        return ownCachePromise;
      };
      adminStoreState.lastNote = `Collect start (${adminStoreState.scope}) — ${candidateIds.length} candidate parallel worker, available date queue, small age, missing retry.`;
      await runParallelCollectWorkers({
        candidateIds,
        paceMs: COLLECT_PACE_MS,
        staggerMs: COLLECT_WORKER_STAGGER_MS,
        shouldContinue: () => adminStoreState.running && generation === adminStoreState.generation,
        runOnce: async (candidateId) => {
          const freshOwn = await freshOwnCandidates();
          const cred = freshOwn.find((c) => c.id === candidateId);
          if (!cred) return { claimed: false, stopWorker: true };
          const cache = creditCaches.get(candidateId) ?? new Map();
          creditCaches.set(candidateId, cache);
          const claim = await adminStoreClaimForCandidate(db, adminId, cred, cache);
          if (!claim.combo) {
            if (claim.reason === "none") {
              // Queue empty: kick background prepare; this
              // worker waits only for the first small batch
              // while other workers keep claiming. Nothing due
              // (all retry timers future): short poll so newly
              // prepared batches are picked up quickly.
              const queue = await db.select({ id: schema.sessionCollectQueue.id })
                .from(schema.sessionCollectQueue).limit(1);
              if (queue.length === 0) {
                const prep = adminStorePrepareQueue(db, adminId, adminStoreState.scope);
                await adminStoreAwaitFirstPrepareBatch(prep, 15_000);
                return { claimed: false, waitMs: 2_000 };
              }
              return { claimed: false, waitMs: 15_000 };
            }
            // Locked/credit for this candidate only: poll again
            // soon; other workers keep claiming meanwhile.
            return { claimed: false, waitMs: 15_000 };
          }
          const r = await adminStoreRunClaimedCombo(db, adminId, cred, freshOwn, claim.combo);
          // Lock/rate outcome pauses only this worker for its
          // retry window; pacing applies per candidate otherwise.
          return { claimed: true, waitMs: r.waitMinutes > 0 ? Math.min(r.waitMinutes, 30) * 60_000 : undefined };
        },
        onWorkerEnd: () => {
          if (generation === adminStoreState.generation && adminStoreState.workers > 0) {
            adminStoreState.workers--;
          }
        },
      });
    } catch (e) {
      adminStoreState.lastNote = `Collect error: ${e instanceof Error ? e.message : "unknown"}`;
    } finally {
      if (generation === adminStoreState.generation) adminStoreState.workers = 0;
    }
  })();
}
const adminStoreStatusShape = z.object({
  candidates: z.array(z.object({
    candidateRef: z.string(), name: z.string().nullable(),
    status: z.string(), selected: z.boolean(), eligible: z.boolean(),
  })),
  storedFresh: z.number(), storedStale: z.number(),
  queueTotal: z.number(), queuePending: z.number(), queueDone: z.number(),
  queueNoSession: z.number(), queueLock: z.number(),
  queueRateLimit: z.number(), queueFailed: z.number(),
  queueExpected: z.number(), queueSaved: z.number(),
  queueMissing: z.number(), queueMissingCombos: z.number(),
  running: z.boolean(), workers: z.number(), scope: z.enum(["small", "all"]),
  prepareRunning: z.boolean(), prepareScope: z.enum(["small", "all"]),
  prepareDone: z.number(), prepareTotal: z.number(),
  prepareQueued: z.number(), prepareCombos: z.number(),
  lastRunAt: z.number().nullable(), note: z.string().nullable(),
  loadedSessions: z.array(browserLoadedSessionShape),
  loadedGroups: z.array(z.object({
    occupationName: z.string().nullable(), searchCity: z.string(),
    date: z.string(), count: z.number(), fresh: z.number(), stale: z.number(),
  })),
  persistenceWarning: z.boolean(),
});

// Booking Info dashboard list only (2026-12-17): read EVERY page
// of the candidate's Qiwa reservations for display. The shared
// safety list used by booking/reserve paths is untouched. Qiwa
// can cap per_page below 100, so a short first page no longer
// ends the read and hides newer bookings on later pages; wrapper
// shapes beyond {exam_reservations:[...]} are accepted, duplicate
// rows merge, and a later-page failure keeps the rows already
// read instead of blanking the dashboard.
async function fetchBookingInfoReservations(token: string): Promise<{
  status: number;
  items: PaccObj[];
  complete: boolean;
  partial: boolean;
}> {
  const items: PaccObj[] = [];
  const seen = new Set<string>();
  let status = 0;
  for (let page = 1; page <= 20; page++) {
    const r = await paccoCallApi(
      "GET",
      `/individual_labor_space/exam_reservations?per_page=100&page=${page}`,
      null,
      token,
      { retries: 0, timeoutMs: 15_000 },
    );
    status = r.status;
    if (r.status < 200 || r.status >= 300) {
      return {
        status,
        items,
        complete: false,
        partial: items.length > 0,
      };
    }
    const pageItems = bookingInfoListItems(r.data) as PaccObj[];
    let newItems = 0;
    for (const item of pageItems) {
      const id =
        paccoReservationIdFromShape(item) ??
        parseBookingInfoItem(item).bookingNo;
      if (id) {
        if (seen.has(id)) continue;
        seen.add(id);
      }
      items.push(item);
      newItems++;
    }
    const next = bookingInfoNextPage({
      page,
      pageItemCount: pageItems.length,
      newItemCount: newItems,
      collectedCount: items.length,
      pagination: bookingInfoPaginationState(r.data, page),
    });
    if (next === null) {
      return { status, items, complete: true, partial: false };
    }
  }
  return { status, items, complete: false, partial: items.length > 0 };
}

export const Actions = {
  register: defineAction({
    description:
      "Creates a new account (name, mobile number, password). Bangladesh 01 numbers normalize to +880; international numbers use +country format. No SMS verification is performed. The first account becomes admin, later ones are agents. Returns a session token and the user.",
    request: z.object({
      name: z.string().trim().min(2).max(60),
      phoneNumber: z.string().trim().min(8).max(20),
      password: z.string().min(6).max(72),
      confirmPassword: z.string().min(6).max(72).optional(),
    }),
    response: z.object({ token: z.string(), user: userShape }),
    async handler(ctx, args) {
      if (
        args.confirmPassword !== undefined &&
        args.confirmPassword !== args.password
      ) {
        throw new Error("Password and confirm password do not match.");
      }
      const phoneNumber = requiredPhoneNumber(args.phoneNumber);
      const db = ctx.db<typeof schema>();
      await assertPhoneAvailable(db, phoneNumber);
      const all = await db
        .select({ total: sql<number>`count(*)` })
        .from(schema.users);
      const isFirst = (all[0]?.total ?? 0) === 0;
      const salt = randomHex(16);
      const hash = await hashPassword(args.password, salt);
      const inserted = await db
        .insert(schema.users)
        .values({
          name: args.name,
          username: phoneNumber,
          phoneNumber,
          passwordHash: hash,
          passwordSalt: salt,
          role: isFirst ? "admin" : "agent",
        })
        .returning();
      const user = inserted[0];
      if (!user) throw new Error("Could not create the account. Try again.");
      const token = randomHex(32);
      await db.insert(schema.sessions).values({ token, userId: user.id });
      await logActivity(
        db,
        user.id,
        "Account created",
        isFirst ? "Admin account" : "Agent account",
      );
      ctx.invalidateQueries();
      return { token, user: toUser(user) };
    },
  }),

  login: defineAction({
    description:
      "Logs in with mobile number and password only. Bangladesh 01 and +880 forms are the same account. Returns a session token and the user.",
    request: z.object({
      phoneNumber: z.string().trim().min(8).max(20),
      password: z.string().min(1).max(72),
    }),
    response: z.object({ token: z.string(), user: userShape }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const phoneNumber = requiredPhoneNumber(args.phoneNumber);
      const user = await findUserByMobileNumber(db, phoneNumber);
      if (!user) {
        throw new Error("No account with that mobile number.");
      }
      const hash = await hashPassword(args.password, user.passwordSalt);
      if (hash !== user.passwordHash) {
        throw new Error("Wrong password. Please try again.");
      }
      if (user.status === "suspended") {
        throw new Error("This account is suspended. Contact the admin.");
      }
      const token = randomHex(32);
      await db.insert(schema.sessions).values({ token, userId: user.id });
      await logActivity(db, user.id, "Logged in", "");
      return { token, user: toUser(user) };
    },
  }),

  logout: defineAction({
    description: "Logs out by deleting the session token.",
    request: z.object({ token: tokenArg }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.sessions)
        .where(eq(schema.sessions.token, args.token));
      return { ok: true };
    },
  }),

  // ---------- Real Qiwa OTP (live SVP API) ----------

  qiwaSvpWarmUp: defineAction({
    description:
      "Wakes the upstream SVP API (its free-tier server sleeps when idle) by opening the encrypted handshake session, so the following login/OTP request is fast. Safe to call repeatedly: a no-op while the server is already warm.",
    request: z.object({ token: tokenArg }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      await requireUser(ctx, args.token);
      const started = Date.now();
      const alreadyWarm =
        svpSecureSession !== null && svpUpstreamWarm(30_000);
      const r = alreadyWarm
        ? { status: svpLastUpstreamStatus, data: { warm: true } }
        : await svpWakeApi();
      void started;
      return { ok: r.status > 0 };
    },
  }),

  qiwaSvpLogin: defineAction({
    description:
      "Starts a real Qiwa SVP login: forwards the candidate's email and password to the live SVP API over the encrypted channel. That call is what sends the OTP to the email and returns a pending token kept server-side. Returns otpSent=true only when a pending token was received; a 401 means wrong email/password and no code was sent. The password is never stored or logged.",
    request: z.object({
      token: tokenArg,
      email: z.string().trim().min(1).max(200),
      password: z.string().min(1).max(200),
    }),
    response: z.object({
      status: z.number(),
      otpSent: z.boolean(),
      message: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      // Clean start: drop any previous SVP tokens for this user BEFORE
      // the call, so a stale session can never leak into a fresh login.
      await svpSaveSession(ctx, user.id, {
        pendingToken: null,
        token: null,
        loginEmail: args.email,
      });
      await svpEnsureWarmBeforeAuth();
      const r = await svpCallApi(
        "POST",
        "/svp-login",
        { email: args.email, password: args.password },
        null,
        { retryOnce: true },
      );
      const pending = svpFindKey(r.data, [
        "token",
        "access_token",
        "accessToken",
        "temp_token",
        "jwt",
      ]);
      await svpSaveSession(ctx, user.id, { pendingToken: pending });
      if (pending) {
        return {
          status: r.status,
          otpSent: true,
          message:
            "Code sent to the email. Enter the 6-digit code below.",
        };
      }
      // No pending token: log the raw API answer (redacted) so the
      // real cause is in the server log, and tell the operator what
      // actually happened instead of parroting the API's generic text.
      svpLogApiFailure("qiwaSvpLogin", r);
      return {
        status: r.status,
        otpSent: false,
        message: svpLoginFailureMessage(r),
      };
    },
  }),

  qiwaSvpOtp: defineAction({
    description:
      "Submits the 6-digit OTP for the pending SVP login. On success the Bearer token is stored server-side and the account is signed in.",
    request: z.object({
      token: tokenArg,
      email: z.string().trim().min(1).max(200),
      otp: z.string().trim().min(1).max(12),
    }),
    response: z.object({
      status: z.number(),
      loggedIn: z.boolean(),
      message: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const s = await svpLoadSession(ctx, user.id);
      if (!s?.pendingToken || (s.loginEmail ?? "") !== args.email) {
        return {
          status: 400,
          loggedIn: false,
          message:
            "No login in progress for this email. Go back and sign in again so a fresh code is sent.",
        };
      }
      await svpEnsureWarmBeforeAuth();
      const r = await svpCallApi(
        "POST",
        "/svp-otp",
        { otp: args.otp, email: args.email },
        s.pendingToken,
        { retryOnce: true },
      );
      const token = svpFindKey(r.data, [
        "token",
        "access_token",
        "accessToken",
        "jwt",
      ]);
      if (token) {
        await svpSaveSession(ctx, user.id, { token, pendingToken: null });
        return {
          status: r.status,
          loggedIn: true,
          message: "Signed in.",
        };
      }
      svpLogApiFailure("qiwaSvpOtp", r);
      return {
        status: r.status,
        loggedIn: false,
        message:
          r.status >= 500
            ? `The SVP server itself failed while checking the code (error ${r.status}). The code may still be valid — wait a moment and try again, or ask for a new code.`
            : (svpMessage(r.data) ??
              "Wrong or expired code. Check the latest code in the inbox and try again, or ask for a new code with Resend."),
      };
    },
  }),

  qiwaSvpLogout: defineAction({
    description:
      "Clears the stored SVP session (pending and Bearer tokens) for the logged-in user.",
    request: z.object({ token: tokenArg }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      await db
        .delete(schema.svpSessions)
        .where(eq(schema.svpSessions.userId, user.id));
      return { ok: true };
    },
  }),

  // ---------- Real Qiwa login API (svp-international-api.pacc.sa) ----------

  qiwaRealLogin: defineAction({
    description:
      "Starts a real Qiwa login through Qiwa's own API (POST /sessions/login). That call is what sends the OTP to the email — it works for real Qiwa labor accounts, which the SVP panel API does not know. No captcha token is sent (the check cannot run on VEO — Google binds Qiwa's key to Qiwa's domain); Qiwa may demand a captcha, answered as recaptchaRequired=true with a one-line error pointing to the real Qiwa site. The password is kept server-side only until the code is verified, then cleared — never stored in logs or returned to the client.",
    request: z.object({
      token: tokenArg,
      email: z.string().trim().min(1).max(200),
      password: z.string().min(1).max(200),
      role: z.enum(["labor", "assessor"]).optional(),
      recaptchaToken: z.string().trim().min(1).max(2000).optional(),
    }),
    response: z.object({
      status: z.number(),
      otpSent: z.boolean(),
      message: z.string(),
      recaptchaRequired: z.boolean(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      // Clean start: drop any previous real-Qiwa session for this user
      // BEFORE the call, so a stale password can never leak in.
      await qiwaRealClearSession(ctx, user.id);
      const r = await qiwaCallApi("POST", "/sessions/login", {
        user: {
          login: args.email,
          password: args.password,
          otp_method: "email",
          fe_app: "legislator",
          ...(args.role === "assessor" ? { role: "assessor" } : {}),
          // Token from the real reCAPTCHA widget the operator solved
          // manually on VEO. Google binds the token to the sitekey's
          // allowed domains, so Qiwa may still reject a token made on
          // VEO's domain — that comes back as recaptchaRequired.
          ...(args.recaptchaToken
            ? { recaptcha_response: args.recaptchaToken }
            : {}),
        },
      });
      if (r.status >= 200 && r.status < 300) {
        await qiwaRealSaveSession(ctx, user.id, {
          loginEmail: args.email,
          loginPassword: args.password,
          token: null,
          role: args.role ?? "labor",
          expiresAt: Date.now() + QIWA_OTP_TTL_MS,
        });
        return {
          status: r.status,
          otpSent: true,
          message: "Code sent to the email by Qiwa. Enter the 6-digit code below.",
          recaptchaRequired: false,
        };
      }
      qiwaLogApiFailure("qiwaRealLogin", r);
      const f = qiwaRealLoginFailureMessage(r);
      return {
        status: r.status,
        otpSent: false,
        message: f.message,
        recaptchaRequired: f.recaptchaRequired,
      };
    },
  }),

  qiwaRealOtp: defineAction({
    description:
      "Submits the 6-digit OTP for the pending real Qiwa login (POST /sessions/otp). On success the Bearer token is stored server-side, the kept password is cleared, the account is signed in, AND the credential is saved on a qiwa_credentials row (token + encrypted password + profile) so it shows up in the Labor Listing and can be used for booking — the same save the Pacco path already does.",
    request: z.object({
      token: tokenArg,
      email: z.string().trim().min(1).max(200),
      otp: z.string().trim().min(1).max(12),
    }),
    response: z.object({
      status: z.number(),
      loggedIn: z.boolean(),
      message: z.string(),
      credentialId: z.number(),
      name: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const s = await qiwaRealLoadSession(ctx, user.id);
      if (
        !s?.loginPassword ||
        (s.loginEmail ?? "") !== args.email ||
        (s.expiresAt !== null && s.expiresAt < Date.now())
      ) {
        if (s) await qiwaRealClearSession(ctx, user.id);
        return {
          status: 400,
          loggedIn: false,
          message:
            "No login in progress for this email — the code expired or was never sent. Go back and sign in again so a fresh code is sent.",
          credentialId: 0,
          name: "",
        };
      }
      const r = await qiwaCallApi(
        "POST",
        "/sessions/otp",
        qiwaRealUserBody(s, { otp_attempt: args.otp }),
      );
      if (r.status >= 200 && r.status < 300) {
        const access = qiwaFindAccess(r.data);
        if (access) {
          // Save the credential BEFORE the pending password is
          // cleared, so a save failure leaves the pending login
          // intact and the operator can retry the same code.
          const key = await paccoCredKey(ctx);
          const passwordEnc = await paccoEncryptPassword(
            key,
            s.loginPassword ?? "",
          );
          const profile = await paccoRefreshProfile(access);
          let row: QiwaCredentialRow;
          try {
            row = await paccoSaveCredential(
              ctx,
              user.id,
              s.loginEmail ?? args.email,
              passwordEnc,
              access,
              profile,
            );
          } catch {
            paccoLogApiFailure("qiwaRealOtp", {
              status: 500,
              data: { error: "credential-save-failed" },
            });
            return {
              status: 500,
              loggedIn: false,
              message:
                "Qiwa accepted the code but the credential could not be saved. Try the code again.",
              credentialId: 0,
              name: "",
            };
          }
          await qiwaRealSaveSession(ctx, user.id, {
            token: access,
            loginPassword: null,
            expiresAt: null,
          });
          return {
            status: r.status,
            loggedIn: true,
            message: "Signed in — credential saved.",
            credentialId: row.id,
            name: row.name,
          };
        }
        qiwaLogApiFailure("qiwaRealOtp", r);
        return {
          status: r.status,
          loggedIn: false,
          message:
            "Qiwa accepted the code but did not return a session. Sign in again.",
          credentialId: 0,
          name: "",
        };
      }
      qiwaLogApiFailure("qiwaRealOtp", r);
      if (qiwaFindRecaptcha(r.data)) {
        return {
          status: r.status,
          loggedIn: false,
          message:
            "Qiwa asked for the reCAPTCHA check, which can only be solved on the real Qiwa site. Get the code from the real Qiwa site and enter it here.",
          credentialId: 0,
          name: "",
        };
      }
      return {
        status: r.status,
        loggedIn: false,
        message:
          r.status === 401
            ? "Wrong or expired code. Check the latest code in the inbox and try again, or ask for a new code with Resend."
            : (svpMessage(r.data) ??
              "The code was not accepted. Check the latest code and try again, or ask for a new code with Resend."),
        credentialId: 0,
        name: "",
      };
    },
  }),

  qiwaRealResend: defineAction({
    description:
      "Asks Qiwa for a new code for the pending real Qiwa login (POST /sessions/resend_otp). Only works while a login is in progress. No captcha token is sent.",
    request: z.object({
      token: tokenArg,
      email: z.string().trim().min(1).max(200),
      recaptchaToken: z.string().trim().min(1).max(2000).optional(),
    }),
    response: z.object({
      status: z.number(),
      otpSent: z.boolean(),
      message: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const s = await qiwaRealLoadSession(ctx, user.id);
      if (
        !s?.loginPassword ||
        (s.loginEmail ?? "") !== args.email ||
        (s.expiresAt !== null && s.expiresAt < Date.now())
      ) {
        if (s) await qiwaRealClearSession(ctx, user.id);
        return {
          status: 400,
          otpSent: false,
          message:
            "No login in progress for this email. Go back and sign in again so a fresh code is sent.",
        };
      }
      const r = await qiwaCallApi(
        "POST",
        "/sessions/resend_otp",
        qiwaRealUserBody(s, {
          ...(args.recaptchaToken
            ? { recaptcha_response: args.recaptchaToken }
            : {}),
        }),
      );
      if (r.status >= 200 && r.status < 300) {
        await qiwaRealSaveSession(ctx, user.id, {
          expiresAt: Date.now() + QIWA_OTP_TTL_MS,
        });
        return {
          status: r.status,
          otpSent: true,
          message: "A new code was sent to the email by Qiwa.",
        };
      }
      qiwaLogApiFailure("qiwaRealResend", r);
      const f = qiwaRealLoginFailureMessage(r);
      return { status: r.status, otpSent: false, message: f.message };
    },
  }),

  qiwaRealLogout: defineAction({
    description:
      "Logs out of the real Qiwa session (POST /auth/logout, best effort) and clears the stored real-Qiwa session for the logged-in user, including any kept password.",
    request: z.object({ token: tokenArg }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const user = await requireUser(ctx, args.token);
      const s = await qiwaRealLoadSession(ctx, user.id);
      if (s?.token) {
        await qiwaCallApi("POST", "/auth/logout", null, s.token).catch(
          () => undefined,
        );
      }
      await qiwaRealClearSession(ctx, user.id);
      return { ok: true };
    },
  }),

  qiwaRealUser: defineAction({
    description:
      "Checks the stored real-Qiwa Bearer token (GET /auth/user) and returns the Qiwa account's name and email. Returns ok=false when there is no signed-in real Qiwa session.",
    request: z.object({ token: tokenArg }),
    response: z.object({
      status: z.number(),
      ok: z.boolean(),
      name: z.string(),
      email: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const s = await qiwaRealLoadSession(ctx, user.id);
      if (!s?.token) {
        return { status: 400, ok: false, name: "", email: "" };
      }
      const r = await qiwaCallApi("GET", "/auth/user", null, s.token);
      if (r.status >= 200 && r.status < 300) {
        return {
          status: r.status,
          ok: true,
          name: svpFindKey(r.data, ["name", "full_name", "display_name"]) ?? "",
          email: svpFindKey(r.data, ["email", "login"]) ?? "",
        };
      }
      qiwaLogApiFailure("qiwaRealUser", r);
      return { status: r.status, ok: false, name: "", email: "" };
    },
  }),

  // ---------- Pacco Qiwa login (Pacco Flow A + B + C) ----------

  paccoQiwaLogin: defineAction({
    description:
      "Pacco Flow A, step 1: starts a Qiwa login through Qiwa's own API exactly like Pacco (POST /sessions/login, {user:{login, password, otp_method:'email'}}, no fe_app, no recaptcha_response, x-tenant-name header). That call is what sends the OTP to the email. The password is kept encrypted server-side only until the code is verified, then cleared — never stored in plain text, never logged, never returned to the client.",
    request: z.object({
      token: tokenArg,
      email: z.string().trim().min(1).max(200),
      password: z.string().min(1).max(200),
    }),
    response: z.object({
      status: z.number(),
      otpSent: z.boolean(),
      message: z.string(),
      recaptchaRequired: z.boolean(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      // Clean start: drop any previous pending Pacco login for this user.
      await paccoClearPending(ctx, user.id);
      const r = await paccoCallApi("POST", "/sessions/login", {
        user: {
          login: args.email,
          password: args.password,
          otp_method: "email",
        },
      });
      if (r.status >= 200 && r.status < 300) {
        const key = await paccoCredKey(ctx);
        const passwordEnc = await paccoEncryptPassword(key, args.password);
        await paccoSavePending(ctx, user.id, args.email, passwordEnc);
        return {
          status: r.status,
          otpSent: true,
          message: "Code sent to the email by Qiwa. Enter the 6-digit code below.",
          recaptchaRequired: false,
        };
      }
      paccoLogApiFailure("paccoQiwaLogin", r);
      const f = qiwaRealLoginFailureMessage(r);
      return {
        status: r.status,
        otpSent: false,
        message: f.message,
        recaptchaRequired: f.recaptchaRequired,
      };
    },
  }),

  paccoQiwaOtp: defineAction({
    description:
      "Pacco Flow A, step 2: submits the 6-digit OTP for the pending Pacco login (POST /sessions/otp). On success the Bearer token is saved on a qiwa_credentials row with the encrypted password, the profile (name / passport / phone) is synced from Qiwa, and the pending password is cleared.",
    request: z.object({
      token: tokenArg,
      email: z.string().trim().min(1).max(200),
      otp: z.string().trim().min(1).max(12),
    }),
    response: z.object({
      status: z.number(),
      loggedIn: z.boolean(),
      message: z.string(),
      credentialId: z.number(),
      name: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const pending = await paccoLoadPending(ctx, user.id);
      if (
        !pending?.passwordEnc ||
        pending.email.toLowerCase() !== args.email.toLowerCase() ||
        (pending.expiresAt !== null && pending.expiresAt < Date.now())
      ) {
        if (pending) await paccoClearPending(ctx, user.id);
        return {
          status: 400,
          loggedIn: false,
          message:
            "No login in progress for this email — the code expired or was never sent. Go back and sign in again so a fresh code is sent.",
          credentialId: 0,
          name: "",
        };
      }
      const key = await paccoCredKey(ctx);
      const plain = await paccoDecryptPassword(key, pending.passwordEnc);
      if (!plain) {
        await paccoClearPending(ctx, user.id);
        return {
          status: 400,
          loggedIn: false,
          message:
            "The saved login could not be read. Sign in again so a fresh code is sent.",
          credentialId: 0,
          name: "",
        };
      }
      const r = await paccoCallApi("POST", "/sessions/otp", {
        user: {
          login: pending.email,
          password: plain,
          otp_attempt: args.otp,
        },
      });
      if (r.status >= 200 && r.status < 300) {
        const access = qiwaFindAccess(r.data);
        if (!access) {
          paccoLogApiFailure("paccoQiwaOtp", r);
          return {
            status: r.status,
            loggedIn: false,
            message:
              "Qiwa accepted the code but did not return a session. Sign in again.",
            credentialId: 0,
            name: "",
          };
        }
        const profile = await paccoRefreshProfile(access);
        const row = await paccoSaveCredential(
          ctx,
          user.id,
          pending.email,
          pending.passwordEnc,
          access,
          profile,
        );
        await paccoClearPending(ctx, user.id);
        return {
          status: r.status,
          loggedIn: true,
          message: "Signed in — credential saved.",
          credentialId: row.id,
          name: row.name,
        };
      }
      paccoLogApiFailure("paccoQiwaOtp", r);
      return {
        status: r.status,
        loggedIn: false,
        message:
          r.status === 401
            ? "Wrong or expired code. Check the latest code in the inbox and try again, or ask for a new code with Resend."
            : (svpMessage(r.data) ??
              "The code was not accepted. Check the latest code and try again, or ask for a new code with Resend."),
        credentialId: 0,
        name: "",
      };
    },
  }),

  paccoQiwaManualOtp: defineAction({
    description:
      "Verifies a code the operator got from the real Qiwa site ('I already have the code') against Qiwa for real — POST /sessions/otp — and saves the credential on success, exactly like paccoQiwaOtp. The code was issued by the real Qiwa site, so if Pacco's plain body is refused, the same call is retried once with fe_app:'legislator' (the way the real site issues codes). A wrong code saves nothing and returns Qiwa's real error; the dashboard is never opened on an unverified code. The old client code accepted ANY 6-digit code here without calling the server at all, which is why the Labor Listing stayed empty and booking could not start.",
    request: z.object({
      token: tokenArg,
      email: z.string().trim().min(1).max(200),
      password: z
        .string()
        .min(1, "Enter your Qiwa password first — the code can only be checked together with the password.")
        .max(200),
      otp: z.string().trim().min(1).max(12),
    }),
    response: z.object({
      status: z.number(),
      loggedIn: z.boolean(),
      message: z.string(),
      credentialId: z.number(),
      name: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const email = args.email.trim();
      // Attempt 1: Pacco's plain body (no fe_app) — the way Pacco
      // verifies codes it issued itself.
      const first = await paccoCallApi("POST", "/sessions/otp", {
        user: {
          login: email,
          password: args.password,
          otp_attempt: args.otp,
        },
      });
      let r = first;
      if (!(r.status >= 200 && r.status < 300)) {
        // Attempt 2: the code came from the real Qiwa site, which
        // issues codes in a fe_app:'legislator' session — verify it
        // the same way. Only one retry: a wrong code must not burn
        // through repeated attempts.
        r = await qiwaCallApi("POST", "/sessions/otp", {
          user: {
            login: email,
            password: args.password,
            otp_attempt: args.otp,
            otp_method: "email",
            fe_app: "legislator",
          },
        });
      }
      if (r.status >= 200 && r.status < 300) {
        const access = qiwaFindAccess(r.data);
        if (!access) {
          paccoLogApiFailure("paccoQiwaManualOtp", r);
          return {
            status: r.status,
            loggedIn: false,
            message:
              "Qiwa accepted the code but did not return a session. Sign in again.",
            credentialId: 0,
            name: "",
          };
        }
        const key = await paccoCredKey(ctx);
        const passwordEnc = await paccoEncryptPassword(key, args.password);
        const profile = await paccoRefreshProfile(access);
        const row = await paccoSaveCredential(
          ctx,
          user.id,
          email,
          passwordEnc,
          access,
          profile,
        );
        return {
          status: r.status,
          loggedIn: true,
          message: "Signed in — credential saved.",
          credentialId: row.id,
          name: row.name,
        };
      }
      paccoLogApiFailure("paccoQiwaManualOtp", first);
      return {
        status: first.status,
        loggedIn: false,
        message:
          first.status === 401
            ? "Wrong or expired code. Check the latest code in the inbox and try again, or get a fresh code from the real Qiwa site."
            : (svpMessage(first.data) ??
              "The code was not accepted. Check the latest code and try again, or get a fresh code from the real Qiwa site."),
        credentialId: 0,
        name: "",
      };
    },
  }),

  paccoQiwaReboot: defineAction({
    description:
      "Pacco Flow B: re-activates a saved credential whose token expired — decrypts the saved password and calls POST /sessions/login again for a fresh OTP, holding the password encrypted server-side until the code is verified. If the saved password cannot be read, the operator is told to delete and re-add the credential.",
    request: z.object({
      token: tokenArg,
      credentialId: z.number().int().positive(),
    }),
    response: z.object({
      status: z.number(),
      otpSent: z.boolean(),
      message: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoLoadCredential(ctx, user.id, args.credentialId);
      if (!cred) throw new Error("Credential not found.");
      const key = await paccoCredKey(ctx);
      const plain = await paccoDecryptPassword(key, cred.passwordEnc);
      if (!plain) {
        return {
          status: 400,
          otpSent: false,
          message:
            "This credential's saved password can't be read. Delete it and add it again.",
        };
      }
      const r = await paccoCallApi("POST", "/sessions/login", {
        user: { login: cred.email, password: plain, otp_method: "email" },
      });
      if (r.status >= 200 && r.status < 300) {
        const passwordEnc = await paccoEncryptPassword(key, plain);
        await paccoSavePending(ctx, user.id, cred.email, passwordEnc);
        return {
          status: r.status,
          otpSent: true,
          message: "A fresh code was sent to the email by Qiwa.",
        };
      }
      paccoLogApiFailure("paccoQiwaReboot", r);
      const f = qiwaRealLoginFailureMessage(r);
      return {
        status: r.status,
        otpSent: false,
        message: f.message,
      };
    },
  }),

  paccoQiwaLogout: defineAction({
    description:
      "Clears a saved credential's Bearer token and marks it Expired. No PACC call — Pacco has no logout endpoint. The saved password stays so the credential can be rebooted later.",
    request: z.object({
      token: tokenArg,
      credentialId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoLoadCredential(ctx, user.id, args.credentialId);
      if (!cred) throw new Error("Credential not found.");
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.qiwaCredentials)
        .set({ token: null, status: "Expired", tokenExpiresAt: null })
        .where(eq(schema.qiwaCredentials.id, cred.id));
      return { ok: true };
    },
  }),

  paccoQiwaList: defineAction({
    description:
      "Lists the logged-in user's saved Qiwa credentials (email, name, passport, phone, status, last login). Passwords and tokens are never returned. Status is re-checked from the token expiry on each call, like Pacco's credential list.",
    request: z.object({ token: tokenArg }),
    response: z.object({
      credentials: z.array(
        z.object({
          id: z.number(),
          email: z.string(),
          name: z.string(),
          passportNo: z.string(),
          phone: z.string(),
          passportUrl: z.string(),
          photoUrl: z.string(),
          status: z.enum(["Active", "Expired"]),
          lastLoginAt: z.string().nullable(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.qiwaCredentials)
        .where(eq(schema.qiwaCredentials.userId, user.id))
        .orderBy(desc(schema.qiwaCredentials.id));
      // Refresh any status that flipped since the last call (token expiry
      // is time-based, so a row can go Active -> Expired on its own).
      for (const row of rows) {
        const live = paccoCredentialStatus(row);
        if (live !== row.status) {
          await db
            .update(schema.qiwaCredentials)
            .set({ status: live })
            .where(eq(schema.qiwaCredentials.id, row.id));
          row.status = live;
        }
      }
      return { credentials: rows.slice(0, 200).map(paccoCredentialPublic) };
    },
  }),

  paccoQiwaDelete: defineAction({
    description:
      "Deletes a saved Qiwa credential (and clears any pending login for the same email). The Qiwa account itself is untouched — only VEO's saved copy goes.",
    request: z.object({
      token: tokenArg,
      credentialId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoLoadCredential(ctx, user.id, args.credentialId);
      if (!cred) throw new Error("Credential not found.");
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.qiwaCredentials)
        .where(eq(schema.qiwaCredentials.id, cred.id));
      const pending = await paccoLoadPending(ctx, user.id);
      if (pending && pending.email.toLowerCase() === cred.email.toLowerCase()) {
        await paccoClearPending(ctx, user.id);
      }
      return { ok: true };
    },
  }),

  paccoQiwaTokenValid: defineAction({
    description:
      "Probes a saved credential's Bearer token against Qiwa (GET /individual_labor_space/occupations?per_page=1, like Pacco's validity check). 200 = still valid, 401/403 = expired (status updated). No token is ever returned.",
    request: z.object({
      token: tokenArg,
      credentialId: z.number().int().positive(),
    }),
    response: z.object({
      status: z.number(),
      valid: z.boolean(),
      message: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoLoadCredential(ctx, user.id, args.credentialId);
      if (!cred) throw new Error("Credential not found.");
      if (!cred.token) {
        return {
          status: 401,
          valid: false,
          message: "No token saved for this credential — reboot it.",
        };
      }
      const r = await paccoCallApi(
        "GET",
        "/individual_labor_space/occupations?per_page=1",
        null,
        cred.token,
      );
      const db = ctx.db<typeof schema>();
      if (r.status >= 200 && r.status < 300) {
        if (cred.status !== "Active") {
          await db
            .update(schema.qiwaCredentials)
            .set({ status: "Active" })
            .where(eq(schema.qiwaCredentials.id, cred.id));
        }
        return { status: r.status, valid: true, message: "Token is still valid." };
      }
      if (r.status === 401 || r.status === 403) {
        await db
          .update(schema.qiwaCredentials)
          .set({ status: "Expired" })
          .where(eq(schema.qiwaCredentials.id, cred.id));
        return {
          status: r.status,
          valid: false,
          message: "Token expired — reboot this credential for a fresh code.",
        };
      }
      paccoLogApiFailure("paccoQiwaTokenValid", r);
      return {
        status: r.status,
        valid: false,
        message: `Could not check the token (Qiwa answered ${r.status}). Try again.`,
      };
    },
  }),

  paccoQiwaMasterRefresh: defineAction({
    description:
      "Pacco Flow C: refreshes a saved @dakbox.net credential's token automatically — POST /sessions/login, read the 6-digit code from the DakBox inbox (POST dakbox.net/get_messages, token scraped from the DakBox homepage), POST /sessions/otp, save the new token. Only works for @dakbox.net mailboxes; other emails must use Reboot with a manually entered code. Can take up to about a minute while it waits for the mail to arrive.",
    request: z.object({
      token: tokenArg,
      credentialId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.boolean(), message: z.string() }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoLoadCredential(ctx, user.id, args.credentialId);
      if (!cred) throw new Error("Credential not found.");
      if (!cred.email.toLowerCase().endsWith("@dakbox.net")) {
        return {
          ok: false,
          message:
            "Auto-refresh only works for @dakbox.net mailboxes — DakBox can only read its own inbox. Use Reboot and enter the code manually for this email.",
        };
      }
      const key = await paccoCredKey(ctx);
      const plain = await paccoDecryptPassword(key, cred.passwordEnc);
      if (!plain) {
        return {
          ok: false,
          message:
            "This credential's saved password can't be read. Delete it and add it again.",
        };
      }
      const login = await paccoCallApi("POST", "/sessions/login", {
        user: { login: cred.email, password: plain, otp_method: "email" },
      });
      if (login.status < 200 || login.status >= 300) {
        paccoLogApiFailure("paccoQiwaMasterRefresh", login);
        const f = qiwaRealLoginFailureMessage(login);
        return { ok: false, message: f.message };
      }
      const otp = await paccoDakBoxOtp(cred.email);
      if (!otp) {
        return {
          ok: false,
          message:
            "No code arrived in the DakBox inbox. Use Reboot and enter the code manually.",
        };
      }
      const verify = await paccoCallApi("POST", "/sessions/otp", {
        user: { login: cred.email, password: plain, otp_attempt: otp },
      });
      if (verify.status < 200 || verify.status >= 300) {
        paccoLogApiFailure("paccoQiwaMasterRefresh", verify);
        return {
          ok: false,
          message:
            "DakBox gave a code but Qiwa did not accept it. Use Reboot and enter the code manually.",
        };
      }
      const access = qiwaFindAccess(verify.data);
      if (!access) {
        paccoLogApiFailure("paccoQiwaMasterRefresh", verify);
        return {
          ok: false,
          message:
            "Qiwa accepted the code but returned no session. Try Reboot.",
        };
      }
      const profile = await paccoRefreshProfile(access);
      const passwordEnc = await paccoEncryptPassword(key, plain);
      await paccoSaveCredential(
        ctx,
        user.id,
        cred.email,
        passwordEnc,
        access,
        profile,
      );
      return { ok: true, message: "Token refreshed automatically from DakBox." };
    },
  }),

  getBootstrap: defineAction({
    description:
      "Returns everything the dashboard shell needs for the logged-in user: profile, money stats, active notices, and which menus agents may see.",
    request: z.object({ token: tokenArg }),
    response: z.object({
      user: userShape,
      stats: statsShape,
      notices: z.array(
        z.object({ id: z.number(), text: z.string(), color: z.string() }),
      ),
      agentMenus: z.array(z.string()),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const stats = await computeStats(db, user);
      const noticeRows = await db
        .select()
        .from(schema.notices)
        .where(eq(schema.notices.active, 1))
        .orderBy(desc(schema.notices.id));
      const agentMenus =
        user.role === "sub_agent"
          ? [...SUB_AGENT_MENUS]
          : await getAgentMenus(db);
      return {
        user: toUser(user),
        stats,
        notices: noticeRows.map((n) => ({
          id: n.id,
          text: n.text,
          color: n.color,
        })),
        agentMenus,
      };
    },
  }),

  changePassword: defineAction({
    description: "Changes the logged-in user's password after checking the current one.",
    request: z.object({
      token: tokenArg,
      currentPassword: z.string().min(1).max(72),
      newPassword: z.string().min(6).max(72),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const current = await hashPassword(args.currentPassword, user.passwordSalt);
      if (current !== user.passwordHash) {
        throw new Error("Current password is wrong.");
      }
      const salt = randomHex(16);
      const hash = await hashPassword(args.newPassword, salt);
      await db
        .update(schema.users)
        .set({ passwordHash: hash, passwordSalt: salt })
        .where(eq(schema.users.id, user.id));
      await logActivity(db, user.id, "Password changed", "");
      return { ok: true };
    },
  }),

  // ---------- Takamol Center ----------

  listCenters: defineAction({
    description: "Lists Takamol centers (active ones for agents, all for admins).",
    request: z.object({ token: tokenArg }),
    response: z.object({
      centers: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          city: z.string(),
          address: z.string(),
          active: z.boolean(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.centers)
        .orderBy(desc(schema.centers.id));
      return {
        centers: rows
          .filter((c) => user.role === "admin" || c.active === 1)
          .map((c) => ({
            id: c.id,
            name: c.name,
            city: c.city,
            address: c.address,
            active: c.active === 1,
          })),
      };
    },
  }),

  addCenter: defineAction({
    description: "Admin: adds a Takamol center.",
    request: z.object({
      token: tokenArg,
      name: z.string().trim().min(2).max(80),
      city: z.string().trim().max(40),
      address: z.string().trim().max(160),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      const inserted = await db
        .insert(schema.centers)
        .values({ name: args.name, city: args.city, address: args.address })
        .returning({ id: schema.centers.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not add the center.");
      await logActivity(db, admin.id, "Center added", args.name);
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateCenter: defineAction({
    description: "Admin: edits a center or toggles it active/inactive.",
    request: z.object({
      token: tokenArg,
      id: z.number().int().positive(),
      name: z.string().trim().min(2).max(80),
      city: z.string().trim().max(40),
      address: z.string().trim().max(160),
      active: z.boolean(),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      await db
        .update(schema.centers)
        .set({
          name: args.name,
          city: args.city,
          address: args.address,
          active: args.active ? 1 : 0,
        })
        .where(eq(schema.centers.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteCenter: defineAction({
    description: "Admin: deletes a center.",
    request: z.object({ token: tokenArg, id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      await db.delete(schema.centers).where(eq(schema.centers.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // ---------- Price List ----------

  listPrices: defineAction({
    description: "Lists the service price list.",
    request: z.object({ token: tokenArg }),
    response: z.object({
      items: z.array(
        z.object({
          id: z.number(),
          service: z.string(),
          price: z.number(),
          note: z.string(),
          enabled: z.boolean(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireUser(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.priceItems)
        .orderBy(desc(schema.priceItems.id));
      return {
        items: rows.map((p) => ({
          id: p.id,
          service: p.service,
          price: p.price,
          note: p.note,
          enabled: p.enabled !== 0,
        })),
      };
    },
  }),

  bookingBalanceGate: defineAction({
    description:
      "SVP Reservation balance gate for Exam Booking (incl. reschedule/credit): configured Price List price vs the caller's current balance (admin included). Read-only; deduction happens once on booking confirm/payment success.",
    request: z.object({
      token: tokenArg,
      flow: z.enum(["booking", "reschedule"]).default("booking"),
    }),
    response: z.object({
      allowed: z.boolean(),
      required: z.number(),
      balance: z.number(),
      service: z.string(),
      enabled: z.boolean(),
      exempt: z.boolean(),
      reason: z.enum(["ok", "insufficient", "disabled"]),
      message: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const gate = await bookingBalanceState(db, user);
      return {
        ...gate,
        message: gate.allowed
          ? "Balance enough ache."
          : bookingBalanceGateMessage(gate, args.flow),
      };
    },
  }),


  serviceBalanceGate: defineAction({
    description:
      "Price List service balance gate: configured admin price/enabled vs caller balance for one real service button. Read-only; deduction happens once on successful completion.",
    request: z.object({
      token: tokenArg,
      serviceKey: z.enum([
        "svp-registration", "passport-ocr", "svp-auto-payment", "certificate",
        "choice-work", "only-apppayment", "result-marksheet",
        "3-times-failedpay", "reset-search-count", "takamol-work",
      ]),
    }),
    response: z.object({
      allowed: z.boolean(), required: z.number(), balance: z.number(),
      service: z.string(), serviceKey: z.string(), enabled: z.boolean(),
      reason: z.enum(["ok", "insufficient", "disabled"]), message: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const gate = await serviceBalanceState(db, user, args.serviceKey);
      return { ...gate, message: gate.allowed ? "Balance enough ache." : serviceBalanceGateMessage(gate) };
    },
  }),

  addPrice: defineAction({
    description: "Admin: adds a service to the price list.",
    request: z.object({
      token: tokenArg,
      service: z.string().trim().min(2).max(80),
      price: z.number().int().min(0).max(10000000),
      note: z.string().trim().max(120),
      enabled: z.boolean().optional(),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      const inserted = await db
        .insert(schema.priceItems)
        .values({ service: args.service, price: args.price, note: args.note, enabled: args.enabled === false ? 0 : 1 })
        .returning({ id: schema.priceItems.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not add the price item.");
      await logActivity(db, admin.id, "Price added", args.service);
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updatePrice: defineAction({
    description: "Admin: edits a price list item.",
    request: z.object({
      token: tokenArg,
      id: z.number().int().positive(),
      service: z.string().trim().min(2).max(80),
      price: z.number().int().min(0).max(10000000),
      note: z.string().trim().max(120),
      enabled: z.boolean().optional(),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      await db
        .update(schema.priceItems)
        .set({ service: args.service, price: args.price, note: args.note, ...(args.enabled === undefined ? {} : { enabled: args.enabled ? 1 : 0 }) })
        .where(eq(schema.priceItems.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setPriceEnabled: defineAction({
    description: "Admin: enables/disables a price service, creating a DB override for catalogue-only services.",
    request: z.object({
      token: tokenArg,
      service: z.string().trim().min(2).max(80),
      price: z.number().int().min(0).max(10000000),
      note: z.string().trim().max(120),
      enabled: z.boolean(),
    }),
    response: z.object({ ok: z.literal(true), id: z.number() }),
    handler: async (ctx, args): Promise<{ ok: true; id: number }> => {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      const normalize = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const rows = await db.select().from(schema.priceItems).orderBy(desc(schema.priceItems.id));
      const existing = rows.find((row) => normalize(row.service) === normalize(args.service));
      let id: number;
      if (existing) {
        id = existing.id;
        await db.update(schema.priceItems).set({ enabled: args.enabled ? 1 : 0 }).where(eq(schema.priceItems.id, id));
      } else {
        const inserted = await db.insert(schema.priceItems).values({ service: args.service, price: args.price, note: args.note, enabled: args.enabled ? 1 : 0 }).returning({ id: schema.priceItems.id });
        const row = inserted[0];
        if (!row) throw new Error("Could not save the price service status.");
        id = row.id;
      }
      await logActivity(db, admin.id, args.enabled ? "Price enabled" : "Price disabled", args.service);
      ctx.invalidateQueries();
      return { ok: true, id };
    },
  }),

  deletePrice: defineAction({
    description: "Admin: deletes a price list item.",
    request: z.object({ token: tokenArg, id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      await db
        .delete(schema.priceItems)
        .where(eq(schema.priceItems.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // ---------- Tutorials (managed in the Admin Panel, read by agents) ----------

  listTutorials: defineAction({
    description:
      "Lists the tutorials the admin published for agents (title, details, optional link).",
    request: z.object({ token: tokenArg }),
    response: z.object({
      tutorials: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          body: z.string(),
          link: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireUser(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.tutorials)
        .orderBy(desc(schema.tutorials.id));
      return {
        tutorials: rows.map((t) => ({
          id: t.id,
          title: t.title,
          body: t.body,
          link: t.link,
          createdAt: t.createdAt.toISOString(),
        })),
      };
    },
  }),

  addTutorial: defineAction({
    description: "Admin: publishes a tutorial for agents.",
    request: z.object({
      token: tokenArg,
      title: z.string().trim().min(2).max(120),
      body: z.string().trim().max(2000),
      link: z.string().trim().max(300),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      const inserted = await db
        .insert(schema.tutorials)
        .values({ title: args.title, body: args.body, link: args.link })
        .returning({ id: schema.tutorials.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not add the tutorial.");
      await logActivity(db, admin.id, "Tutorial added", args.title);
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateTutorial: defineAction({
    description: "Admin: edits a tutorial.",
    request: z.object({
      token: tokenArg,
      id: z.number().int().positive(),
      title: z.string().trim().min(2).max(120),
      body: z.string().trim().max(2000),
      link: z.string().trim().max(300),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      await db
        .update(schema.tutorials)
        .set({ title: args.title, body: args.body, link: args.link })
        .where(eq(schema.tutorials.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteTutorial: defineAction({
    description: "Admin: deletes a tutorial.",
    request: z.object({ token: tokenArg, id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      await db
        .delete(schema.tutorials)
        .where(eq(schema.tutorials.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // ---------- Takamol Entry ----------

  createEntry: defineAction({
    description:
      "Creates a Takamol entry for a candidate. The agent's rate is charged as the entry fee: balance decreases and a bill transaction is recorded.",
    request: z.object({
      token: tokenArg,
      candidateName: z.string().trim().min(2).max(80),
      passportNo: z.string().trim().min(4).max(20),
      occupation: z.string().trim().max(60),
      center: z.string().trim().max(80),
      phone: z.string().trim().max(20),
    }),
    response: z.object({ id: z.number(), fee: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const fee = user.rate;
      const inserted = await db
        .insert(schema.takamolEntries)
        .values({
          userId: user.id,
          candidateName: args.candidateName,
          passportNo: args.passportNo.toUpperCase(),
          occupation: args.occupation,
          center: args.center,
          phone: args.phone ?? "",
          fee,
        })
        .returning({ id: schema.takamolEntries.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not save the entry.");
      if (fee > 0) {
        await db
          .update(schema.users)
          .set({ balance: user.balance - fee })
          .where(eq(schema.users.id, user.id));
        await db.insert(schema.transactions).values({
          userId: user.id,
          type: "bill",
          amount: fee,
          note: `Takamol entry fee — ${args.candidateName}`,
        });
      }
      await logActivity(
        db,
        user.id,
        "Takamol entry created",
        `${args.candidateName} (${args.passportNo.toUpperCase()})`,
      );
      ctx.invalidateQueries();
      return { id: row.id, fee };
    },
  }),

  listEntries: defineAction({
    description:
      "Lists Takamol entries. Scope 'mine' (default) returns the caller's own entries — the Agent Dashboard view; scope 'all' (admin only) returns every agent's entries — the Admin Panel view.",
    request: z.object({
      token: tokenArg,
      scope: z.enum(["mine", "all"]).default("mine"),
    }),
    response: z.object({
      entries: z.array(
        z.object({
          id: z.number(),
          agentName: z.string(),
          candidateName: z.string(),
          passportNo: z.string(),
          occupation: z.string(),
          center: z.string(),
          phone: z.string(),
          fee: z.number(),
          status: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const rows =
        user.role === "admin" && args.scope === "all"
          ? await db
              .select()
              .from(schema.takamolEntries)
              .orderBy(desc(schema.takamolEntries.id))
              .limit(200)
          : await db
              .select()
              .from(schema.takamolEntries)
              .where(eq(schema.takamolEntries.userId, user.id))
              .orderBy(desc(schema.takamolEntries.id))
              .limit(200);
      const userRows = await db.select().from(schema.users);
      const nameById = new Map(userRows.map((u) => [u.id, u.name]));
      return {
        entries: rows.map((e) => ({
          id: e.id,
          agentName: nameById.get(e.userId) ?? "",
          candidateName: e.candidateName,
          passportNo: e.passportNo,
          occupation: e.occupation,
          center: e.center,
          phone: e.phone,
          fee: e.fee,
          status: e.status,
          createdAt: e.createdAt.toISOString(),
        })),
      };
    },
  }),

  updateEntryStatus: defineAction({
    description: "Admin: updates the status of a Takamol entry.",
    request: z.object({
      token: tokenArg,
      id: z.number().int().positive(),
      status: z.enum(["submitted", "processing", "done", "rejected"]),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      await db
        .update(schema.takamolEntries)
        .set({ status: args.status })
        .where(eq(schema.takamolEntries.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // ---------- SVP Registration ----------

  // ----- Full Qiwa registration run (Takamol model) -----
  //
  // The real Qiwa register page is
  // https://svp-international.qiwa.sa/auth/register?role=labor
  // (QIWA_REGISTER_URL). Everything in VEO is built around the Takamol
  // 7-step run: Navigate → Passport Info → Other Details → Contact
  // Info → OTP → Contact Confirmation → Final Registration, with the OTP
  // kept manual from Yopmail (the operator reads the 6-digit code and
  // enters it — never auto-handled).
  //
  // REAL SUBMIT PATH, confirmed 2026-12-09 from the live register
  // page's own JS bundles + live probes (fake data only):
  //   POST individual_labor_space/registrations/validate     (per step)
  //   POST individual_labor_space/registrations/resend_otp
  //   POST individual_labor_space/registrations              (final create)
  //   POST individual_labor_space/registrations/recognize_passport (passport OCR)
  //   GET  visitor_space/countries, /nationalities           (public lists)
  // makeRegistration validates steps 1-3 against Qiwa for real; the
  // contact_info validate sends the OTP and returns a Qiwa-issued
  // confirmation_id; submitRegistrationOtp verifies the operator's
  // code and then creates the registration. Success only when Qiwa
  // answers 2xx on the create AND a Qiwa-issued Confirmation ID is on
  // file (recordRegistrationConfirmation stays for the manual path —
  // operator finished it on the real site).
  //
  // HONEST LIMIT: the live site enforces reCAPTCHA on /validate (a
  // complete fake payload got ONLY the recaptcha error). VEO calls
  // validate without a token and, when Qiwa answers with a recaptcha
  // error, stops as blocked with the real register-page link — the
  // captcha can only be solved on the real Qiwa site. No
  // captcha-solving bypass, no hard-coded token, no fake verification
  // is used anywhere (see the note in the helpers above).

  createRegistration: defineAction({
    description:
      "Creates an SVP registration for a candidate. Email defaults to Yopmail (first name + passport number @yopmail.com) and the Qiwa password defaults to first name + passport number, stored AES-GCM encrypted like the saved Qiwa credentials — never returned to the client. Accepts the full payload from the Passport Info modal (name parts, DOB, sex, expiry, NID, mobile, phone, education, residence). Occupation is not part of registration (it belongs to Exam Booking).",
    request: z.object({
      token: tokenArg,
      candidateName: z.string().trim().min(2).max(80),
      passportNo: z.string().trim().min(4).max(20),
      nationality: z.string().trim().min(2).max(40),
      firstName: z.string().trim().max(40).optional(),
      lastName: z.string().trim().max(40).optional(),
      dob: z.string().trim().max(10).optional(),
      sex: z.string().trim().max(10).optional(),
      passportExpiry: z.string().trim().max(10).optional(),
      nid: z.string().trim().max(20).optional(),
      mobile: z.string().trim().max(20).optional(),
      phone: z.string().trim().max(20).optional(),
      education: z.string().trim().max(80).optional(),
      experience: z.string().trim().max(80).optional(),
      institute: z.string().trim().max(120).optional(),
      reference: z.string().trim().max(120).optional(),
      residence: z.string().trim().max(40).optional(),
      email: z.string().trim().max(120).optional(),
      password: z.string().trim().max(72).optional(),
      passportDocUrl: z.string().max(3000000).optional(),
      pictureDocUrl: z.string().max(3000000).optional(),
    }),
    response: z.object({ id: z.number(), email: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      await assertServiceBalance(db, user, "svp-registration");
      const passport = args.passportNo.toUpperCase();
      const firstName =
        args.firstName || args.candidateName.split(/\s+/)[0] || "";
      const lastName =
        args.lastName ||
        args.candidateName.split(/\s+/).slice(1).join(" ");
      const email = args.email
        ? args.email
        : `${(firstName + passport).toLowerCase().replace(/[^a-z0-9]/g, "")}@yopmail.com`;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        throw new Error("Enter a valid email address.");
      const dob = args.dob ? toIsoDate(args.dob) : "";
      if (args.dob && !dob)
        throw new Error("Date of birth must be a valid date.");
      const expiry = args.passportExpiry
        ? toIsoDate(args.passportExpiry)
        : "";
      if (args.passportExpiry && !expiry)
        throw new Error("Passport expiry must be a valid date.");
      const sex =
        /^female$/i.test(args.sex ?? "") || args.sex === "F"
          ? "Female"
          : /^male$/i.test(args.sex ?? "") || args.sex === "M"
            ? "Male"
            : "";
      const password =
        args.password || svpGeneratePassword(firstName, lastName, passport);
      // "Already registered": refuse a second row for a passport that
      // already has an entry the user can see (own entries for an
      // agent, all entries for an admin). A failed row can be deleted
      // from the list and re-created; a live row is reused via Manage
      // instead of duplicated.
      const dup = await findVisiblePassportRows(db, user, passport);
      if (dup.length > 0)
        throw new Error(
          "This passport is already registered — an entry for it already exists in VEO. Open the existing entry from the list instead of creating a new one.",
        );
      const key = await paccoCredKey(ctx);
      const passwordEnc = await paccoEncryptPassword(key, password);
      const inserted = await db
        .insert(schema.registrations)
        .values({
          userId: user.id,
          candidateName: args.candidateName,
          passportNo: passport,
          nationality: args.nationality,
          email,
          firstName,
          lastName,
          dob,
          sex,
          passportExpiry: expiry,
          nid: args.nid ?? "",
          mobile: args.mobile ?? "",
          phone: args.phone ?? "",
          education: args.education || SVP_DEFAULT_EDUCATION,
          experience: args.experience || SVP_DEFAULT_EXPERIENCE,
          institute: args.institute || SVP_DEFAULT_INSTITUTE,
          reference: args.reference || SVP_DEFAULT_REFERENCE,
          residence: args.residence || "Bangladesh",
          passwordEnc,
          passportDocUrl: args.passportDocUrl ?? "",
          pictureDocUrl: args.pictureDocUrl ?? "",
          entrySource: "OCR",
          ocrStatus: "success",
          runState: "idle",
          currentStep: 0,
        })
        .returning({ id: schema.registrations.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not save the registration.");
      await chargeServiceBalance(db, user, "svp-registration", `registration:${row.id}`);
      await logActivity(
        db,
        user.id,
        "SVP registration created",
        `${args.candidateName} (${passport})`,
      );
      ctx.invalidateQueries();
      return { id: row.id, email };
    },
  }),


  // Zip SvpRegistrationController::saveCredential: after the operator
  // finishes registration on the real Qiwa site (captcha + OTP manual
  // there), save the account as a Qiwa credential. Optional manually
  // entered login OTP activates it immediately via POST /sessions/otp.
  saveSvpCredential: defineAction({
    description:
      "Zip SVP registration method: saves a newly registered Qiwa account as a credential (email, password encrypted, name, passport, phone, reference). Optional manually entered login OTP activates it via Qiwa POST /sessions/otp; without OTP it saves inactive (Expired) for Reboot later. OTP is never auto-read.",
    request: z.object({
      token: z.string().min(1),
      email: z.string().trim().email().max(255),
      password: z.string().min(6).max(120),
      name: z.string().trim().max(150).optional(),
      passport: z.string().trim().max(30).optional(),
      phone: z.string().trim().max(30).optional(),
      reference: z.string().trim().max(120).optional(),
      otp: z.string().trim().max(12).optional(),
    }),
    response: z.object({
      ok: z.literal(true),
      activated: z.boolean(),
      credentialId: z.number(),
      status: z.string(),
      message: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const email = args.email.toLowerCase();
      const key = await paccoCredKey(ctx);
      const passwordEnc = await paccoEncryptPassword(key, args.password);
      let activated = false;
      let otpMessage = "";
      if (args.otp) {
        const r = await paccoCallApi("POST", "/sessions/otp", {
          user: { login: email, password: args.password, otp_attempt: args.otp },
        });
        const access =
          r.status >= 200 && r.status < 300 ? qiwaFindAccess(r.data) : null;
        if (access) {
          const profile = await paccoRefreshProfile(access);
          const row = await paccoSaveCredential(
            ctx, user.id, email, passwordEnc, access, {
              name: profile?.name || args.name || "",
              passportNo: profile?.passportNo || (args.passport || "").toUpperCase(),
              phone: profile?.phone || args.phone || "",
              passportUrl: profile?.passportUrl || "",
              photoUrl: profile?.photoUrl || "",
            },
          );
          ctx.invalidateQueries();
          return { ok: true as const, activated: true, credentialId: row.id, status: row.status, message: `Credential #${row.id} saved and Active.` };
        }
        otpMessage = svpMessage(r.data) ?? "OTP did not verify — credential saved inactive; use Reboot to activate.";
      }
      const existing = await db.select().from(schema.qiwaCredentials)
        .where(and(eq(schema.qiwaCredentials.userId, user.id), eq(schema.qiwaCredentials.email, email))).limit(1);
      const values = {
        passwordEnc,
        name: args.name || existing[0]?.name || "",
        passportNo: (args.passport || existing[0]?.passportNo || "").toUpperCase(),
        phone: args.phone || existing[0]?.phone || "",
      };
      let id: number;
      if (existing[0]) {
        await db.update(schema.qiwaCredentials).set(values).where(eq(schema.qiwaCredentials.id, existing[0].id));
        id = existing[0].id;
      } else {
        const inserted = await db.insert(schema.qiwaCredentials)
          .values({ userId: user.id, email, ...values, status: "Expired" as const })
          .returning({ id: schema.qiwaCredentials.id });
        id = inserted[0]?.id ?? 0;
      }
      ctx.invalidateQueries();
      return { ok: true as const, activated, credentialId: id, status: existing[0]?.status ?? "Expired", message: otpMessage || `Credential #${id} saved. Activate it from Exam Booking candidates (Reboot) when needed.` };
    },
  }),

  listRegistrations: defineAction({
    description:
      "Lists SVP registrations. Scope 'mine' (default) returns the caller's own — the Agent Dashboard view; scope 'all' (admin only) returns every agent's — the Admin Panel view.",
    request: z.object({
      token: tokenArg,
      scope: z.enum(["mine", "all"]).default("mine"),
    }),
    response: z.object({
      registrations: z.array(
        z.object({
          id: z.number(),
          agentName: z.string(),
          candidateName: z.string(),
          passportNo: z.string(),
          nationality: z.string(),
          occupation: z.string(),
          email: z.string(),
          status: z.string(),
          confirmationId: z.string(),
          entrySource: z.string(),
          passportDocUrl: z.string(),
          pictureDocUrl: z.string(),
          ocrStatus: z.string(),
          firstName: z.string(),
          lastName: z.string(),
          dob: z.string(),
          sex: z.string(),
          passportExpiry: z.string(),
          nid: z.string(),
          mobile: z.string(),
          phone: z.string(),
          education: z.string(),
          experience: z.string(),
          institute: z.string(),
          reference: z.string(),
          residence: z.string(),
          runState: z.string(),
          runDetail: z.string(),
          currentStep: z.number(),
          takamolEntryCreated: z.number(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const rows =
        user.role === "admin" && args.scope === "all"
          ? await db
              .select()
              .from(schema.registrations)
              .orderBy(desc(schema.registrations.id))
              .limit(200)
          : await db
              .select()
              .from(schema.registrations)
              .where(eq(schema.registrations.userId, user.id))
              .orderBy(desc(schema.registrations.id))
              .limit(200);
      const userRows = await db.select().from(schema.users);
      const nameById = new Map(userRows.map((u) => [u.id, u.name]));
      return {
        registrations: rows.map((r) => ({
          id: r.id,
          agentName: nameById.get(r.userId) ?? "",
          candidateName: r.candidateName,
          passportNo: r.passportNo,
          nationality: r.nationality,
          occupation: r.occupation,
          email: r.email,
          status: r.status,
          confirmationId: r.confirmationId,
          entrySource: r.entrySource,
          passportDocUrl: r.passportDocUrl,
          pictureDocUrl: r.pictureDocUrl,
          ocrStatus: r.ocrStatus,
          firstName: r.firstName,
          lastName: r.lastName,
          dob: r.dob,
          sex: r.sex,
          passportExpiry: r.passportExpiry,
          nid: r.nid,
          mobile: r.mobile,
          phone: r.phone,
          education: r.education,
          experience: r.experience,
          institute: r.institute,
          reference: r.reference,
          residence: r.residence,
          runState: r.runState,
          runDetail: r.runDetail,
          currentStep: r.currentStep,
          takamolEntryCreated: r.takamolEntryCreated,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  updateRegistrationStatus: defineAction({
    description:
      "Admin: moves an SVP registration through processing → ready → completed or rejected. A Confirmation ID is NEVER invented here: marking completed requires the Confirmation ID Qiwa itself issued (paste it in), otherwise the action refuses — a generated ID would be a fake success.",
    request: z.object({
      token: tokenArg,
      id: z.number().int().positive(),
      status: z.enum(["processing", "ready", "completed", "rejected"]),
      confirmationId: z.string().trim().max(80).optional(),
    }),
    response: z.object({ ok: z.literal(true), confirmationId: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.registrations)
        .where(eq(schema.registrations.id, args.id))
        .limit(1);
      const reg = rows[0];
      if (!reg) throw new Error("Registration not found.");
      let confirmationId = reg.confirmationId;
      if (args.status === "completed") {
        if (!args.confirmationId?.trim())
          throw new Error(
            "Marking completed needs the Confirmation ID Qiwa issued — VEO never invents one.",
          );
        // A Qiwa Confirmation ID is UUID-shaped — an email address
        // (or any other value) is refused, because one was once shown
        // as a fake Success while no account existed on Qiwa.
        if (!isUuid(args.confirmationId.trim()))
          throw new Error(
            "That does not look like a Qiwa Confirmation ID — it should be a UUID (xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx) exactly as Qiwa shows it. An email address is not a Confirmation ID.",
          );
        confirmationId = args.confirmationId.trim();
      }
      await db
        .update(schema.registrations)
        .set({
          status: args.status,
          confirmationId,
          runState:
            args.status === "completed"
              ? "success"
              : args.status === "rejected"
                ? "failed"
                : reg.runState,
          currentStep: args.status === "completed" ? 7 : reg.currentStep,
        })
        .where(eq(schema.registrations.id, args.id));
      await logActivity(
        db,
        admin.id,
        "Registration updated",
        `${reg.candidateName} → ${args.status}`,
      );
      ctx.invalidateQueries();
      return { ok: true as const, confirmationId };
    },
  }),

  deleteRegistration: defineAction({
    description:
      "Deletes an SVP registration from the list. Only entries whose run Failed (run failed or blocked at the submit step) can be deleted — the list shows Delete only on Failed rows, like the Takamol list. Success rows cannot be deleted. The caller must own the row, or be an admin.",
    request: z.object({
      token: tokenArg,
      id: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.registrations)
        .where(eq(schema.registrations.id, args.id))
        .limit(1);
      const reg = rows[0];
      if (!reg) throw new Error("Registration not found.");
      if (reg.userId !== user.id && user.role !== "admin") {
        throw new Error("You can only delete your own registrations.");
      }
      // "Failed" is the run outcome (runState failed/blocked) — the same
      // state the list's status pill shows. The old gate used ocrStatus,
      // which is always "success" on a created row, so no row could ever
      // be deleted.
      if (reg.runState !== "failed" && reg.runState !== "blocked") {
        throw new Error("Only failed entries can be deleted from the list.");
      }
      await db
        .delete(schema.registrations)
        .where(eq(schema.registrations.id, args.id));
      await logActivity(
        db,
        user.id,
        "SVP registration deleted",
        `${reg.candidateName} (${reg.passportNo})`,
      );
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  getRegistration: defineAction({
    description:
      "Loads one SVP registration with its full payload for the Manage panel. Owner or admin only. Never returns the candidate's Qiwa password (the client recomputes the default from first name + passport number).",
    request: z.object({ token: tokenArg, id: z.number().int().positive() }),
    response: z.object({
      registration: z.object({
        id: z.number(),
        candidateName: z.string(),
        passportNo: z.string(),
        nationality: z.string(),
        occupation: z.string(),
        email: z.string(),
        status: z.string(),
        confirmationId: z.string(),
        entrySource: z.string(),
        passportDocUrl: z.string(),
        pictureDocUrl: z.string(),
        ocrStatus: z.string(),
        firstName: z.string(),
        lastName: z.string(),
        dob: z.string(),
        sex: z.string(),
        passportExpiry: z.string(),
        nid: z.string(),
        mobile: z.string(),
        phone: z.string(),
        education: z.string(),
        experience: z.string(),
        institute: z.string(),
        reference: z.string(),
        residence: z.string(),
        runState: z.string(),
        runDetail: z.string(),
        currentStep: z.number(),
        takamolEntryCreated: z.number(),
        createdAt: z.string(),
      }),
    }),
    async handler(ctx, args) {
      const { reg } = await loadRegistrationFor(ctx, args.token, args.id);
      return {
        registration: {
          id: reg.id,
          candidateName: reg.candidateName,
          passportNo: reg.passportNo,
          nationality: reg.nationality,
          occupation: reg.occupation,
          email: reg.email,
          status: reg.status,
          confirmationId: reg.confirmationId,
          entrySource: reg.entrySource,
          passportDocUrl: reg.passportDocUrl,
          pictureDocUrl: reg.pictureDocUrl,
          ocrStatus: reg.ocrStatus,
          firstName: reg.firstName,
          lastName: reg.lastName,
          dob: reg.dob,
          sex: reg.sex,
          passportExpiry: reg.passportExpiry,
          nid: reg.nid,
          mobile: reg.mobile,
          phone: reg.phone,
          education: reg.education,
          experience: reg.experience,
          institute: reg.institute,
          reference: reg.reference,
          residence: reg.residence,
          runState: reg.runState,
          runDetail: reg.runDetail,
          currentStep: reg.currentStep,
          takamolEntryCreated: reg.takamolEntryCreated,
          createdAt: reg.createdAt.toISOString(),
        },
      };
    },
  }),

  listRegistrationEvents: defineAction({
    description:
      "Lists the Make Registration run board for one registration, oldest first. Owner or admin only.",
    request: z.object({ token: tokenArg, id: z.number().int().positive() }),
    response: z.object({
      events: z.array(
        z.object({
          id: z.number(),
          step: z.number(),
          event: z.string(),
          detail: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await loadRegistrationFor(ctx, args.token, args.id);
      const rows = await db
        .select()
        .from(schema.registrationEvents)
        .where(eq(schema.registrationEvents.registrationId, args.id))
        .orderBy(schema.registrationEvents.id)
        .limit(200);
      return {
        events: rows.map((r) => ({
          id: r.id,
          step: r.step,
          event: r.event,
          detail: r.detail,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  updateRegistrationDetails: defineAction({
    description:
      "Saves the full registration payload for one entry (name parts, DOB, sex, expiry, NID, mobile, phone, education, residence, email, password). The password is stored AES-GCM encrypted, never returned. Marks the entry Ready when the payload validates, otherwise Idle with the missing fields listed.",
    request: z.object({
      token: tokenArg,
      id: z.number().int().positive(),
      firstName: z.string().trim().max(40).optional(),
      lastName: z.string().trim().max(40).optional(),
      candidateName: z.string().trim().min(2).max(80).optional(),
      dob: z.string().trim().max(10).optional(),
      sex: z.string().trim().max(10).optional(),
      passportExpiry: z.string().trim().max(10).optional(),
      nid: z.string().trim().max(20).optional(),
      mobile: z.string().trim().max(20).optional(),
      phone: z.string().trim().max(20).optional(),
      education: z.string().trim().max(80).optional(),
      residence: z.string().trim().max(40).optional(),
      nationality: z.string().trim().max(40).optional(),
      email: z.string().trim().max(120).optional(),
      password: z.string().trim().max(72).optional(),
    }),
    response: z.object({
      ok: z.literal(true),
      runState: z.string(),
      missing: z.array(z.string()),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { reg } = await loadRegistrationFor(ctx, args.token, args.id);
      if (reg.runState === "success")
        throw new Error("This registration is already complete.");
      const patch: Partial<typeof reg> = {};
      if (args.firstName !== undefined) patch.firstName = args.firstName;
      if (args.lastName !== undefined) patch.lastName = args.lastName;
      if (args.candidateName !== undefined)
        patch.candidateName = args.candidateName;
      if (args.dob !== undefined) {
        const iso = args.dob ? toIsoDate(args.dob) : "";
        if (args.dob && !iso)
          throw new Error("Date of birth must be a valid date.");
        patch.dob = iso;
      }
      if (args.sex !== undefined)
        patch.sex =
          /^female$/i.test(args.sex) || args.sex === "F"
            ? "Female"
            : /^male$/i.test(args.sex) || args.sex === "M"
              ? "Male"
              : "";
      if (args.passportExpiry !== undefined) {
        const iso = args.passportExpiry
          ? toIsoDate(args.passportExpiry)
          : "";
        if (args.passportExpiry && !iso)
          throw new Error("Passport expiry must be a valid date.");
        patch.passportExpiry = iso;
      }
      if (args.nid !== undefined) patch.nid = args.nid;
      if (args.mobile !== undefined) patch.mobile = args.mobile;
      if (args.phone !== undefined) patch.phone = args.phone;
      if (args.education !== undefined) patch.education = args.education;
      if (args.residence !== undefined)
        patch.residence = args.residence || "Bangladesh";
      if (args.nationality !== undefined)
        patch.nationality = args.nationality;
      if (args.email !== undefined) {
        if (args.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(args.email))
          throw new Error("Enter a valid email address.");
        if (args.email) patch.email = args.email;
      }
      if (args.password !== undefined && args.password) {
        if (args.password.length < 6)
          throw new Error("Password must be at least 6 characters.");
        const key = await paccoCredKey(ctx);
        patch.passwordEnc = await paccoEncryptPassword(key, args.password);
      }
      const merged = { ...reg, ...patch };
      const missing = validateRegPayload(merged);
      patch.runState = missing.length === 0 ? "ready" : "idle";
      patch.runDetail =
        missing.length === 0 ? "" : `Missing: ${missing.join(" ")}`;
      await db
        .update(schema.registrations)
        .set(patch)
        .where(eq(schema.registrations.id, args.id));
      ctx.invalidateQueries();
      return { ok: true as const, runState: patch.runState, missing };
    },
  }),

  extractPassportOcr: defineAction({
    description:
      "Runs passport OCR on the server (VEO server action — never in the browser). Takes a PNG/JPEG passport image (max 2MB after the client shrinks it). First tries Qiwa's own passport recognition (POST individual_labor_space/registrations/recognize_passport — the same endpoint the real register page calls, no login or captcha needed, verified live 2026-12-09); only if that fails does it fall back to the local tesseract engine. Extracts passport number, given name, surname, date of birth, expiry, sex and nationality with per-field confidences, cross-checked against the MRZ check digits. Fields that fail their check digit are flagged, never trusted. Returns engineAvailable:false with the plain reason when neither source works.",
    request: z.object({
      token: tokenArg,
      dataBase64: z.string().min(1).max(12000000),
      mimeType: z.string(),
      chargeKey: z.string().trim().min(8).max(120).optional(),
    }),
    response: z.object({
      engineAvailable: z.boolean(),
      reason: z.string(),
      isPassport: z.boolean(),
      confidence: z.number(),
      fields: z
        .object({
          passport: z.string(),
          givenName: z.string(),
          surname: z.string(),
          dob: z.string(),
          expiry: z.string(),
          nid: z.string(),
          sex: z.string(),
          mobile: z.string(),
          nationality: z.string(),
        })
        .nullable(),
      issues: z.array(z.string()),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      await assertServiceBalance(db, user, "passport-ocr");
      const ocrChargeKey = `ocr:${args.chargeKey ?? args.dataBase64.slice(0, 64)}`;
      if (args.mimeType !== "image/png" && args.mimeType !== "image/jpeg")
        throw new Error("Passport upload must be a PNG or JPG/JPEG image");
      const bytes = Buffer.from(args.dataBase64, "base64");
      if (bytes.length === 0)
        throw new Error("The passport image is empty.");
      if (bytes.length > 2 * 1024 * 1024)
        throw new Error(
          "Passport image is over 2MB — Qiwa accepts a maximum of 2MB, so compress or re-scan it smaller",
        );
      // Qiwa's own passport recognition first (main server data, like
      // the booking system). No login, no captcha — verified live.
      // Track whether it failed, so the operator gets a plain-language
      // note when BOTH recognition paths fail (previously the Qiwa
      // failure was swallowed silently and the modal just said 0%).
      let qiwaFailed = false;
      try {
        const form = new FormData();
        form.set(
          "passport",
          new Blob([bytes], { type: args.mimeType }),
          "passport.jpg",
        );
        const recog = await qiwaRegCallForm(QIWA_REG_RECOGNIZE, form, true);
        if (recog.status < 200 || recog.status >= 300) qiwaFailed = true;
        if (recog.status >= 200 && recog.status < 300) {
          const d = recog.data as Record<string, unknown>;
          const str = (v: unknown) => (typeof v === "string" ? v : "");
          const passport = str(d.passport_number);
          if (passport) {
            const givenName = str(d.first_name);
            const surname = str(d.last_name);
            const dob = toIsoDate(str(d.date_of_birth));
            const expiry = toIsoDate(str(d.passport_expiration_date));
            const sexRaw = str(d.sex).toLowerCase();
            const sex =
              sexRaw === "female" ? "Female" : sexRaw === "male" ? "Male" : "";
            const natObj = (d.nationality ?? {}) as Record<string, unknown>;
            const nationality =
              typeof natObj.english_name === "string"
                ? (natObj.english_name as string)
                : str(d.nationality);
            const core = [passport, givenName, surname, dob, expiry, sex, nationality];
            const present = core.filter((v) => v !== "").length;
            const issues: string[] = [];
            if (!givenName)
              issues.push("Qiwa recognition did not return a given name — check and fill it in.");
            if (!surname)
              issues.push("Qiwa recognition did not return a surname — check and fill it in.");
            if (!dob)
              issues.push("Qiwa recognition did not return a date of birth — check and fill it in.");
            if (!expiry)
              issues.push("Qiwa recognition did not return a passport expiry — check and fill it in.");
            if (!sex)
              issues.push("Qiwa recognition did not return the sex — check and fill it in.");
            if (!nationality)
              issues.push("Qiwa recognition did not return a nationality — check and fill it in.");
            issues.push(
              "NID and mobile are not returned by Qiwa recognition — fill them in if you have them.",
            );
            await chargeServiceBalance(db, user, "passport-ocr", ocrChargeKey);
            return {
              engineAvailable: true,
              reason: "Parsed by Qiwa's own passport recognition (main server).",
              isPassport: true,
              confidence: Math.round((present / core.length) * 100),
              fields: {
                passport,
                givenName,
                surname,
                dob,
                expiry,
                nid: "",
                sex,
                mobile: "",
                nationality,
              },
              issues,
            };
          }
          // Qiwa answered but returned no passport number — recognition
          // did not read this photo.
          qiwaFailed = true;
        }
      } catch {
        qiwaFailed = true;
        // Fall through to the local engine below.
      }
      const out = await runOcrImage(new Uint8Array(bytes), args.mimeType);
      if (!out.ok) {
        return {
          engineAvailable: false,
          reason: out.reason,
          isPassport: false,
          confidence: 0,
          fields: null,
          issues: [out.reason],
        };
      }
      const f = out.result.fields;
      const issues = [...out.result.issues];
      // Both paths failed: say so plainly, with the practical next step.
      // No internal detail (no status codes, no endpoint names) is shown.
      const localFields = Object.values(f).filter((v) => v.value).length;
      if (localFields === 0 && qiwaFailed) {
        issues.push(
          "Qiwa's own recognition could not read this photo either — try a clearer, straight-on photo of the data page only (not the open booklet), or fill the form manually.",
        );
      }
      if (localFields > 0) {
        await chargeServiceBalance(db, user, "passport-ocr", ocrChargeKey);
      }
      return {
        engineAvailable: true,
        reason: "",
        isPassport: out.result.isPassport,
        confidence: out.result.confidence,
        fields: {
          passport: f.passport.value,
          givenName: f.givenName.value,
          surname: f.surname.value,
          dob: f.dob.value,
          expiry: f.expiry.value,
          nid: f.nid.value,
          sex: f.sex.value,
          mobile: f.mobile.value,
          nationality: f.nationality.value,
        },
        issues,
      };
    },
  }),

  uploadRegistrationDoc: defineAction({
    description:
      "Stores a passport or picture document for a registration (PNG/JPEG, max 2MB, saved as a data URL on the row so the zoom viewer and OCR View can show it). Owner or admin only.",
    request: z.object({
      token: tokenArg,
      registrationId: z.number().int().positive(),
      kind: z.enum(["passport", "picture"]),
      dataBase64: z.string().min(1).max(12000000),
      mimeType: z.string(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { reg } = await loadRegistrationFor(
        ctx,
        args.token,
        args.registrationId,
      );
      if (args.mimeType !== "image/png" && args.mimeType !== "image/jpeg")
        throw new Error("Document must be a PNG or JPG/JPEG image");
      const bytes = Buffer.from(args.dataBase64, "base64");
      if (bytes.length === 0) throw new Error("The image is empty.");
      if (bytes.length > 2 * 1024 * 1024)
        throw new Error("Image is over 2MB — compress it smaller first");
      const url = `data:${args.mimeType};base64,${args.dataBase64}`;
      await db
        .update(schema.registrations)
        .set(
          args.kind === "passport"
            ? { passportDocUrl: url, ocrStatus: "success" }
            : { pictureDocUrl: url },
        )
        .where(eq(schema.registrations.id, reg.id));
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  makeRegistration: defineAction({
    description:
      "Make Registration (Takamol model): submits the registration to the real Qiwa site step by step — validates Passport Info, Other Details and Contact Info against Qiwa's own API (POST individual_labor_space/registrations/validate, FormData). The Contact Info validate sends the 6-digit OTP to the candidate's Yopmail inbox and returns an OTP confirmation identifier (the contact being confirmed — often the email address); that identifier is kept separate and is NEVER the registration Confirmation ID. The run then waits at the OTP step (submitRegistrationOtp). If Qiwa answers any step with a reCAPTCHA error, the run stops honestly as blocked with the real register-page link — VEO cannot mint a captcha token. The OTP stays manual: the operator reads the code from Yopmail and enters it — never auto-handled, never faked.",
    request: z.object({ token: tokenArg, id: z.number().int().positive() }),
    response: z.object({
      ok: z.boolean(),
      runState: z.string(),
      blocked: z.boolean(),
      needsOtp: z.boolean(),
      detail: z.string(),
      registerUrl: z.string(),
      email: z.string(),
      currentStep: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { user, reg } = await loadRegistrationFor(ctx, args.token, args.id);
      if (reg.runState === "success")
        throw new Error(
          "This candidate is already registered — SVP Registration Status: Success",
        );
      if (reg.runState === "awaiting_otp")
        throw new Error(
          "Make Registration is already running for this candidate — waiting at the OTP step. Enter the code below.",
        );
      // Another entry for this passport already exists in VEO — do
      // not spend a Qiwa call on a duplicate; the operator reuses
      // the existing entry instead.
      const otherDup = (await findVisiblePassportRows(db, user, reg.passportNo)).filter(
        (r) => r.id !== reg.id,
      );
      if (otherDup.length > 0) {
        const detail =
          "This passport is already registered — another entry for it already exists in VEO. Open that entry instead of running this one again.";
        await db
          .update(schema.registrations)
          .set({ runState: "failed", runDetail: detail, currentStep: 0 })
          .where(eq(schema.registrations.id, args.id));
        await logRegEvent(db, reg.id, 0, "duplicate_passport", detail);
        ctx.invalidateQueries();
        return {
          ok: false as const,
          runState: "failed",
          blocked: false,
          needsOtp: false,
          detail,
          registerUrl: QIWA_REGISTER_URL,
          email: reg.email,
          currentStep: 0,
        };
      }
      const missing = validateRegPayload(reg);
      if (missing.length > 0) {
        const detail = `Fix the data problems first: ${missing.join(" ")}`;
        await db
          .update(schema.registrations)
          .set({ runState: "failed", runDetail: detail, currentStep: 0 })
          .where(eq(schema.registrations.id, args.id));
        await logRegEvent(db, reg.id, 0, "validation_failed", detail);
        ctx.invalidateQueries();
        return {
          ok: false as const,
          runState: "failed",
          blocked: false,
          needsOtp: false,
          detail,
          registerUrl: QIWA_REGISTER_URL,
          email: reg.email,
          currentStep: 0,
        };
      }
      await db
        .update(schema.registrations)
        .set({ runState: "validating", runDetail: "", currentStep: 1 })
        .where(eq(schema.registrations.id, args.id));
      await logRegEvent(
        db,
        reg.id,
        0,
        "make_registration_started",
        `Make Registration pressed — submitting to the main Qiwa site (svp-international.qiwa.sa). OTP will be sent to ${reg.email} (Yopmail).`,
      );
      await logRegEvent(
        db,
        reg.id,
        1,
        "step_done",
        "Navigate — Opening registration page — Done",
      );
      const finishBad = async (
        bad: { blocked: boolean; detail: string },
        lastGoodStep: number,
        failingStep: number,
      ) => {
        if (bad.blocked) {
          const detail =
            `${bad.detail} Solve the captcha on the real Qiwa register page, then run Make Registration again — or finish the registration there and record the Confirmation ID Qiwa gives you.`;
          await db
            .update(schema.registrations)
            .set({
              runState: "blocked",
              runDetail: detail,
              currentStep: lastGoodStep,
            })
            .where(eq(schema.registrations.id, args.id));
          await logRegEvent(db, reg.id, failingStep, "submit_blocked", detail);
          ctx.invalidateQueries();
          return {
            ok: false as const,
            runState: "blocked",
            blocked: true,
            needsOtp: false,
            detail,
            registerUrl: QIWA_REGISTER_URL,
            email: reg.email,
            currentStep: lastGoodStep,
          };
        }
        await db
          .update(schema.registrations)
          .set({
            runState: "failed",
            runDetail: bad.detail,
            currentStep: lastGoodStep,
          })
          .where(eq(schema.registrations.id, args.id));
        await logRegEvent(db, reg.id, failingStep, "step_failed", bad.detail);
        ctx.invalidateQueries();
        return {
          ok: false as const,
          runState: "failed",
          blocked: false,
          needsOtp: false,
          detail: bad.detail,
          registerUrl: QIWA_REGISTER_URL,
          email: reg.email,
          currentStep: lastGoodStep,
        };
      };
      const runValidateStep = async (
        stepValue: "passport_info" | "other_details" | "contact_info",
        boardStep: number,
        title: string,
      ): Promise<
        | { ok: true; data: unknown }
        | { ok: false; blocked: boolean; detail: string }
      > => {
        let form: FormData;
        try {
          form = await buildRegFormData(ctx, reg, stepValue);
        } catch (err) {
          return {
            ok: false,
            blocked: false,
            detail: err instanceof Error ? err.message : "Could not build the registration data.",
          };
        }
        // One bounded retry: if Qiwa answers a step with a recaptcha
        // error, the flag may have flipped since the pre-check, so the
        // flag is re-checked ONCE (forced refresh). Only when it is on
        // now is the step tried a second time; a second recaptcha
        // error ends the run as blocked with no further re-checks.
        // No looping retries.
        for (let attempt = 0; attempt < 2; attempt++) {
          const r = await qiwaRegCallForm(QIWA_REG_VALIDATE, form, true);
          if (qiwaFindRecaptcha(r.data)) {
            qiwaLogApiFailure(`makeRegistration:${stepValue}`, r);
            if (attempt === 0 && (await qiwaRegSkipRecaptcha(true)))
              continue;
            return {
              ok: false,
              blocked: true,
              detail:
                "Qiwa asked for the reCAPTCHA check, which can only be solved on the real Qiwa site.",
            };
          }
          if (r.status >= 200 && r.status < 300) {
            // A 2xx alone is NOT success: Qiwa can answer 2xx with an
            // error payload (that is how a run once showed every step
            // Done while no OTP mail was ever sent and no account was
            // created). Check the body first — an error payload fails
            // the step with Qiwa's real text.
            if (qiwaDuplicatePassport(r.data)) {
              return {
                ok: false,
                blocked: false,
                detail: QIWA_DUPLICATE_DETAIL,
              };
            }
            const bodyErr = regErrorText(r.data);
            if (bodyErr) {
              return { ok: false, blocked: false, detail: bodyErr };
            }
            await db
              .update(schema.registrations)
              .set({ currentStep: boardStep })
              .where(eq(schema.registrations.id, args.id));
            await logRegEvent(
              db,
              reg.id,
              boardStep,
              "step_done",
              `${title} — Done on the main Qiwa site`,
            );
            return { ok: true, data: r.data };
          }
          qiwaLogApiFailure(`makeRegistration:${stepValue}`, r);
          // Qiwa reports an already-registered passport in the same
          // errors.individual_labor shape the live site reads — surface
          // it plainly as "already registered" instead of the raw
          // field error.
          if (qiwaDuplicatePassport(r.data)) {
            return {
              ok: false,
              blocked: false,
              detail: QIWA_DUPLICATE_DETAIL,
            };
          }
          return {
            ok: false,
            blocked: false,
            detail:
              regErrorText(r.data) ??
              (r.status === 0
                ? "Could not reach Qiwa. Try again."
                : `Qiwa answered ${r.status} on the ${title} step and did not accept it. Try again.`),
          };
        }
        // Unreachable — every path inside the loop returns. Kept for
        // the typechecker.
        return {
          ok: false,
          blocked: false,
          detail: "Could not reach Qiwa. Try again.",
        };
      };
      // Qiwa's own register page reads a public flag before deciding
      // whether its captcha step is needed. VEO checks the same flag
      // first: while the captcha check is on, the run stops here as
      // blocked without spending a validate call Qiwa would only
      // answer with a recaptcha error. When the flag is on, the run
      // proceeds exactly as before — no recaptcha_response is sent,
      // which is what the live site does in that state.
      const skipRecaptcha = await qiwaRegSkipRecaptcha();
      if (!skipRecaptcha) {
        await logRegEvent(
          db,
          reg.id,
          1,
          "captcha_check_on",
          "Qiwa's captcha check is on right now — the run stops here. Solve the captcha on the real Qiwa register page, then run Make Registration again.",
        );
        return finishBad(
          {
            blocked: true,
            detail:
              "Qiwa asked for the reCAPTCHA check, which can only be solved on the real Qiwa site.",
          },
          1,
          2,
        );
      }
      await logRegEvent(
        db,
        reg.id,
        1,
        "captcha_check_off",
        "Qiwa's captcha check is off right now — submitting the registration without it.",
      );
      const s1 = await runValidateStep("passport_info", 2, "Passport Info");
      if (!s1.ok) return finishBad(s1, 1, 2);
      const s2 = await runValidateStep("other_details", 3, "Other Details");
      if (!s2.ok) return finishBad(s2, 2, 3);
      const s3 = await runValidateStep("contact_info", 4, "Contact Info");
      if (!s3.ok) return finishBad(s3, 3, 4);
      // The contact_info validate returns an OTP confirmation
      // identifier (the contact being confirmed — often the email
      // address). It is stored ONLY as the OTP identifier and sent
      // back with the OTP verify and final create calls. It is NEVER
      // the registration Confirmation ID and is never displayed as one.
      const otpConfId = findOtpConfirmationId(s3.data);
      if (otpConfId) {
        await db
          .update(schema.registrations)
          .set({ otpConfirmationId: otpConfId })
          .where(eq(schema.registrations.id, args.id));
      }
      const detail =
        `Qiwa sent the 6-digit code to ${reg.email} — read it from the Yopmail inbox and enter it below.`;
      await db
        .update(schema.registrations)
        .set({
          runState: "awaiting_otp",
          runDetail: detail,
          currentStep: 4,
        })
        .where(eq(schema.registrations.id, args.id));
      await logRegEvent(
        db,
        reg.id,
        5,
        "otp_sent",
        `Qiwa sent the 6-digit code to ${reg.email} (Yopmail). Enter it below to confirm the contact.`,
      );
      ctx.invalidateQueries();
      return {
        ok: true as const,
        runState: "awaiting_otp",
        blocked: false,
        needsOtp: true,
        detail,
        registerUrl: QIWA_REGISTER_URL,
        email: reg.email,
        currentStep: 4,
      };
    },
  }),

  submitRegistrationOtp: defineAction({
    description:
      "Submits the operator-entered 6-digit OTP for a registration run waiting at the OTP step: verifies the code against Qiwa for real (POST individual_labor_space/registrations/validate with step=contact_confirmation + otp_attempt), then creates the registration (POST individual_labor_space/registrations). Success only when Qiwa answers 2xx on the create with no error in the body AND the create response itself carries a UUID-shaped registration Confirmation ID — the OTP-step identifier (often the email address) is never used as one. The code is entered by the operator from the Yopmail inbox — never auto-read, never faked.",
    request: z.object({
      token: tokenArg,
      id: z.number().int().positive(),
      code: z
        .string()
        .trim()
        .regex(/^\d{6}$/, "Enter the 6-digit code from the Yopmail inbox."),
    }),
    response: z.object({
      ok: z.boolean(),
      runState: z.string(),
      blocked: z.boolean(),
      detail: z.string(),
      confirmationId: z.string(),
      currentStep: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { reg } = await loadRegistrationFor(ctx, args.token, args.id);
      if (reg.runState === "success")
        throw new Error("This registration is already complete.");
      if (reg.runState !== "awaiting_otp")
        throw new Error(
          "Run Make Registration first — the run is not waiting for a code.",
        );
      let form: FormData;
      try {
        form = await buildRegFormData(ctx, reg, "contact_confirmation", {
          otp_attempt: args.code,
          contact_to_confirm: "email",
        });
      } catch (err) {
        throw new Error(
          err instanceof Error ? err.message : "Could not build the registration data.",
        );
      }
      const r = await qiwaRegCallForm(QIWA_REG_VALIDATE, form, true);
      if (!(r.status >= 200 && r.status < 300)) {
        qiwaLogApiFailure("submitRegistrationOtp:validate", r);
        if (qiwaFindRecaptcha(r.data)) {
          const detail =
            "Qiwa asked for the reCAPTCHA check, which can only be solved on the real Qiwa site. Solve the captcha on the real Qiwa register page, then run Make Registration again — or finish the registration there and record the Confirmation ID Qiwa gives you.";
          await db
            .update(schema.registrations)
            .set({ runState: "blocked", runDetail: detail, currentStep: 4 })
            .where(eq(schema.registrations.id, args.id));
          await logRegEvent(db, reg.id, 6, "submit_blocked", detail);
          ctx.invalidateQueries();
          return {
            ok: false as const,
            runState: "blocked",
            blocked: true,
            detail,
            confirmationId: "",
            currentStep: 4,
          };
        }
        const msg =
          regErrorText(r.data) ??
          (r.status === 0
            ? "Could not reach Qiwa. Try again."
            : `Qiwa answered ${r.status} and did not accept the code. Check the code and try again.`);
        await db
          .update(schema.registrations)
          .set({ runState: "failed", runDetail: msg, currentStep: 4 })
          .where(eq(schema.registrations.id, args.id));
        await logRegEvent(db, reg.id, 6, "otp_failed", msg);
        ctx.invalidateQueries();
        return {
          ok: false as const,
          runState: "failed",
          blocked: false,
          detail: msg,
          confirmationId: "",
          currentStep: 4,
        };
      }
      // A 2xx alone is NOT a verified code: Qiwa can answer 2xx with
      // an error payload. Check the body first — an error payload
      // fails the OTP step with Qiwa's real text instead of marking
      // Contact Confirmation Done.
      if (qiwaFindRecaptcha(r.data)) {
        const detail =
          "Qiwa asked for the reCAPTCHA check, which can only be solved on the real Qiwa site. Solve the captcha on the real Qiwa register page, then run Make Registration again — or finish the registration there and record the Confirmation ID Qiwa gives you.";
        await db
          .update(schema.registrations)
          .set({ runState: "blocked", runDetail: detail, currentStep: 4 })
          .where(eq(schema.registrations.id, args.id));
        await logRegEvent(db, reg.id, 6, "submit_blocked", detail);
        ctx.invalidateQueries();
        return {
          ok: false as const,
          runState: "blocked",
          blocked: true,
          detail,
          confirmationId: "",
          currentStep: 4,
        };
      }
      const otpBodyErr =
        (qiwaDuplicatePassport(r.data) ? QIWA_DUPLICATE_DETAIL : null) ??
        regErrorText(r.data);
      if (otpBodyErr) {
        await db
          .update(schema.registrations)
          .set({ runState: "failed", runDetail: otpBodyErr, currentStep: 4 })
          .where(eq(schema.registrations.id, args.id));
        await logRegEvent(db, reg.id, 6, "otp_failed", otpBodyErr);
        ctx.invalidateQueries();
        return {
          ok: false as const,
          runState: "failed",
          blocked: false,
          detail: otpBodyErr,
          confirmationId: "",
          currentStep: 4,
        };
      }
      await db
        .update(schema.registrations)
        .set({ currentStep: 6 })
        .where(eq(schema.registrations.id, args.id));
      await logRegEvent(
        db,
        reg.id,
        6,
        "step_done",
        "Contact Confirmation — Code verified on the main Qiwa site — Done",
      );
      const create = await qiwaRegCallForm(QIWA_REG_CREATE, form, false);
      if (!(create.status >= 200 && create.status < 300)) {
        qiwaLogApiFailure("submitRegistrationOtp:create", create);
        const msg =
          (qiwaDuplicatePassport(create.data)
            ? QIWA_DUPLICATE_DETAIL
            : null) ??
          regErrorText(create.data) ??
          (create.status === 0
            ? "Could not reach Qiwa for the final step. The code was accepted — run Make Registration again to retry the final step."
            : `Qiwa answered ${create.status} on the final registration step. The code was accepted — fix the problem and run Make Registration again.`);
        await db
          .update(schema.registrations)
          .set({ runState: "failed", runDetail: msg, currentStep: 6 })
          .where(eq(schema.registrations.id, args.id));
        await logRegEvent(db, reg.id, 7, "registration_failed", msg);
        ctx.invalidateQueries();
        return {
          ok: false as const,
          runState: "failed",
          blocked: false,
          detail: msg,
          confirmationId: "",
          currentStep: 6,
        };
      }
      // A 2xx alone is NOT a created account: Qiwa can answer 2xx
      // with an error payload. Check the body first — an error
      // payload fails the final step with Qiwa's real text.
      if (qiwaFindRecaptcha(create.data)) {
        const detail =
          "Qiwa asked for the reCAPTCHA check, which can only be solved on the real Qiwa site. Solve the captcha on the real Qiwa register page, then run Make Registration again — or finish the registration there and record the Confirmation ID Qiwa gives you.";
        await db
          .update(schema.registrations)
          .set({ runState: "blocked", runDetail: detail, currentStep: 6 })
          .where(eq(schema.registrations.id, args.id));
        await logRegEvent(db, reg.id, 7, "submit_blocked", detail);
        ctx.invalidateQueries();
        return {
          ok: false as const,
          runState: "blocked",
          blocked: true,
          detail,
          confirmationId: "",
          currentStep: 6,
        };
      }
      const createBodyErr =
        (qiwaDuplicatePassport(create.data) ? QIWA_DUPLICATE_DETAIL : null) ??
        regErrorText(create.data);
      if (createBodyErr) {
        await db
          .update(schema.registrations)
          .set({ runState: "failed", runDetail: createBodyErr, currentStep: 6 })
          .where(eq(schema.registrations.id, args.id));
        await logRegEvent(db, reg.id, 7, "registration_failed", createBodyErr);
        ctx.invalidateQueries();
        return {
          ok: false as const,
          runState: "failed",
          blocked: false,
          detail: createBodyErr,
          confirmationId: "",
          currentStep: 6,
        };
      }
      // The registration Confirmation ID comes ONLY from the final
      // create response, and ONLY when it is UUID-shaped. There is no
      // fallback to the OTP-step identifier (which is often the email
      // address) — falling back to it once showed a fake Success with
      // the email as the Confirmation ID while no account was created.
      const confId = findRegistrationConfirmationId(create.data) ?? "";
      if (!confId) {
        const detail =
          "Qiwa accepted the registration but returned no Confirmation ID. Open the real Qiwa site to find the Confirmation ID for this candidate, then record it below.";
        await db
          .update(schema.registrations)
          .set({ runState: "blocked", runDetail: detail, currentStep: 6 })
          .where(eq(schema.registrations.id, args.id));
        await logRegEvent(db, reg.id, 7, "submit_blocked", detail);
        ctx.invalidateQueries();
        return {
          ok: false as const,
          runState: "blocked",
          blocked: true,
          detail,
          confirmationId: "",
          currentStep: 6,
        };
      }
      await logRegEvent(
        db,
        reg.id,
        7,
        "step_done",
        "Final Registration — Registration Success — Done",
      );
      await db
        .update(schema.registrations)
        .set({
          status: "completed",
          confirmationId: confId,
          runState: "success",
          runDetail: "",
          currentStep: 7,
        })
        .where(eq(schema.registrations.id, args.id));
      await logRegEvent(
        db,
        reg.id,
        7,
        "registration_success",
        `SVP Registration Status: Success — Confirmation ID ${confId}`,
      );
      ctx.invalidateQueries();
      return {
        ok: true as const,
        runState: "success",
        blocked: false,
        detail: `SVP Registration Status: Success — Confirmation ID ${confId}`,
        confirmationId: confId,
        currentStep: 7,
      };
    },
  }),

  resendRegistrationOtp: defineAction({
    description:
      "Resends the 6-digit OTP for a run waiting at the OTP step (POST individual_labor_space/registrations/resend_otp). The new code goes to the same Yopmail inbox; the operator still enters it manually on VEO.",
    request: z.object({ token: tokenArg, id: z.number().int().positive() }),
    response: z.object({
      ok: z.boolean(),
      blocked: z.boolean(),
      detail: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { reg } = await loadRegistrationFor(ctx, args.token, args.id);
      if (reg.runState !== "awaiting_otp")
        throw new Error(
          "Run Make Registration first — no code is waiting to be resent.",
        );
      let form: FormData;
      try {
        form = await buildRegFormData(ctx, reg, "contact_info", {
          confirmation_type: "email",
        });
      } catch (err) {
        throw new Error(
          err instanceof Error ? err.message : "Could not build the registration data.",
        );
      }
      const r = await qiwaRegCallForm(QIWA_REG_RESEND_OTP, form, true);
      if (r.status >= 200 && r.status < 300) {
        await logRegEvent(
          db,
          reg.id,
          5,
          "otp_resent",
          `New code sent to ${reg.email} (Yopmail).`,
        );
        ctx.invalidateQueries();
        return {
          ok: true as const,
          blocked: false,
          detail: `New code sent to ${reg.email} — read it from the Yopmail inbox and enter it below.`,
        };
      }
      qiwaLogApiFailure("resendRegistrationOtp", r);
      if (qiwaFindRecaptcha(r.data)) {
        return {
          ok: false as const,
          blocked: true,
          detail:
            "Qiwa asked for the reCAPTCHA check before resending the code. The code already sent is still valid — read it from the Yopmail inbox and enter it below, or solve the captcha on the real Qiwa register page and resend there.",
        };
      }
      return {
        ok: false as const,
        blocked: false,
        detail:
          regErrorText(r.data) ??
          (r.status === 0
            ? "Could not reach Qiwa. Try again."
            : `Qiwa answered ${r.status} and did not resend the code.`),
      };
    },
  }),

  recordRegistrationConfirmation: defineAction({
    description:
      "Records the Confirmation ID Qiwa itself issued after the operator submitted the registration on the real Qiwa site. Only a Qiwa-issued ID is ever stored — VEO never invents one. The ID must be UUID-shaped (the shape Qiwa shows); an email address or any other value is refused, because an email shown as a Confirmation ID once produced a fake Success. Sets the entry to Success (completed) with the run's final steps logged as done on the main site.",
    request: z.object({
      token: tokenArg,
      id: z.number().int().positive(),
      confirmationId: z.string().trim().min(8).max(80),
    }),
    response: z.object({ ok: z.literal(true), confirmationId: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { reg } = await loadRegistrationFor(ctx, args.token, args.id);
      if (reg.runState === "success")
        throw new Error("This registration is already complete.");
      // Any other state may record the ID: the operator may have
      // finished the registration on the real Qiwa site after the VEO
      // run stopped (blocked at the captcha, or waiting at the OTP
      // step), or after a failed run.
      const confirmationId = args.confirmationId.trim();
      // A Qiwa Confirmation ID is UUID-shaped. An email address (or
      // any other value) is refused here — one was once recorded as a
      // Confirmation ID and shown as a fake Success while no account
      // existed on Qiwa.
      if (!isUuid(confirmationId))
        throw new Error(
          "That does not look like a Qiwa Confirmation ID — it should be a UUID (xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx) exactly as Qiwa shows it. An email address is not a Confirmation ID.",
        );
      await logRegEvent(
        db,
        reg.id,
        5,
        "step_done",
        "OTP — Code entered by the operator from the Yopmail inbox on the main Qiwa site — Done",
      );
      await logRegEvent(
        db,
        reg.id,
        6,
        "step_done",
        "Contact Confirmation — Confirming OTP — Done",
      );
      await logRegEvent(
        db,
        reg.id,
        7,
        "step_done",
        "Final Registration — Registration Success — Done",
      );
      await db
        .update(schema.registrations)
        .set({
          status: "completed",
          confirmationId,
          runState: "success",
          runDetail: "",
          currentStep: 7,
        })
        .where(eq(schema.registrations.id, args.id));
      await logRegEvent(
        db,
        reg.id,
        7,
        "registration_success",
        `SVP Registration Status: Success — Confirmation ID ${confirmationId}`,
      );
      ctx.invalidateQueries();
      return { ok: true as const, confirmationId };
    },
  }),

  createTakamolEntryForRegistration: defineAction({
    description:
      "Create Takamol Entry — the next action after a successful registration. Creates the Takamol entry row for a candidate whose SVP Registration Status is Success.",
    request: z.object({ token: tokenArg, id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true), takamolEntryId: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { user, reg } = await loadRegistrationFor(
        ctx,
        args.token,
        args.id,
      );
      if (reg.takamolEntryCreated === 1)
        throw new Error("The Takamol entry was already created for this candidate");
      if (reg.runState !== "success" || !reg.confirmationId)
        throw new Error(
          "Create Takamol Entry comes after a successful registration — run Make Registration first",
        );
      // Defense in depth: a Success row whose stored ID is not
      // UUID-shaped is a fake success (an email was once stored here)
      // and must never spawn a Takamol entry.
      if (!isUuid(reg.confirmationId))
        throw new Error(
          "This registration has no valid Qiwa Confirmation ID — the stored ID does not look like one Qiwa issued. Ask an admin to reset the run and register for real first.",
        );
      const inserted = await db
        .insert(schema.takamolEntries)
        .values({
          userId: user.id,
          candidateName: reg.candidateName,
          passportNo: reg.passportNo,
          occupation: reg.occupation,
          center: "",
          phone: reg.phone || reg.mobile,
          fee: 0,
          status: "submitted",
        })
        .returning({ id: schema.takamolEntries.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not create the Takamol entry.");
      await db
        .update(schema.registrations)
        .set({ takamolEntryCreated: 1 })
        .where(eq(schema.registrations.id, args.id));
      await logRegEvent(
        db,
        reg.id,
        7,
        "takamol_entry_created",
        `Takamol entry created after SVP Registration Success (Confirmation ID ${reg.confirmationId})`,
      );
      ctx.invalidateQueries();
      return { ok: true as const, takamolEntryId: row.id };
    },
  }),

  resetRegistrationRun: defineAction({
    description:
      "Resets a failed or blocked registration run back to idle so the operator can fix the data and run Make Registration again. A completed registration cannot be reset — except the one fake-success case: an admin may reset a Success row whose stored Confirmation ID is not UUID-shaped (an email was once stored there while no account was created on Qiwa), clearing the fake ID so the run can be done for real. A Success row with a real UUID Confirmation ID can never be reset.",
    request: z.object({ token: tokenArg, id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { user, reg } = await loadRegistrationFor(
        ctx,
        args.token,
        args.id,
      );
      if (reg.runState === "success") {
        // Correction path for the fake success: the stored ID is not
        // UUID-shaped, so it cannot be one Qiwa issued — no account
        // was created on Qiwa, and nothing on Qiwa is affected by
        // resetting. Admin only; a real UUID success stays locked.
        const fakeSuccess =
          reg.confirmationId !== "" && !isUuid(reg.confirmationId);
        if (!fakeSuccess || user.role !== "admin")
          throw new Error("A completed registration cannot be reset.");
        await db
          .update(schema.registrations)
          .set({
            status: "processing",
            confirmationId: "",
            otpConfirmationId: "",
            runState: "idle",
            runDetail:
              "The earlier Success was not real — its Confirmation ID was an email address, not one Qiwa issued, and no account was created on the main Qiwa site. Run Make Registration again to register for real. If a Takamol entry was created from the fake Success, remove it from the Takamol Entry list.",
            currentStep: 0,
            takamolEntryCreated: 0,
          })
          .where(eq(schema.registrations.id, args.id));
        await logRegEvent(
          db,
          reg.id,
          0,
          "run_reset_fake_success",
          "Admin reset a fake Success — the stored Confirmation ID was an email address, not a Qiwa-issued UUID. If a Takamol entry was created from the fake Success, remove it from the Takamol Entry list.",
        );
        ctx.invalidateQueries();
        return { ok: true as const };
      }
      await db
        .update(schema.registrations)
        .set({ runState: "idle", runDetail: "", currentStep: 0 })
        .where(eq(schema.registrations.id, args.id));
      await logRegEvent(db, reg.id, 0, "run_reset", "Run reset to idle by the operator");
      ctx.invalidateQueries();
      return { ok: true as const };
    },
  }),

  // ---------- My Logs ----------

  listLogs: defineAction({
    description: "Lists only successful payment/slip logs for the logged-in user, newest first.",
    request: z.object({ token: tokenArg }),
    response: z.object({
      logs: z.array(
        z.object({
          id: z.number(),
          action: z.string(),
          detail: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.activityLogs)
        .where(eq(schema.activityLogs.userId, user.id))
        .orderBy(desc(schema.activityLogs.id))
        .limit(500);
      return {
        logs: rows.filter(isPaymentSuccessLog).slice(0, 100).map((l) => ({
          id: l.id,
          action: l.action,
          detail: l.detail,
          createdAt: l.createdAt.toISOString(),
        })),
      };
    },
  }),

  // ---------- Choice Works ----------

  listWorks: defineAction({
    description:
      "Lists choice works with remaining slots and the logged-in user's claim state.",
    request: z.object({ token: tokenArg }),
    response: z.object({
      works: z.array(
        z.object({
          id: z.number(),
          title: z.string(),
          center: z.string(),
          rate: z.number(),
          slots: z.number(),
          taken: z.number(),
          status: z.string(),
          myClaim: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.works)
        .orderBy(desc(schema.works.id));
      const claims = await db.select().from(schema.workClaims);
      return {
        works: rows.map((w) => {
          const forWork = claims.filter((c) => c.workId === w.id);
          const mine = forWork.find((c) => c.userId === user.id);
          return {
            id: w.id,
            title: w.title,
            center: w.center,
            rate: w.rate,
            slots: w.slots,
            taken: forWork.length,
            status: w.status,
            myClaim: mine ? mine.status : "",
          };
        }),
      };
    },
  }),

  addWork: defineAction({
    description: "Admin: publishes a choice work agents can claim.",
    request: z.object({
      token: tokenArg,
      title: z.string().trim().min(2).max(80),
      center: z.string().trim().max(80),
      rate: z.number().int().min(0).max(1000000),
      slots: z.number().int().min(1).max(1000),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      const inserted = await db
        .insert(schema.works)
        .values({
          title: args.title,
          center: args.center,
          rate: args.rate,
          slots: args.slots,
        })
        .returning({ id: schema.works.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not publish the work.");
      await logActivity(db, admin.id, "Choice work published", args.title);
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  setWorkStatus: defineAction({
    description: "Admin: opens or closes a choice work.",
    request: z.object({
      token: tokenArg,
      id: z.number().int().positive(),
      status: z.enum(["open", "closed"]),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      await db
        .update(schema.works)
        .set({ status: args.status })
        .where(eq(schema.works.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteWork: defineAction({
    description: "Admin: deletes a choice work that has no claims.",
    request: z.object({ token: tokenArg, id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      const claims = await db
        .select()
        .from(schema.workClaims)
        .where(eq(schema.workClaims.workId, args.id));
      if (claims.length > 0) {
        throw new Error("This work already has claims and cannot be deleted. Close it instead.");
      }
      await db.delete(schema.works).where(eq(schema.works.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  claimWork: defineAction({
    description: "Claims one slot of an open choice work for the logged-in agent.",
    request: z.object({ token: tokenArg, workId: z.number().int().positive() }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.works)
        .where(eq(schema.works.id, args.workId))
        .limit(1);
      const work = rows[0];
      if (!work) throw new Error("Work not found.");
      await assertServiceBalance(db, user, "choice-work");
      if (work.status !== "open") throw new Error("This work is closed.");
      const claims = await db
        .select()
        .from(schema.workClaims)
        .where(eq(schema.workClaims.workId, work.id));
      if (claims.some((c) => c.userId === user.id)) {
        throw new Error("You already claimed this work.");
      }
      if (claims.length >= work.slots) {
        throw new Error("All slots for this work are taken.");
      }
      const inserted = await db
        .insert(schema.workClaims)
        .values({ workId: work.id, userId: user.id })
        .returning({ id: schema.workClaims.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not claim the work.");
      await logActivity(db, user.id, "Choice work claimed", work.title);
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  completeWork: defineAction({
    description:
      "Marks the agent's claimed work as completed and bills the work rate: balance decreases and a bill transaction is recorded.",
    request: z.object({ token: tokenArg, workId: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true), billed: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const claims = await db
        .select()
        .from(schema.workClaims)
        .where(
          and(
            eq(schema.workClaims.workId, args.workId),
            eq(schema.workClaims.userId, user.id),
          ),
        )
        .limit(1);
      const claim = claims[0];
      if (!claim) throw new Error("You have not claimed this work.");
      if (claim.status === "completed") {
        throw new Error("This work is already completed.");
      }
      const works = await db
        .select()
        .from(schema.works)
        .where(eq(schema.works.id, args.workId))
        .limit(1);
      const work = works[0];
      if (!work) throw new Error("Work not found.");
      await assertServiceBalance(db, user, "choice-work");
      await db
        .update(schema.workClaims)
        .set({ status: "completed", billedAmount: work.rate })
        .where(eq(schema.workClaims.id, claim.id));
      await chargeServiceBalance(db, user, "choice-work", `work-claim:${claim.id}`);
      if (work.rate > 0) {
        await db
          .update(schema.users)
          .set({ balance: sql`${schema.users.balance} - ${work.rate}` })
          .where(eq(schema.users.id, user.id));
        await db.insert(schema.transactions).values({
          userId: user.id,
          type: "bill",
          amount: work.rate,
          note: `Choice work bill — ${work.title}`,
        });
      }
      await logActivity(db, user.id, "Choice work completed", work.title);
      ctx.invalidateQueries();
      return { ok: true as const, billed: work.rate };
    },
  }),

  // ---------- Payments & transactions ----------

  createPaymentRequest: defineAction({
    description:
      "Submits a balance top-up request (bKash/Nagad/bank) for admin approval.",
    request: z.object({
      token: tokenArg,
      amount: z.number().int().min(10).max(10000000),
      method: z.enum(["bKash", "Nagad", "Bank", "Cash"]),
      txnId: z.string().trim().max(40),
      note: z.string().trim().max(160),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const inserted = await db
        .insert(schema.paymentRequests)
        .values({
          userId: user.id,
          amount: args.amount,
          method: args.method,
          txnId: args.txnId,
          note: args.note,
        })
        .returning({ id: schema.paymentRequests.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not submit the request.");
      await logActivity(
        db,
        user.id,
        "Payment requested",
        `৳${args.amount} via ${args.method}`,
      );
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  listPaymentRequests: defineAction({
    description:
      "Lists payment requests. Scope 'mine' (default) returns the caller's own; scope 'all' (admin only) returns every agent's requests for the Admin Panel Payment Monitor.",
    request: z.object({
      token: tokenArg,
      scope: z.enum(["mine", "all"]).default("mine"),
    }),
    response: z.object({
      requests: z.array(
        z.object({
          id: z.number(),
          agentName: z.string(),
          amount: z.number(),
          method: z.string(),
          txnId: z.string(),
          note: z.string(),
          rejectionReason: z.string(),
          status: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const rows =
        user.role === "admin" && args.scope === "all"
          ? await db
              .select()
              .from(schema.paymentRequests)
              .orderBy(desc(schema.paymentRequests.id))
              .limit(200)
          : await db
              .select()
              .from(schema.paymentRequests)
              .where(eq(schema.paymentRequests.userId, user.id))
              .orderBy(desc(schema.paymentRequests.id))
              .limit(200);
      const userRows = await db.select().from(schema.users);
      const nameById = new Map(userRows.map((u) => [u.id, u.name]));
      return {
        requests: rows.map((r) => ({
          id: r.id,
          agentName: nameById.get(r.userId) ?? "",
          amount: r.amount,
          method: r.method,
          txnId: r.txnId,
          note: r.note,
          rejectionReason: r.rejectionReason,
          status: r.status,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  decidePaymentRequest: defineAction({
    description:
      "Admin: approves a payment request (credits the agent's balance and records a payment transaction) or rejects it with a required reason shown to the agent.",
    request: z.object({
      token: tokenArg,
      id: z.number().int().positive(),
      decision: z.enum(["approved", "rejected"]),
      rejectionReason: z.string().trim().max(300).optional(),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.paymentRequests)
        .where(eq(schema.paymentRequests.id, args.id))
        .limit(1);
      const req = rows[0];
      if (!req) throw new Error("Request not found.");
      if (req.status !== "pending") {
        throw new Error("This request was already decided.");
      }
      const rejectionReason = args.rejectionReason?.trim() ?? "";
      if (args.decision === "rejected" && !rejectionReason) {
        throw new Error("Reject korar reason likho.");
      }
      await db
        .update(schema.paymentRequests)
        .set({
          status: args.decision,
          rejectionReason: args.decision === "rejected" ? rejectionReason : "",
        })
        .where(eq(schema.paymentRequests.id, args.id));
      if (args.decision === "approved") {
        const owners = await db
          .select()
          .from(schema.users)
          .where(eq(schema.users.id, req.userId))
          .limit(1);
        const owner = owners[0];
        if (owner) {
          await db
            .update(schema.users)
            .set({ balance: owner.balance + req.amount })
            .where(eq(schema.users.id, owner.id));
        }
        await db.insert(schema.transactions).values({
          userId: req.userId,
          type: "payment",
          amount: req.amount,
          note: `${req.method} payment approved${req.txnId ? ` (Txn ${req.txnId})` : ""}`,
        });
      }
      await logActivity(
        db,
        admin.id,
        `Payment ${args.decision}`,
        `Request #${req.id} — ৳${req.amount}${args.decision === "rejected" ? ` — Reason: ${rejectionReason}` : ""}`,
      );
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  listTransactions: defineAction({
    description:
      "Lists transactions for the Transaction Report / Bill Report. Scope 'mine' (default) returns the caller's own; scope 'all' (admin only) returns every agent's transactions for the Admin Panel.",
    request: z.object({
      token: tokenArg,
      type: z.enum(["all", "bill", "payment", "loan", "adjustment", "auto_payment", "sub_share_out", "sub_share_in"]).default("all"),
      scope: z.enum(["mine", "all"]).default("mine"),
    }),
    response: z.object({
      transactions: z.array(
        z.object({
          id: z.number(),
          agentName: z.string(),
          type: z.string(),
          amount: z.number(),
          note: z.string(),
          createdAt: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      let rows: (typeof schema.transactions.$inferSelect)[];
      if (user.role === "admin" && args.scope === "all") {
        rows = await db
          .select()
          .from(schema.transactions)
          .orderBy(desc(schema.transactions.id))
          .limit(300);
      } else {
        rows = await db
          .select()
          .from(schema.transactions)
          .where(eq(schema.transactions.userId, user.id))
          .orderBy(desc(schema.transactions.id))
          .limit(300);
      }
      const userRows = await db.select().from(schema.users);
      const nameById = new Map(userRows.map((u) => [u.id, u.name]));
      return {
        transactions: rows
          .filter((t) => args.type === "all" || t.type === args.type)
          .map((t) => ({
            id: t.id,
            agentName: nameById.get(t.userId) ?? "",
            type: t.type,
            amount: t.amount,
            note: t.note,
            createdAt: t.createdAt.toISOString(),
          })),
      };
    },
  }),

  // ---------- Card Management / Auto Payment ----------

  listCards: defineAction({
    description: "Lists the logged-in user's saved payment cards (label and last 4 digits only).",
    request: z.object({ token: tokenArg }),
    response: z.object({
      cards: z.array(
        z.object({ id: z.number(), label: z.string(), last4: z.string() }),
      ),
      autoPaymentEnabled: z.boolean(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.cards)
        .where(eq(schema.cards.userId, user.id))
        .orderBy(desc(schema.cards.id));
      return {
        cards: rows.map((c) => ({ id: c.id, label: c.label, last4: c.last4 })),
        autoPaymentEnabled: user.autoPaymentEnabled === 1,
      };
    },
  }),

  addCard: defineAction({
    description:
      "Saves a payment card for SVP auto payment. Only the label and last 4 digits are stored — never the full number.",
    request: z.object({
      token: tokenArg,
      label: z.string().trim().min(2).max(40),
      cardNumber: z
        .string()
        .trim()
        .regex(/^\d{12,19}$/, "Enter the card number digits (12–19)"),
    }),
    response: z.object({ id: z.number(), last4: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const last4 = args.cardNumber.slice(-4);
      const inserted = await db
        .insert(schema.cards)
        .values({ userId: user.id, label: args.label, last4 })
        .returning({ id: schema.cards.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not save the card.");
      await logActivity(db, user.id, "Card added", `${args.label} •••• ${last4}`);
      ctx.invalidateQueries();
      return { id: row.id, last4 };
    },
  }),

  deleteCard: defineAction({
    description: "Deletes one of the logged-in user's saved cards.",
    request: z.object({ token: tokenArg, id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      await db
        .delete(schema.cards)
        .where(
          and(
            eq(schema.cards.id, args.id),
            eq(schema.cards.userId, user.id),
          ),
        );
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setAutoPayment: defineAction({
    description: "Turns SVP auto payment on or off for the logged-in user.",
    request: z.object({ token: tokenArg, enabled: z.boolean() }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      const user = await requireUser(ctx, args.token);
      const enabling = args.enabled && user.autoPaymentEnabled !== 1;
      // Gate + fee only on the first enable ever; serviceBalanceState
      // returns required 0 once that first enable is on record, so
      // later OFF -> ON neither blocks nor deducts.
      if (enabling) await assertServiceBalance(db, user, "svp-auto-payment");
      await db
        .update(schema.users)
        .set({ autoPaymentEnabled: args.enabled ? 1 : 0 })
        .where(eq(schema.users.id, user.id));
      if (enabling) {
        await chargeServiceBalance(
          db, user, "svp-auto-payment",
          AUTO_PAYMENT_FIRST_ENABLE_CHARGE_KEY,
          { recordZero: true },
        );
      }
      await logActivity(
        db,
        user.id,
        args.enabled ? "Auto payment enabled" : "Auto payment disabled",
        "",
      );
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // ---------- Notices (admin) ----------

  // Color validated below as #rrggbb; existing rows default site blue.

  listAllNotices: defineAction({
    description: "Admin: lists all notices including inactive ones.",
    request: z.object({ token: tokenArg }),
    response: z.object({
      notices: z.array(
        z.object({
          id: z.number(),
          text: z.string(),
          color: z.string(),
          active: z.boolean(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.notices)
        .orderBy(desc(schema.notices.id));
      return {
        notices: rows.map((n) => ({
          id: n.id,
          text: n.text,
          color: n.color,
          active: n.active === 1,
        })),
      };
    },
  }),

  addNotice: defineAction({
    description: "Admin: publishes a notice to the dashboard ticker.",
    request: z.object({
      token: tokenArg,
      text: z.string().trim().min(3).max(300),
      color: z
        .string()
        .trim()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .default("#0a1f45"),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      const inserted = await db
        .insert(schema.notices)
        .values({ text: args.text, color: args.color.toLowerCase() })
        .returning({ id: schema.notices.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not publish the notice.");
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateNoticeColor: defineAction({
    description: "Admin: changes one notice color.",
    request: z.object({
      token: tokenArg,
      id: z.number().int().positive(),
      color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      await db
        .update(schema.notices)
        .set({ color: args.color.toLowerCase() })
        .where(eq(schema.notices.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setNoticeActive: defineAction({
    description: "Admin: shows or hides a notice.",
    request: z.object({
      token: tokenArg,
      id: z.number().int().positive(),
      active: z.boolean(),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      await db
        .update(schema.notices)
        .set({ active: args.active ? 1 : 0 })
        .where(eq(schema.notices.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteNotice: defineAction({
    description: "Admin: deletes a notice.",
    request: z.object({ token: tokenArg, id: z.number().int().positive() }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      await db.delete(schema.notices).where(eq(schema.notices.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // ---------- User Management (admin) ----------

  listUsers: defineAction({
    description: "Admin: lists all accounts with role, status, balance, rate and loan.",
    request: z.object({ token: tokenArg }),
    response: z.object({ users: z.array(userShape) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.users)
        .orderBy(desc(schema.users.id));
      return { users: rows.map(toUser) };
    },
  }),

  createStaffUser: defineAction({
    description: "Admin: creates a staff/agent account directly with a chosen role.",
    request: z.object({
      token: tokenArg,
      name: z.string().trim().min(2).max(60),
      phoneNumber: z.string().trim().min(8).max(20),
      password: z.string().min(6).max(72),
      role: z.enum(["admin", "agent"]),
      rate: z.number().int().min(0).max(1000000),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      const phoneNumber = requiredPhoneNumber(args.phoneNumber);
      await assertPhoneAvailable(db, phoneNumber);
      const salt = randomHex(16);
      const hash = await hashPassword(args.password, salt);
      const inserted = await db
        .insert(schema.users)
        .values({
          name: args.name,
          username: phoneNumber,
          phoneNumber,
          passwordHash: hash,
          passwordSalt: salt,
          role: args.role,
          rate: args.rate,
        })
        .returning({ id: schema.users.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not create the account.");
      await logActivity(db, admin.id, "Staff account created", maskPhoneNumber(phoneNumber));
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateUser: defineAction({
    description: "Admin: edits an account's name, role, status, rate or loan balance.",
    request: z.object({
      token: tokenArg,
      userId: z.number().int().positive(),
      name: z.string().trim().min(2).max(60),
      role: z.enum(["admin", "agent", "sub_agent"]),
      status: z.enum(["active", "suspended"]),
      rate: z.number().int().min(0).max(1000000),
      loanBalance: z.number().int().min(0).max(100000000),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      if (args.userId === admin.id && args.status === "suspended") {
        throw new Error("You cannot suspend your own account.");
      }
      if (args.userId === admin.id && args.role !== "admin") {
        throw new Error("You cannot remove your own admin role.");
      }
      const targetRows = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, args.userId))
        .limit(1);
      const target = targetRows[0];
      if (!target) throw new Error("Account not found.");
      if (args.role === "sub_agent" && target.role !== "sub_agent") {
        throw new Error(
          "Sub agents are created by their parent agent in Sub Management.",
        );
      }
      await db
        .update(schema.users)
        .set({
          name: args.name,
          role: args.role,
          // Promoting a sub-agent to agent/admin unlinks the parent.
          parentAgentId:
            args.role === "sub_agent" ? target.parentAgentId : null,
          status: args.status,
          rate: args.rate,
          loanBalance: args.loanBalance,
        })
        .where(eq(schema.users.id, args.userId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  adjustBalance: defineAction({
    description:
      "Admin: adjusts an agent's balance by a signed amount and records it as a transaction (payment, loan, adjustment or SVP auto payment).",
    request: z.object({
      token: tokenArg,
      userId: z.number().int().positive(),
      amount: z.number().int().min(-10000000).max(10000000),
      kind: z.enum(["payment", "loan", "adjustment", "auto_payment"]),
      note: z.string().trim().max(160),
    }),
    response: z.object({ ok: z.literal(true), balance: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const admin = await requireAdmin(ctx, args.token);
      if (args.amount === 0) throw new Error("Amount cannot be zero.");
      const rows = await db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, args.userId))
        .limit(1);
      const target = rows[0];
      if (!target) throw new Error("Account not found.");
      const balance = target.balance + args.amount;
      const loanBalance =
        args.kind === "loan"
          ? Math.max(target.loanBalance + args.amount, 0)
          : target.loanBalance;
      await db
        .update(schema.users)
        .set({ balance, loanBalance })
        .where(eq(schema.users.id, target.id));
      await db.insert(schema.transactions).values({
        userId: target.id,
        type: args.kind,
        amount: Math.abs(args.amount),
        note:
          args.note ||
          (args.amount >= 0 ? "Balance added by admin" : "Balance deducted by admin"),
      });
      await logActivity(
        db,
        admin.id,
        "Balance adjusted",
        `${target.name}: ${args.amount >= 0 ? "+" : ""}${args.amount} (${args.kind})`,
      );
      ctx.invalidateQueries();
      return { ok: true as const, balance };
    },
  }),

  resetUserPassword: defineAction({
    description: "Admin: sets a new password for an account.",
    request: z.object({
      token: tokenArg,
      userId: z.number().int().positive(),
      newPassword: z.string().min(6).max(72),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      const salt = randomHex(16);
      const hash = await hashPassword(args.newPassword, salt);
      await db
        .update(schema.users)
        .set({ passwordHash: hash, passwordSalt: salt })
        .where(eq(schema.users.id, args.userId));
      return { ok: true };
    },
  }),

  // ---------- Menu Manager / Roles & Permissions ----------

  setAgentMenus: defineAction({
    description:
      "Admin: sets which sidebar menus agent accounts can see (Menu Manager / Roles & Permissions).",
    request: z.object({
      token: tokenArg,
      menus: z.array(z.string().max(30)).max(30),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      const allowed = args.menus.filter((m) => AGENT_MENU_KEYS.includes(m));
      await db
        .insert(schema.settings)
        .values({ key: "agent_menus", value: JSON.stringify(allowed) })
        .onConflictDoUpdate({
          target: schema.settings.key,
          set: { value: JSON.stringify(allowed) },
        });
      // From now on the saved list is authoritative for Sub
      // Management too (see getAgentMenus backfill).
      await db
        .insert(schema.settings)
        .values({ key: "agent_menus_sub_seen", value: "1" })
        .onConflictDoUpdate({
          target: schema.settings.key,
          set: { value: "1" },
        });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // ---------- DakBox Api settings ----------

  getSettings: defineAction({
    description: "Admin: reads the DakBox API settings (key is masked).",
    request: z.object({ token: tokenArg }),
    response: z.object({
      dakboxApiUrl: z.string(),
      hasKey: z.boolean(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      const rows = await db.select().from(schema.settings);
      const map = new Map(rows.map((r) => [r.key, r.value]));
      const key = map.get("dakbox_api_key") ?? "";
      return {
        dakboxApiUrl: map.get("dakbox_api_url") ?? "",
        hasKey: key.length > 0,
      };
    },
  }),

  saveSettings: defineAction({
    description: "Admin: saves the DakBox API URL and key. Leave the key blank to keep the stored one.",
    request: z.object({
      token: tokenArg,
      dakboxApiUrl: z.string().trim().max(200),
      dakboxApiKey: z.string().trim().max(200),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      await db
        .insert(schema.settings)
        .values({ key: "dakbox_api_url", value: args.dakboxApiUrl })
        .onConflictDoUpdate({
          target: schema.settings.key,
          set: { value: args.dakboxApiUrl },
        });
      if (args.dakboxApiKey) {
        await db
          .insert(schema.settings)
          .values({ key: "dakbox_api_key", value: args.dakboxApiKey })
          .onConflictDoUpdate({
            target: schema.settings.key,
            set: { value: args.dakboxApiKey },
          });
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // ---------- Admin overview (read-only) ----------

  getAdminOverview: defineAction({
    description:
      "Admin: read-only platform-wide totals for the admin panel overview — accounts, agents and sub agents with their balances and workload counts, pending payment requests. Sub-agent add/manage/share lives in the Agent Panel only.",
    request: z.object({ token: tokenArg }),
    response: z.object({
      totalUsers: z.number(),
      totalAgents: z.number(),
      totalSubAgents: z.number(),
      sharedTotalAll: z.number(),
      pendingPayments: z.number(),
      approvedPayments: z.number(),
      approvedPaymentsTotal: z.number(),
      totalRegistrations: z.number(),
      totalEntries: z.number(),
      totalBilledAll: z.number(),
      totalPaidAll: z.number(),
      agents: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          phoneNumber: z.string().nullable(),
          status: z.string(),
          balance: z.number(),
          rate: z.number(),
          loanBalance: z.number(),
          entries: z.number(),
          registrations: z.number(),
          billed: z.number(),
          paid: z.number(),
          role: z.string(),
          parentAgentName: z.string(),
          subAgents: z.number(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await requireAdmin(ctx, args.token);
      const userRows = await db.select().from(schema.users);
      const pending = await db
        .select({ total: sql<number>`count(*)` })
        .from(schema.paymentRequests)
        .where(eq(schema.paymentRequests.status, "pending"));
      const approved = await db
        .select({
          total: sql<number>`count(*)`,
          amount: sql<number>`coalesce(sum(${schema.paymentRequests.amount}), 0)`,
        })
        .from(schema.paymentRequests)
        .where(eq(schema.paymentRequests.status, "approved"));
      const regCount = await db
        .select({ total: sql<number>`count(*)` })
        .from(schema.registrations);
      const entryCount = await db
        .select({ total: sql<number>`count(*)` })
        .from(schema.takamolEntries);
      const agents = [];
      let totalBilledAll = 0;
      let totalPaidAll = 0;
      for (const u of userRows) {
        const billed = await sumTx(db, u.id, "bill");
        const paid = await sumTx(db, u.id, "payment");
        totalBilledAll += billed;
        totalPaidAll += paid;
        if (u.role === "admin") continue;
        const e = await db
          .select({ total: sql<number>`count(*)` })
          .from(schema.takamolEntries)
          .where(eq(schema.takamolEntries.userId, u.id));
        const r = await db
          .select({ total: sql<number>`count(*)` })
          .from(schema.registrations)
          .where(eq(schema.registrations.userId, u.id));
        agents.push({
          id: u.id,
          name: u.name,
          phoneNumber: u.phoneNumber ?? null,
          status: u.status,
          balance: u.balance,
          rate: u.rate,
          loanBalance: u.loanBalance,
          entries: e[0]?.total ?? 0,
          registrations: r[0]?.total ?? 0,
          billed,
          paid,
          role: u.role,
          parentAgentName:
            u.parentAgentId != null
              ? (userRows.find((x) => x.id === u.parentAgentId)?.name ?? "")
              : "",
          subAgents: userRows.filter((x) => x.parentAgentId === u.id).length,
        });
      }
      const transferRows = await db.select().from(schema.subAgentTransfers);
      return {
        totalUsers: userRows.length,
        totalAgents: userRows.filter((u) => u.role === "agent").length,
        totalSubAgents: userRows.filter((u) => u.role === "sub_agent").length,
        sharedTotalAll: transferRows.reduce((sum, t) => sum + t.amount, 0),
        pendingPayments: pending[0]?.total ?? 0,
        approvedPayments: approved[0]?.total ?? 0,
        approvedPaymentsTotal: approved[0]?.amount ?? 0,
        totalRegistrations: regCount[0]?.total ?? 0,
        totalEntries: entryCount[0]?.total ?? 0,
        totalBilledAll,
        totalPaidAll,
        agents,
      };
    },
  }),
  // ---------- Sub Management (parent agent) ----------
  // A parent agent creates sub-agent accounts (Exam Booking, Reschedule Booking and SVP Registration only — enforced at dispatch
  // included), SVP Registration only — enforced at dispatch
  // in server/index.ts via SUB_AGENT_ALLOWED_ACTIONS) and shares
  // balance to them. Every read/write below is scoped to
  // parent_agent_id = the caller, so one agent never sees or funds
  // another agent's sub-agents.

  getSubManagement: defineAction({
    description:
      "Parent agent: Sub Management data — own sub-agents with balances and work counts, Share Balance ledger, sub-agent payments and bills, report totals, payment method and settings.",
    request: z.object({ token: tokenArg }),
    response: z.object({
      parentBalance: z.number(),
      subAgents: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          phoneNumber: z.string().nullable(),
          status: z.string(),
          balance: z.number(),
          rate: z.number(),
          registrations: z.number(),
          bookings: z.number(),
          billed: z.number(),
          sharedTotal: z.number(),
          createdAt: z.string(),
        }),
      ),
      transfers: z.array(
        z.object({
          id: z.number(),
          subAgentId: z.number(),
          subAgentName: z.string(),
          amount: z.number(),
          note: z.string(),
          parentBalanceAfter: z.number(),
          subAgentBalanceAfter: z.number(),
          createdAt: z.string(),
        }),
      ),
      payments: z.array(
        z.object({
          id: z.number(),
          subAgentName: z.string(),
          amount: z.number(),
          method: z.string(),
          txnId: z.string(),
          rejectionReason: z.string(),
          status: z.string(),
          createdAt: z.string(),
        }),
      ),
      bills: z.array(
        z.object({
          id: z.number(),
          subAgentName: z.string(),
          amount: z.number(),
          note: z.string(),
          createdAt: z.string(),
        }),
      ),
      totals: z.object({
        subAgents: z.number(),
        activeSubAgents: z.number(),
        subBalanceTotal: z.number(),
        sharedTotal: z.number(),
        billedTotal: z.number(),
        registrations: z.number(),
        bookings: z.number(),
      }),
      paymentMethod: z.object({
        method: z.string(),
        accountName: z.string(),
        accountNumber: z.string(),
        note: z.string(),
      }),
      settings: z.object({
        shareEnabled: z.boolean(),
        maxShareAmount: z.number(),
      }),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const parent = await requireParentAgent(ctx, args.token);
      const subs = await db
        .select()
        .from(schema.users)
        .where(
          and(
            eq(schema.users.parentAgentId, parent.id),
            eq(schema.users.role, "sub_agent"),
          ),
        )
        .orderBy(desc(schema.users.id));
      const subIds = new Set(subs.map((u) => u.id));
      const nameById = new Map(subs.map((u) => [u.id, u.name]));
      const transferRows = await db
        .select()
        .from(schema.subAgentTransfers)
        .where(eq(schema.subAgentTransfers.parentAgentId, parent.id))
        .orderBy(desc(schema.subAgentTransfers.id))
        .limit(300);
      const paymentRows = (await db
        .select()
        .from(schema.paymentRequests)
        .orderBy(desc(schema.paymentRequests.id))
        .limit(300)).filter((r) => subIds.has(r.userId));
      const billRows = (await db
        .select()
        .from(schema.transactions)
        .where(eq(schema.transactions.type, "bill"))
        .orderBy(desc(schema.transactions.id))
        .limit(300)).filter((r) => subIds.has(r.userId));
      const subAgents = [];
      for (const u of subs) {
        const regs = await db
          .select({ total: sql<number>`count(*)` })
          .from(schema.registrations)
          .where(eq(schema.registrations.userId, u.id));
        const books = await db
          .select({ total: sql<number>`count(*)` })
          .from(schema.examBookings)
          .where(eq(schema.examBookings.veoUserId, u.id));
        subAgents.push({
          id: u.id,
          name: u.name,
          phoneNumber: u.phoneNumber ?? null,
          status: u.status,
          balance: u.balance,
          rate: u.rate,
          registrations: regs[0]?.total ?? 0,
          bookings: books[0]?.total ?? 0,
          billed: await sumTx(db, u.id, "bill"),
          sharedTotal: transferRows
            .filter((t) => t.subAgentId === u.id)
            .reduce((sum, t) => sum + t.amount, 0),
          createdAt: u.createdAt.toISOString(),
        });
      }
      const settingRows = await db.select().from(schema.settings);
      const settingMap = new Map(settingRows.map((r) => [r.key, r.value]));
      let paymentMethod = {
        method: "",
        accountName: "",
        accountNumber: "",
        note: "",
      };
      try {
        const raw = settingMap.get(`sub_payment_method:${parent.id}`);
        if (raw) paymentMethod = { ...paymentMethod, ...JSON.parse(raw) };
      } catch {
        /* keep blanks */
      }
      return {
        parentBalance: parent.balance,
        subAgents,
        transfers: transferRows.map((t) => ({
          id: t.id,
          subAgentId: t.subAgentId,
          subAgentName: nameById.get(t.subAgentId) ?? "",
          amount: t.amount,
          note: t.note,
          parentBalanceAfter: t.parentBalanceAfter,
          subAgentBalanceAfter: t.subAgentBalanceAfter,
          createdAt: t.createdAt.toISOString(),
        })),
        payments: paymentRows.map((r) => ({
          id: r.id,
          subAgentName: nameById.get(r.userId) ?? "",
          amount: r.amount,
          method: r.method,
          txnId: r.txnId,
          rejectionReason: r.rejectionReason,
          status: r.status,
          createdAt: r.createdAt.toISOString(),
        })),
        bills: billRows.map((r) => ({
          id: r.id,
          subAgentName: nameById.get(r.userId) ?? "",
          amount: r.amount,
          note: r.note,
          createdAt: r.createdAt.toISOString(),
        })),
        totals: {
          subAgents: subAgents.length,
          activeSubAgents: subAgents.filter((u) => u.status === "active")
            .length,
          subBalanceTotal: subAgents.reduce((s, u) => s + u.balance, 0),
          sharedTotal: transferRows.reduce((s, t) => s + t.amount, 0),
          billedTotal: subAgents.reduce((s, u) => s + u.billed, 0),
          registrations: subAgents.reduce((s, u) => s + u.registrations, 0),
          bookings: subAgents.reduce((s, u) => s + u.bookings, 0),
        },
        paymentMethod,
        settings: parseSubSettings(
          settingMap.get(`sub_settings:${parent.id}`),
        ),
      };
    },
  }),

  createSubAgent: defineAction({
    description:
      "Parent agent: creates a sub-agent account under the caller. The sub-agent can only use Exam Booking, Reschedule Booking and SVP Registration.",
    request: z.object({
      token: tokenArg,
      name: z.string().trim().min(2).max(60),
      phoneNumber: z.string().trim().min(8).max(20),
      password: z.string().min(6).max(72),
      rate: z.number().int().min(0).max(1000000),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const parent = await requireParentAgent(ctx, args.token);
      const phoneNumber = requiredPhoneNumber(args.phoneNumber);
      await assertPhoneAvailable(db, phoneNumber);
      const salt = randomHex(16);
      const hash = await hashPassword(args.password, salt);
      const inserted = await db
        .insert(schema.users)
        .values({
          name: args.name,
          username: phoneNumber,
          phoneNumber,
          passwordHash: hash,
          passwordSalt: salt,
          role: "sub_agent",
          parentAgentId: parent.id,
          rate: args.rate,
        })
        .returning({ id: schema.users.id });
      const row = inserted[0];
      if (!row) throw new Error("Could not create the sub-agent account.");
      await logActivity(
        db,
        parent.id,
        "Sub agent created",
        `${args.name} (${maskPhoneNumber(phoneNumber)})`,
      );
      ctx.invalidateQueries();
      return { id: row.id };
    },
  }),

  updateSubAgent: defineAction({
    description:
      "Parent agent: edits own sub-agent's name, rate or status. Suspending (disable) also signs the sub-agent out everywhere.",
    request: z.object({
      token: tokenArg,
      subAgentId: z.number().int().positive(),
      name: z.string().trim().min(2).max(60),
      status: z.enum(["active", "suspended"]),
      rate: z.number().int().min(0).max(1000000),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      const parent = await requireParentAgent(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.users)
        .where(
          and(
            eq(schema.users.id, args.subAgentId),
            eq(schema.users.parentAgentId, parent.id),
            eq(schema.users.role, "sub_agent"),
          ),
        )
        .limit(1);
      if (!rows[0]) throw new Error("Sub agent not found.");
      await db
        .update(schema.users)
        .set({ name: args.name, status: args.status, rate: args.rate })
        .where(eq(schema.users.id, args.subAgentId));
      if (args.status === "suspended") {
        await db
          .delete(schema.sessions)
          .where(eq(schema.sessions.userId, args.subAgentId));
      }
      await logActivity(
        db,
        parent.id,
        args.status === "suspended" ? "Sub agent disabled" : "Sub agent updated",
        rows[0].phoneNumber
          ? maskPhoneNumber(rows[0].phoneNumber)
          : "No mobile number",
      );
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteSubAgent: defineAction({
    description:
      "Parent agent: removes own sub-agent. Hard-deletes only when the account has no balance and no work history; otherwise disables and unlinks it so records stay intact.",
    request: z.object({
      token: tokenArg,
      subAgentId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true), removed: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const parent = await requireParentAgent(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.users)
        .where(
          and(
            eq(schema.users.id, args.subAgentId),
            eq(schema.users.parentAgentId, parent.id),
            eq(schema.users.role, "sub_agent"),
          ),
        )
        .limit(1);
      const sub = rows[0];
      if (!sub) throw new Error("Sub agent not found.");
      if (sub.balance !== 0) {
        throw new Error(
          "This sub agent still has balance. Disable it instead, or share the balance back first.",
        );
      }
      const regs = await db
        .select({ total: sql<number>`count(*)` })
        .from(schema.registrations)
        .where(eq(schema.registrations.userId, sub.id));
      const books = await db
        .select({ total: sql<number>`count(*)` })
        .from(schema.examBookings)
        .where(eq(schema.examBookings.veoUserId, sub.id));
      const txs = await db
        .select({ total: sql<number>`count(*)` })
        .from(schema.transactions)
        .where(eq(schema.transactions.userId, sub.id));
      const hasHistory =
        (regs[0]?.total ?? 0) > 0 ||
        (books[0]?.total ?? 0) > 0 ||
        (txs[0]?.total ?? 0) > 0;
      await db
        .delete(schema.sessions)
        .where(eq(schema.sessions.userId, sub.id));
      if (hasHistory) {
        await db
          .update(schema.users)
          .set({ status: "suspended", parentAgentId: null })
          .where(eq(schema.users.id, sub.id));
      } else {
        await db.delete(schema.users).where(eq(schema.users.id, sub.id));
      }
      await logActivity(db, parent.id, "Sub agent removed", sub.phoneNumber ? maskPhoneNumber(sub.phoneNumber) : "No mobile number");
      ctx.invalidateQueries();
      return {
        ok: true as const,
        removed: hasHistory ? "disabled" : "deleted",
      };
    },
  }),

  resetSubAgentPassword: defineAction({
    description: "Parent agent: sets a new password for own sub-agent.",
    request: z.object({
      token: tokenArg,
      subAgentId: z.number().int().positive(),
      newPassword: z.string().min(6).max(72),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      const parent = await requireParentAgent(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.users)
        .where(
          and(
            eq(schema.users.id, args.subAgentId),
            eq(schema.users.parentAgentId, parent.id),
            eq(schema.users.role, "sub_agent"),
          ),
        )
        .limit(1);
      if (!rows[0]) throw new Error("Sub agent not found.");
      const salt = randomHex(16);
      const hash = await hashPassword(args.newPassword, salt);
      await db
        .update(schema.users)
        .set({ passwordHash: hash, passwordSalt: salt })
        .where(eq(schema.users.id, args.subAgentId));
      await db
        .delete(schema.sessions)
        .where(eq(schema.sessions.userId, args.subAgentId));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  shareBalanceToSubAgent: defineAction({
    description:
      "Parent agent: transfers balance from own account to own sub-agent. Writes the Share Balance ledger plus sub_share_out/sub_share_in transactions. The parent debit is guarded so balance can never go below zero.",
    request: z.object({
      token: tokenArg,
      subAgentId: z.number().int().positive(),
      amount: z.number().int().min(1).max(10000000),
      note: z.string().trim().max(160),
    }),
    response: z.object({
      ok: z.literal(true),
      parentBalance: z.number(),
      subAgentBalance: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const parent = await requireParentAgent(ctx, args.token);
      const rows = await db
        .select()
        .from(schema.users)
        .where(
          and(
            eq(schema.users.id, args.subAgentId),
            eq(schema.users.parentAgentId, parent.id),
            eq(schema.users.role, "sub_agent"),
          ),
        )
        .limit(1);
      const sub = rows[0];
      if (!sub) throw new Error("Sub agent not found.");
      if (sub.status === "suspended") {
        throw new Error("This sub agent is disabled. Enable it first.");
      }
      const settingRows = await db
        .select()
        .from(schema.settings)
        .where(eq(schema.settings.key, `sub_settings:${parent.id}`))
        .limit(1);
      const settings = parseSubSettings(settingRows[0]?.value);
      const problem = validateShareBalance({
        parentBalance: parent.balance,
        amount: args.amount,
        settings,
      });
      if (problem) throw new Error(problem);
      // Guarded debit: only succeeds while the balance still covers
      // the amount, so a double-submit cannot overdraw the parent.
      const debited = await db
        .update(schema.users)
        .set({ balance: sql`${schema.users.balance} - ${args.amount}` })
        .where(
          and(
            eq(schema.users.id, parent.id),
            gte(schema.users.balance, args.amount),
          ),
        )
        .returning({ balance: schema.users.balance });
      if (!debited[0]) {
        throw new Error("Not enough balance. Refresh and try again.");
      }
      const credited = await db
        .update(schema.users)
        .set({ balance: sql`${schema.users.balance} + ${args.amount}` })
        .where(eq(schema.users.id, sub.id))
        .returning({ balance: schema.users.balance });
      const parentBalance = debited[0].balance;
      const subAgentBalance = credited[0]?.balance ?? sub.balance + args.amount;
      await db.insert(schema.subAgentTransfers).values({
        parentAgentId: parent.id,
        subAgentId: sub.id,
        amount: args.amount,
        note: args.note,
        parentBalanceAfter: parentBalance,
        subAgentBalanceAfter: subAgentBalance,
      });
      await db.insert(schema.transactions).values([
        {
          userId: parent.id,
          type: "sub_share_out",
          amount: args.amount,
          note: args.note || `Share Balance to ${sub.name}`,
        },
        {
          userId: sub.id,
          type: "sub_share_in",
          amount: args.amount,
          note: args.note || `Share Balance from ${parent.name}`,
        },
      ]);
      await logActivity(
        db,
        parent.id,
        "Share Balance",
        `৳${args.amount} to ${sub.name}`,
      );
      ctx.invalidateQueries();
      return { ok: true as const, parentBalance, subAgentBalance };
    },
  }),

  saveSubPaymentMethod: defineAction({
    description:
      "Parent agent: saves the payment method shown for own sub-agents (method, account name/number, note).",
    request: z.object({
      token: tokenArg,
      method: z.string().trim().max(40),
      accountName: z.string().trim().max(80),
      accountNumber: z.string().trim().max(60),
      note: z.string().trim().max(200),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      const parent = await requireParentAgent(ctx, args.token);
      const value = JSON.stringify({
        method: args.method,
        accountName: args.accountName,
        accountNumber: args.accountNumber,
        note: args.note,
      });
      await db
        .insert(schema.settings)
        .values({ key: `sub_payment_method:${parent.id}`, value })
        .onConflictDoUpdate({
          target: schema.settings.key,
          set: { value },
        });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  saveSubSettings: defineAction({
    description:
      "Parent agent: Sub Management settings — Share Balance on/off and per-transfer cap (0 = no cap).",
    request: z.object({
      token: tokenArg,
      shareEnabled: z.boolean(),
      maxShareAmount: z.number().int().min(0).max(10000000),
    }),
    response: z.object({ ok: z.literal(true) }),
    handler: async (ctx, args): Promise<{ ok: true }> => {
      const db = ctx.db<typeof schema>();
      const parent = await requireParentAgent(ctx, args.token);
      const value = JSON.stringify({
        shareEnabled: args.shareEnabled,
        maxShareAmount: args.maxShareAmount,
      });
      await db
        .insert(schema.settings)
        .values({ key: `sub_settings:${parent.id}`, value })
        .onConflictDoUpdate({
          target: schema.settings.key,
          set: { value },
        });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  // ---------- Exam booking lookups (Pacco schema, migration 0007) ----------
  // Read-only lookups over the cached exam data tables. No PACC API
  // calls, no writes — the booking flow itself is not built yet.

  listOccupations: defineAction({
    description:
      "Lists cached occupations (from the PACC API) by name, with their PACC id and category id.",
    request: z.object({ token: tokenArg }),
    response: z.object({
      occupations: z.array(
        z.object({
          name: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.occupations)
        .orderBy(schema.occupations.name);
      return {
        occupations: rows.slice(0, 500).map((o) => ({ name: o.name })),
      };
    },
  }),

  listOccupationCities: defineAction({
    description:
      "Lists the cached cities for one occupation (local occupations id).",
    request: z.object({
      token: tokenArg,
      occupationId: z.number().int().positive(),
    }),
    response: z.object({
      cities: z.array(
        z.object({
          city: z.string(),
        }),
      ),
    }),
    async handler(ctx, args) {
      await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.occupationCities)
        .where(eq(schema.occupationCities.occupationId, args.occupationId))
        .orderBy(schema.occupationCities.city);
      return {
        cities: rows.slice(0, 200).map((c) => ({ city: c.city })),
      };
    },
  }),

  listTestCenters: defineAction({
    description:
      "Lists cached PACC test centers, optionally filtered by city. Distinct from VEO's own Takamol centers.",
    request: z.object({
      token: tokenArg,
      city: z.string().trim().min(1).max(100).optional(),
    }),
    response: z.object({
      centers: z.array(
        z.object({
          name: z.string(),
          address: z.string().nullable(),
          city: z.string().nullable(),
        }),
      ),
    }),
    async handler(ctx, args) {
      await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.testCenters)
        .where(
          args.city
            ? eq(schema.testCenters.city, args.city)
            : undefined,
        )
        .orderBy(schema.testCenters.name);
      return {
        centers: rows.slice(0, 200).map((c) => ({
          name: c.name, address: c.address, city: c.city,
        })),
      };
    },
  }),

  listExamSessions: defineAction({
    description:
      "Lists cached PACC exam sessions, optionally filtered by occupation id (PACC id), city, date (YYYY-MM-DD) and language.",
    request: z.object({
      token: tokenArg,
      occupationId: z.string().trim().min(1).max(50).optional(),
      city: z.string().trim().min(1).max(100).optional(),
      date: z
        .string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
        .optional(),
      language: z.string().trim().min(1).max(50).optional(),
    }),
    response: z.object({
      sessions: z.array(z.object({
        selectionRef: z.string(),
        testCenterName: z.string().nullable(),
        city: z.string().nullable(),
        date: z.string().nullable(),
        time: z.string().nullable(),
        language: z.string().nullable(),
        availableSeats: z.number().nullable(),
        collectedOnly: z.boolean(),
      })),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const conditions = [];
      if (args.occupationId)
        conditions.push(
          eq(schema.examSessions.occupationId, args.occupationId),
        );
      if (args.city)
        conditions.push(eq(schema.examSessions.city, args.city));
      if (args.date)
        conditions.push(eq(schema.examSessions.date, args.date));
      if (args.language)
        conditions.push(eq(schema.examSessions.language, args.language));
      const rows = await db
        .select()
        .from(schema.examSessions)
        .where(conditions.length ? and(...conditions) : undefined)
        .orderBy(schema.examSessions.date, schema.examSessions.time);
      return {
        sessions: rows.slice(0, 200).map((s) => {
          const collectedOnly = s.session.startsWith("pacc-collect:") || s.source === "pacc_collect";
          return {
            selectionRef: issueSelectionRef({
              kind: "search", userId: user.id,
              occupationId: s.occupationId ?? args.occupationId,
              categoryId: s.categoryId ?? undefined,
              city: s.searchCity ?? s.city ?? args.city,
              date: s.date ?? args.date,
              languageCode: s.language ?? args.language,
              sessionId: collectedOnly ? undefined : s.session,
              collectedOnly,
              testCenterName: s.testCenterName,
              centreName: s.testCenterName ?? undefined,
              time: s.time ?? undefined,
            }),
            testCenterName: s.testCenterName,
            city: s.city,
            date: s.date,
            time: s.time,
            language: s.language,
            availableSeats: s.availableSeats,
            collectedOnly,
          };
        }),
      };
    },
  }),
  // ---------- exam booking flow (Pacco) ----------
  paccoBookingOccupations: defineAction({
    description:
      "Live occupations from Qiwa (GET /individual_labor_space/occupations, like the live site's getOccupationsListForLabor). The live site first reads pagination.count, then fetches everything in one call with per_page=count — VEO does the same, and caches the result in the occupations table for 24 hours (like Pacco's 24h cache), so Exam Booking does not re-fetch slow PACC pages on every visit. Returns them sorted A–Z with their PACC id and category id.",
    request: z.object({
      token: tokenArg,
      credentialId: z.number().int().positive(),
    }),
    response: z.object({
      occupations: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          categoryId: z.number().nullable(),
        }),
      ),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoBookingCredential(ctx, user.id, args.credentialId);
      const db = ctx.db<typeof schema>();
      // 24h local cache (Pacco caches occupations for 86400s): if the
      // table was refreshed recently, answer from it and skip PACC.
      const cached = await db.select().from(schema.occupations);
      const freshAt = Date.now() - 24 * 60 * 60 * 1000;
      const fresh = cached.filter(
        (r) => r.updatedAt && r.updatedAt.getTime() >= freshAt,
      );
      if (cached.length > 0 && fresh.length === cached.length) {
        // Merge the known static mapping so a partial cache saved
        // from a truncated fetch can never hide a known occupation
        // (Private Car Driver - Musaned) for the whole 24h window.
        const out = mergeBookingOccupationOptions(
          cached
            .filter((r) => r.paccId && r.name)
            .map((r) => ({
              id: r.paccId as string,
              name: r.name,
              categoryId: r.categoryId,
            })),
        );
        if (out.length > 0) return { occupations: out };
      }
      // Live site pattern: read pagination.count first, then one fetch
      // with per_page=count (instead of paging 100 at a time).
      let raw: PaccObj[];
      const countRes = await paccoCallApi(
        "GET",
        "/individual_labor_space/occupations?per_page=1&page=1&locale=en",
        null,
        cred.token as string,
      );
      const count = occupationPaginationState(countRes.data, 1).count;
      if (
        countRes.status >= 200 &&
        countRes.status < 300 &&
        count !== null &&
        count > 0 &&
        count <= 2000
      ) {
        const one = await paccoCallApi(
          "GET",
          `/individual_labor_space/occupations?per_page=${count}&page=1&locale=en`,
          null,
          cred.token as string,
        );
        if (one.status < 200 || one.status >= 300) {
          throw new Error(
            one.status === 401 || one.status === 403
              ? "This Qiwa token is expired — reboot the credential for a fresh code."
              : `Qiwa answered ${one.status}. ${paccBookingMessage(one.data)}`,
          );
        }
        const data = paccObj(one.data);
        raw = paccArr(
          data?.occupations ?? paccObj(data?.data)?.occupations ?? data?.data,
        )
          .map((o) => paccObj(o))
          .filter((o): o is PaccObj => o !== null);
        // Qiwa may cap per_page below count (e.g. 100): the one
        // fetch is then only the first page and later occupations
        // (Private Car Driver - Musaned) silently vanish. Top up
        // from the paged fetch until the list is complete.
        if (!occupationListComplete(raw, count)) {
          try {
            raw = mergeOccupationListRows(
              raw,
              await paccoFetchOccupations(cred.token as string),
            );
          } catch {
            // Keep the partial first fetch; static merge below
            // still guarantees the known occupations show.
          }
        }
      } else {
        // No usable count — fall back to the paged fetch.
        raw = await paccoFetchOccupations(cred.token as string);
      }
      // Batch upsert: one read of the existing rows, then insert/update
      // per row (the old code did 3 queries per occupation, which is
      // what made the list crawl on slow PACC responses).
      const existing = await db.select().from(schema.occupations);
      const byPacc = new Map(
        existing
          .filter((r) => r.paccId)
          .map((r) => [r.paccId as string, r]),
      );
      const now = new Date();
      const seen = new Set<string>();
      const langSyncedCategories = new Set<number>();
      const out: { id: string; name: string; categoryId: number | null }[] =
        [];
      for (const occ of raw) {
        const id = paccNum(occ.id);
        const name = occupationDisplayName(occ);
        if (id === null || !name) continue;
        const key = String(id);
        if (seen.has(key)) continue;
        seen.add(key);
        // The category id: flat `category_id` first, then the nested
        // `category.id` the live site also reads (BookingAppointment
        // uses occupation.category.id in checkExamReservation). Some
        // occupations (e.g. "Private Car Driver - Musaned") came back
        // with no usable flat category_id, which left every downstream
        // list (cities, languages, dates) disabled and empty — read
        // both shapes so one missing field cannot blank the flow.
        // Nested category.id first (Pacco catalog sync order: the
        // nested category is the same object that carries the exam
        // engine codes; a stale flat category_id must not win).
        const categoryId =
          paccNum(paccObj(occ.category)?.id) ??
          paccNum(occ.category_id) ??
          null;
        const row = byPacc.get(key);
        if (row) {
          await db
            .update(schema.occupations)
            .set({ name, categoryId, updatedAt: now })
            .where(eq(schema.occupations.id, row.id));
        } else {
          await db
            .insert(schema.occupations)
            .values({ paccId: key, name, categoryId, updatedAt: now });
        }
        out.push({ id: key, name, categoryId });
        // Sync this category's languages from the list payload
        // (Pacco PaccCatalogService::fetchOccupationsAndSyncLanguages:
        // category.exam_engine_codes through
        // extractInPersonLanguages — strict in_person, targeted +
        // primary exam_engine preferred — stored with the exam
        // code as prometric_code). Without this the
        // occupation_languages table stayed empty and categories
        // whose detail shape differs fell back to ISO defaults
        // (bn/en) that probe/reserve cannot use. Best effort; a
        // category with no in-person exam-engine codes leaves any
        // existing rows untouched (Pacco likewise only syncs
        // non-empty language sets).
        if (
          categoryId !== null &&
          !langSyncedCategories.has(categoryId)
        ) {
          const cat = paccObj(occ.category);
          const extracted = paccExtractInPersonLanguages(
            cat?.exam_engine_codes,
            paccStr(cat?.exam_engine),
          );
          const langRows = extracted.map((l) => ({
            categoryId,
            prometricCode: l.code,
            languageName: l.name,
            languageCode: l.languageCode,
            isActive: 1,
            updatedAt: now,
          }));
          if (langRows.length > 0) {
            langSyncedCategories.add(categoryId);
            try {
              await db
                .delete(schema.occupationLanguages)
                .where(
                  eq(schema.occupationLanguages.categoryId, categoryId),
                );
              await db.insert(schema.occupationLanguages).values(langRows);
            } catch {
              // Language sync must never blank the occupation list.
            }
          }
        }
      }
      return { occupations: mergeBookingOccupationOptions(out) };
    },
  }),

  paccoBookingCities: defineAction({
    description:
      "Cities with test centers for one occupation, from the live site's own endpoint GET /individual_labor_space/test_centers/cities (BookingAppointment getCitiesList, category_id, per_page 10000). Each city carries its country_id, which the available_dates call needs next. Falls back to deriving cities from exam_sessions (the old Pacco way) only if the cities endpoint answers empty.",
    request: z.object({
      token: tokenArg,
      credentialId: z.number().int().positive(),
      categoryId: z.number().int(),
    }),
    response: z.object({
      cities: z.array(
        z.object({
          city: z.string(),
          countryId: z.number().nullable(),
        }),
      ),
      // The real Qiwa reason when the cities endpoint failed (null
      // when it answered). The client shows this instead of blaming
      // the token — a 422/500 for one occupation is not a token
      // problem.
      note: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoBookingCredential(ctx, user.id, args.credentialId);
      let raw: PaccObj[] = [];
      let citiesError: string | null = null;
      try {
        raw = await paccoFetchCities(cred.token as string, args.categoryId);
      } catch (e) {
        citiesError = e instanceof Error ? e.message : "Qiwa did not answer.";
        raw = [];
      }
      const byCity = new Map<string, number | null>();
      for (const c of raw) {
        const city = paccStr(c.city);
        if (!city) continue;
        if (!byCity.has(city)) byCity.set(city, paccNum(c.country_id));
      }
      if (byCity.size === 0) {
        // Fallback: derive from sessions like Pacco's getCities.
        // Guarded: a failure here used to throw the whole action
        // (empty City dropdown + the generic "check the token" note)
        // even when the cities endpoint had already answered.
        try {
          const sessions = await paccoFetchSessions(cred.token as string, {
            category_id: args.categoryId,
          });
          for (const s of sessions) {
            const tc = paccoTestCenterOf(s);
            const city = tc
              ? (paccStr(tc.city) ?? paccStr(tc.test_center_city))
              : null;
            if (city && !byCity.has(city)) byCity.set(city, null);
          }
        } catch (e) {
          if (!citiesError) {
            citiesError =
              e instanceof Error ? e.message : "Qiwa did not answer.";
          }
        }
      }
      const cities = [...byCity.entries()]
        .map(([city, countryId]) => ({ city, countryId }))
        .sort((a, b) => a.city.localeCompare(b.city));
      return { cities: cities.slice(0, 100), note: browserNote(citiesError) };
    },
  }),

  paccoBookingCenters: defineAction({
    description:
      "Test centers for one occupation + city + DATE, taken from INSIDE the sessions — the center list for a date comes from the sessions for that date (live getSessions sends exam_date; Pacco's getSessionsList does too). Sources, in order: (1) available_dates items for the picked date — the live site filters its own dates by test_center.city, so the items carry test_center; (2) exam_sessions for the picked date (live getSessions shape: category_id, city, exam_date); (3) only when sessions came back but none named a center, the same call in Pacco's shape (+country_id when known, +methodology in_person) — the panel's own session call, the only live evidence of a center-bearing response. Without a date the old unfiltered fetch is kept. There is NO separate centers endpoint on the live API — Pacco builds its center list the same way, from sessions, and caches it in test_centers. Unique centers are upserted into VEO's test_centers table (dedup by center id, then by name+city) and returned with the names exactly as the API gives them (e.g. 'Bangladesh German TTC'). Never invents a center; on API failure the real error is returned, not a fake list. `detail` explains an empty-but-answered result (e.g. how many sessions came back without a center) so the client can show a real reason instead of a blank step.",
    request: z.object({
      token: tokenArg,
      credentialId: z.number().int().positive(),
      categoryId: z.number().int(),
      city: z.string().trim().min(1).max(100),
      // The picked date (YYYY-MM-DD). Centers load AFTER the date is
      // picked — the old call with no date asked for the unfiltered
      // session list, which for a load-balancer country (Bangladesh)
      // is placeholders with no test_center at all, so it always
      // returned zero centers live (the mock passed only because it
      // invented center-bearing sessions without a date filter).
      date: z
        .string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
        .optional(),
      countryId: z.number().int().nullable().optional(),
    }),
    response: z.object({
      centers: z.array(
        z.object({
          name: z.string(),
          address: z.string().nullable(),
          city: z.string().nullable(),
        }),
      ),
      note: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoBookingCredential(ctx, user.id, args.credentialId);
      const db = ctx.db<typeof schema>();
      // One center per id (or per name+city when the API gives no id)
      // — the same center appears on many sessions, so dedup here,
      // exactly like Pacco's test_center_id -> {name, address, city}
      // map built from all sessions/reservations.
      const byKey = new Map<
        string,
        { id: string | null; name: string; address: string | null; city: string | null }
      >();
      // Honest item count for the empty-result detail: UNIQUE
      // session ids across the attempts below, plus available_dates
      // items for THIS date/city only. The old sum double-counted
      // the same sessions across shapes and counted every
      // available_dates item for every date (live "62 items" for a
      // date with far fewer placeholders, 2026-12-13).
      const seenSessionIds = new Set<string>();
      let datesItemsSeen = 0;
      const countSessions = (list: PaccObj[]): void => {
        for (const s of list) {
          const id = paccIdStr(s.id);
          if (id) seenSessionIds.add(id);
        }
      };
      let lastError: string | null = null;
      const absorb = async (list: PaccObj[]): Promise<number> => {
        let added = 0;
        for (const s of list) {
          const tc = paccoSessionTestCenter(s);
          if (!tc.name) continue;
          const key = tc.id
            ? `id:${tc.id}`
            : `name:${tc.name.toLowerCase()}|${(tc.city ?? args.city).toLowerCase()}`;
          if (byKey.has(key)) continue;
          const center = {
            id: tc.id,
            name: tc.name,
            address: tc.address,
            city: tc.city ?? args.city,
          };
          byKey.set(key, center);
          added++;
          // Cache it like Pacco does (best effort — a cache failure
          // must never hide the live list).
          try {
            if (tc.id) {
              await paccoUpsertTestCenter(db, {
                test_center_id: tc.id,
                name: tc.name,
                address: tc.address ?? "",
                city: tc.city ?? args.city,
              });
            } else {
              const existing = await db
                .select()
                .from(schema.testCenters)
                .where(
                  and(
                    eq(schema.testCenters.name, tc.name),
                    eq(schema.testCenters.city, tc.city ?? args.city),
                  ),
                )
                .limit(1);
              if (existing[0]) {
                await db
                  .update(schema.testCenters)
                  .set({ address: tc.address ?? "" })
                  .where(eq(schema.testCenters.id, existing[0].id));
              } else {
                await db.insert(schema.testCenters).values({
                  centerId: null,
                  name: tc.name,
                  address: tc.address ?? "",
                  city: tc.city ?? args.city,
                });
              }
            }
          } catch {
            // Cache failures must not block the live list.
          }
        }
        return added;
      };
      const failText = (e: unknown): string =>
        e instanceof Error ? e.message : "Qiwa did not answer.";
      if (args.date) {
        // 1. available_dates items for the picked date — the live
        // site's own dates carry test_center (it filters dates by
        // test_center.city), so the centers for a date are in here.
        try {
          const today = new Date().toISOString().slice(0, 10);
          const params: Record<string, string | number> = {
            category_id: args.categoryId,
            start_at_date_from: today,
            available_seats: "greater_than::0",
            status: "scheduled",
          };
          if (args.countryId !== null && args.countryId !== undefined) {
            params.country_id = args.countryId;
          }
          const items = await paccoFetchAvailableDates(
            cred.token as string,
            params,
          );
          const forDate = items.filter((it) => {
            const tc = paccoTestCenterOf(it);
            const itemCity = tc
              ? (paccStr(tc.city) ?? paccStr(tc.test_center_city))
              : null;
            if (itemCity !== null && itemCity !== args.city) return false;
            return paccoSessionDate(it) === args.date;
          });
          datesItemsSeen = forDate.length;
          await absorb(forDate);
        } catch (e) {
          lastError = failText(e);
        }
        // 2. exam_sessions for the picked date (live getSessions
        // shape: category_id, city, exam_date).
        try {
          const sessions = await paccoFetchSessions(cred.token as string, {
            category_id: args.categoryId,
            city: args.city,
            exam_date: args.date,
          });
          countSessions(sessions);
          await absorb(sessions);
        } catch (e) {
          lastError = failText(e);
        }
        // 3. Pacco's shape (+country_id when known, +methodology
        // in_person) — only when sessions came back but none named
        // a center. The PACC panel's own session call sends exactly
        // these params, and its German TTC match for Offices/Dhaka/
        // Dec 10 is the only live evidence of a center-bearing
        // response; the live site's shape returns placeholders for
        // Bangladesh, so this is the second attempt, never the first.
        if (byKey.size === 0 && seenSessionIds.size > 0) {
          try {
            const params: Record<string, string | number> = {
              category_id: args.categoryId,
              city: args.city,
              exam_date: args.date,
              methodology: "in_person",
            };
            if (args.countryId !== null && args.countryId !== undefined) {
              params.country_id = args.countryId;
            }
            const sessions = await paccoFetchSessions(
              cred.token as string,
              params,
            );
            countSessions(sessions);
            await absorb(sessions);
          } catch (e) {
            lastError = failText(e);
          }
        }
      } else {
        // No date — the old unfiltered fetch (kept for callers that
        // ask for centers before a date is picked).
        try {
          const sessions = await paccoFetchSessions(cred.token as string, {
            category_id: args.categoryId,
            city: args.city,
          });
          countSessions(sessions);
          await absorb(sessions);
        } catch (e) {
          return { centers: [], note: browserNote(failText(e)) };
        }
      }
      const centers = [...byKey.values()].sort((a, b) =>
        a.name.localeCompare(b.name),
      );
      if (centers.length === 0) {
        // Every source failed and nothing answered: surface the real
        // failure. Anything answered: explain the empty result
        // honestly (sessions came back, but none named a center —
        // for Bangladesh the center only exists after the assign
        // step, which is what the client shows next).
        if (
          lastError !== null &&
          seenSessionIds.size === 0 &&
          datesItemsSeen === 0
        ) {
          return { centers: [], note: browserNote(lastError) };
        }
        const where = args.date
          ? `for ${args.date} in ${args.city}`
          : `for ${args.city}`;
        const itemsSeen = seenSessionIds.size + datesItemsSeen;
        const detail =
          itemsSeen > 0
            ? `Qiwa answered ${itemsSeen} item${itemsSeen === 1 ? "" : "s"} ${where} but none named a test center.`
            : `Qiwa listed no sessions ${where}, so no test center could be read from them.`;
        return { centers: [], note: browserNote(detail) };
      }
      return { centers: centers.slice(0, 100).map((c) => ({ name: c.name, address: c.address, city: c.city })), note: null };
    },
  }),

  paccoBookingDates: defineAction({
    description:
      "Available dates for one occupation + city, collect-charai zip way: union of (1) the live site's GET /individual_labor_space/exam_sessions/available_dates (category_id, country_id, start_at_date_from today, available_seats greater_than::0, status scheduled, items filtered to this city) and (2) Pacco getAvailableDates — GET /individual_labor_space/exam_sessions bare category_id + city (3 pages), dates read off the sessions themselves. Either source alone can answer empty for a city that has sessions, so both always run and merge; one failing never blanks the other. No stored/collected data is needed. The operator picks a date and the live resolver then shows centre/time/seats for that date.",
    request: z.object({
      token: z.string().min(1),
      credentialId: z.number().int().positive(),
      categoryId: z.number().int(),
      city: z.string().trim().min(1).max(100),
      countryId: z.number().int().nullable().optional(),
      testCenterName: z.string().trim().min(1).max(200).optional(),
    }),
    response: z.object({ dates: z.array(z.string()) }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoBookingCredential(ctx, user.id, args.credentialId);
      const today = paccoDhakaToday();
      const token = cred.token as string;
      const centreOk = (name: string | null) =>
        !args.testCenterName || !name ||
        name.toLowerCase() === args.testCenterName.toLowerCase();
      let firstError: Error | null = null;
      // 1. Live-site available_dates, city-filtered.
      let availableDates: string[] = [];
      try {
        const params: Record<string, string | number> = {
          category_id: args.categoryId,
          start_at_date_from: today,
          available_seats: "greater_than::0",
          status: "scheduled",
          // Zip hardcodes Bangladesh (country_id 78); a city picked
          // from a fallback list may carry no country_id.
          country_id: args.countryId ?? 78,
        };
        const items = await paccoFetchAvailableDates(token, params);
        const kept = args.testCenterName
          ? items.filter((item) => {
              const tc = paccoTestCenterOf(item);
              return centreOk(tc ? (paccStr(tc.name) ?? paccStr(tc.test_center_name)) : paccStr(item.test_center_name));
            })
          : items;
        availableDates = parseAvailableDatesItems(kept, { city: args.city, today }).dates;
      } catch (e) {
        firstError = e instanceof Error ? e : new Error("available_dates failed");
      }
      // 2. Zip getAvailableDates: bare category + city sessions,
      // dates off the sessions (placeholder rows carry the date).
      let sessionDates: (string | null)[] = [];
      try {
        const { sessions } = await paccoFetchSessionsResilient(
          token,
          { category_id: args.categoryId, city: args.city, methodology: "in_person", country_id: args.countryId ?? 78 },
          { maxPages: 3, maxSessions: 300, retryEmpty: true },
        );
        sessionDates = sessions
          .filter((s) => centreOk(paccoSessionTestCenter(s).name))
          .map((s) => paccoSessionDate(s));
      } catch (e) {
        if (!firstError) firstError = e instanceof Error ? e : new Error("exam_sessions failed");
      }
      const dates = mergeBookingDates({ availableDates, sessionDates, today });
      // Both live sources failed: surface Qiwa's real reason
      // instead of a blank "no dates" step.
      if (dates.length === 0 && firstError && availableDates.length === 0 && sessionDates.length === 0) throw firstError;
      return { dates };
    },
  }),

  paccoBookingSessions: defineAction({
    description:
      "Sessions for one occupation + city + date, exactly like the live site. The country's targeted flag decides the flow: non-targeted countries use the Prometric flow (GET prometric_scheduling/sites_availabilities for the day, then slots_availabilities, merged by site_id so every session carries its TEST CENTER NAME — the card title is the time range, never the session id). Targeted countries use GET /individual_labor_space/exam_sessions. LOAD-BALANCER countries (Bangladesh: targeted + load_balancer) are special — the live site shows NO session cards for them, only the alert that time and location are assigned automatically and randomly; the sessions returned are placeholders (id only) and the real centre/time/seats come from paccoBookingResolveSessions (probe-reservation, cached). For load balancer the available_seats filter is NOT sent (the live site omits it). A session with no seat count from the API reports null seats, never an invented 0.",
    request: z.object({
      token: tokenArg,
      credentialId: z.coerce.number().int().positive(),
      occupationId: z.union([z.string(), z.number()]).transform((v) => String(v).trim()).pipe(z.string().min(1).max(50)).optional(),
      categoryId: z.coerce.number().int(),
      city: z.string().trim().min(1).max(100),
      date: z
        .string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
      languageCode: examLanguageCode.optional(),
      countryId: z.coerce.number().int().nullable().optional(),
      // The chosen test center (from paccoBookingCenters): only
      // sessions at that center are listed. A load-balancer
      // placeholder (no time AND no center) passes through — its real
      // center only comes from probe resolution. A session WITH a
      // time but no center cannot be confirmed to be at the chosen
      // center, so it is hidden instead of shown under the wrong
      // center.
      testCenterName: z.string().trim().min(1).max(200).optional(),
      testCenterId: z.string().trim().min(1).max(100).optional(),
    }),
    response: z.object({
      loadBalancer: z.boolean(),
      sessions: z.array(browserSessionShape),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoBookingCredential(ctx, user.id, args.credentialId);
      const token = cred.token as string;
      const db = ctx.db<typeof schema>();
      const country =
        args.countryId !== null && args.countryId !== undefined
          ? await paccoFetchCountry(token, args.countryId)
          : null;
      const targeted = country?.targeted ?? null;
      // Load balancer: the live site reads it off the selected
      // country (BookingDateAndSession.isLoadBalancerActive). For
      // load-balancer countries the sessions list holds placeholders
      // only — no time, no center, no seats — and the real session is
      // resolved by probe reservation (see
      // paccoBookingResolveSessions).
      let loadBalancer = country?.loadBalancer === true;

      const sortSessions = (list: PaccoSessionOut[]): PaccoSessionOut[] =>
        list.sort((a, b) => (a.startAt ?? "").localeCompare(b.startAt ?? ""));

      // The chosen center filter: a session that names a center must
      // name the chosen one. A load-balancer placeholder (no time AND
      // no center) passes through — its real center only comes from
      // the assignment step. A session WITH a time but no center
      // cannot be confirmed to be at the chosen center, so it is
      // hidden instead of shown under the wrong center.
      const matchesChosenCenter = (s: PaccoSessionOut): boolean => {
        if (!args.testCenterName && !args.testCenterId) return true;
        if (
          s.time === null &&
          s.testCenterId === null &&
          s.testCenterName === null
        ) {
          return true;
        }
        if (
          args.testCenterId &&
          s.testCenterId !== null &&
          s.testCenterId !== args.testCenterId
        ) {
          return false;
        }
        if (
          args.testCenterName &&
          s.testCenterName !== null &&
          s.testCenterName.toLowerCase() !== args.testCenterName.toLowerCase()
        ) {
          return false;
        }
        if (args.testCenterName && s.testCenterName === null) return false;
        if (args.testCenterId && s.testCenterId === null) return false;
        return true;
      };

      // Prometric flow (live site for non-targeted countries): sites
      // for the day, then that day's slots, merged by site_id.
      if (targeted !== true) {
        try {
          const { sites, examId } = await paccoFetchPrometricSites(token, {
            prometricCode: args.languageCode ?? "en",
            city: args.city,
            startDate: args.date,
            endDate: args.date,
            countryId: args.countryId ?? null,
          });
          if (sites.length > 0) {
            const sitesById = new Map<string, PaccObj>();
            for (const site of sites) {
              const sid = paccIdStr(site.site_id);
              if (sid && !sitesById.has(sid)) sitesById.set(sid, site);
            }
            const daySiteIds = sites
              .filter((site) => {
                const dates = paccArr(site.available_dates);
                if (dates.length === 0) return true;
                return dates.some(
                  (d) =>
                    typeof d === "string" && d.slice(0, 10) === args.date,
                );
              })
              .map((site) => paccIdStr(site.site_id))
              .filter((id): id is string => id !== null);
            const siteIds =
              daySiteIds.length > 0
                ? daySiteIds
                : [...sitesById.keys()];
            const slots = await paccoFetchSlots(token, {
              siteIds,
              examId,
              startDate: args.date,
              endDate: args.date,
            });
            const out: PaccoSessionOut[] = [];
            for (const slot of slots) {
              const id = paccIdStr(slot.id);
              if (!id) continue;
              const site =
                sitesById.get(paccIdStr(slot.site_id) ?? "") ?? null;
              const normalized = paccoSlotToSession(slot, site);
              if (!matchesChosenCenter(normalized)) continue;
              // Cache the merged slot like an exam session (best effort).
              try {
                await paccoSaveSession(
                  db,
                  {
                    ...slot,
                    site_name: normalized.testCenterName,
                    site_address: normalized.testCenterAddress,
                    site_city: normalized.testCenterCity,
                    site_id: normalized.siteId,
                  },
                  id,
                  null,
                  args.languageCode ?? null,
                  null,
                  args.categoryId,
                  args.city,
                );
              } catch {
                // Cache failures must not block the live list.
              }
              out.push(normalized);
            }
            // A slot list with no time and no center on every slot is
            // NOT a real Prometric day — those are load-balancer
            // placeholders wearing slot ids. Do NOT return them as
            // prometric cards (the client would render bare "Session"
            // cards with an empty center); fall through to the
            // exam_sessions path below, whose placeholder detection
            // flags the load-balancer flow instead.
            if (
              out.length > 0 &&
              out.some(
                (s) => s.time !== null || s.testCenterName !== null,
              )
            ) {
              return {
                loadBalancer: false,
                sessions: sortSessions(out).slice(0, 100).map((row) =>
                  browserLiveSession(user.id, args, row, "prometric", examId, false),
                ),
              };
            }
          }
        } catch {
          // Prometric answered empty / failed — fall through to the
          // exam_sessions path below (the targeted flow).
        }
      }

      // Targeted flow (live getSessions): GET exam_sessions. The live
      // site sends available_seats greater_than::0 only when the
      // country is NOT load-balanced — load-balancer placeholders
      // carry no seat count, so the filter would hide them.
      const sessionsParams: Record<string, string | number> = {
        category_id: args.categoryId,
        city: args.city,
        exam_date: args.date,
        methodology: "in_person",
      };
      if (args.countryId != null) {
        sessionsParams.country_id = args.countryId;
      }
      // Filter-shape fallback (Water Tanks Cleaner / Feni live
      // 2026-12-13): the full shape can answer "Invalid input" for
      // one category while the bare shape answers placeholders.
      // Throwing here hid the load-balancer flag from the client, so
      // the probe resolver never ran and no centre ever showed.
      const fetched = await paccoFetchSessionsResilient(
        token,
        sessionsParams,
        {
          maxPages: 2,
          maxSessions: 200,
          retryEmpty: loadBalancer || targeted === true,
        },
      );
      let sessions = fetched.sessions;
      // Zip getSessionsList fallback: dated call empty -> undated
      // category + city fetch, filtered to the picked date in code.
      // Without it a date the operator picked from the date list
      // could show zero sessions and the centre resolver never ran.
      if (sessions.length === 0) {
        try {
          const undated = await paccoFetchSessionsResilient(
            token,
            { category_id: args.categoryId, city: args.city, methodology: "in_person", country_id: args.countryId ?? 78 },
            { maxPages: 2, maxSessions: 200, retryEmpty: true },
          );
          sessions = undated.sessions.filter((s) => paccoSessionDate(s)?.slice(0, 10) === args.date);
        } catch {
          sessions = [];
        }
      }
      const out: PaccoSessionOut[] = [];
      for (const s of sessions) {
        const id = paccIdStr(s.id);
        if (!id) continue;
        // A cache failure must never blank the live list (the
        // Prometric path already guards this the same way) — a
        // session that fails to save is still returned live.
        try {
          await paccoSaveSession(db, s, id, null, args.languageCode ?? null, null, args.categoryId, args.city);
        } catch {
          // Cache failures must not block the live list.
        }
        const mapped = paccoSessionToOut(s);
        if (mapped && matchesChosenCenter(mapped)) out.push(mapped);
      }
      // Fallback detection: if the country lookup failed or lied and
      // every session came back as a placeholder (no time, no center),
      // this IS a load-balancer country — centre/time/seats come
      // only from probe resolution. Never show a bare
      // "Session" card for placeholders.
      if (
        !loadBalancer &&
        out.length > 0 &&
        out.every((s) => s.time === null && s.testCenterName === null)
      ) {
        loadBalancer = true;
      }
      void fetched.diagnostic;
      return {
        loadBalancer,
        sessions: sortSessions(out).slice(0, 100).map((row) =>
          browserLiveSession(user.id, args, row, "targeted", null, loadBalancer),
        ),
      };
    },
  }),

  centerFinderFixSearch: defineAction({
    description:
      "Live Search for Find Exam Center, using the rebuilt Pacco centre/session core: dated exam_sessions (category/city/date/country/methodology, max 200), undated fallback, verified DB fallback, shared exam_sessions/test_centers enrichment, scanner backfill (max 10 pages), then batch probes in Pacco revealDateCenters phases (reserve all first with zero POST /payments, parallel payment-detail reveals, learn shared DB, confirmed cancel release). POST /payments creates a payment/checkout object only to read centre detail; no card is entered and nothing is charged. The checkout stays pending ~8-10 minutes and locks the category (no payment-cancel endpoint in the zip); resolved sessions are learned so repeat searches need no probe. Unresolved rows stay Not resolved with sanitized diagnostics. At most one run per combo per 5 minutes.",
    request: z.object({ ...centerFinderRequestShape }),
    response: browserCentreFinderResultShape,
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoBookingCredential(ctx, user.id, args.credentialId);
      const db = ctx.db<typeof schema>();
      const key = centerFinderKey(user.id, args);
      const lastRun = centerFinderLastRun.get(key) ?? 0;
      if (Date.now() - lastRun < CENTER_FINDER_MIN_RERUN_MS) {
        const rows = await centerFinderReadCache(db, user.id, args);
        const cached = await centerFinderToResult(db, user.id, cred, args, rows, {
          stale: false,
          fixSearchRan: false,
          fixSearchSkipped: true,
          note: "Live Search ran less than 5 minutes ago — showing the cached result.",
        });
        // Verified-DB recheck: a centre learned since the cached
        // run must not stay hidden behind an unknown row.
        await paccoMergeVerifiedIntoResult(db, user.id, args, cached);
        return browserCentreFinderResult(user.id, args, cached);
      }
      return browserCentreFinderResult(
        user.id, args,
        await centerFinderRunFixSearch(db, user.id, cred, args),
      );
    },
  }),

  // ----- Takamol Center centre search, NO Qiwa ID login -----
  // User 2026-12-13 23:33 +06: occupation + city + date search
  // shows centre without any ID login. Qiwa's live reveal needs
  // a labour token, so this reads only what VEO already
  // verified (shared exam_sessions DB) plus Qiwa's public
  // test_centers list (name/address, no dated availability).
  // No credential is read, no probe/booking/payment happens.

  occupationCityCentreSessions: defineAction({
    description: "Occupation + city centre sessions all dates (stored admin centre store + live-learned + collected pacc_collect rows, provenance + age), optional date filter. DB read only, no Qiwa call/checkout/booking/payment/credit. Collected rows carry no Qiwa session id and match by occupation name when id/category is unproven; stale collected seats are hidden. Session select then Reserve preview live-verifies centre; mismatch/unknown stops before payment/credit.",
    request: z.object({ token: z.string().min(1), occupationId: z.string().trim().min(1).max(50), categoryId: z.number().int().nullable(), city: z.string().trim().min(1).max(100), date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(), credentialId: z.number().int().positive().optional(), languageCode: examLanguageCode.optional() }),
    response: z.object({
      sessions: z.array(z.object({ selectionRef: z.string(), centreName: z.string(), centreAddress: z.string().nullable(), city: z.string().nullable(), date: z.string(), time: z.string().nullable(), availableSeats: z.number().nullable(), language: z.string().nullable(), collectedOnly: z.boolean(), fresh: z.boolean() })),
      allSessions: z.array(z.object({ selectionRef: z.string(), centreName: z.string(), centreAddress: z.string().nullable(), city: z.string().nullable(), date: z.string(), time: z.string().nullable(), availableSeats: z.number().nullable(), language: z.string().nullable(), collectedOnly: z.boolean(), fresh: z.boolean() })),
      dates: z.array(z.object({ date: z.string(), count: z.number() })),
      selectedDate: z.string().nullable(), note: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const centreRows = await db.select().from(schema.testCenters);
      const centreById = new Map(centreRows.map(c => [c.id, c]));
      // Name match only when the name is unique in the directory:
      // same-name centres in different cities must not lend each
      // other their city/address.
      const centreByUniqueName = new Map<string, (typeof centreRows)[number] | null>();
      for (const c of centreRows) {
        const key = (c.name ?? "").trim().toLowerCase();
        centreByUniqueName.set(key, centreByUniqueName.has(key) ? null : c);
      }
      const examRows = (await db.select().from(schema.examSessions)).map(r => {
        const centre = (r.testCenterId ? centreById.get(r.testCenterId) : null) ?? centreByUniqueName.get((r.testCenterName ?? "").trim().toLowerCase()) ?? null;
        return { ...r, centreCity: centre?.city?.trim() || null, centreAddress: centre?.address?.trim() || null };
      });
      // Occupation name for collected-row matching: cache first,
      // then static mapping, then a collected-only dropdown id.
      const cachedOcc = (await db.select().from(schema.occupations))
        .find((o) => o.paccId === args.occupationId);
      const occupationName = cachedOcc?.name
        ?? STATIC_CENTRE_SEARCH_OCCUPATIONS.find((o) => o.id === args.occupationId)?.name
        ?? collectedOccupationNames().find(
          (n) => `collected:${n.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` === args.occupationId,
        )
        ?? null;
      const built = buildOccupationCityCentreList(
        [...examRows, ...collectedCentreRows()],
        { ...args, occupationName },
        Date.now(), paccoDhakaToday(),
      );
      const selectedDate = args.date ?? null;
      const browserRow = (x: (typeof built.sessions)[number]) => {
        const collectedOnly = x.sessionId.startsWith("pacc-collect:") || x.source === "pacc_collect";
        return {
          selectionRef: issueSelectionRef({
            kind: "search", userId: user.id,
            credentialId: args.credentialId,
            occupationId: args.occupationId,
            categoryId: args.categoryId ?? undefined,
            city: args.city, date: x.date,
            languageCode: x.language ?? args.languageCode,
            sessionId: collectedOnly ? undefined : x.sessionId,
            flow: "targeted", loadBalancer: true, collectedOnly,
            testCenterName: x.centreName,
            testCenterAddress: x.centreAddress,
            testCenterCity: x.city,
            availableSeats: x.availableSeats,
            centreName: x.centreName, time: x.time ?? undefined,
          }),
          centreName: x.centreName, centreAddress: x.centreAddress,
          city: x.city, date: x.date, time: x.time,
          availableSeats: x.availableSeats, language: x.language,
          collectedOnly, fresh: x.fresh,
        };
      };
      const allSessions = built.sessions.slice(0, 200).map(browserRow);
      return {
        sessions: filterCentreSessionsByDate(built.sessions, selectedDate).slice(0, 200).map(browserRow),
        allSessions,
        dates: built.dates.slice(0, 100),
        selectedDate,
        note: built.sessions.length
          ? `${built.sessions.length} centre session paoa geche. Date filter kore session select koro; Reserve er age live centre verify hobe, mismatch hole payment/credit katbe na.`
          : "Ei occupation + city te centre session paoa jai nai.",
      };
    },
  }),

  takamolCentreSearchOptions: defineAction({
    description:
      "Occupation + city options for the no-Qiwa-login Takamol Center centre search: occupations from the synced cache, learned verified sessions, and a static mapping fallback; Bangladesh cities plus DB cities. No Qiwa credential or call.",
    request: z.object({ token: z.string().min(1) }),
    response: z.object({
      occupations: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          categoryId: z.number().nullable(),
        }),
      ),
      cities: z.array(z.string()),
    }),
    async handler(ctx, args) {
      await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const cached = await db.select().from(schema.occupations);
      const learned = await db.select().from(schema.examSessions);
      const centres = await db.select().from(schema.testCenters);
      return {
        occupations: mergeCollectedOccupationOptions(mergeOccupationOptions(
          cached
            .filter((r) => r.paccId && r.name)
            .map((r) => ({
              id: r.paccId as string,
              name: r.name,
              categoryId: r.categoryId,
            })),
          learned.map((r) => ({
            occupationId: r.occupationId,
            categoryId: r.categoryId,
          })),
        )).slice(0, 500).map((o) => ({
          id: o.id, name: o.name, categoryId: o.categoryId,
        })),
        cities: mergeCityOptions([
          ...centres.map((c) => c.city),
          ...learned.map((r) => r.city),
        ]).slice(0, 100),
      };
    },
  }),

  takamolCentreSearch: defineAction({
    description:
      "No-Qiwa-login centre search for Takamol Center, t2hub style (user 2026-12-13 23:38 +06): occupation + date + city gives session cards (date, time, centre name, address, seats only when live-verified within 30 minutes, session id), exact date first, no ID login for the searcher. Reads verified DB sessions; on an exact-date miss, if the operator configured a reveal candidate (saved candidate without credit, confirmed once in Reschedule/Verified section), auto-runs the bounded multi-date scan with it (zero-credit checked, probe-block checked, probes released, shared probe budget/caps unchanged, no credit/card), then re-reads and shows sessions. Without a reveal candidate the note says to set one once; verified/imported sessions still show. Plus Qiwa public test_centers list fallback (name/address only). Older seat counts are hidden as stale/unknown; nothing invented.",
    request: z.object({
      token: z.string().min(1),
      occupationId: z.string().trim().min(1).max(50),
      categoryId: z.number().int(),
      city: z.string().trim().min(1).max(100),
      date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
    response: z.object({
      sessions: z.array(browserVerifiedCentreShape.extend({
        exactDate: z.boolean(),
        seatsLabel: z.string().nullable(),
      })),
      note: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const readRows = () =>
        paccoVerifiedCentreRows(db, {
          categoryId: args.categoryId,
          occupationId: args.occupationId,
          city: args.city,
        });
      let rows = await readRows();
      let { exact, nearby } = splitVerifiedByDate(rows, args.date);
      // Exact-date miss: auto-populate so occupation + city
      // just shows sessions with centre name and seats (user
      // 2026-12-13 23:46 +06). Configured reveal candidate is
      // preferred; otherwise auto-pick ANY saved Active
      // candidate of this operator with zero reservation credit
      // (balance checks bounded). Probes released, caps/block
      // unchanged, no credit/card. Searcher logs in with no
      // Qiwa ID.
      const revealId = await paccoRevealCandidateId(db, user.id);
      const revealConfigured = revealId !== null;
      let autoScanRan = false;
      let autoRevealUsed = false;
      let scanNote: string | null = null;
      if (exact.length === 0) {
        const guardKey = `${user.id}|${args.occupationId}|${args.city.trim().toLowerCase()}|${args.date}`;
        const lastScan = centreSearchScanLastRun.get(guardKey) ?? 0;
        if (Date.now() - lastScan < CENTER_FINDER_MIN_RERUN_MS) {
          scanNote =
            "Auto scan ran less than 5 minutes ago for this occupation/city/date — showing what it verified; search again after 5 minutes to scan more dates.";
        } else {
          try {
            const { pick, cred: pickedCred } =
              await paccoAutoPickRevealCandidate(db, user.id, {
                occupationId: args.occupationId,
                excludeCredentialId: null,
                categoryId: args.categoryId,
              });
            if (pick.kind !== "picked" || !pickedCred) {
              scanNote = autoRevealNoneNote(
                pick.kind === "picked" ? "unconfirmed" : pick.kind,
                pick.locked,
              );
            } else {
              const revealCred = pickedCred;
              autoScanRan = true;
              autoRevealUsed = pick.candidate.id !== revealId;
              const scan = await paccoVerifiedMultiDateScan(
                db,
                user.id,
                revealCred,
                null,
                {
                  credentialId: revealCred.id,
                  occupationId: args.occupationId,
                  categoryId: args.categoryId,
                  city: args.city,
                  date: args.date,
                },
              );
              // Guard only when the scan actually probed a date;
              // a scan that skipped everything must not block the
              // retry for 5 minutes.
              if (scan.scannedDates.length > 0)
                centreSearchScanLastRun.set(guardKey, Date.now());
              const who = pick.candidate.name
                ? ` (${pick.candidate.name})`
                : "";
              scanNote = `${autoRevealUsed ? "Auto reveal ran automatically" : "Auto scan ran"} on a saved candidate without credit${who}${pick.locked.length > 0 ? ` (locked candidate ${lockedCandidateNames(pick.locked)} skip kore rotate kora hoiche)` : ""} — probes released, no credit or card. ${scan.note}`;
              rows = await readRows();
              ({ exact, nearby } = splitVerifiedByDate(rows, args.date));
            }
          } catch (e) {
            scanNote = `Auto scan could not run (${e instanceof Error ? e.message : "unknown error"}) — showing verified/imported sessions and the public centre list.`;
          }
        }
      }
      // Public centre list: DB rows for the city + Qiwa public
      // endpoint (no token). Graceful failure — DB only.
      const dbCentres = (await db.select().from(schema.testCenters))
        .filter(
          (c) =>
            (c.city ?? "").trim().toLowerCase() ===
            args.city.trim().toLowerCase(),
        )
        .map((c) => ({ name: c.name, address: c.address, city: c.city }));
      let publicRows: ReturnType<typeof parsePublicTestCenters> = [];
      try {
        const r = await paccoCallApi(
          "GET",
          `/visitor_space/test_centers?country_id=78&city=${encodeURIComponent(args.city)}&per_page=100`,
          null,
          null,
          { retries: 0, timeoutMs: 15_000 },
        );
        if (r.status >= 200 && r.status < 300) {
          publicRows = parsePublicTestCenters(r.data, args.city);
        }
      } catch {
        publicRows = [];
      }
      const publicCentres = mergePublicCentres(dbCentres, publicRows);
      void publicCentres; void revealConfigured; void autoScanRan; void autoRevealUsed; void scanNote;
      return {
        sessions: toSessionCards([...exact, ...nearby], args.date)
          .slice(0, 100)
          .map((row) => ({
            ...browserVerifiedCentre(user.id, args, row),
            exactDate: row.exactDate,
            seatsLabel: row.seatsLabel,
          })),
        note: browserNote(centreSearchNote({
          exactCount: exact.length,
          nearbyCount: nearby.length,
          publicCount: publicCentres.length,
          date: args.date,
          city: args.city,
          revealConfigured,
          autoScanRan,
          autoRevealUsed,
        })) ?? "",
      };
    },
  }),


  centerFinderSessions: defineAction({
    description:
      "Read the per-combo result cache for one occupation + city + date; missing/stale results run the same rebuilt Pacco resolver as Live Search (shared DB, scanner backfill, batch probes in Pacco reveal phases with payment-detail centre reveal and confirmed cancel release). POST /payments creates a checkout object only to read detail; no card charge. Unconfirmed release blocks probing until cleanup.",
    request: z.object({ ...centerFinderRequestShape }),
    response: browserCentreFinderResultShape,
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoBookingCredential(ctx, user.id, args.credentialId);
      const db = ctx.db<typeof schema>();
      const rows = await centerFinderReadCache(db, user.id, args);
      const now = Date.now();
      const newest = rows.reduce((m, r) => Math.max(m, r.resolvedAt ?? 0), 0);
      const fresh =
        rows.length > 0 &&
        now - newest < CENTER_FINDER_STALE_MS &&
        !cachedSessionsNeedSeatRefresh(rows, now);
      if (fresh) {
        const cached = await centerFinderToResult(db, user.id, cred, args, rows, {
          stale: false,
          fixSearchRan: false,
          fixSearchSkipped: false,
          note: null,
        });
        await paccoMergeVerifiedIntoResult(db, user.id, args, cached);
        return browserCentreFinderResult(user.id, args, cached);
      }
      const key = centerFinderKey(user.id, args);
      const lastRun = centerFinderLastRun.get(key) ?? 0;
      if (now - lastRun < CENTER_FINDER_MIN_RERUN_MS) {
        const cached = await centerFinderToResult(db, user.id, cred, args, rows, {
          stale: rows.length > 0,
          fixSearchRan: false,
          fixSearchSkipped: true,
          note: "Live Search ran less than 5 minutes ago — showing the cached result.",
        });
        await paccoMergeVerifiedIntoResult(db, user.id, args, cached);
        return browserCentreFinderResult(user.id, args, cached);
      }
      try {
        return browserCentreFinderResult(
          user.id, args,
          await centerFinderRunFixSearch(db, user.id, cred, args),
        );
      } catch (e) {
        // A failed auto-run must not blank the page: return whatever
        // the cache holds (possibly nothing) with the real error as
        // the note, so the operator sees what happened.
        return browserCentreFinderResult(user.id, args, await centerFinderToResult(db, user.id, cred, args, rows, {
          stale: rows.length > 0,
          fixSearchRan: false,
          fixSearchSkipped: false,
          note:
            e instanceof Error ? e.message : "Live Search failed — try again.",
        }));
      }
    },
  }),


  adminCentreStoreStatus: defineAction({
    description: "Admin only: narrow admin backend centre store status — admin candidate selection, fresh/stale stored centre counters, loop state. Agents never see admin candidate IDs.",
    request: z.object({ token: z.string().min(1) }),
    response: adminStoreStatusShape,
    async handler(ctx, args) { const admin = await requireAdmin(ctx, args.token); return adminStoreStatusData(ctx.db<typeof schema>(), admin.id); },
  }),
  adminCentreStoreSetCandidates: defineAction({
    description: "Admin only: select which of the admin's own saved Qiwa candidates the backend centre store may use (credit-less rotation). IDs must belong to the admin.",
    request: z.object({ token: z.string().min(1), candidateRefs: z.array(z.string().trim().min(1).max(100)).max(30) }),
    response: adminStoreStatusShape,
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token); const db = ctx.db<typeof schema>();
      const own = await db.select().from(schema.qiwaCredentials).where(eq(schema.qiwaCredentials.userId, admin.id));
      const requested = args.candidateRefs.map((ref) =>
        resolveSelectionRef(ref, { userId: admin.id, kinds: ["candidate"] }).credentialId,
      );
      const valid = requested.filter((id): id is number =>
        id !== undefined && own.some(c => c.id === id && c.status === "Active" && Boolean(c.token)));
      await db.insert(schema.settings).values({ key: ADMIN_STORE_SETTING, value: JSON.stringify(valid) })
        .onConflictDoUpdate({ target: schema.settings.key, set: { value: JSON.stringify(valid) } });
      return adminStoreStatusData(db, admin.id);
    },
  }),
  adminCentreStorePrepare: defineAction({
    description: "Admin only: start background collect queue prepare in small batches (popular categories first, phase 1, then expand). Returns immediately with progress in status; Start Collect never waits on prepare. One available-dates fetch per category covers all cities, bounded concurrency/timeout/deadline, no probe/booking/payment/credit.",
    request: z.object({ token: z.string().min(1), scope: z.enum(["small", "all"]) }),
    response: z.object({ note: z.string(), queued: z.number(), combos: z.number(), waitMinutes: z.number(), preparing: z.boolean(), status: adminStoreStatusShape }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token); const db = ctx.db<typeof schema>();
      const r = adminStorePrepareQueue(db, admin.id, args.scope);
      return { note: browserNote(r.note) ?? "", queued: r.queued, combos: r.combos, waitMinutes: r.waitMinutes, preparing: r.preparing, status: await adminStoreStatusData(db, admin.id) };
    },
  }),
  adminCentreStoreRunOnce: defineAction({
    description: "Admin only: run ONE due collect combo (small phase first, then all occupation/city/date) on a rotated credit-less admin candidate; atomic claim, safe alongside parallel workers. Expected/saved/missing recorded; partial combo retries. No card, no payment, no credit.",
    request: z.object({ token: z.string().min(1) }),
    response: z.object({ note: z.string(), saved: z.number(), waitMinutes: z.number(), status: adminStoreStatusShape }),
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token); const db = ctx.db<typeof schema>();
      const r = await adminStoreRunOnce(db, admin.id);
      return { note: browserNote(r.note) ?? "", saved: r.saved, waitMinutes: r.waitMinutes, status: await adminStoreStatusData(db, admin.id) };
    },
  }),
  adminCentreStoreStart: defineAction({
    description: "Admin only: start/pause all-session collect (parallel worker per selected credit-less candidate, cap 30, atomic combo claim, per-worker lock/rate wait + pacing, missing retry). Pause stops new claims, in-flight combo finishes. Redeploy stops it; stale running rows resume on next start.",
    request: z.object({ token: z.string().min(1), running: z.boolean(), scope: z.enum(["small", "all"]).optional() }),
    response: adminStoreStatusShape,
    async handler(ctx, args) {
      const admin = await requireAdmin(ctx, args.token); const db = ctx.db<typeof schema>();
      if (args.scope) adminStoreState.scope = args.scope;
      if (args.running) {
        if (!adminStoreState.running) { adminStoreState.running = true; adminStoreStartWorkers(db, admin.id); }
      } else {
        // Pause all workers: generation bump + running=false stops
        // new claims; in-flight combos finish and record outcome.
        adminStoreState.running = false;
        adminStoreState.generation++;
        adminStoreState.lastNote = "Admin centre store pause kora hoiche.";
      }
      return adminStoreStatusData(db, admin.id);
    },
  }),

  loadedExamSessions: defineAction({
    description: "Agent Exam Booking loaded sessions: admin-loaded (source=admin_centre_store) rows for exact occupation + search city + date + exam-engine language, DB read only, no Qiwa call/booking/payment/credit. Loaded key is a VEO row key, never a Qiwa session id; selecting a loaded row must live-resolve on the agent candidate and match exact centre+time before Reserve Preview. Static pacc_collect rows never appear here. No backend candidate/token data is returned.",
    request: z.object({ token: z.string().min(1), occupationId: z.string().trim().min(1).max(50), categoryId: z.number().int(), city: z.string().trim().min(1).max(100), date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/), languageCode: examLanguageCode, credentialId: z.number().int().positive().optional() }),
    response: z.object({
      sessions: z.array(browserLoadedSessionShape),
      note: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const sessions = buildLoadedExamSessions(await loadedSessionRows(db), {
        occupationId: args.occupationId, categoryId: args.categoryId, city: args.city, date: args.date, languageCode: args.languageCode,
      }, Date.now(), paccoDhakaToday());
      return {
        sessions: sessions.slice(0, 100).map((r) => browserLoadedSession(user.id, r, args.credentialId)),
        note: sessions.length
          ? `Admin loaded ${sessions.length} session — select korle live verify hobe, exact centre+time match holei Reserve Preview.`
          : "Ei occupation/city/date/language e admin loaded session nai — live session diye booking hobe.",
      };
    },
  }),

  paccoRescheduleOwnSessions: defineAction({
    description: "Reschedule own system (2026-12-14): sessions date/city/language + centre options from live public test_centers and available_dates. No reveal candidate, no probe, no payment, no credit use on load. Reserve preview then booking complete applies credit and Qiwa verifies centre.",
    request: z.object({ token: z.string().min(1), credentialId: z.number().int().positive(), categoryId: z.number().int(), occupationId: z.string().trim().min(1).max(50), city: z.string().trim().min(1).max(100), date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/), languageCode: examLanguageCode, countryId: z.number().int().nullable().optional() }),
    response: z.object({
      sessions: z.array(z.object({ selectionRef: z.string(), date: z.string(), city: z.string(), languageCode: z.string(), time: z.string().nullable(), availableSeats: z.number().nullable(), centreName: z.string().nullable(), centreAddress: z.string().nullable() })),
      centreOptions: z.array(z.object({ name: z.string(), address: z.string().nullable(), city: z.string().nullable() })),
      note: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoBookingCredential(ctx, user.id, args.credentialId);
      const db = ctx.db<typeof schema>();
      const params: Record<string,string|number> = { category_id: args.categoryId, city: args.city, exam_date: args.date, methodology: "in_person" };
      if (args.countryId != null) params.country_id = args.countryId;
      const fetched = await paccoFetchSessionsResilient(cred.token as string, params, { maxPages: 2, maxSessions: 200, retryEmpty: true });
      const sessions = fetched.sessions.map(paccoSessionToOut).filter((x): x is PaccoSessionOut => x !== null);
      // Any live session read updates stored seats: a main-server
      // seat drop must replace the loaded count, not sit behind it.
      for (const raw of fetched.sessions) {
        const id = paccIdStr(raw.id);
        if (!id) continue;
        try {
          await paccoSaveSession(db, raw, id, args.occupationId, args.languageCode, null, args.categoryId, args.city);
        } catch {
          // Cache failure must not block the live list.
        }
      }
      let availableRows: LearnedCentreRow[] = [];
      try {
        const items = await paccoFetchAvailableDates(cred.token as string, buildAvailableDatesParams({ categoryId: args.categoryId, countryId: args.countryId ?? 78, date: args.date, today: new Date().toISOString().slice(0,10) }));
        availableRows = parseAvailableDatesCentres(items, { date: args.date, city: args.city, categoryId: args.categoryId, occupationId: args.occupationId }).rows;
      } catch { availableRows = []; }
      const dbCentres = (await db.select().from(schema.testCenters)).filter(c => (c.city ?? "").trim().toLowerCase() === args.city.trim().toLowerCase()).map(c => ({ name: c.name, address: c.address, city: c.city }));
      let publicRows: ReturnType<typeof parsePublicTestCenters> = [];
      try {
        const r = await paccoCallApi("GET", `/visitor_space/test_centers?country_id=${args.countryId ?? 78}&city=${encodeURIComponent(args.city)}&per_page=100`, null, null, { retries: 0, timeoutMs: 15_000 });
        if (r.status >= 200 && r.status < 300) publicRows = parsePublicTestCenters(r.data, args.city);
      } catch { publicRows = []; }
      for (const r of availableRows) {
        if (!r.learnable) continue;
        const numeric = /^\d+$/.test(r.sessionId);
        try {
          await paccoLearnCentreSession(db, {
            numericSessionId: numeric ? r.sessionId : null,
            placeholderToken: r.token ?? (numeric ? null : r.sessionId),
            centre: {
              id: r.centerId, name: r.centerName, address: r.centerAddress,
              city: r.centerCity, latitude: r.latitude, longitude: r.longitude,
            },
            coords: r.latitude !== null && r.longitude !== null
              ? { lat: r.latitude, lng: r.longitude }
              : null,
            categoryId: args.categoryId, occupationId: args.occupationId,
            city: args.city, date: r.date, time: r.time,
            seats: r.availableSeats, seatsLive: true, centreLive: true,
            languageCode: args.languageCode, source: r.source,
          });
        } catch {
          // Cache failure must not block the live list.
        }
      }
      const storedRows: LearnedCentreRow[] = filterAdminStoredCentres(await db.select().from(schema.examSessions), { occupationId: args.occupationId, categoryId: args.categoryId, city: args.city, date: args.date }, Date.now(), paccoDhakaToday()).map(r => ({ sessionId: r.session, token: null, learnable: true, centerId: null, centerName: r.testCenterName!, centerAddress: null, centerCity: r.searchCity ? null : r.city, date: r.date!, time: r.time, availableSeats: r.availableSeats, city: r.searchCity ?? r.city ?? args.city, categoryId: r.categoryId, occupationId: r.occupationId, latitude: null, longitude: null, source: ADMIN_CENTRE_STORE_SOURCE }));
      const built = buildRescheduleOwnSystem({ sessions, publicCentres: mergePublicCentres(dbCentres, publicRows), availableRows, storedRows, date: args.date, city: args.city, languageCode: args.languageCode });
      const note = storedRows.length
        ? `${built.note} Loaded centre row show hocche; credit katar age live centre verify hobe, mismatch hole credit katbe na.`
        : built.note;
      return {
        sessions: built.sessions.slice(0, 100).map((x) => ({
          selectionRef: issueSelectionRef({
            kind: "live", userId: user.id, credentialId: args.credentialId,
            occupationId: args.occupationId, categoryId: args.categoryId,
            city: args.city, date: x.date, languageCode: x.languageCode,
            sessionId: x.id, flow: "targeted", loadBalancer: true,
            countryId: args.countryId ?? null,
            testCenterName: x.centreName, testCenterAddress: x.centreAddress,
            testCenterCity: x.city, availableSeats: x.availableSeats,
          }),
          date: x.date, city: x.city, languageCode: x.languageCode,
          time: x.time, availableSeats: x.availableSeats,
          centreName: x.centreName, centreAddress: x.centreAddress,
        })),
        centreOptions: built.centreOptions.slice(0, 100).map((c) => ({
          name: c.name, address: c.address, city: c.city,
        })),
        note: browserNote(note) ?? "",
      };
    },
  }),

  paccoBookingResolveSessions: defineAction({
    description:
      "Resolve the picked date's sessions for Exam Booking through the same rebuilt Pacco centre/session core as Find Exam Center: shared DB, scanner backfill, batch probes in Pacco revealDateCenters phases (reserve all first, parallel payment-detail reveals, shared DB learning); probe reservations are kept as draft bookings with their checkout ready, and paccoBookingReserve adopts the chosen draft and cancels the rest, so the pending checkout lock never blocks Reserve. POST /payments creates a checkout object only to read detail; no card charge. Unresolved/credit-centre-unknown rows re-check the verified DB before serving (exact session/token merge); in credit context the exact Exam Booking resolver runs directly on the selected date on an auto-picked saved zero-credit candidate (5-minute guard) (configured preferred, credit credential excluded, probes released, no credit/card), then merges again — honest note when no zero-credit candidate is saved.",
    request: z.object({
      token: tokenArg,
      credentialId: z.coerce.number().int().positive(),
      categoryId: z.coerce.number().int(),
      occupationId: z.union([z.string(), z.number()]).transform((v) => String(v).trim()).pipe(z.string().min(1).max(50)),
      city: z.string().trim().min(1).max(100),
      date: z
        .string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
      languageCode: examLanguageCode.optional(),
      countryId: z.coerce.number().int().nullable().optional(),
      // Zip reschedule "Scan All Sessions (Reveal All Centers)":
      // operator-forced reveal of every session centre for the date.
      // Bypasses only the 5-minute rerun/reveal guards; probe caps,
      // probe block, rate-limit stops and credit rules unchanged.
      forceScanAll: z.boolean().optional(),
      loadedRef: z.string().trim().min(1).max(100).optional(),
    }),
    response: z.object({
      sessions: z.array(browserSessionShape),
      resolvedCount: z.number(),
      unresolvedCount: z.number(),
      note: z.string().nullable(),
      probeBlocked: z.boolean(),
      probeUnknown: z.boolean(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      if (args.loadedRef) {
        const loaded = resolveSelectionRef(args.loadedRef, {
          userId: user.id, kinds: ["loaded"],
        });
        if (
          (loaded.credentialId !== undefined && loaded.credentialId !== args.credentialId) ||
          (loaded.occupationId !== undefined && loaded.occupationId !== args.occupationId) ||
          (loaded.categoryId !== undefined && loaded.categoryId !== args.categoryId) ||
          (loaded.city !== undefined && loaded.city !== args.city) ||
          (loaded.date !== undefined && loaded.date !== args.date) ||
          (loaded.languageCode !== undefined && loaded.languageCode !== args.languageCode)
        ) {
          throw new Error("This loaded session does not match the current booking search. Search the sessions again.");
        }
      }
      const cred = await paccoBookingCredential(ctx, user.id, args.credentialId);
      const db = ctx.db<typeof schema>();
      const finderArgs: CenterFinderArgs = {
        credentialId: args.credentialId,
        categoryId: args.categoryId,
        occupationId: args.occupationId,
        city: args.city,
        date: args.date,
        countryId: args.countryId ?? null,
        languageCode: args.languageCode ?? null,
        keepProbeDrafts: true,
        refreshSeats: args.forceScanAll === true,
      };
      const rows = await centerFinderReadCache(db, user.id, finderArgs);
      const newest = rows.reduce((m, r) => Math.max(m, r.resolvedAt ?? 0), 0);
      const fresh =
        rows.length > 0 &&
        Date.now() - newest < CENTER_FINDER_STALE_MS &&
        !cachedSessionsNeedSeatRefresh(rows, Date.now());
      // Cache-served resolution creates no drafts (e.g. centre was
      // learned by a Find Exam Center search whose probes were
      // cancelled). Reserve can only adopt a kept draft, so when a
      // resolved session has none, run the resolver anyway — its
      // draft-ensuring probes create adoptable drafts, subject to
      // the probe block and caps inside.
      const drafts = await paccoDraftRowsForCombo(
        db,
        user.id,
        cred.id,
        args.date,
        args.city,
      );
      const draftSessionIds = new Set(
        drafts.map((d) => d.examSession).filter(Boolean),
      );
      const missingDrafts = rows.some(
        (r) => r.resolved && !draftSessionIds.has(r.sessionId),
      );
      // A cached run that left sessions Not resolved must never be
      // served as fresh for the whole 3h stale window: the usual
      // cause is transient (pending-checkout lock, rate limit,
      // probe guard), and serving it silently kept centres from
      // ever coming back in reschedule rebook (live 2026-12-13
      // 21:29, Load and Unload Worker/Dhaka/2026-12-28 — a combo
      // that resolved earlier the same day). Unresolved rows
      // re-run the resolver, still subject to the 5-minute rerun
      // guard below.
      // Credit-centre-unknown rows do not re-probe on this account
      // (Qiwa keeps refusing the payment reveal while credit
      // exists; re-probing only piles up drafts), and the kept
      // draft stays adoptable in credit rebook. They are NOT a
      // stable end state for display, though: below, every serve
      // re-checks the verified DB (a centre learned later by an
      // auto reveal scan / booking search / import must show), and
      // in credit context a bounded auto reveal scan on an
      // auto-picked zero-credit candidate runs when still unknown.
      const hasUnresolved = rows.some(
        (r) => !r.resolved && r.source !== "credit_centre_unknown",
      );
      let result: z.infer<typeof centerFinderResultShape>;
      // Credit-safe skip must not apply to a zero-credit booking
      // credential: cached credit_centre_unknown rows may predate
      // the credit being spent. Only when the skip would apply do
      // we read the balance once; a confirmed 0 lifts the skip so
      // the zip order (probe reserve all -> payment reveal ->
      // merge) runs on this credential. Unknown balance keeps
      // the skip (conservative; auto reveal below still applies).
      const skipRows = rows.map((r) => ({
        resolved: Boolean(r.resolved),
        source: r.source,
      }));
      let skipCreditResolver = shouldSkipCreditResolver({
        rows: skipRows,
        hasDraft: drafts.length > 0,
        forceScanAll: args.forceScanAll === true,
      });
      if (skipCreditResolver) {
        const balance = await paccoReservationCredits(
          cred.token as string,
          args.occupationId,
        );
        skipCreditResolver = shouldSkipCreditResolver({
          rows: skipRows,
          hasDraft: drafts.length > 0,
          forceScanAll: args.forceScanAll === true,
          knownCredits: balance.credits,
        });
      }
      if ((fresh && !missingDrafts && !hasUnresolved && !args.forceScanAll) || skipCreditResolver) {
        result = await centerFinderToResult(db, user.id, cred, finderArgs, rows, {
          stale: false,
          fixSearchRan: false,
          fixSearchSkipped: false,
          note: null,
        });
      } else {
        const key = centerFinderKey(user.id, finderArgs);
        const lastRun = centerFinderLastRun.get(key) ?? 0;
        if (
          !args.forceScanAll &&
          !missingDrafts &&
          rows.length > 0 &&
          Date.now() - lastRun < CENTER_FINDER_MIN_RERUN_MS
        ) {
          result = await centerFinderToResult(db, user.id, cred, finderArgs, rows, {
            stale: rows.length > 0,
            fixSearchRan: false,
            fixSearchSkipped: true,
            note: hasUnresolved
              ? "Session resolution ran less than 5 minutes ago and centres are still Not resolved — showing the cached result. Search again after 5 minutes and VEO will probe again (a pending Qiwa checkout lock or rate limit may need that time to clear)."
              : "Session resolution ran less than 5 minutes ago — showing the cached result.",
          });
        } else {
          try {
            result = await centerFinderRunFixSearch(
              db,
              user.id,
              cred,
              finderArgs,
            );
          } catch (e) {
            result = await centerFinderToResult(db, user.id, cred, finderArgs, rows, {
              stale: rows.length > 0,
              fixSearchRan: false,
              fixSearchSkipped: false,
              note:
                e instanceof Error
                  ? e.message
                  : "Session resolution failed — try again.",
            });
          }
        }
      }
      // Cache recheck + credit auto reveal (2026-12-14). Whatever
      // path produced `result` (fresh cache, 5-minute guard cache,
      // resolver, error cache), unresolved / credit_centre_unknown
      // rows first re-check the verified DB; learned centres merge
      // onto the session rows (exact session/token only). If still unresolved in credit
      // context, run the exact Exam Booking resolver directly
      // on the selected date on an auto-picked saved zero-credit
      // candidate (configured preferred, this credential excluded;
      // probes released, shared caps/block unchanged, no credit or
      // card), then merge again. Guarded to once per combo per 5
      // minutes so Load Sessions cannot loop probes; the scan's own
      // per-date guards also apply. Normal zero-credit Exam Booking
      // resolution never probes another candidate.
      const extraNotes: string[] = [];
      let centreBlocker: ReturnType<typeof classifyCentreBlocker> = "unknown";
      let ownCheckoutLock = false;
      let centreWait = 0;
      let revealName: string | null = null;
      let mergeInfo = await paccoMergeVerifiedIntoResult(
        db,
        user.id,
        finderArgs,
        result,
      );
      if (mergeInfo.mergedCount > 0) {
        extraNotes.push(
          `${mergeInfo.mergedCount} session centre(s) shown from the verified database (learned by an earlier real Qiwa reveal) — no new probe was needed for those.`,
        );
      }
      if (result.sessions.some((r) => !r.resolved)) {
        const hasCreditUnknown = result.sessions.some(
          (r) => !r.resolved && r.source === "credit_centre_unknown",
        );
        const credits = hasCreditUnknown
          ? null
          : (
              await paccoReservationCredits(
                cred.token as string,
                args.occupationId,
              )
            ).credits;
        if (
          shouldAutoRevealOnLoadSessions({
            sessions: result.sessions,
            credits,
          })
        ) {
          const guardKey = [
            user.id,
            cred.id,
            args.categoryId,
            args.occupationId,
            (args.languageCode ?? "").trim().toLowerCase(),
            args.city.trim().toLowerCase(),
            args.date,
          ].join("|");
          const lastReveal = rescheduleRevealScanLastRun.get(guardKey) ?? 0;
          if (!args.forceScanAll && Date.now() - lastReveal < CENTER_FINDER_MIN_RERUN_MS) {
            centreBlocker = "guard_wait";
            centreWait = revealWaitMinutes(lastReveal + CENTER_FINDER_MIN_RERUN_MS, Date.now());
            extraNotes.push(
              "Auto centre reveal ran less than 5 minutes ago for this occupation/city/date — showing what it verified in the session rows; Load Sessions again after 5 minutes to reveal more. No credit was used.",
            );
          } else {
            try {
              const { pick, cred: pickedCred } =
                await paccoAutoPickRevealCandidate(db, user.id, {
                  occupationId: args.occupationId,
                  excludeCredentialId: cred.id,
                  categoryId: args.categoryId,
                });
              if (pick.kind !== "picked" || !pickedCred) {
                if (pick.kind === "all_locked") {
                  centreBlocker = "checkout_lock";
                  centreWait = lockedWaitMinutes(pick.locked);
                  revealName = lockedCandidateNames(pick.locked) || null;
                } else {
                  centreBlocker = classifyCentreBlocker({ pickKind: pick.kind });
                }
                extraNotes.push(
                  rescheduleAutoRevealNoneNote(
                    pick.kind === "picked" ? "unconfirmed" : pick.kind,
                    pick.locked,
                  ),
                );
              } else {
                revealName = pick.candidate.name ?? null;
                // Aligned with Exam Booking (2026-12-14 02:16):
                // run the exact Exam Booking resolver directly on
                // the selected occupation/city/date/language, on
                // the zero-credit candidate (credit credential
                // excluded). No multi-date scan branches between
                // the click and the reveal.
                const revealResult = await centerFinderRunFixSearch(
                  db,
                  user.id,
                  pickedCred,
                  alignedRevealFinderArgs({
                    revealCredentialId: pickedCred.id,
                    categoryId: args.categoryId,
                    occupationId: args.occupationId,
                    city: args.city,
                    date: args.date,
                    countryId: args.countryId ?? null,
                    languageCode: args.languageCode ?? null,
                  }),
                );
                rescheduleRevealScanLastRun.set(guardKey, Date.now());
                const revealNote = revealResult.note ?? "";
                if (
                  revealNote.includes(
                    "Centre reveal created a Qiwa payment checkout",
                  ) ||
                  /HTTP 429\b/.test(revealNote) ||
                  (revealNote.includes("pending") &&
                    (revealNote.includes("checkout") ||
                      revealNote.includes("locks this category")))
                ) {
                  revealCheckoutLockUntil.set(
                    revealLockKey(user.id, pickedCred.id, args.categoryId),
                    Date.now() + 10 * 60 * 1000,
                  );
                }
                centreWait = revealWaitMinutes(
                  revealCheckoutLockUntil.get(revealLockKey(user.id, pickedCred.id, args.categoryId)),
                  Date.now(),
                );
                centreBlocker = classifyCentreBlocker({
                  note: revealNote,
                  lockWaitMinutes: centreWait,
                });
                const who = pick.candidate.name
                  ? ` (${pick.candidate.name})`
                  : "";
                extraNotes.push(
                  `${args.forceScanAll ? "Scan All Sessions reveal ran" : "Auto centre reveal ran"} with the Exam Booking centre resolver on a saved candidate without credit${who}${pick.locked.length > 0 ? ` (locked candidate ${lockedCandidateNames(pick.locked)} skip kore rotate kora hoiche)` : ""} — probe reservations released, centres learned into the verified database, no credit or card used on either account. ${revealNote}`,
                );
                mergeInfo = await paccoMergeVerifiedIntoResult(
                  db,
                  user.id,
                  finderArgs,
                  result,
                );
                if (mergeInfo.mergedCount > 0) {
                  extraNotes.push(
                    `${mergeInfo.mergedCount} session centre(s) now shown from the verified database after the auto reveal.`,
                  );
                }
              }
            } catch (e) {
              extraNotes.push(
                `Auto centre reveal could not run (${e instanceof Error ? e.message : "unknown error"}) — sessions and verified centres already learned are shown; no credit was used.`,
              );
            }
          }
        }
      }
      if (
        result.sessions.some((r) => !r.resolved) &&
        mergeInfo.exactDateVerifiedCount > 0
      ) {
        extraNotes.push(
          `${mergeInfo.exactDateVerifiedCount} verified centre(s) for ${args.date} in ${args.city} are learned for this date; only exact session matches show a centre, any remaining session row stays Not resolved until its own centre is learned. Select a session with a centre to preview it before credit is applied.`,
        );
      }
      if (extraNotes.length > 0) {
        result.note = [result.note, ...extraNotes]
          .filter(Boolean)
          .join(" ");
      }
      // Honest lock banner for the booking credential itself
      // (live 2026-12-14 13:46 +06): when this credential's probe
      // answered HTTP 422 pending-transaction and no auto-reveal
      // blocker was set, the banner must name the ~8-10 minute
      // pending-checkout wait — not a generic "centre ashe nai"
      // and not reveal candidates. Guard-cache / rate-limit notes
      // classify the same way.
      if (
        centreBlocker === "unknown" &&
        result.sessions.some((r) => !r.resolved)
      ) {
        const ownBlocker = classifyCentreBlocker({ note: result.note });
        if (ownBlocker !== "unknown") {
          centreBlocker = ownBlocker;
          ownCheckoutLock =
            ownBlocker === "checkout_lock" &&
            isPendingCheckoutLockNote(result.note);
          if (ownCheckoutLock && centreWait === 0) centreWait = 10;
        }
      }
      void centreBlocker; void centreWait; void revealName; void ownCheckoutLock;
      return {
        sessions: result.sessions.slice(0, 100).map((r) =>
          browserLiveSession(user.id, args, {
            id: r.sessionId, startAt: r.startAt, time: r.examTime,
            date: args.date, durationMinutes: null, durationRaw: null,
            availableSeats: r.availableSeats, testCenterId: r.centerId,
            testCenterName: r.centerName, testCenterAddress: r.centerAddress,
            testCenterCity: r.centerCity, siteId: r.centerId,
            startDateTime: null, resolved: r.resolved, source: r.source,
          }, "targeted", null, result.loadBalancer),
        ),
        resolvedCount: result.resolvedCount,
        unresolvedCount: result.unresolvedCount,
        note: browserNote(result.note),
        probeBlocked: result.probeBlock !== null,
        probeUnknown: result.probeBlock?.reservationId === "unknown",
      };
    },
  }),

  paccoProbeCleanup: defineAction({
    description:
      "Operator-triggered cleanup of a probe reservation that could not be confirmed released (or an unpaid reservation the pre-probe guard surfaced): POSTs Qiwa's official /cancel for that reservation on the operator's own saved credential, DELETE only as fallback on 403/404/422. The probe block clears only when release is confirmed (cancel 2xx or a reservations-list check showing it gone/cancelled); failure keeps the block and returns Qiwa's status/message. Never fires automatically.",
    request: z.object({
      token: tokenArg,
      credentialId: z.number().int().positive(),
    }),
    response: z.object({
      released: z.boolean(),
      message: z.string(),
      probeBlocked: z.boolean(),
      probeUnknown: z.boolean(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoBookingCredential(ctx, user.id, args.credentialId);
      const db = ctx.db<typeof schema>();
      const block = await probeBlockActiveRow(db, user.id, cred.id);
      if (!block || block.reservationId === "unknown") {
        return {
          released: false,
          message: block
            ? "The held reservation could not be identified automatically. Cancel it on Qiwa, then confirm here."
            : "No probe block is active for this Qiwa account.",
          probeBlocked: block !== null,
          probeUnknown: block?.reservationId === "unknown",
        };
      }
      const rel = await paccoReleaseProbeReservation(
        cred.token as string,
        block.reservationId,
      );
      if (rel.released) {
        await probeBlockClear(db, block.id, "cleanup_cancel");
        centerFinderClearRerunGuards(user.id, cred.id);
      }
      const probeBlock = await probeBlockCheck(db, user.id, cred);
      return {
        released: rel.released,
        message: rel.released
          ? "The held reservation was released on Qiwa. Probing is unblocked for this account."
          : "The held reservation could not be confirmed released — the probe block stays.",
        probeBlocked: probeBlock !== null,
        probeUnknown: probeBlock?.reservationId === "unknown",
      };
    },
  }),

  paccoProbeConfirmCleanup: defineAction({
    description:
      "Operator confirms they cancelled the blocked probe reservation on Qiwa themselves; clears the per-credential probe block on their word. Explicit UI action only — never automatic. Makes no Qiwa call.",
    request: z.object({
      token: tokenArg,
      credentialId: z.number().int().positive(),
    }),
    response: z.object({
      cleared: z.boolean(),
      message: z.string(),
      probeBlocked: z.boolean(),
      probeUnknown: z.boolean(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoBookingCredential(ctx, user.id, args.credentialId);
      const db = ctx.db<typeof schema>();
      const block = await probeBlockActiveRow(db, user.id, cred.id);
      if (!block) {
        return {
          cleared: false,
          message: "No probe block is active for this Qiwa account.",
          probeBlocked: false,
          probeUnknown: false,
        };
      }
      await probeBlockClear(db, block.id, "operator_confirmed");
      centerFinderClearRerunGuards(user.id, cred.id);
      return {
        cleared: true,
        message: "Probe block cleared on your confirmation. Probing is unblocked for this account.",
        probeBlocked: false,
        probeUnknown: false,
      };
    },
  }),

  paccoBookingLanguages: defineAction({
    description:
      "Exam languages for one occupation category. Live-shaped first: the live site's language list IS the occupation category's prometric_codes (BookingAppointment.getLanguagesList) — the `code` (e.g. CDBB for Bengali) is what the Prometric sites call and the reservation POST send as language_code, not the ISO code (bn). Pacco's own booking logs prove it: Musaned bookings were sent with exam_language 'CDBB' and stored as language_code 'bn'. Falls back to VEO's occupation_languages table, like Pacco's getExamLanguagesFromCategory, and to the usual Qiwa defaults when the table is empty.",
    request: z.object({
      token: tokenArg,
      categoryId: z.number().int(),
      credentialId: z.number().int().positive(),
      // PACC occupation id (e.g. "2151") — the detail endpoint returns
      // the nested category with its prometric_codes.
      occupationId: z.string().trim().min(1).max(50).optional(),
      countryId: z.number().int().nullable().optional(),
    }),
    response: z.object({
      languages: z.array(
        z.object({ code: z.string(), name: z.string() }),
      ),
      codesUnverified: z.boolean(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      // Live-shaped languages from the occupation detail
      // (GET /individual_labor_space/occupations/{id}, live
      // getOccupationByIdForLabor): the nested category's
      // prometric_codes, filtered by the country's targeted flag
      // (non_targeted === !targeted), exactly like the live site.
      if (args.occupationId) {
        try {
          const cred = await paccoBookingCredential(
            ctx,
            user.id,
            args.credentialId,
          );
          const r = await paccoCallApi(
            "GET",
            `/individual_labor_space/occupations/${encodeURIComponent(args.occupationId)}`,
            null,
            cred.token as string,
          );
          if (r.status >= 200 && r.status < 300) {
            const data = paccObj(r.data) ?? {};
            const occ =
              paccObj(data.occupation) ?? paccObj(data.data) ?? data;
            const cat = paccObj(occ?.category);
            // Primary source, Pacco PaccCatalogService exactly:
            // category.exam_engine_codes through
            // extractInPersonLanguages (strict in_person, targeted
            // + primary exam_engine preferred). These are the
            // codes reservation create accepts as language_code.
            // Reading prometric_codes first (the previous VEO
            // order) could pick an entry Qiwa has not registered
            // as an exam-engine code for the category — live
            // 2026-12-13 Water Tanks Cleaner/Bengali probe create
            // answered 422 "Exam engine code not found".
            const engineLangs = paccExtractInPersonLanguages(
              cat?.exam_engine_codes,
              paccStr(cat?.exam_engine),
            );
            if (engineLangs.length > 0) {
              return {
                languages: engineLangs.map((l) => ({
                  code: l.code,
                  name: l.name,
                })),
                codesUnverified: false,
              };
            }
            // Fallback: the live site's prometric_codes list
            // (BookingAppointment.getLanguagesList), filtered by
            // the country's targeted flag. For working occupations
            // these codes match the exam-engine codes (LOABB,
            // OFFBB); only used when the category carries no
            // in-person exam-engine codes at all.
            type LangCode = {
              code: string;
              languageCode: string;
              name: string;
              nonTargeted: boolean;
              methodology: string | null;
            };
            const codes: LangCode[] = [];
            const seenCode = new Set<string>();
            for (const c of paccArr(cat?.prometric_codes)) {
              const o = paccObj(c);
              if (!o) continue;
              const code = paccStr(o.code);
              const languageCode = paccStr(o.language_code);
              const name =
                paccStr(o.english_name) ??
                paccStr(o.arabic_name) ??
                languageCode;
              if (!code || !name || seenCode.has(code)) continue;
              seenCode.add(code);
              codes.push({
                code,
                languageCode: languageCode ?? code,
                name,
                nonTargeted: o.non_targeted === true,
                methodology: paccStr(o.methodology)?.toLowerCase() ?? null,
              });
            }
            const inPerson = codes.filter(
              (c) => c.methodology === null || c.methodology === "in_person",
            );
            const pool0 = inPerson.length > 0 ? inPerson : codes;
            if (pool0.length > 0) {
              let targeted: boolean | null = null;
              if (
                args.countryId !== null &&
                args.countryId !== undefined
              ) {
                const country = await paccoFetchCountry(
                  cred.token as string,
                  args.countryId,
                );
                targeted = country?.targeted ?? null;
              }
              let picked = pool0;
              if (targeted === true)
                picked = pool0.filter((c) => !c.nonTargeted);
              else if (targeted === false)
                picked = pool0.filter((c) => c.nonTargeted);
              if (picked.length === 0) picked = pool0;
              // One option per language; when the targeted flag is
              // unknown, prefer the targeted variant first.
              const byLang = new Map<string, PaccExamLanguage>();
              for (const c of [...picked].sort(
                (a, b) => Number(a.nonTargeted) - Number(b.nonTargeted),
              )) {
                const lc = c.languageCode.toLowerCase();
                if (!byLang.has(lc)) {
                  byLang.set(lc, {
                    code: c.code,
                    languageCode: lc,
                    name: c.name,
                  });
                }
              }
              const languages = paccSortExamLanguages([
                ...byLang.values(),
              ]).map((l) => ({ code: l.code, name: l.name }));
              if (languages.length > 0) {
                return {
                  languages,
                  codesUnverified: false,
                };
              }
            }
          }
        } catch {
          // Fall through to the table/defaults below.
        }
      }
      const rows = await db
        .select()
        .from(schema.occupationLanguages)
        .where(
          and(
            eq(schema.occupationLanguages.categoryId, args.categoryId),
            eq(schema.occupationLanguages.isActive, 1),
          ),
        )
        .orderBy(schema.occupationLanguages.languageName);
      if (rows.length > 0) {
        return {
          languages: paccSortExamLanguages(
            rows
              .map((r) => ({
                code: r.prometricCode ?? r.languageCode ?? "",
                languageCode: (r.languageCode ?? "").toLowerCase(),
                name: r.languageName ?? "",
              }))
              .filter((l) => l.code && l.name),
          ).map((l) => ({ code: l.code, name: l.name })),
          codesUnverified: false,
        };
      }
      return {
        languages: [
          { code: "en", name: "English" },
          { code: "bn", name: "Bengali" },
          { code: "hi", name: "Hindi" },
          { code: "ur", name: "Urdu" },
        ],
        codesUnverified: true,
      };
    },
  }),

  paccoBookingReserve: defineAction({
    description:
      "Operator-confirmed real booking only. Load-balancer flow follows Pacco bookVerifiedSession/bookSingleSession: verified numeric DB sessions first GET exam_sessions/{numericId} for a fresh token; reservation POST body is {exam_session_id, language_code, methodology:'in_person', credential_id, occupation_id}; centre order is create response -> DB by numeric session -> exact DB/coordinates/single-centre city -> POST /payments + GET payment detail when still unknown, then shared DB learning. POST /payments creates a checkout object only; no card is entered or charged here. Non-load-balancer flows keep their live-site holds. Reservation POST is never retried after a lost connection; local-save failure releases via POST /cancel first and surfaces unconfirmed release.",
    request: z.object({
      token: tokenArg,
      selectionRef: z.string().trim().min(1).max(100),
      credentialId: z.number().int().positive(),
      languageCode: examLanguageCode,
      balanceFlow: z.enum(["booking", "reschedule"]).default("booking"),
    }),
    response: z.object({
      ok: z.literal(true),
      alreadyBooked: z.boolean(),
      booking: paccoBookingShape,
    }),
    async handler(ctx, requestArgs) {
      const user = await requireUser(ctx, requestArgs.token);
      const selection = resolveSelectionRef(requestArgs.selectionRef, {
        userId: user.id, kinds: ["live", "verified", "search"],
      });
      if (selection.collectedOnly || !selection.sessionId) {
        throw new Error("Collected session — age live verify koro, tarpor live session select kore Reserve koro. Booking/payment/credit hoi nai.");
      }
      if (
        selection.credentialId !== undefined &&
        selection.credentialId !== requestArgs.credentialId
      ) {
        throw new Error("This session selection belongs to another candidate. Search the sessions again for this candidate.");
      }
      if (
        selection.languageCode !== undefined &&
        selection.languageCode !== requestArgs.languageCode
      ) {
        throw new Error("This session selection belongs to another language. Search the sessions again.");
      }
      if (!selection.occupationId || selection.categoryId === undefined || !selection.city || !selection.date) {
        throw new Error("This session selection expired. Search the sessions again and select a fresh session.");
      }
      const args = {
        credentialId: requestArgs.credentialId,
        occupationId: selection.occupationId,
        categoryId: selection.categoryId,
        city: selection.city,
        date: selection.date,
        sessionId: selection.sessionId,
        languageCode: requestArgs.languageCode,
        flow: selection.flow,
        examId: selection.examId ?? null,
        siteId: selection.siteId ?? null,
        siteCity: selection.siteCity ?? null,
        durationRaw: selection.durationRaw ?? null,
        startAt: selection.startAt ?? null,
        countryId: selection.countryId ?? null,
        testCenterName: selection.testCenterName ?? null,
        testCenterAddress: selection.testCenterAddress ?? null,
        testCenterCity: selection.testCenterCity ?? null,
        availableSeats: selection.availableSeats ?? null,
        loadBalancer: selection.loadBalancer ?? false,
      };
      const cred = await paccoBookingCredential(ctx, user.id, args.credentialId);
      const token = cred.token as string;
      const db = ctx.db<typeof schema>();

      // Already booked? (Pacco bookSingleSession step 3). Scoped to
      // this credential + date: a placeholder token must never match
      // a booking from another date/account.
      const existing = await db
        .select()
        .from(schema.examBookings)
        .where(
          and(
            eq(schema.examBookings.veoUserId, user.id),
            eq(schema.examBookings.credentialId, cred.id),
            eq(schema.examBookings.examSession, args.sessionId),
            eq(schema.examBookings.availableDate, args.date),
          ),
        )
        .orderBy(desc(schema.examBookings.id))
        .limit(1);
      const live = existing[0];
      // Selected-centre gate on every Reserve path: an existing /
      // adopted / fresh booking at another (or unnamed) centre
      // must never silently proceed to payment/credit/charge.
      const assertSelectedCentre = (actual: string | null | undefined, reservationId?: string | null) => {
        if (centreSelectionMismatch(args.testCenterName, actual)) {
          throw new Error(
            `Centre mismatch — selected ${args.testCenterName}, but Qiwa assigned ${actual?.trim() ? actual : "no centre name"}${reservationId ? ` (reservation ${reservationId})` : ""}. Payment/credit hoi nai. Search again and select the exact centre.`,
          );
        }
      };
      if (live && (live.paymentStatus === "paid" || live.paymentStatus === "pending")) {
        assertSelectedCentre(live.testCenterName, live.bookingId);
      }
      if (live && live.paymentStatus === "paid") {
        // Already confirmed: deduct once under the row's flow
        // (no gate block — the slip already exists).
        await chargeBookingBalance(db, user, live.bookingId, bookingFlowOf(live));
        await logPaymentSuccess(db, user.id, live);
        return {
          ok: true as const,
          alreadyBooked: true,
          booking: (markSelectionRefUsed(requestArgs.selectionRef), await paccoBookingPublic(db, live)),
        };
      }
      // Balance gate (server-side): no Reserve/pending continuation
      // while the agent/sub-agent balance is below the SVP
      // Reservation price. Nothing is reserved or charged here.
      await assertBookingBalance(db, user, requestArgs.balanceFlow);
      if (live && live.paymentStatus === "pending") {
        const updated = await db
          .update(schema.examBookings)
          .set({ balanceFlow: requestArgs.balanceFlow })
          .where(eq(schema.examBookings.id, live.id))
          .returning();
        return {
          ok: true as const,
          alreadyBooked: true,
          booking: (markSelectionRefUsed(requestArgs.selectionRef), await paccoBookingPublic(db, updated[0] ?? live)),
        };
      }

      // Draft adoption (Pacco revealDateCenters + keepOneCancelRest):
      // resolution already reserved this session and created its
      // payment checkout, which stays pending ~8-10 min and locks
      // the category — a fresh reservation POST would answer 422
      // pending-transaction (proven live 2026-12-13). Reserve keeps
      // the draft, reuses its checkout, cancels the other drafts.
      // Diagnostics ride into any failure note so the next live run
      // identifies the exact branch (2026-12-13 16:07 adoption did
      // not happen and the note could not say why).
      const adoptDiag = {
        draftFound: false,
        draftCheckout: false,
        otherDrafts: 0,
        listStatus: null as number | null,
        itemFound: false,
        itemGone: false,
        itemPaid: false,
        listSize: 0,
        listComplete: false,
        verifySource: "none",
        paymentFound: false,
        paymentState: "not checked",
      };
      const draftQuery = (sessionKey: string) =>
        db
          .select()
          .from(schema.examBookings)
          .where(
            and(
              eq(schema.examBookings.veoUserId, user.id),
              eq(schema.examBookings.credentialId, cred.id),
              eq(schema.examBookings.examSession, sessionKey),
              eq(schema.examBookings.paymentStatus, "draft"),
              eq(schema.examBookings.availableDate, args.date),
            ),
          )
          .orderBy(desc(schema.examBookings.id))
          .limit(1);
      let draft = (await draftQuery(args.sessionId))[0];
      if (!draft) {
        // Session id form mismatch: draft keyed by placeholder token
        // while the client sent the verified numeric id (or the
        // reverse). Map through the shared exam_sessions learning.
        const mappedAll = await db
          .select()
          .from(schema.examSessions)
          .where(
            /^\d+$/.test(args.sessionId)
              ? eq(schema.examSessions.session, args.sessionId)
              : eq(schema.examSessions.token, args.sessionId),
          );
        // Alt-key mapping must be exact combo + unambiguous +
        // centre-consistent; a token reused across rows must not
        // adopt another session's draft/centre.
        const mapped = mappedAll.filter(
          (r) =>
            r.date === args.date &&
            (r.categoryId === null || r.categoryId === args.categoryId) &&
            (!r.occupationId || r.occupationId === args.occupationId) &&
            !centreSelectionMismatch(args.testCenterName, r.testCenterName),
        );
        const altKeys = new Set(
          mapped
            .map((r) => (/^\d+$/.test(args.sessionId) ? r.token : r.session))
            .filter((k): k is string => Boolean(k)),
        );
        const altKey = altKeys.size === 1 ? [...altKeys][0] : null;
        if (altKey && altKey !== args.sessionId) {
          draft = (await draftQuery(altKey))[0];
        }
      }
      const comboDrafts = await paccoDraftRowsForCombo(
        db,
        user.id,
        cred.id,
        args.date,
        args.city,
      );
      adoptDiag.otherDrafts = comboDrafts.filter(
        (d) => d.id !== draft?.id,
      ).length;
      if (draft?.bookingId) {
        adoptDiag.draftFound = true;
        adoptDiag.draftCheckout = paccoValidCheckoutId(draft.checkoutId);
        const list = await paccoFetchReservationsList(token);
        adoptDiag.listStatus = list.status;
        adoptDiag.listSize = list.items.length;
        adoptDiag.listComplete = list.complete;
        const item = list.items.find(
          (i) => paccoReservationItemId(i) === draft.bookingId,
        );
        adoptDiag.itemFound = item !== undefined;
        adoptDiag.itemGone = item ? paccoReservationItemGone(item) : false;
        adoptDiag.itemPaid =
          item !== undefined && paccoReservationRoot(item).paid === true;
        const listOk = list.status >= 200 && list.status < 300;
        // Live 2026-12-13 16:31: draft with checkout, reveal ~0 min
        // earlier, was absent from a complete HTTP-200 reservations
        // list and adoption fell through into the pending lock.
        // Pacco never list-checks a kept booking before reusing it
        // (PaymentController checkout reuse / pending-recovery trust
        // the stored reservation + checkout). So absence from the
        // list is NOT proof of gone: only positive proof (list item
        // cancelled/expired, payment/detail status cancelled) stops
        // adoption. Verification order: list item -> payments list
        // (+ reservation detail fallback) -> trust draft+checkout
        // and let payment-init reuse the checkout. Never POST a
        // fresh reservation into a known pending lock.
        let provenGone = false;
        let provenPaid = false;
        if (item && adoptDiag.itemPaid) {
          provenPaid = true;
          adoptDiag.verifySource = "reservations list (paid)";
        } else if (item && adoptDiag.itemGone) {
          provenGone = true;
          adoptDiag.verifySource = "reservations list (gone)";
        } else if (item) {
          adoptDiag.verifySource = "reservations list";
        } else {
          const pay = await paccoPaymentStateForBooking(
            token,
            draft.bookingId,
          );
          adoptDiag.paymentFound = pay.found;
          adoptDiag.paymentState = pay.state;
          const rStatus = (pay.reservationStatus ?? "").toLowerCase();
          if (pay.state === "paid") {
            provenPaid = true;
            adoptDiag.verifySource = "payments list/detail (paid)";
          } else if (
            rStatus.includes("cancel") ||
            rStatus.includes("withdraw") ||
            rStatus.includes("expired")
          ) {
            provenGone = true;
            adoptDiag.verifySource = "reservation detail (gone)";
          } else if (pay.found) {
            // The reveal payment object exists for this reservation:
            // the draft is real even though the list omitted it.
            adoptDiag.verifySource = "payments list";
          } else if (adoptDiag.draftCheckout) {
            adoptDiag.verifySource = "kept draft + checkout";
          } else if (
            ((await paccoReservationCredits(token, args.occupationId))
              .credits ?? 0) > 0
          ) {
            // Credit state: Qiwa refused payment creation for this
            // draft ("available reservation credits", live
            // 2026-12-13 21:45), so it has no checkout, and fresh
            // unpaid reservations are omitted from the list. That
            // absence is not proof of gone — trust the kept draft
            // like Pacco's keep-one path; the credit applies to
            // exactly this reservation next.
            adoptDiag.verifySource =
              "kept draft + reservation credit (Qiwa blocks payment creation while credit exists)";
          } else if (listOk && list.complete) {
            provenGone = true;
            adoptDiag.verifySource = "complete list absence, no checkout";
          }
        }
        if (!provenGone) {
          // Draft's actual centre must be the selected centre
          // before adoption cancels other drafts or charges.
          assertSelectedCentre(draft.testCenterName, draft.bookingId);
        }
        if (provenPaid) {
          const updated = await db
            .update(schema.examBookings)
            .set({ paymentStatus: "paid", balanceFlow: requestArgs.balanceFlow })
            .where(eq(schema.examBookings.id, draft.id))
            .returning();
          // Verified-centres learning: a paid adopted draft proves
          // this session's centre — learn it for 1-Click Direct
          // Reschedule cards.
          if (draft.testCenterName && draft.testCenterName !== "No Name Found") {
            await paccoLearnCentreSession(db, {
              numericSessionId: /^\d+$/.test(args.sessionId)
                ? args.sessionId
                : null,
              placeholderToken: /^\d+$/.test(args.sessionId)
                ? null
                : args.sessionId,
              centre: {
                id: draft.testCenterId,
                name: draft.testCenterName,
                address: draft.testCenterAddress,
                city: args.city,
                latitude: null,
                longitude: null,
              },
              categoryId: args.categoryId,
              occupationId: args.occupationId,
              city: args.city,
              date: args.date,
              time: draft.examTime
                ? paccoSessionTime({ start_at: draft.examTime })
                : null,
              seats: draft.availableSeats,
              seatsLive: false,
              centreLive: false,
              languageCode: args.languageCode,
            });
          }
          await chargeBookingBalance(db, user, draft.bookingId, requestArgs.balanceFlow);
          await logPaymentSuccess(db, user.id, updated[0] ?? draft);
          return {
            ok: true as const,
            alreadyBooked: true,
            booking: (markSelectionRefUsed(requestArgs.selectionRef), await paccoBookingPublic(db, updated[0] ?? draft)),
          };
        }
        if (!provenGone && adoptDiag.verifySource === "none") {
          // Liveness unknown and no checkout to trust: never mark
          // the draft cancelled, never fall through to a fresh POST.
          throw new Error(
            `Could not confirm draft reservation ${draft.bookingId} on Qiwa (reservations list HTTP ${list.status}, ${list.items.length} item(s), draft not in list, no checkout kept). Nothing was booked or cancelled — try Reserve again. Reserve diagnostics: draft found yes, draft checkout present no, other drafts for this date ${adoptDiag.otherDrafts}, list complete ${paccYesNo(list.complete)}, payment found ${paccYesNo(adoptDiag.paymentFound)}, payment state ${adoptDiag.paymentState}.`,
          );
        }
        if (!provenGone) {
          const others = await db
            .select()
            .from(schema.examBookings)
            .where(
              and(
                eq(schema.examBookings.veoUserId, user.id),
                eq(schema.examBookings.credentialId, cred.id),
                eq(schema.examBookings.paymentStatus, "draft"),
                eq(schema.examBookings.availableDate, args.date),
                eq(schema.examBookings.occupation, args.occupationId),
              ),
            );
          for (const other of others) {
            if (other.id === draft.id || !other.bookingId) continue;
            const rel = await paccoReleaseProbeReservation(
              token,
              other.bookingId,
              { cancelReason: "Operator kept another revealed session" },
            );
            if (rel.released) {
              await db
                .update(schema.examBookings)
                .set({ paymentStatus: "cancelled" })
                .where(eq(schema.examBookings.id, other.id));
            } else {
              await probeBlockEngage(db, user.id, cred.id, other.bookingId);
            }
          }
          const updated = await db
            .update(schema.examBookings)
            .set({
              paymentStatus: "pending",
              balanceFlow: requestArgs.balanceFlow,
              testCenterName:
                draft.testCenterName &&
                draft.testCenterName !== "No Name Found"
                  ? draft.testCenterName
                  : (args.testCenterName ?? draft.testCenterName),
              testCenterAddress:
                draft.testCenterAddress || args.testCenterAddress || "",
              testCenterCity:
                draft.testCenterCity ?? args.testCenterCity ?? args.city,
              city: draft.city ?? args.city,
            })
            .where(eq(schema.examBookings.id, draft.id))
            .returning();
          const booking = updated[0] ?? draft;
          // Verified-centres learning (gap fix): draft adoption
          // previously returned without learning, so a centre proved
          // by reveal + adoption never reached the shared DB for
          // 1-Click Direct Reschedule cards.
          if (
            booking.testCenterName &&
            booking.testCenterName !== "No Name Found"
          ) {
            await paccoLearnCentreSession(db, {
              numericSessionId: /^\d+$/.test(args.sessionId)
                ? args.sessionId
                : null,
              placeholderToken: /^\d+$/.test(args.sessionId)
                ? null
                : args.sessionId,
              centre: {
                id: booking.testCenterId,
                name: booking.testCenterName,
                address: booking.testCenterAddress,
                city: args.city,
                latitude: null,
                longitude: null,
              },
              categoryId: args.categoryId,
              occupationId: args.occupationId,
              city: args.city,
              date: args.date,
              time: booking.examTime
                ? paccoSessionTime({ start_at: booking.examTime })
                : null,
              seats: booking.availableSeats,
              seatsLive: false,
              centreLive: false,
              languageCode: args.languageCode,
            });
          }
          await logActivity(
            db,
            user.id,
            "exam-booking",
            `Reserved ${booking.testCenterName ?? "exam"} on ${args.date} (Qiwa reservation ${draft.bookingId}, adopted from centre-reveal draft via ${adoptDiag.verifySource}; checkout reused).`,
          );
          return {
            ok: true as const,
            alreadyBooked: false,
            booking: (markSelectionRefUsed(requestArgs.selectionRef), await paccoBookingPublic(db, booking)),
          };
        }
        // Proven gone on Qiwa: mark cancelled locally, fresh POST below.
        await db
          .update(schema.examBookings)
          .set({ paymentStatus: "cancelled" })
          .where(eq(schema.examBookings.id, draft.id));
      }

      const flow = args.flow ?? "targeted";
      const countryId = args.countryId ?? null;
      const country =
        args.loadBalancer === undefined && countryId !== null
          ? await paccoFetchCountry(token, countryId)
          : null;
      const loadBalancer = args.loadBalancer ?? country?.loadBalancer ?? false;
      let holdId: string | null = null;
      let tempExamSessionId = args.sessionId;
      let bookableSessionId = args.sessionId;
      const verifiedNumericSessionId =
        loadBalancer && /^\d+$/.test(args.sessionId)
          ? args.sessionId
          : null;
      if (verifiedNumericSessionId) {
        const fresh = await paccoCallApi(
          "GET",
          `/individual_labor_space/exam_sessions/${encodeURIComponent(verifiedNumericSessionId)}`,
          null,
          token,
          { retries: 0, timeoutMs: 20_000 },
        );
        if (fresh.status < 200 || fresh.status >= 300) {
          throw new Error(
            `This verified session is no longer available on Qiwa (HTTP ${fresh.status}): ${paccBookingMessage(fresh.data)}`,
          );
        }
        const freshData = paccObj(fresh.data) ?? {};
        const freshId =
          paccIdStr(freshData.id) ??
          paccIdStr(paccObj(freshData.exam_session)?.id);
        const freshStatus = (
          paccStr(freshData.status) ?? "scheduled"
        ).toLowerCase();
        if (!freshId) {
          throw new Error(
            "Qiwa did not return a fresh session token for this verified session.",
          );
        }
        if (!["scheduled", "open", "active", ""].includes(freshStatus)) {
          throw new Error(
            `This verified session is no longer bookable (status: ${freshStatus}).`,
          );
        }
        // Fresh token read naming a different centre (selected
        // Bangladesh German TTC, fresh session Arkan Al-Taameer)
        // stops before the reservation POST. Unnamed is left to
        // the post-POST exact-centre gate below.
        const freshCentre = paccoCentreFromReservationShape(fresh.data);
        if (
          freshCentre &&
          centreSelectionMismatch(args.testCenterName, freshCentre.name)
        ) {
          throw new Error(
            `Centre mismatch — selected ${args.testCenterName}, but Qiwa's fresh session is ${freshCentre.name}. Booking/payment/credit hoi nai. Search again and select the exact centre.`,
          );
        }
        bookableSessionId = freshId;
      }

      if (!loadBalancer && flow === "prometric") {
        holdId = await paccoCreateSlotHold(token, {
          slotId: args.sessionId,
          siteId: args.siteId ?? null,
        });
        if (!holdId) {
          throw new Error(
            "Qiwa has no seat left for this session — pick another session.",
          );
        }
        tempExamSessionId = holdId;
      }

      // Temporary seats belong only to the non-load-balancer live
      // flows. Load-balancer reserve is Pacco's direct POST below;
      // a temp hold would assign a different random session.
      if (!loadBalancer) {
        await paccoCreateTemporaryReservation(token, {
          examSessionId: tempExamSessionId,
          countryId,
          categoryId: args.categoryId,
        });
      }

      const reserveBody = loadBalancer
        ? {
            exam_session_id: bookableSessionId,
            language_code: args.languageCode,
            methodology: "in_person",
            credential_id: cred.id,
            occupation_id: Number(args.occupationId),
          }
        : {
            exam_session_id:
              flow === "prometric" ? (args.examId ?? null) : args.sessionId,
            occupation_id: Number(args.occupationId),
            language_code: args.languageCode,
            methodology: "in_person",
            site_id: args.siteId ?? null,
            site_city: args.siteCity ?? null,
            hold_id: holdId,
            duration: args.durationRaw ?? null,
            start_at: args.startAt ?? null,
            country_id: countryId,
          };
      const post = await paccoCallApi(
        "POST",
        "/individual_labor_space/exam_reservations",
        reserveBody,
        token,
        { retries: 0, timeoutMs: 30_000 },
      );
      const postData = paccObj(post.data) ?? {};
      const errMsg = paccBookingMessage(post.data);
      if (post.status === 0) {
        throw new Error(
          "Qiwa did not answer the reservation request, so VEO could not confirm whether a booking was created. Check this Qiwa account on Qiwa before trying again.",
        );
      }
      // Rate limit (bookSingleSession step 6).
      if (
        post.status === 429 ||
        /cannot proceed/i.test(errMsg) ||
        /try again in/i.test(errMsg)
      ) {
        throw new Error(
          `Qiwa is rate-limiting reservations (HTTP ${post.status}): ${errMsg} Please wait a bit and try again.`,
        );
      }
      if (post.status < 200 || post.status >= 300) {
        paccoLogApiFailure("paccoBookingReserve", post);
        if (paccPendingTransaction(errMsg)) {
          // Lock age estimate: newest kept-draft checkout for this
          // combo, else the cached resolution time. Approximate —
          // the note says "about".
          const lockStarts = comboDrafts
            .map((d) => d.checkoutCreatedAt)
            .filter((t): t is number => typeof t === "number");
          const cacheRows = await centerFinderReadCache(db, user.id, {
            credentialId: cred.id,
            categoryId: args.categoryId,
            occupationId: args.occupationId,
            city: args.city,
            date: args.date,
          });
          const cacheAt = cacheRows.reduce(
            (m, r) => Math.max(m, r.resolvedAt ?? 0),
            0,
          );
          const lockStart =
            lockStarts.length > 0
              ? Math.max(...lockStarts)
              : cacheAt > 0
                ? cacheAt
                : null;
          const lockAgeMin =
            lockStart !== null
              ? Math.max(0, Math.round((Date.now() - lockStart) / 60000))
              : null;
          throw new Error(
            `Booking failed. Qiwa answered HTTP ${post.status}: ${errMsg} ` +
              "A payment checkout from centre reveal is still pending on this Qiwa account and locks this category for about 8-10 minutes; there is no payment-cancel endpoint. " +
              (lockAgeMin !== null
                ? `The reveal was about ${lockAgeMin} minute(s) ago, so the lock should clear in about ${Math.max(0, 8 - lockAgeMin)}-${Math.max(0, 10 - lockAgeMin)} more minute(s). `
                : "Wait about 8-10 minutes from the reveal for the lock to expire. ") +
              "Search this date again (resolution now keeps an adoptable draft for revealed sessions), then Reserve adopts its draft reservation and reuses its checkout — or wait for the lock to expire and try again. No booking was created. " +
              `Reserve diagnostics: draft found ${paccYesNo(adoptDiag.draftFound)}, draft checkout present ${paccYesNo(adoptDiag.draftCheckout)}, other drafts for this date ${adoptDiag.otherDrafts}, liveness list HTTP ${adoptDiag.listStatus ?? "not checked"} (${adoptDiag.listSize} item(s), complete ${paccYesNo(adoptDiag.listComplete)}), draft in list ${paccYesNo(adoptDiag.itemFound)}, draft gone ${paccYesNo(adoptDiag.itemGone)}, draft paid ${paccYesNo(adoptDiag.itemPaid)}, verification ${adoptDiag.verifySource}, payment found ${paccYesNo(adoptDiag.paymentFound)}, payment state ${adoptDiag.paymentState}.`,
          );
        }
        // Surface Qiwa's REAL error text with its status — never the
        // bare generic line the user saw ("Qiwa gave no reason").
        throw new Error(
          errMsg === "Qiwa gave no reason — try again."
            ? `Booking failed. Qiwa answered HTTP ${post.status} with no error message — try again.`
            : `Booking failed. Qiwa answered HTTP ${post.status}: ${errMsg}`,
        );
      }
      const remoteId =
        paccIdStr(postData.id) ??
        paccIdStr(postData.reservation_id) ??
        paccIdStr(postData.exam_reservation_id) ??
        paccIdStr(paccObj(postData.data)?.id) ??
        paccIdStr(paccObj(postData.data)?.reservation_id);
      if (!remoteId) {
        throw new Error(
          "Qiwa answered but gave no reservation id. Nothing was saved — check the booking on Qiwa before trying again.",
        );
      }

      // Pacco STEP 10, rebuilt cleanly: create centre, DB by numeric
      // session, exact DB/coordinates/single-centre city, then payment
      // detail. No reservations-list/detail-GET centre lookup and no
      // trusting a request-supplied centre for load-balancer bookings.
      const details = paccoReservationDetails(postData, args.city);
      const sessionObj = details.sessionObj;
      let numericSessionId =
        paccIdStr(sessionObj.id) ??
        paccIdStr(postData.exam_session_id) ??
        verifiedNumericSessionId;
      let centre = paccoCentreFromReservationShape(postData);
      let coords = paccoCoordsFromReservationShape(postData);
      let checkoutId: string | null = null;
      let examTime = details.startAt;
      let availableSeats =
        details.availableSeats > 0
          ? details.availableSeats
          : (args.availableSeats ?? details.availableSeats);
      let availableSeatsLive = details.availableSeats > 0;

      if (numericSessionId) {
        const dbMatch = await paccoCentreFromDatabase(db, {
          sessionId: numericSessionId,
          city: args.city,
        });
        if (!centre && dbMatch?.centre) centre = dbMatch.centre;
        if (!examTime && dbMatch?.time) {
          examTime = dbMatch.time;
        }
        if (!availableSeats && dbMatch?.seats) {
          availableSeats = dbMatch.seats;
        }
      }
      if (!centre) {
        const dbMatch = await paccoCentreFromDatabase(db, {
          sessionId: bookableSessionId,
          coords,
          city: args.city,
        });
        if (dbMatch?.centre) centre = dbMatch.centre;
        numericSessionId =
          numericSessionId ?? dbMatch?.numericSessionId ?? null;
        if (!examTime && dbMatch?.time) examTime = dbMatch.time;
        if (!availableSeats && dbMatch?.seats) {
          availableSeats = dbMatch.seats;
        }
      }
      if (!centre) {
        const viaPayment = await paccoFetchCentreViaPayment(
          token,
          remoteId,
          { knownCredits: (await paccoReservationCredits(token, args.occupationId)).credits },
        );
        centre = viaPayment.centre;
        checkoutId = viaPayment.checkoutId;
        numericSessionId =
          numericSessionId ?? viaPayment.numericSessionId;
        examTime = examTime ?? viaPayment.startAt ?? viaPayment.time;
        if (viaPayment.seats) {
          availableSeats = viaPayment.seats;
          availableSeatsLive = true;
        }
        coords = coords ?? viaPayment.coords;
      }
      // Never fill an unknown actual centre with the selected
      // name — that masks a mismatch as a match.

      try {
        const inserted = await db
          .insert(schema.examBookings)
          .values({
            veoUserId: user.id,
            credentialId: cred.id,
            bookingId: remoteId,
            checkoutId,
            checkoutCreatedAt: checkoutId ? Date.now() : null,
            occupation: args.occupationId,
            city: args.city,
            availableDate: args.date,
            examLanguage: args.languageCode,
            examSession: verifiedNumericSessionId ?? args.sessionId,
            testCenterId: centre?.id ?? null,
            testCenterName: centre?.name ?? null,
            testCenterAddress: centre?.address ?? "",
            testCenterCity: centre?.city ?? null,
            examTime,
            availableSeats,
            verificationCode: details.verificationCode,
            balanceFlow: requestArgs.balanceFlow,
            cardId: null,
            paymentStatus: "pending",
            amount:
              paccNum(postData.price) ?? paccNum(postData.amount) ?? null,
          })
          .returning();
        const booking = inserted[0];
        if (!booking) throw new Error("Could not save the booking.");
        await paccoLearnCentreSession(db, {
          numericSessionId,
          placeholderToken: /^\d+$/.test(bookableSessionId)
            ? null
            : bookableSessionId,
          centre,
          coords,
          categoryId: args.categoryId,
          occupationId: args.occupationId,
          city: args.city,
          date: args.date,
          time: details.time ?? paccoSessionTime({ start_at: examTime ?? "" }),
          seats: availableSeatsLive ? availableSeats : null,
          seatsLive: true,
          languageCode: args.languageCode,
        });
        await logActivity(
          db,
          user.id,
          "exam-booking",
          `Reserved ${centre?.name ?? details.testCenterName ?? "exam"} on ${args.date} (Qiwa reservation ${remoteId}).`,
        );
        // Fresh load-balancer POST can assign another centre:
        // stop before payment/credit and roll this reservation
        // back in the catch below, naming both centres.
        assertSelectedCentre(centre?.name ?? null, remoteId);
        return {
          ok: true as const,
          alreadyBooked: false,
          booking: (markSelectionRefUsed(requestArgs.selectionRef), await paccoBookingPublic(db, booking)),
        };
      } catch (e) {
        const isCentreMismatch =
          e instanceof Error && e.message.startsWith("Centre mismatch");
        // Roll the remote reservation back with Pacco's official
        // cancel endpoint (bare DELETE 404s on pending reservations
        // — proven live 2026-12-13), confirmed by cancel 2xx or a
        // list check, never assumed.
        const rel = await paccoReleaseProbeReservation(token, remoteId, {
          cancelReason: isCentreMismatch
            ? "Qiwa assigned a different centre than selected"
            : "Booking save failed in VEO",
          probe: false,
        });
        const saveError =
          e instanceof Error ? e.message : "unknown error";
        if (isCentreMismatch) {
          if (rel.released) {
            await db
              .update(schema.examBookings)
              .set({ paymentStatus: "cancelled" })
              .where(eq(schema.examBookings.bookingId, remoteId));
          }
          throw new Error(
            `${saveError} ${rel.released ? "The mismatched reservation was cancelled again." : rel.warning}`,
          );
        }
        if (rel.released) {
          throw new Error(
            `Could not save the booking: ${saveError}. Qiwa reservation ${remoteId} was cancelled again.`,
          );
        }
        throw new Error(
          `Could not save the booking: ${saveError}. ${rel.warning}`,
        );
      }
    },
  }),

  paccoBookingList: defineAction({
    description:
      "The logged-in user's exam bookings from VEO's exam_bookings table, newest first.",
    request: z.object({ token: tokenArg }),
    response: z.object({ bookings: z.array(paccoBookingShape) }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.examBookings)
        .where(eq(schema.examBookings.veoUserId, user.id))
        .orderBy(desc(schema.examBookings.id));
      const out = [];
      for (const b of rows.slice(0, 200)) out.push(await paccoBookingPublic(db, b));
      return { bookings: out };
    },
  }),

  // Candidate SVP Booking Info (2026-12-15): Booking click shows
  // only that candidate's main-Qiwa-dashboard confirmed bookings
  // (confirmed/booked/scheduled, reserved with paid/credit/ticket
  // evidence, plus completed failed/pass) from every page of live
  // exam_reservations, newest first. Draft, pending-unpaid,
  // cancelled and transaction-history rows never show; no local
  // VEO fallback.
  paccoCandidateBookingInfo: defineAction({
    description:
      "Qiwa dashboard bookings for one saved candidate (all pages of GET exam_reservations; confirmed/booked/scheduled, completed and Cancelled like the Qiwa dashboard, plus reserved with paid/credit/ticket evidence; draft/pending-unpaid hidden) as Booking Info cards with ticket availability, plus reservation credits. Read-only.",
    request: z.object({ token: tokenArg, credentialId: z.number().int().positive(), expectedReservationId: z.string().trim().regex(/^\d+$/).nullable().optional() }),
    response: z.object({
      candidate: z.object({ id: z.number(), name: z.string(), passportNo: z.string() }),
      credits: z.number().nullable(),
      bookings: z.array(z.object({
        bookingNo: z.string().nullable(), occupation: z.string().nullable(),
        occupationId: z.string().nullable(),
        occupationCode: z.string().nullable(), languageCode: z.string().nullable(), status: z.string().nullable(),
        nativeRescheduleEligible: z.boolean(), nativeRescheduleReason: z.string().nullable(),
        methodology: z.string().nullable(), online: z.boolean().nullable(),
        testDate: z.string().nullable(), testTime: z.string().nullable(),
        availableSeats: z.number().nullable(), testCenter: z.string().nullable(),
        city: z.string().nullable(), testResult: z.string().nullable(),
        paid: z.boolean(), confirmed: z.boolean(), cancelled: z.boolean(), visible: z.boolean(), ticketAvailable: z.boolean(), certificateAvailable: z.boolean(),
      })),
      note: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoBookingCredential(ctx, user.id, args.credentialId);
      const db = ctx.db<typeof schema>();
      const [list, credit] = await Promise.all([
        fetchBookingInfoReservations(cred.token as string),
        paccoReservationCredits(cred.token as string),
      ]);
      let note: string | null = null;
      let allCards = dedupeBookingInfoCards(
        list.items.map(parseBookingInfoItem),
      );
      // Evidence enrichment (2026-12-17): a new confirmed booking
      // can sit in the list as reserved + paid=false with no
      // ticket object on the list row (credit-paid especially),
      // while the payments list or reservation detail carries the
      // proof. The old flow filtered first and only enriched
      // already-visible cards, so that booking never appeared.
      // Read-only: one payments list, then bounded detail reads
      // for the newest still-unconfirmed reserved/pending rows.
      // Bare drafts/pending-unpaid stay hidden; payment rows
      // themselves never become cards.
      if (list.items.length > 0) {
        const needsEvidence = sortBookingInfoCards(
          allCards.filter(bookingInfoNeedsEvidenceCheck),
        );
        if (needsEvidence.length > 0) {
          const paidIds = new Set<string>();
          for (let page = 1; page <= 5; page++) {
            const payments = await paccoCallApi(
              "GET",
              `/individual_labor_space/payments?per_page=100&page=${page}`,
              null,
              cred.token as string,
              { retries: 0, timeoutMs: 20_000 },
            );
            if (payments.status < 200 || payments.status >= 300) break;
            for (const id of bookingInfoPaidReservationIds(payments.data))
              paidIds.add(id);
            const root = paccObj(payments.data);
            const count = Math.max(
              bookingInfoListItems(payments.data).length,
              paccArr(root?.payments).length,
            );
            if (count < 100) break;
          }
          if (paidIds.size > 0) {
            allCards = allCards.map((c) =>
              c.bookingNo && paidIds.has(c.bookingNo)
                ? applyBookingInfoPaidEvidence(c)
                : c,
            );
          }
          let evidenceReads = 0;
          for (const candidate of sortBookingInfoCards(
            allCards.filter(bookingInfoNeedsEvidenceCheck),
          )) {
            if (evidenceReads >= 10 || !candidate.bookingNo) break;
            evidenceReads++;
            const detail = await paccoFetchReservation(
              cred.token as string,
              candidate.bookingNo,
            );
            if (!detail) continue;
            const merged = mergeBookingInfoCard(
              candidate,
              parseBookingInfoItem(detail),
            );
            allCards = allCards.map((c) =>
              c.bookingNo === candidate.bookingNo ? merged : c,
            );
          }
        }
      }
      // Local-row reconciliation (2026-12-19 live bug: booking
      // confirmed, but balance not deducted and no card/ticket on
      // candidate SVP Booking Info). The confirm watcher can be
      // stranded before it starts (Only AppPayment disabled blocked
      // payment-init), the page can close, or Booking Info can be
      // opened manually with no expectedReservationId — in every
      // case this read must still prove the operator's own local
      // booking, deduct the SVP Reservation fee once, and show the
      // exact card even while the Qiwa dashboard list lags.
      // Bounded: newest local paid/pending rows for this candidate,
      // expected reservation first; live payment-state checks only
      // for the expected row + newest pending rows.
      const expectedReservationId = normalizeReservationId(args.expectedReservationId);
      // Candidate identity, not only credential row id: deleting
      // and re-logging-in a candidate creates a new credential and
      // FK-nulls exam_bookings.credential_id; email-case variants
      // could also duplicate the credential. Same-user rows whose
      // credential matches this candidate by email/passport, plus
      // null-credential rows, are reconciliation candidates. A
      // null/mismatched row is only trusted after the CURRENT
      // candidate token proves that reservation (list/detail/live
      // payment), so another candidate's booking never leaks in.
      const sameUserCreds = await db
        .select()
        .from(schema.qiwaCredentials)
        .where(eq(schema.qiwaCredentials.userId, user.id));
      const identityCredIds = new Set(
        sameUserCreds
          .filter((c) => c.id === cred.id || candidateIdentityMatches(c, cred))
          .map((c) => c.id),
      );
      const localRowsRaw = await db
        .select()
        .from(schema.examBookings)
        .where(
          and(
            eq(schema.examBookings.veoUserId, user.id),
            inArray(schema.examBookings.paymentStatus, ["paid", "pending", "draft"]),
          ),
        )
        .orderBy(desc(schema.examBookings.id))
        .limit(100);
      type LocalRow = (typeof localRowsRaw)[number] & { identityExact: boolean };
      const localRows: LocalRow[] = localRowsRaw
        .filter((r) => normalizeReservationId(r.bookingId))
        .filter(
          (r) =>
            r.credentialId === null ||
            identityCredIds.has(r.credentialId) ||
            normalizeReservationId(r.bookingId) === expectedReservationId,
        )
        .map((r) => ({
          ...r,
          bookingId: normalizeReservationId(r.bookingId),
          identityExact: r.credentialId !== null && identityCredIds.has(r.credentialId),
        }))
        .sort((a, b) => {
          const rank = (r: LocalRow) =>
            expectedReservationId && r.bookingId === expectedReservationId ? 0 : 1;
          return rank(a) - rank(b) || b.id - a.id;
        })
        .slice(0, 20);
      // Expected reservation with no same-user local row (confirmed
      // in another panel, local row under another VEO user, or no
      // local row at all): detail/list may lag, but live payment
      // proof alone must still show the exact ticket card. Charge
      // only when no other-user local row owns it (that panel's
      // confirm path charges its operator; never double-charge a
      // second operator for viewing the same candidate).
      if (
        expectedReservationId &&
        !localRows.some((r) => r.bookingId === expectedReservationId)
      ) {
        let expected = allCards.find((c) => c.bookingNo === expectedReservationId);
        if (!expected || bookingInfoNeedsEvidenceCheck(expected)) {
          const detail = await paccoFetchReservation(cred.token as string, expectedReservationId);
          if (detail) {
            const detailCard = parseBookingInfoItem(detail);
            if (!detailCard.bookingNo) detailCard.bookingNo = expectedReservationId;
            if (detailCard.bookingNo === expectedReservationId) {
              expected = expected ? mergeBookingInfoCard(expected, detailCard) : detailCard;
              allCards = [...allCards.filter((c) => c.bookingNo !== expectedReservationId), expected];
            }
          }
        }
        if (!expected?.cancelled) {
          let provenPaid = Boolean(expected && bookingInfoCardPaidProof(expected));
          if (!provenPaid) {
            const state = await paccoPaymentStateForBooking(cred.token as string, expectedReservationId);
            provenPaid = state.state === "paid";
          }
          if (provenPaid) {
            const anyLocal = await db
              .select()
              .from(schema.examBookings)
              .where(eq(schema.examBookings.bookingId, expectedReservationId))
              .orderBy(desc(schema.examBookings.id))
              .limit(5);
            const ownerRow = anyLocal.find(
              (r) => normalizeReservationId(r.bookingId) === expectedReservationId,
            );
            if (!ownerRow || ownerRow.veoUserId === user.id) {
              await chargeBookingBalance(db, user, expectedReservationId, "booking");
            }
            expected = expected
              ? applyBookingInfoPaidEvidence(expected)
              : localProvenBookingInfoCard({
                  bookingId: expectedReservationId,
                  occupation: ownerRow?.occupation ?? null,
                  city: ownerRow?.city ?? null,
                  availableDate: ownerRow?.availableDate ?? null,
                  examTime: ownerRow?.examTime ?? null,
                  availableSeats: ownerRow?.availableSeats ?? null,
                  testCenterName: ownerRow?.testCenterName ?? null,
                  testCenterAddress: ownerRow?.testCenterAddress ?? null,
                  testCenterCity: ownerRow?.testCenterCity ?? null,
                  updatedAt: ownerRow?.updatedAt ?? null,
                });
            allCards = [...allCards.filter((c) => c.bookingNo !== expectedReservationId), expected];
          }
        }
      }
      let liveStateChecks = 0;
      let ticketChecks = 0;
      for (const row of localRows) {
        const reservationId = row.bookingId as string;
        let card = allCards.find((c) => c.bookingNo === reservationId);
        if (card?.cancelled) continue;
        const isExpected = reservationId === expectedReservationId;
        if (!card || (isExpected && bookingInfoNeedsEvidenceCheck(card))) {
          const detail = await paccoFetchReservation(cred.token as string, reservationId);
          if (detail) {
            const detailCard = parseBookingInfoItem(detail);
            if (!detailCard.bookingNo) detailCard.bookingNo = reservationId;
            if (detailCard.bookingNo === reservationId) {
              card = card ? mergeBookingInfoCard(card, detailCard) : detailCard;
              allCards = [...allCards.filter((c) => c.bookingNo !== reservationId), card];
              if (card.cancelled) continue;
            }
          }
        }
        // Exact-identity paid rows are trusted; null/mismatched
        // credential rows need current-candidate live proof.
        let provenPaid =
          row.identityExact &&
          localBookingProvenPaid({ localPaymentStatus: row.paymentStatus, card });
        if (!provenPaid && card && bookingInfoCardPaidProof(card)) provenPaid = true;
        // Credit used = booking done: durable credit-apply marker
        // + consumed/0 credit + centre proves the card/ticket and
        // one deduction on reload, even when Qiwa's dashboard
        // list/detail still says reserved/pending.
        let creditCentre: string | null = null;
        if (!provenPaid && parseCreditApplyMarker(row.notes)) {
          const proof = await paccoCreditProofForRow(cred.token as string, row);
          provenPaid = proof.proven;
          creditCentre = proof.centreName;
          if (provenPaid && creditCentre && !row.testCenterName)
            row.testCenterName = creditCentre;
        }
        if (!provenPaid && (isExpected || liveStateChecks < 5)) {
          liveStateChecks++;
          const state = await paccoPaymentStateForBooking(cred.token as string, reservationId);
          provenPaid = localBookingProvenPaid({
            localPaymentStatus: row.paymentStatus,
            card,
            livePaymentState: state.state,
          });
        }
        if (!provenPaid && (isExpected || ticketChecks < 5)) {
          ticketChecks++;
          provenPaid = await paccoTicketIssued(cred.token as string, reservationId);
        }
        if (!provenPaid) continue;
        // Relink + normalize the local row so the next open hits
        // the exact-identity path, and mark paid on live proof.
        await db
          .update(schema.examBookings)
          .set({
            paymentStatus: "paid",
            credentialId: cred.id,
            bookingId: reservationId,
            ...(creditCentre ? { testCenterName: creditCentre } : {}),
          })
          .where(eq(schema.examBookings.id, row.id));
        row.paymentStatus = "paid";
        await chargeBookingBalance(db, user, reservationId, bookingFlowOf(row));
        await logPaymentSuccess(db, user.id, row);
        if (card) {
          const provenCard = applyBookingInfoPaidEvidence(card);
          allCards = allCards.map((c) => (c.bookingNo === reservationId ? provenCard : c));
        } else {
          allCards = [
            ...allCards,
            localProvenBookingInfoCard({
              bookingId: reservationId,
              occupation: row.occupation,
              city: row.city,
              availableDate: row.availableDate,
              examTime: row.examTime,
              availableSeats: row.availableSeats,
              testCenterName: row.testCenterName,
              testCenterAddress: row.testCenterAddress,
              testCenterCity: row.testCenterCity,
              updatedAt: row.updatedAt,
            }),
          ];
        }
      }
      let cards = sortBookingInfoCards(
        filterConfirmedBookingInfoCards(allCards),
      );
      // Centre/city fallback (2026-12-15 screenshot: completed
      // card showed Test Center/City "—"): the list item can omit
      // the centre (or carry an empty/city-only test_center) while
      // the reservation detail / ticket read of the SAME booking
      // carries it (zip downloadCertificate/downloadTicket read
      // GET exam_reservations/{id}). Bounded sequential read-only
      // detail reads, then ticket-list reads, merging only fields
      // the list did not carry — never another booking's centre.
      if (list.items.length > 0) {
        let detailReads = 0;
        for (let i = 0; i < cards.length && detailReads < 10; i++) {
          const c = cards[i]!;
          if ((c.testCenter && c.city) || !c.bookingNo) continue;
          detailReads++;
          const detail = await paccoFetchReservation(
            cred.token as string,
            c.bookingNo,
          );
          if (detail) cards[i] = mergeBookingInfoCard(c, parseBookingInfoItem(detail));
        }
        let ticketReads = 0;
        for (let i = 0; i < cards.length && ticketReads < 10; i++) {
          const c = cards[i]!;
          if ((c.testCenter && c.city) || !c.bookingNo) continue;
          ticketReads++;
          const t = await paccoCallApi(
            "GET",
            `/individual_labor_space/tickets?reservation_id=${encodeURIComponent(c.bookingNo)}`,
            null,
            cred.token as string,
            { retries: 0, timeoutMs: 15_000 },
          );
          if (t.status < 200 || t.status >= 300) continue;
          const items = [
            ...paccArr(paccObj(t.data)?.tickets),
            ...paccArr(paccObj(t.data)?.data),
          ];
          for (const item of items) {
            cards[i] = mergeBookingInfoCard(cards[i]!, parseBookingInfoItem(item));
            if (cards[i]!.testCenter && cards[i]!.city) break;
          }
        }
      }
      // Fill occupation name from the synced occupations table when
      // Qiwa gave only an id.
      for (const c of cards) {
        if (!c.occupation && c.occupationId) {
          const occ = await db.select().from(schema.occupations)
            .where(eq(schema.occupations.paccId, c.occupationId)).limit(1);
          c.occupation =
            occ[0]?.name ??
            STATIC_CENTRE_SEARCH_OCCUPATIONS.find(
              (o) => o.id === c.occupationId,
            )?.name ??
            null;
        }
      }
      if (list.items.length === 0 && (list.status < 200 || list.status >= 300)) {
        // Qiwa list did not answer: keep proven-paid reconciled
        // cards (never bare local draft/pending rows) instead of
        // blanking Booking Info — that wipe hid the just-confirmed
        // booking and its Download Ticket (2026-12-19).
        note = "Qiwa dashboard booking load hoi nai — abar try koro.";
      } else if (list.partial || !list.complete) {
        // Rows already read stay visible; only completeness is
        // unproven, so say so instead of blanking the dashboard.
        note = "Qiwa theke sob booking load hoi nai — abar try koro.";
      }
      return {
        candidate: { id: cred.id, name: cred.name, passportNo: cred.passportNo },
        credits: credit.credits,
        bookings: cards.map((card) => {
          const { ticketEvidence: _te, ...rest } = card;
          const e = nativeRescheduleEligibility(card, paccoDhakaToday());
          return { ...rest, nativeRescheduleEligible: e.eligible, nativeRescheduleReason: e.reason };
        }),
        note,
      };
    },
  }),

  paccoCandidateBookingTicket: defineAction({
    description:
      "Ticket PDF for one dashboard booking on a saved candidate: verify live paid/confirmed/completed (payment-state fallback), or Cancelled with Qiwa-issued ticket evidence, then show_pdf under Qiwa ticket title/filename. Draft/pending-unpaid refused. Read-only, never charges.",
    request: z.object({
      token: tokenArg,
      credentialId: z.number().int().positive(),
      reservationId: z.string().trim().regex(/^\d+$/),
    }),
    response: z.object({
      filename: z.string(),
      contentType: z.string(),
      pdfBase64: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoBookingCredential(ctx, user.id, args.credentialId);
      const reservationId = normalizeReservationId(args.reservationId) as string;
      const detail = await paccoFetchReservation(cred.token as string, reservationId);
      // Detail lag/failure after payment must not strand the
      // ticket: live payment proof + tickets-list fallback in
      // paccoTicketPdf still returns the slip.
      const card = detail ? parseBookingInfoItem(detail) : null;
      const db = ctx.db<typeof schema>();
      const sameUserCreds = await db
        .select()
        .from(schema.qiwaCredentials)
        .where(eq(schema.qiwaCredentials.userId, user.id));
      const identityCredIds = new Set(
        sameUserCreds
          .filter((c) => c.id === cred.id || candidateIdentityMatches(c, cred))
          .map((c) => c.id),
      );
      const localRows = await db
        .select()
        .from(schema.examBookings)
        .where(eq(schema.examBookings.veoUserId, user.id))
        .orderBy(desc(schema.examBookings.id))
        .limit(100);
      const local = localRows.find(
        (r) =>
          normalizeReservationId(r.bookingId) === reservationId &&
          (r.credentialId === null || identityCredIds.has(r.credentialId)),
      );
      let provenPaid = Boolean(card && bookingInfoCardPaidProof(card));
      // Credit used / locally recorded paid proves the ticket even
      // when Qiwa detail/payments still lag reserved/pending.
      if (!provenPaid && local && !card?.cancelled) {
        provenPaid =
          local.paymentStatus === "paid" ||
          (await paccoCreditProofForRow(cred.token as string, local)).proven ||
          (await paccoTicketIssued(cred.token as string, reservationId));
      }
      if (!provenPaid && !(card?.cancelled && card.ticketAvailable)) {
        const s = await paccoPaymentStateForBooking(cred.token as string, reservationId);
        const status = (card?.status ?? "").toLowerCase();
        if (s.state !== "paid" || /cancel|withdraw|expired|rejected/.test(status)) {
          throw new Error(
            "Ticket sudhu confirmed booking er jonno — ei booking ekhono confirmed na.",
          );
        }
        provenPaid = true;
      }
      if (provenPaid && local) {
        await db
          .update(schema.examBookings)
          .set({ paymentStatus: "paid", credentialId: cred.id, bookingId: reservationId })
          .where(eq(schema.examBookings.id, local.id));
        await chargeBookingBalance(db, user, reservationId, bookingFlowOf(local));
        await logPaymentSuccess(db, user.id, local);
      }
      return paccoTicketPdf(cred.token as string, reservationId, cred);
    },
  }),

  // Certificate download (user 2026-12-15): pass thakle
  // Certificate, booking thakle Ticket; failed e ticket ache,
  // certificate na. Zip downloadCertificate: GET
  // exam_reservations/{id}?locale=en -> certificate{status:active,
  // pdf_url|id} -> certificates/{id}/show_pdf. Read-only.
  paccoCandidateBookingCertificate: defineAction({
    description:
      "Certificate PDF for one PASSED dashboard booking on a saved candidate: verify live passed result + active certificate on the reservation detail, then certificates/{id}/show_pdf (or the same-host pdf_url Qiwa sent). Failed/no-result refused. Certificate Price List fee deducts once per reservation after a valid PDF is returned.",
    request: z.object({
      token: tokenArg,
      credentialId: z.number().int().positive(),
      reservationId: z.string().trim().regex(/^\d+$/),
    }),
    response: z.object({
      filename: z.string(),
      contentType: z.string(),
      pdfBase64: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      await assertServiceBalance(db, user, "certificate");
      const cred = await paccoBookingCredential(ctx, user.id, args.credentialId);
      const detail = await paccoFetchReservation(
        cred.token as string,
        args.reservationId,
      );
      if (!detail) throw new Error("Booking not found on Qiwa — try again.");
      const card = parseBookingInfoItem(detail);
      if (!/^pass(ed)?$/i.test(card.testResult ?? "")) {
        throw new Error(
          "Certificate sudhu pass korle pawa jay — ei booking e pass result nai.",
        );
      }
      const root = paccoReservationRoot(detail);
      const cert =
        paccObj(root.certificate) ?? paccObj(detail.certificate) ?? null;
      const certStatus = (paccStr(cert?.status) ?? "").toLowerCase();
      if (!cert || (certStatus && certStatus !== "active")) {
        throw new Error("Certificate ekhono available na — pore abar try koro.");
      }
      // pdf_url only when it points back at the Qiwa API itself;
      // never send the candidate token to an arbitrary host.
      let path: string | null = null;
      const pdfUrl = paccStr(cert.pdf_url);
      if (pdfUrl && pdfUrl.startsWith(QIWA_API_BASE)) {
        path = pdfUrl.slice(QIWA_API_BASE.length) || null;
      }
      if (!path) {
        const certId = paccIdStr(cert.id);
        if (certId) {
          path = `/individual_labor_space/certificates/${encodeURIComponent(certId)}/show_pdf`;
        }
      }
      if (!path) {
        throw new Error("Certificate ekhono available na — pore abar try koro.");
      }
      const pdf = await paccoCallApiBinary(path, cred.token as string);
      const isPdf =
        pdf.bytes.length > 4 &&
        pdf.bytes[0] === 0x25 && pdf.bytes[1] === 0x50 &&
        pdf.bytes[2] === 0x44 && pdf.bytes[3] === 0x46;
      if (pdf.status < 200 || pdf.status >= 300 || !isPdf) {
        throw new Error(
          `Qiwa did not return the certificate PDF (HTTP ${pdf.status}) — try again shortly.`,
        );
      }
      await chargeServiceBalance(db, user, "certificate", `certificate:${args.reservationId}`);
      return {
        filename: `certificate_${args.reservationId}.pdf`,
        contentType: "application/pdf",
        pdfBase64: Buffer.from(pdf.bytes).toString("base64"),
      };
    },
  }),

  paccoBookingCancel: defineAction({
    description:
      "Cancels one booking on Qiwa (POST /individual_labor_space/exam_reservations/{id}/cancel {cancellation_reason}, like Pacco's cancelWithReason) and marks the VEO row cancelled.",
    request: z.object({
      token: tokenArg,
      bookingId: z.number().int().positive(),
      reason: z.string().trim().min(1).max(255),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.examBookings)
        .where(
          and(
            eq(schema.examBookings.id, args.bookingId),
            eq(schema.examBookings.veoUserId, user.id),
          ),
        )
        .limit(1);
      const booking = rows[0];
      if (!booking) throw new Error("Booking not found.");
      if (!booking.bookingId)
        throw new Error("This booking has no Qiwa reservation id.");
      const cred = booking.credentialId
        ? await paccoLoadCredential(ctx, user.id, booking.credentialId)
        : null;
      if (!cred || !cred.token)
        throw new Error(
          "The Qiwa credential for this booking is gone — the booking can only be cancelled on the real Qiwa site.",
        );
      const r = await paccoCallApi(
        "POST",
        `/individual_labor_space/exam_reservations/${booking.bookingId}/cancel`,
        { cancellation_reason: args.reason },
        cred.token,
      );
      if (r.status === 404) {
        throw new Error("Booking not found on Qiwa — it may already be gone.");
      }
      if (r.status < 200 || r.status >= 300) {
        paccoLogApiFailure("paccoBookingCancel", r);
        throw new Error(paccBookingMessage(r.data));
      }
      await db
        .update(schema.examBookings)
        .set({ paymentStatus: "cancelled" })
        .where(eq(schema.examBookings.id, booking.id));
      await logActivity(
        db,
        user.id,
        "exam-booking-cancel",
        `Cancelled Qiwa reservation ${booking.bookingId} (${args.reason}).`,
      );
      return { ok: true as const };
    },
  }),

  paccoNativeReschedulePrepare: defineAction({
    description:
      "Prepare native (no-credit) reschedule of an existing paid/confirmed booking: live-reads the reservation, verifies paid/ticket proof + future eligibility, resolves occupation/category/city/language, and ensures an owned local row for paccoBookingReschedule. No credit, card, cancel or Qiwa move in this step; balance gate applies before starting.",
    request: z.object({
      token: tokenArg,
      credentialId: z.number().int().positive(),
      reservationId: z.string().trim().regex(/^\d+$/),
    }),
    response: z.object({
      bookingId: z.number(),
      reservationId: z.string(),
      credentialId: z.number(),
      occupation: z.object({ id: z.string(), name: z.string(), categoryId: z.number() }),
      city: z.string(),
      languageCode: z.string().nullable(),
      oldDate: z.string().nullable(),
      oldTime: z.string().nullable(),
      oldCentre: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      await assertBookingBalance(db, user, "reschedule");
      const cred = await paccoBookingCredential(ctx, user.id, args.credentialId);
      const reservationId = normalizeReservationId(args.reservationId) as string;
      const detail = await paccoFetchReservation(cred.token as string, reservationId);
      if (!detail) throw new Error("Booking Qiwa theke load hoi nai — abar try koro.");
      let card = parseBookingInfoItem(detail);
      if (!card.bookingNo) card.bookingNo = reservationId;
      if (card.bookingNo !== reservationId)
        throw new Error("Qiwa onno booking return koreche — reschedule theme geche.");
      let provenPaid = bookingInfoCardPaidProof(card);
      if (!provenPaid) {
        const state = await paccoPaymentStateForBooking(cred.token as string, reservationId);
        provenPaid = state.state === "paid";
      }
      if (!provenPaid)
        provenPaid = await paccoTicketIssued(cred.token as string, reservationId);
      if (provenPaid) card = applyBookingInfoPaidEvidence(card);
      const eligibility = nativeRescheduleEligibility(card, paccoDhakaToday());
      if (!eligibility.eligible)
        throw new Error(eligibility.reason ?? "Ei booking native reschedule hobe na.");

      const root = paccoReservationRoot(detail);
      const occObj = paccObj(root.occupation) ?? paccObj(detail.occupation) ?? {};
      const detailCategory =
        paccNum(occObj.category_id) ??
        paccNum(paccObj(occObj.category)?.id) ??
        paccNum(root.category_id);
      const occupationRows = await db.select().from(schema.occupations);
      const normName = (v: string | null | undefined) =>
        (v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
      const dbOcc = occupationRows.find(
        (o) =>
          (card.occupationId && o.paccId === card.occupationId) ||
          (card.occupation && normName(o.name) === normName(card.occupation)),
      );
      const staticOcc = STATIC_CENTRE_SEARCH_OCCUPATIONS.find(
        (o) =>
          (card.occupationId && o.id === card.occupationId) ||
          (card.occupation && normName(o.name) === normName(card.occupation)),
      );
      const occupationId = card.occupationId ?? dbOcc?.paccId ?? staticOcc?.id ?? null;
      const occupationName = card.occupation ?? dbOcc?.name ?? staticOcc?.name ?? null;
      const categoryId = detailCategory ?? dbOcc?.categoryId ?? staticOcc?.categoryId ?? null;
      if (!occupationId || !occupationName || categoryId === null)
        throw new Error("Booking er occupation/category Qiwa theke confirm hoi nai — Exam Booking e occupation load kore abar try koro.");

      const sameUserCreds = await db.select().from(schema.qiwaCredentials)
        .where(eq(schema.qiwaCredentials.userId, user.id));
      const identityCredIds = new Set(
        sameUserCreds
          .filter((c) => c.id === cred.id || candidateIdentityMatches(c, cred))
          .map((c) => c.id),
      );
      const localRows = await db.select().from(schema.examBookings)
        .where(eq(schema.examBookings.veoUserId, user.id))
        .orderBy(desc(schema.examBookings.id)).limit(100);
      const existing = localRows.find(
        (r) =>
          normalizeReservationId(r.bookingId) === reservationId &&
          (r.credentialId === null || identityCredIds.has(r.credentialId)),
      );
      const city = existing?.city ?? card.city;
      if (!city) throw new Error("Booking er city Qiwa theke ashe nai — reschedule load hobe na.");
      const languageCode = card.languageCode ?? existing?.examLanguage ?? null;
      const values = {
        credentialId: cred.id,
        bookingId: reservationId,
        occupation: occupationId,
        city,
        availableDate: card.testDate,
        examLanguage: languageCode,
        testCenterName: card.testCenter ?? existing?.testCenterName ?? null,
        testCenterCity: existing?.testCenterCity ?? card.city,
        examTime: card.testTime ?? existing?.examTime ?? null,
        availableSeats: card.availableSeats ?? existing?.availableSeats ?? null,
        paymentStatus: "paid",
        // Keep the original flow until the native move succeeds:
        // Booking Info reconciliation must not charge the reschedule
        // fee merely for preparing/opening the booking.
        balanceFlow: existing?.balanceFlow ?? "booking",
      };
      let bookingId: number;
      if (existing) {
        await db.update(schema.examBookings).set(values)
          .where(eq(schema.examBookings.id, existing.id));
        bookingId = existing.id;
      } else {
        const inserted = await db.insert(schema.examBookings)
          .values({ veoUserId: user.id, ...values })
          .returning({ id: schema.examBookings.id });
        bookingId = inserted[0]!.id;
      }
      return {
        bookingId,
        reservationId,
        credentialId: cred.id,
        occupation: { id: occupationId, name: occupationName, categoryId },
        city,
        languageCode,
        oldDate: card.testDate,
        oldTime: card.testTime,
        oldCentre: card.testCenter,
      };
    },
  }),

  paccoBookingReschedule: defineAction({
    description:
      "Native no-credit reschedule: moves an existing paid/confirmed booking to a live-verified new session on Qiwa (POST /individual_labor_space/exam_reservations/{id}/reschedule {id, exam_session_id, language_code}) changing date/language only — no cancel, credit or card. Centre/time/date are live-verified after the move (mismatch/unverified reverts, no charge); stays pending until paccoBookingConfirmReschedule deducts the SVP Reservation fee once.",
    request: z.object({
      token: tokenArg,
      bookingId: z.number().int().positive(),
      newSelectionRef: z.string().trim().min(1).max(100),
      // The date the operator picked for the new session; the VEO
      // row's date must move with the session (it previously kept
      // the old date beside the new centre/time).
      newDate: z
        .string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
        .optional(),
      languageCode: examLanguageCode.optional(),
    }),
    response: z.object({
      ok: z.literal(true),
      pending: z.literal(true),
      booking: paccoBookingShape,
    }),
    async handler(ctx, requestArgs) {
      const user = await requireUser(ctx, requestArgs.token);
      const selection = resolveSelectionRef(requestArgs.newSelectionRef, {
        userId: user.id, kinds: ["live", "verified", "search"],
      });
      if (selection.collectedOnly || !selection.sessionId) {
        throw new Error("This session needs live verification before reschedule. Search the sessions again.");
      }
      const args = { ...requestArgs, newSessionId: selection.sessionId };
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.examBookings)
        .where(
          and(
            eq(schema.examBookings.id, args.bookingId),
            eq(schema.examBookings.veoUserId, user.id),
          ),
        )
        .limit(1);
      const booking = rows[0];
      if (!booking) throw new Error("Booking not found.");
      if (!booking.bookingId)
        throw new Error("This booking has no Qiwa reservation id.");
      const cred = booking.credentialId
        ? await paccoLoadCredential(ctx, user.id, booking.credentialId)
        : null;
      if (!cred || !cred.token)
        throw new Error(
          "The Qiwa credential for this booking is gone — reschedule on the real Qiwa site.",
        );
      const token = cred.token;
      const reservationId = normalizeReservationId(booking.bookingId) as string;
      if (
        (selection.credentialId !== undefined && selection.credentialId !== booking.credentialId) ||
        (selection.occupationId !== undefined && booking.occupation && selection.occupationId !== booking.occupation) ||
        (selection.date !== undefined && requestArgs.newDate !== undefined && selection.date !== requestArgs.newDate) ||
        (selection.languageCode !== undefined && requestArgs.languageCode !== undefined && selection.languageCode !== requestArgs.languageCode) ||
        !selection.testCenterName
      ) {
        throw new Error("Selected session booking er sathe mile nai / centre live verified na — sessions abar search kore select koro. Reschedule hoi nai.");
      }
      // Balance gate before the reschedule move (server-side).
      await assertBookingBalance(db, user, "reschedule");

      // Step 1: old reservation (Pacco fetches it first).
      const old = await paccoFetchReservation(token, reservationId);
      if (!old) throw new Error("Could not read this reservation from Qiwa.");
      const oldSessionId =
        paccIdStr(old.exam_session_id) ??
        paccIdStr(paccObj(old.exam_session)?.id) ??
        booking.examSession;
      let oldCard = parseBookingInfoItem(old);
      if (!oldCard.bookingNo) oldCard.bookingNo = reservationId;
      let oldPaid = bookingInfoCardPaidProof(oldCard);
      if (!oldPaid) {
        const state = await paccoPaymentStateForBooking(token, reservationId);
        oldPaid = state.state === "paid";
      }
      if (!oldPaid) oldPaid = await paccoTicketIssued(token, reservationId);
      if (oldPaid) oldCard = applyBookingInfoPaidEvidence(oldCard);
      const eligibility = nativeRescheduleEligibility(oldCard, paccoDhakaToday());
      if (!eligibility.eligible)
        throw new Error(eligibility.reason ?? "Ei booking native reschedule hobe na.");
      const langToUse =
        args.languageCode ?? selection.languageCode ?? oldCard.languageCode ?? booking.examLanguage;
      if (!langToUse)
        throw new Error("Exam language select koro — language chara native reschedule hobe na.");

      // Pending row (Pacco updateOrInsert on reschedule_pending).
      await db
        .insert(schema.reschedulePending)
        .values({
          veoUserId: user.id,
          reservationId,
          oldSessionId,
          newSessionId: args.newSessionId,
          languageCode: langToUse,
          status: "pending",
        })
        .onConflictDoUpdate({
          target: [
            schema.reschedulePending.veoUserId,
            schema.reschedulePending.reservationId,
          ],
          set: {
            oldSessionId,
            newSessionId: args.newSessionId,
            languageCode: langToUse,
            status: "pending",
          },
        });

      // Step 2: PACC reschedule.
      const r = await paccoCallApi(
        "POST",
        `/individual_labor_space/exam_reservations/${reservationId}/reschedule`,
        {
          id: Number(reservationId),
          exam_session_id: args.newSessionId,
          language_code: langToUse,
        },
        token,
      );
      if (r.status < 200 || r.status >= 300) {
        await db
          .delete(schema.reschedulePending)
          .where(
            and(
              eq(schema.reschedulePending.veoUserId, user.id),
              eq(schema.reschedulePending.reservationId, reservationId),
            ),
          );
        paccoLogApiFailure("paccoBookingReschedule", r);
        throw new Error(paccBookingMessage(r.data));
      }

      // Step 3: fetch the new details and update the VEO row.
      const updated =
        (await paccoFetchReservation(token, reservationId)) ??
        paccObj(r.data);
      // Date moves with the session: operator-picked date first,
      // else the date part of Qiwa's new start_at. Centre fields
      // only overwrite when Qiwa actually returned them — an empty
      // detail shape must not wipe the known centre/address/seats.
      const movedDate =
        args.newDate ?? selection.date ??
        (updated
          ? paccoReservationDetails(updated, booking.city ?? "").startAt?.slice(0, 10)
          : undefined);
      if (updated) {
        const d = paccoReservationDetails(updated, booking.city ?? "");
        const updatedSessionId =
          paccIdStr(d.sessionObj.id) ??
          paccIdStr(paccObj(paccoReservationRoot(updated).exam_session)?.id);
        const liveVerified =
          Boolean(d.testCenterName && d.startAt) &&
          (!updatedSessionId || updatedSessionId === args.newSessionId) &&
          (!movedDate || d.startAt?.slice(0, 10) === movedDate);
        if (!liveVerified || centreSelectionMismatch(selection.testCenterName, d.testCenterName)) {
          // Selected centre != Qiwa-assigned centre: revert the
          // move, drop the pending row, never confirm/charge.
          const revert = oldSessionId
            ? await paccoCallApi(
                "POST",
                `/individual_labor_space/exam_reservations/${reservationId}/reschedule`,
                { id: Number(reservationId), exam_session_id: oldSessionId, language_code: langToUse },
                token,
              )
            : null;
          await db
            .delete(schema.reschedulePending)
            .where(
              and(
                eq(schema.reschedulePending.veoUserId, user.id),
                eq(schema.reschedulePending.reservationId, reservationId),
              ),
            );
          throw new Error(
            `Centre/time live verify hoi nai — selected ${selection.testCenterName} ${movedDate ?? ""}, Qiwa assigned ${d.testCenterName?.trim() ? d.testCenterName : "no centre name"} ${d.startAt ?? ""}. Reschedule confirm/charge hoi nai${revert && revert.status >= 200 && revert.status < 300 ? "; old session e revert kora hoiche" : "; revert confirm hoi nai, Qiwa te check koro"}.`,
          );
        }
        await db
          .update(schema.examBookings)
          .set({
            examSession: args.newSessionId,
            availableDate: movedDate ?? booking.availableDate,
            examTime: d.startAt ?? booking.examTime,
            testCenterId: d.testCenterId ?? booking.testCenterId,
            testCenterName: d.testCenterName ?? booking.testCenterName,
            testCenterAddress:
              d.testCenterAddress || booking.testCenterAddress,
            testCenterCity:
              d.testCenterName !== null
                ? d.testCenterCity
                : booking.testCenterCity,
            // Search city stays the booking city; centre city is
            // separate (Cumilla search can assign Brahmanbaria).
            city: booking.city ?? d.testCenterCity,
            examLanguage: langToUse,
            paymentStatus: "paid",
            availableSeats:
              d.availableSeats > 0
                ? d.availableSeats
                : booking.availableSeats,
            verificationCode: d.verificationCode ?? booking.verificationCode,
            balanceFlow: "reschedule",
          })
          .where(eq(schema.examBookings.id, booking.id));
      } else {
        const revert = oldSessionId
          ? await paccoCallApi(
              "POST",
              `/individual_labor_space/exam_reservations/${reservationId}/reschedule`,
              { id: Number(reservationId), exam_session_id: oldSessionId, language_code: langToUse },
              token,
            )
          : null;
        await db.delete(schema.reschedulePending).where(and(
          eq(schema.reschedulePending.veoUserId, user.id),
          eq(schema.reschedulePending.reservationId, reservationId),
        ));
        throw new Error(
          `Qiwa move er por centre/time live verify hoi nai. Reschedule confirm/charge hoi nai${revert && revert.status >= 200 && revert.status < 300 ? "; old session e revert kora hoiche" : "; revert confirm hoi nai, Qiwa te check koro"}.`,
        );
      }
      const fresh = await db
        .select()
        .from(schema.examBookings)
        .where(eq(schema.examBookings.id, booking.id))
        .limit(1);
      const row = fresh[0];
      if (!row) throw new Error("Booking vanished while rescheduling.");
      return {
        ok: true as const,
        pending: true as const,
        booking: (markSelectionRefUsed(requestArgs.newSelectionRef), await paccoBookingPublic(db, row)),
      };
    },
  }),

  paccoBookingConfirmReschedule: defineAction({
    description:
      "Confirms a pending native reschedule only after live Qiwa detail proves the new session/centre/time and paid/ticket status; then deducts the SVP Reservation reschedule fee exactly once. Already-confirmed is idempotent; unverified stays pending with no charge.",
    request: z.object({
      token: tokenArg,
      bookingId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.examBookings)
        .where(and(
          eq(schema.examBookings.id, args.bookingId),
          eq(schema.examBookings.veoUserId, user.id),
        )).limit(1);
      const booking = rows[0];
      if (!booking || !booking.bookingId) throw new Error("Booking not found.");
      const reservationId = normalizeReservationId(booking.bookingId) as string;
      const pending = await db.select().from(schema.reschedulePending)
        .where(and(
          eq(schema.reschedulePending.veoUserId, user.id),
          eq(schema.reschedulePending.reservationId, reservationId),
        )).limit(1);
      const pend = pending[0];
      if (!pend) throw new Error("No pending reschedule for this booking.");
      if (pend.status === "confirmed") return { ok: true as const };
      await assertBookingBalance(db, user, "reschedule");
      const cred = booking.credentialId
        ? await paccoLoadCredential(ctx, user.id, booking.credentialId)
        : null;
      if (!cred || !cred.token)
        throw new Error("The Qiwa credential for this booking is gone — reschedule confirm hobe na.");
      const detail = await paccoFetchReservation(cred.token, reservationId);
      if (!detail)
        throw new Error("Qiwa theke rescheduled booking verify hoi nai — abar try koro, charge hoi nai.");
      let card = parseBookingInfoItem(detail);
      if (!card.bookingNo) card.bookingNo = reservationId;
      let provenPaid = bookingInfoCardPaidProof(card);
      if (!provenPaid) {
        const state = await paccoPaymentStateForBooking(cred.token, reservationId);
        provenPaid = state.state === "paid";
      }
      if (!provenPaid) provenPaid = await paccoTicketIssued(cred.token, reservationId);
      if (provenPaid) card = applyBookingInfoPaidEvidence(card);
      const d = paccoReservationDetails(detail, booking.city ?? "");
      const liveSessionId =
        paccIdStr(d.sessionObj.id) ??
        paccIdStr(paccObj(paccoReservationRoot(detail).exam_session)?.id);
      const eligibility = nativeRescheduleEligibility(card, paccoDhakaToday());
      if (
        !provenPaid || !eligibility.eligible || !d.testCenterName || !d.startAt ||
        (pend.newSessionId && liveSessionId && liveSessionId !== pend.newSessionId)
      ) {
        throw new Error("Rescheduled centre/time/paid status live verify hoi nai — abar try koro, charge hoi nai.");
      }
      await db.update(schema.reschedulePending)
        .set({ status: "confirmed" })
        .where(and(
          eq(schema.reschedulePending.id, pend.id),
          eq(schema.reschedulePending.status, "pending"),
        ));
      await db.update(schema.examBookings).set({
        bookingId: reservationId,
        credentialId: cred.id,
        examSession: pend.newSessionId ?? booking.examSession,
        availableDate: d.startAt.slice(0, 10),
        examTime: d.startAt,
        examLanguage: pend.languageCode ?? booking.examLanguage,
        testCenterId: d.testCenterId ?? booking.testCenterId,
        testCenterName: d.testCenterName,
        testCenterAddress: d.testCenterAddress || booking.testCenterAddress,
        testCenterCity: d.testCenterCity,
        availableSeats: d.availableSeats > 0 ? d.availableSeats : booking.availableSeats,
        paymentStatus: "paid",
        balanceFlow: "reschedule",
      }).where(eq(schema.examBookings.id, booking.id));
      await chargeBookingBalance(db, user, reservationId, "reschedule");
      const fresh = await db.select().from(schema.examBookings)
        .where(eq(schema.examBookings.id, booking.id)).limit(1);
      if (fresh[0]) await logPaymentSuccess(db, user.id, fresh[0]);
      return { ok: true as const };
    },
  }),

  paccoBookingRevertReschedule: defineAction({
    description:
      "Reverts a pending reschedule: moves the reservation back to its old session on Qiwa (POST .../reschedule with the old session id, like Pacco's revertReschedule) and deletes the pending row.",
    request: z.object({
      token: tokenArg,
      bookingId: z.number().int().positive(),
    }),
    response: z.object({ ok: z.literal(true) }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.examBookings)
        .where(
          and(
            eq(schema.examBookings.id, args.bookingId),
            eq(schema.examBookings.veoUserId, user.id),
          ),
        )
        .limit(1);
      const booking = rows[0];
      if (!booking || !booking.bookingId)
        throw new Error("Booking not found.");
      const pending = await db
        .select()
        .from(schema.reschedulePending)
        .where(
          and(
            eq(schema.reschedulePending.veoUserId, user.id),
            eq(schema.reschedulePending.reservationId, booking.bookingId),
          ),
        )
        .limit(1);
      const pend = pending[0];
      if (!pend) throw new Error("No pending reschedule for this booking.");
      const cred = booking.credentialId
        ? await paccoLoadCredential(ctx, user.id, booking.credentialId)
        : null;
      if (!cred || !cred.token)
        throw new Error(
          "The Qiwa credential for this booking is gone — revert on the real Qiwa site.",
        );
      const r = await paccoCallApi(
        "POST",
        `/individual_labor_space/exam_reservations/${booking.bookingId}/reschedule`,
        {
          id: Number(booking.bookingId),
          exam_session_id: pend.oldSessionId,
          language_code: pend.languageCode ?? "en",
        },
        cred.token,
      );
      if (r.status < 200 || r.status >= 300) {
        paccoLogApiFailure("paccoBookingRevertReschedule", r);
        throw new Error(paccBookingMessage(r.data));
      }
      await db
        .delete(schema.reschedulePending)
        .where(eq(schema.reschedulePending.id, pend.id));
      // Refresh the VEO row from Qiwa after the revert.
      const updated = await paccoFetchReservation(
        cred.token,
        booking.bookingId,
      );
      if (updated) {
        const d = paccoReservationDetails(updated, booking.city ?? "");
        await db
          .update(schema.examBookings)
          .set({
            examSession: pend.oldSessionId,
            availableDate:
              d.startAt?.slice(0, 10) ?? booking.availableDate,
            examTime: d.startAt ?? booking.examTime,
            testCenterName: d.testCenterName ?? booking.testCenterName,
            testCenterAddress:
              d.testCenterAddress || booking.testCenterAddress,
            testCenterCity:
              d.testCenterName !== null
                ? d.testCenterCity
                : booking.testCenterCity,
          })
          .where(eq(schema.examBookings.id, booking.id));
      }
      return { ok: true as const };
    },
  }),


  // ----- Reschedule inside Exam Booking (zip-traced 2026-12-13) -----
  // Zip has two paths: (A) native POST exam_reservations/{id}/
  // reschedule (ReservedExamBookingController, existing
  // paccoBookingReschedule above); (B) credit rebook
  // (ExamBookingController rescheduleCreate/checkCredit/
  // rescheduleBookSingleSession/rescheduleKeepOneCancelRest):
  // cancelling a paid slip leaves a reservation credit on the Qiwa
  // account (GET /users/{paccUserId}/balance?methodology_type=
  // in_person), the operator books again normally, then POST
  // /individual_labor_space/reservation_credits/use
  // {methodology_type, reservation_id, occupation_id} pays the new
  // booking with the credit — no card. User direction 2026-12-13:
  // NO separate Reschedule section; cancelled bookings are booked
  // again through Exam Booking itself.

  paccoRescheduleCredits: defineAction({
    description:
      "Reservation-credit balance for one saved Qiwa account (Pacco checkCredit: decode PACC user id from the token, GET /users/{id}/balance?methodology_type=in_person). Read-only. credits is null when Qiwa did not answer — never guessed.",
    request: z.object({
      token: tokenArg,
      credentialId: z.number().int().positive(),
      occupationId: z.string().trim().min(1).max(50).optional(),
    }),
    response: z.object({
      credits: z.number().nullable(),
      note: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoBookingCredential(ctx, user.id, args.credentialId);
      const r = await paccoReservationCredits(
        cred.token as string,
        args.occupationId,
      );
      return { credits: r.credits, note: r.note };
    },
  }),

  paccoVerifiedCenters: defineAction({
    description:
      "Internal learned verified centres: future sessions (shared exam_sessions DB) with proved centre + time for this occupation/category + city, nearest date first. The UI merges these directly into Sessions rows (no separate Verified Test Centers section). Read-only; centres are never invented. Seats are as last learned and may have changed.",
    request: z.object({
      token: z.string().min(1),
      credentialId: z.number().int().positive(),
      occupationId: z.string().trim().min(1).max(50),
      // Mirrors the user's live contract (network screenshot
      // 2026-12-13 22:26 +06): verified-centers?category_id=159&…
      // — category_id is the key; city narrows when given; date
      // filters only when given.
      categoryId: z.number().int(),
      city: z.string().trim().min(1).max(100).optional(),
      date: z
        .string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
    }),
    response: z.object({
      centers: z.array(browserVerifiedCentreShape),
      singleCenterCity: paccoSingleCenterCityShape,
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      await paccoBookingCredential(ctx, user.id, args.credentialId);
      const db = ctx.db<typeof schema>();
      return {
        centers: (await paccoVerifiedCentreRows(db, args)).slice(0, 100)
          .map((r) => browserVerifiedCentre(user.id, args, r)),
        singleCenterCity: await paccoSingleCenterCity(db, args.city),
      };
    },
  }),

  paccoVerifiedCentersScan: defineAction({
    description:
      "Internal multi-date verified-centre scan: reads ALL available dates for this occupation/category + city, then resolves the selected date and each date with no learned centre yet through the same resolver as booking (shared DB, scanner backfill, bounded probe+payment-detail reveal where Qiwa allows), learning every resolved centre into the shared verified DB so centres merge into session rows. Sequential dates, ONE shared probe budget for the whole run, stop on credit-block/pending lock/auth/limit/probe block; probe reservations are released, never kept; no credit is ever spent. A credit-holding account is detected up front — Qiwa refuses the payment reveal while credit exists, so the scan auto-picks a saved Active zero-credit candidate (configured reveal candidate preferred, credit credential excluded) to run the reveal probes; if none is saved the note says to login a candidate without credit once in Exam Booking.",
    request: z.object({
      token: tokenArg,
      credentialId: z.number().int().positive(),
      occupationId: z.string().trim().min(1).max(50),
      categoryId: z.number().int(),
      city: z.string().trim().min(1).max(100),
      languageCode: examLanguageCode.optional(),
      countryId: z.number().int().nullable().optional(),
      // Selected booking date: scanned first so remaining session
      // rows on that date can learn centres.
      date: z
        .string()
        .trim()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
    }),
    response: z.object({
      centers: z.array(browserVerifiedCentreShape),
      singleCenterCity: paccoSingleCenterCityShape,
      creditBlocked: z.boolean(),
      note: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoBookingCredential(
        ctx,
        user.id,
        args.credentialId,
      );
      const db = ctx.db<typeof schema>();
      // Auto-pick reveal candidate like centre search: configured
      // preferred, otherwise ANY saved Active zero-credit candidate
      // (credit credential excluded). Previously only a manually
      // configured candidate was used, so with none configured and
      // credit on this account the scan probe budget was 0 and
      // verified stayed 0 forever. Auto-pick when this account
      // holds credit (or its balance is unconfirmed — the scan
      // re-checks and only uses the reveal candidate under credit);
      // a confirmed zero-credit account reveals on itself.
      let revealCred: QiwaCredentialRow | null = null;
      let autoPickNote: string | null = null;
      const ownCredits = await paccoReservationCredits(
        cred.token as string,
        args.occupationId,
      );
      if (ownCredits.credits === null || ownCredits.credits > 0) {
        const { pick, cred: pickedCred } =
          await paccoAutoPickRevealCandidate(db, user.id, {
            occupationId: args.occupationId,
            excludeCredentialId: cred.id,
            categoryId: args.categoryId,
          });
        if (pick.kind === "picked" && pickedCred) {
          revealCred = pickedCred;
          if (pick.locked.length > 0)
            autoPickNote = `Locked reveal candidate ${lockedCandidateNames(pick.locked)} skip kore rotate kore ${pickedCred.name} diye reveal cholche.`;
        } else {
          autoPickNote = rescheduleAutoRevealNoneNote(
            pick.kind === "picked" ? "unconfirmed" : pick.kind,
            pick.locked,
          );
        }
      } else {
        const revealId = await paccoRevealCandidateId(db, user.id);
        if (revealId && revealId !== cred.id) {
          try { revealCred = await paccoBookingCredential(ctx, user.id, revealId); } catch { revealCred = null; }
        }
      }
      const scan = await paccoVerifiedMultiDateScan(db, user.id, cred, revealCred, args);
      return {
        centers: (await paccoVerifiedCentreRows(db, args)).slice(0, 100)
          .map((r) => browserVerifiedCentre(user.id, args, r)),
        singleCenterCity: await paccoSingleCenterCity(db, args.city),
        creditBlocked: scan.creditBlocked,
        // None-note only when the scan actually hit the credit
        // block — an unconfirmed own balance that turned out
        // zero-credit reveals on itself and needs no blocker note.
        note: browserNote(autoPickNote ? `${scan.note} ${autoPickNote}` : scan.note) ?? "",
      };
    },
  }),

  paccoRevealCandidate: defineAction({
    description: "Operator-configured reveal candidate for the credit-reschedule process: a saved candidate without reservation credit, chosen and confirmed once, auto-used for centre reveal probes (released, learned to shared verified DB) while the booking account holds credit. GET when revealCredentialId omitted; set/clear with confirmed:true. No secret values stored — only the credential id.",
    request: z.object({
      token: z.string(),
      revealCredentialId: z.number().int().positive().nullable().optional(),
      confirmed: z.literal(true).optional(),
    }),
    response: z.object({ configured: z.boolean(), note: z.string() }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      if (args.revealCredentialId === undefined) {
        return { configured: (await paccoRevealCandidateId(db, user.id)) !== null, note: "Reveal candidate setting read." };
      }
      if (!args.confirmed) throw new Error("Confirm the reveal candidate first — its account will run centre-reveal probes automatically in the credit process (probes released, no credit or card).");
      if (args.revealCredentialId !== null) await paccoBookingCredential(ctx, user.id, args.revealCredentialId);
      await db.insert(schema.settings).values({ key: `reveal_candidate:${user.id}`, value: args.revealCredentialId === null ? "" : String(args.revealCredentialId) }).onConflictDoUpdate({ target: schema.settings.key, set: { value: args.revealCredentialId === null ? "" : String(args.revealCredentialId) } });
      return { configured: args.revealCredentialId !== null, note: args.revealCredentialId === null ? "Reveal candidate cleared." : "Reveal candidate saved — centre reveal in the credit process will run on that candidate automatically (probes released, no credit or card)." };
    },
  }),

  paccoVerifiedCentersImport: defineAction({
    description:
      "Internal operator import of a verified-centers response (same shape as Pacco GET /verified-centers: {verified_sessions:[{numeric_session_id,test_center_name,address,city,date,time,category_id}]}) into the shared learned exam_sessions DB, marked source verified_import, for merging into session rows after a redeploy wipes the DB. Each row validated (numeric id, real centre name, future date, category, city); junk rejected with reasons. No Qiwa call, no reservation, no credit spent.",
    request: z.object({
      token: z.string().min(1),
      credentialId: z.number().int().positive(),
      occupationId: z.string().trim().min(1).max(50),
      categoryId: z.number().int(),
      city: z.string().trim().min(1).max(100),
      jsonText: z.string().min(2).max(200_000),
    }),
    response: z.object({
      centers: z.array(browserVerifiedCentreShape),
      singleCenterCity: paccoSingleCenterCityShape,
      imported: z.number(),
      rejected: z.array(
        z.object({ index: z.number(), reason: z.string() }),
      ),
      note: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      await paccoBookingCredential(ctx, user.id, args.credentialId);
      const db = ctx.db<typeof schema>();
      const { rows, rejected } = parseVerifiedCentersImport(
        args.jsonText,
        paccoDhakaToday(),
      );
      const imported = learnVerifiedSessions(db, rows);
      const centers = await paccoVerifiedCentreRows(db, args);
      return {
        centers: centers.slice(0, 100).map((r) => browserVerifiedCentre(user.id, args, r)),
        singleCenterCity: await paccoSingleCenterCity(db, args.city),
        imported,
        rejected,
        note:
          imported > 0
            ? `Imported ${imported} verified centre session(s)${rejected.length ? `, rejected ${rejected.length} row(s)` : ""}. ${centers.length} verified centre(s) now learned for ${args.city} session rows.`
            : `Nothing imported${rejected.length ? ` — ${rejected.length} row(s) rejected` : ""}. ${centers.length} verified centre(s) learned for ${args.city} session rows.`,
      };
    },
  }),


  // Other-candidate centre reveal (operator-confirmed only). Zip
  // mechanism: ExamAvailabilityController::getSessions probes with
  // a master/other credential and reads the centre off the
  // reservation — but it never cancels and is not part of credit
  // reschedule. VEO's safe version: the operator picks another
  // saved candidate WITHOUT reservation credit, confirms in the
  // UI, and that candidate's account runs the normal booking
  // resolver for this one date (DB, scanner, session detail,
  // bounded probe+payment reveal, probes RELEASED, never kept,
  // no card, no credit spent on either account). Centres learned
  // go to the shared DB, so the credit account's session rows show
  // real Qiwa centres afterwards. The reveal
  // candidate's payment checkout stays pending ~8-10 minutes and
  // locks that category on their account — the UI says so.
  paccoRescheduleRevealCentres: defineAction({
    description:
      "Operator-confirmed centre reveal for a credit-blocked reschedule using another saved candidate without reservation credit (zip ExamAvailability master-credential probe mechanism, made safe): runs the booking resolver for one date on the reveal candidate, probe reservations released, centres learned into the shared DB. No credit or card on either account. Reveal candidate must have zero reservation credit for the occupation.",
    request: z.object({
      token: z.string().min(1),
      credentialId: z.number().int().positive(),
      revealCredentialId: z.number().int().positive(),
      occupationId: z.string().trim().min(1).max(50),
      categoryId: z.number().int(),
      city: z.string().trim().min(1).max(100),
      date: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
      languageCode: examLanguageCode.optional(),
      countryId: z.number().int().nullable().optional(),
      confirmed: z.literal(true),
      currentRefs: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
    }),
    response: z.object({
      sessions: z.array(browserCentreRowShape),
      resolvedCount: z.number(),
      note: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      if (args.revealCredentialId === args.credentialId) {
        throw new Error(
          "Pick a different candidate for the reveal — this account holds the credit that blocks Qiwa's centre lookup.",
        );
      }
      await paccoBookingCredential(ctx, user.id, args.credentialId);
      const revealCred = await paccoBookingCredential(
        ctx,
        user.id,
        args.revealCredentialId,
      );
      const credits = await paccoReservationCredits(
        revealCred.token as string,
        args.occupationId,
      );
      if (credits.credits === null) {
        throw new Error(
          `Could not confirm the reveal candidate has no reservation credit (${credits.note ?? "Qiwa did not answer"}). Nothing was probed.`,
        );
      }
      if (credits.credits > 0) {
        throw new Error(
          "That candidate also holds reservation credit, so Qiwa would refuse the centre reveal on their account too. Pick a candidate without credit. Nothing was probed.",
        );
      }
      const db = ctx.db<typeof schema>();
      const currentRefBySession = new Map<string, string>();
      for (const ref of args.currentRefs ?? []) {
        try {
          const current = resolveSelectionRef(ref, {
            userId: user.id, kinds: ["live", "verified", "search"],
          });
          if (current.sessionId) currentRefBySession.set(current.sessionId, ref);
        } catch { /* expired current ref: row simply will not merge */ }
      }
      // Exact bridge only: reveal rows may carry the numeric Qiwa
      // session id (DB-served) while the credit account's current
      // rows carry the placeholder token for the same session.
      // exam_sessions.token is that learned exact mapping; without
      // it the reveal resolved centres were silently filtered out
      // and the credit row stayed Centre-after-Reserve. No
      // date/time/centre borrowing is introduced.
      const browserRevealSessions = async (rows: Parameters<typeof browserCentreRow>[2][]) => {
        const ids = [...new Set(rows.map((r) => r.sessionId).filter(Boolean))];
        const learned = ids.length
          ? await db.select().from(schema.examSessions).where(or(
              inArray(schema.examSessions.session, ids),
              inArray(schema.examSessions.token, ids),
            ))
          : [];
        const bridge = new Map<string, string>();
        for (const row of learned) {
          if (row.token) {
            bridge.set(row.session, row.token);
            bridge.set(row.token, row.session);
          }
        }
        return rows.slice(0, 100).flatMap((row) => {
          const mapped = browserCentreRow(user.id, args, row);
          const bridged = bridge.get(row.sessionId);
          const currentRef =
            currentRefBySession.get(row.sessionId) ??
            (bridged ? currentRefBySession.get(bridged) : undefined);
          if ((args.currentRefs?.length ?? 0) > 0 && !currentRef) return [];
          return [{ ...mapped, selectionRef: currentRef ?? mapped.selectionRef }];
        });
      };
      const block = await probeBlockCheck(db, user.id, revealCred);
      if (block) {
        throw new Error(
          "Probing is blocked for the reveal candidate. Clean up the held reservation first. Nothing was probed.",
        );
      }
      const finderArgs: CenterFinderArgs = {
        credentialId: args.revealCredentialId,
        categoryId: args.categoryId,
        occupationId: args.occupationId,
        city: args.city,
        date: args.date,
        countryId: args.countryId ?? null,
        languageCode: args.languageCode ?? null,
        keepProbeDrafts: false,
        probeBudget: { remaining: PROBE_RESERVATION_MAX_PER_RUN },
      };
      const key = centerFinderKey(user.id, finderArgs);
      const lastRun = centerFinderLastRun.get(key) ?? 0;
      if (Date.now() - lastRun < CENTER_FINDER_MIN_RERUN_MS) {
        const rows = await centerFinderReadCache(db, user.id, finderArgs);
        if (rows.length > 0) {
          const cached = await centerFinderToResult(
            db,
            user.id,
            revealCred,
            finderArgs,
            rows,
            {
              stale: false,
              fixSearchRan: false,
              fixSearchSkipped: true,
              note: null,
            },
          );
          return {
            sessions: await browserRevealSessions(cached.sessions),
            resolvedCount: cached.resolvedCount,
            note: `Reveal for ${args.date} ran less than 5 minutes ago on that candidate — showing its learned result (${cached.resolvedCount} resolved). No new probe, no credit or card used.`,
          };
        }
      }
      const result = await centerFinderRunFixSearch(
        db,
        user.id,
        revealCred,
        finderArgs,
      );
      if (
        (result.note ?? "").includes("payment checkout") ||
        /HTTP 429\b/.test(result.note ?? "")
      ) {
        revealCheckoutLockUntil.set(
          revealLockKey(user.id, revealCred.id, args.categoryId),
          Date.now() + 10 * 60 * 1000,
        );
      }
      return {
        sessions: await browserRevealSessions(result.sessions),
        resolvedCount: result.resolvedCount,
        note:
          `Other-candidate reveal for ${args.date}: ${result.resolvedCount} of ${result.sessions.length} session(s) resolved with real Qiwa centres, learned into the shared database. Probe reservations on the reveal candidate were released; no credit or card was used on either account. A payment checkout from the reveal may lock that category on the reveal candidate for about 8-10 minutes.` +
          (result.note ? ` ${result.note}` : ""),
      };
    },
  }),

  paccoRescheduleCancelSlip: defineAction({
    description:
      "Operator-confirmed cancel of a paid/active slip so it can be rebooked through Exam Booking (zip credit-reschedule path). POST exam_reservations/{id}/cancel, verified against the reservations list, VEO row marked cancelled, credit balance re-read afterwards. Never called automatically — the UI confirmation names the slip first.",
    request: z.object({
      token: tokenArg,
      credentialId: z.number().int().positive(),
      reservationId: z.string().trim().min(1).max(50),
      occupationId: z.string().trim().min(1).max(50).optional(),
      reason: z.string().trim().min(1).max(255),
    }),
    response: z.object({
      ok: z.literal(true),
      verifiedGone: z.boolean(),
      creditsAfter: z.number().nullable(),
      note: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const cred = await paccoBookingCredential(ctx, user.id, args.credentialId);
      const token = cred.token as string;
      const db = ctx.db<typeof schema>();
      const r = await paccoCallApi(
        "POST",
        `/individual_labor_space/exam_reservations/${encodeURIComponent(args.reservationId)}/cancel`,
        { cancellation_reason: args.reason },
        token,
        { retries: 0, timeoutMs: 20_000 },
      );
      if (r.status < 200 || r.status >= 300) {
        paccoLogApiFailure("paccoRescheduleCancelSlip", r);
        throw new Error(
          `Cancel failed. Qiwa answered HTTP ${r.status}: ${paccBookingMessage(r.data)} Nothing was cancelled — the slip is unchanged.`,
        );
      }
      const gone = await paccoReservationGoneCheck(token, args.reservationId);
      await db
        .update(schema.examBookings)
        .set({ paymentStatus: "cancelled" })
        .where(
          and(
            eq(schema.examBookings.veoUserId, user.id),
            eq(schema.examBookings.bookingId, args.reservationId),
          ),
        );
      const credits = await paccoReservationCredits(token, args.occupationId);
      await logActivity(
        db,
        user.id,
        "exam-booking-reschedule",
        `Cancelled Qiwa slip ${args.reservationId} for rebook through Exam Booking (${args.reason}). Credits after: ${credits.credits ?? "unknown"}.`,
      );
      return {
        ok: true as const,
        verifiedGone: gone.gone,
        creditsAfter: credits.credits,
        note: gone.gone
          ? "Slip cancelled on Qiwa (verified). Choose the new centre/date/session in Exam Booking and Reserve — the reservation credit pays the new booking."
          : "Qiwa accepted the cancel but the reservations list has not confirmed it yet. Check Exam Booking / Qiwa before rebooking; if a credit appears, book through Exam Booking and apply it.",
      };
    },
  }),

  paccoRescheduleApplyCredit: defineAction({
    description:
      "Apply a reservation credit to a pending Exam Booking reservation (Pacco rescheduleKeepOneCancelRest step 8: POST /individual_labor_space/reservation_credits/use {methodology_type:'in_person', reservation_id, occupation_id}). Credit accepted + consumed/0 + reservation/centre evidence marks the booking confirmed immediately (redirect/card/ticket/balance once, no card payment), as does a live paid payment-state read.",
    request: z.object({
      token: tokenArg,
      bookingId: z.number().int().positive(),
      occupationId: z.string().trim().min(1).max(50),
      expectedCentre: z.string().trim().max(200).nullable().optional(),
      balanceFlow: z.enum(["booking", "reschedule"]).default("reschedule"),
    }),
    response: z.object({
      ok: z.literal(true),
      paidVerified: z.boolean(),
      booking: paccoBookingShape,
      note: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.examBookings)
        .where(
          and(
            eq(schema.examBookings.id, args.bookingId),
            eq(schema.examBookings.veoUserId, user.id),
          ),
        )
        .limit(1);
      const booking = rows[0];
      if (!booking || !booking.bookingId)
        throw new Error("Booking not found.");
      if (booking.paymentStatus === "paid") {
        await chargeBookingBalance(db, user, booking.bookingId, bookingFlowOf(booking));
        await logPaymentSuccess(db, user.id, booking);
        return {
          ok: true as const,
          paidVerified: true,
          booking: await paccoBookingPublic(db, booking),
          note: "This booking is already paid — no credit was used.",
        };
      }
      // Balance gate before credit confirm (server-side).
      await assertBookingBalance(db, user, args.balanceFlow);
      await db
        .update(schema.examBookings)
        .set({ balanceFlow: args.balanceFlow })
        .where(eq(schema.examBookings.id, booking.id));
      booking.balanceFlow = args.balanceFlow;
      const cred = booking.credentialId
        ? await paccoLoadCredential(ctx, user.id, booking.credentialId)
        : null;
      if (!cred || !cred.token)
        throw new Error("The Qiwa credential for this booking is gone.");
      // Admin centre store gate: stored centre must match the
      // live reserved centre before credit is deducted.
      if (args.expectedCentre) {
        const gate = adminStoreCreditGate({ storedCentre: args.expectedCentre, liveCentre: booking.testCenterName });
        if (!gate.allowCredit) throw new Error(`${gate.note} Live centre: ${booking.testCenterName ?? "unknown"}. No credit was used.`);
      }
      // Credit evidence before the call: pre-apply balance +
      // durable marker, so acceptance/consumption can prove the
      // booking even when Qiwa's payments list never flips paid
      // (2026-12-19: credit accepted, credits left 0, centre
      // verified, watcher stuck, Booking Info empty).
      const balanceBefore = await paccoReservationCredits(
        cred.token,
        args.occupationId,
      );
      const creditMarkerBase = {
        creditsBefore: balanceBefore.credits,
        occupationId: args.occupationId,
        centreName: booking.testCenterName,
      };
      await db
        .update(schema.examBookings)
        .set({
          notes: creditApplyMarker({
            ...creditMarkerBase,
            state: "started",
            creditsAfter: null,
            at: Date.now(),
          }),
        })
        .where(eq(schema.examBookings.id, booking.id));
      const useCredit = (remoteId: string) =>
        paccoCallApi(
          "POST",
          "/individual_labor_space/reservation_credits/use",
          {
            methodology_type: "in_person",
            reservation_id: Number(remoteId),
            occupation_id: Number(args.occupationId),
          },
          cred.token,
          { retries: 0, timeoutMs: 30_000 },
        );
      let remoteId = booking.bookingId;
      let r = await useCredit(remoteId);
      // Zip keep-one expired recovery (once): credit use failed
      // 404/410/expired/not-found/cancelled and the local row knows
      // its session — refresh the session token if numeric, rebook
      // the exact same session, retry credit once with the new id.
      if (
        (r.status < 200 || r.status >= 300) &&
        booking.examSession &&
        (r.status === 404 ||
          r.status === 410 ||
          /expired|not found|canceled|cancelled/i.test(
            paccBookingMessage(r.data),
          ))
      ) {
        let sessionId = booking.examSession;
        if (/^\d+$/.test(sessionId)) {
          const sess = await paccoCallApi(
            "GET",
            `/individual_labor_space/exam_sessions/${encodeURIComponent(sessionId)}`,
            null,
            cred.token,
            { retries: 0, timeoutMs: 20_000 },
          );
          const fresh =
            paccIdStr(paccObj(sess.data)?.id) ??
            paccIdStr(paccObj(paccObj(sess.data)?.exam_session)?.id);
          if (fresh) sessionId = fresh;
        }
        const rebook = await paccoCallApi(
          "POST",
          "/individual_labor_space/exam_reservations",
          {
            exam_session_id: sessionId,
            language_code: booking.examLanguage || "en",
            methodology: "in_person",
            credential_id: booking.credentialId,
            occupation_id: Number(args.occupationId),
          },
          cred.token,
          { retries: 0, timeoutMs: 20_000 },
        );
        const newId = paccoReservationIdFromShape(rebook.data);
        if (rebook.status >= 200 && rebook.status < 300 && newId) {
          remoteId = newId;
          await db
            .update(schema.examBookings)
            .set({ bookingId: newId, paymentStatus: "pending" })
            .where(eq(schema.examBookings.id, booking.id));
          booking.bookingId = newId;
          r = await useCredit(remoteId);
        }
      }
      if (r.status < 200 || r.status >= 300) {
        paccoLogApiFailure("paccoRescheduleApplyCredit", r);
        // Definitive rejection: clear the started marker so a
        // later credit drop elsewhere cannot prove this row.
        // Timeout/5xx stays "started" — Qiwa may have accepted
        // before the error and the watcher must still prove it.
        if (r.status >= 400 && r.status < 500) {
          await db
            .update(schema.examBookings)
            .set({
              notes: creditApplyMarker({
                ...creditMarkerBase,
                state: "failed",
                creditsAfter: null,
                at: Date.now(),
              }),
            })
            .where(eq(schema.examBookings.id, booking.id));
        }
        throw new Error(
          `Credit could not be applied. Qiwa answered HTTP ${r.status}: ${paccBookingMessage(r.data)} The booking is still pending — check the credit balance and try again.`,
        );
      }
      const state = await paccoPaymentStateForBooking(
        cred.token,
        booking.bookingId,
      );
      // Pacco rescheduleKeepOneCancelRest reads the reservation
      // detail after credit for the official centre. In credit
      // state this is the first moment Qiwa names the centre (the
      // payment reveal was refused), so refresh centre/time/seats,
      // learn the shared mapping, and verify the centre city
      // against the chosen city in the note.
      const detail = await paccoFetchReservation(
        cred.token,
        booking.bookingId,
      );
      const d = detail
        ? paccoReservationDetails(detail, booking.city ?? "")
        : null;
      const centre = detail
        ? paccoCentreFromReservationShape(detail)
        : null;
      // PACC balance is the credit truth: re-read after use.
      // Credit used = booking done — accepted + consumed/0 +
      // reservation + centre proves confirmed immediately for
      // redirect/card/ticket/balance, no card payment, even
      // when the payments list still says pending.
      const balanceAfter = await paccoReservationCredits(
        cred.token,
        args.occupationId,
      );
      const detailCard = detail ? parseBookingInfoItem(detail) : null;
      const centreEvidence =
        d?.testCenterName ?? centre?.name ?? booking.testCenterName;
      const creditProof = creditApplyProvenConfirmed({
        accepted: true,
        creditsBefore: balanceBefore.credits,
        creditsAfter: balanceAfter.credits,
        reservationId: booking.bookingId,
        centreName: centreEvidence,
        cancelled: detailCard?.cancelled ?? false,
      });
      const paidVerified = state.state === "paid" || creditProof;
      let row = booking;
      const patch: Partial<typeof schema.examBookings.$inferInsert> = {};
      if (paidVerified) patch.paymentStatus = "paid";
      patch.notes = creditApplyMarker({
        ...creditMarkerBase,
        state: "accepted",
        creditsAfter: balanceAfter.credits,
        centreName: centreEvidence,
        at: Date.now(),
      });
      if (d?.testCenterName) {
        patch.testCenterId = d.testCenterId;
        patch.testCenterName = d.testCenterName;
        patch.testCenterAddress = d.testCenterAddress;
        patch.testCenterCity = d.testCenterCity;
        patch.city = d.testCenterCity;
      }
      if (d?.startAt) patch.examTime = d.startAt;
      if (d && d.availableSeats > 0)
        patch.availableSeats = d.availableSeats;
      if (Object.keys(patch).length > 0) {
        const updated = await db
          .update(schema.examBookings)
          .set(patch)
          .where(eq(schema.examBookings.id, booking.id))
          .returning();
        row = updated[0] ?? booking;
      }
      if (centre) {
        const sessionObj = d?.sessionObj ?? {};
        await paccoLearnCentreSession(db, {
          // Fall back to the booking's own numeric session id: the
          // detail shape does not always carry sessionObj.id, and
          // without a numeric id the learned row can never appear
          // for merging into session rows.
          numericSessionId:
            paccIdStr(sessionObj.id) ??
            (booking.examSession && /^\d+$/.test(booking.examSession)
              ? booking.examSession
              : null),
          placeholderToken:
            booking.examSession && !/^\d+$/.test(booking.examSession)
              ? booking.examSession
              : null,
          centre,
          coords: detail
            ? paccoCoordsFromReservationShape(detail)
            : null,
          occupationId: args.occupationId,
          city: booking.city,
          date: booking.availableDate,
          time: d?.time ?? null,
          seats:
            d && d.availableSeats > 0 ? d.availableSeats : null,
          languageCode: booking.examLanguage,
        });
      }
      if (paidVerified) {
        await chargeBookingBalance(db, user, row.bookingId, args.balanceFlow);
        await logPaymentSuccess(db, user.id, row, {
          centreName: d?.testCenterName ?? row.testCenterName,
          centreCity: d?.testCenterCity ?? row.testCenterCity,
        });
      }
      const chosenCity = (booking.city ?? "").trim();
      const centreNote = d?.testCenterName
        ? chosenCity !== "" &&
          d.testCenterCity.trim().toLowerCase() !==
            chosenCity.toLowerCase()
          ? ` Qiwa assigned centre ${d.testCenterName} in ${d.testCenterCity} — that is NOT the chosen city ${chosenCity}. The credit is already used; check the ticket in Exam Booking Booking Info and contact Qiwa support if this centre is not acceptable.`
          : ` Centre verified after credit: ${d.testCenterName}${d.testCenterAddress ? `, ${d.testCenterAddress}` : ""}, ${d.testCenterCity}.`
        : " Qiwa still did not name the centre after credit — check the ticket in Exam Booking Booking Info for the official centre before travelling.";
      const creditNote =
        balanceAfter.credits !== null
          ? ` Reservation credits left on Qiwa: ${balanceAfter.credits}.`
          : "";
      return {
        ok: true as const,
        paidVerified,
        booking: await paccoBookingPublic(db, row),
        note: paidVerified
          ? `Credit used — booking confirmed.${centreNote}${creditNote} Candidate Booking Info opens now for ticket download.`
          : `Qiwa accepted the credit, but credit consumption/centre proof is not complete yet.${centreNote}${creditNote} Do not pay by card — confirmation check cholche, confirm holei Booking Info khulbe.`,
      };
    },
  }),

  paccoBookingPaymentInit: defineAction({
    description:
      "Prepare the HyperPay checkout for one pending booking so the operator can pay on the payment page (Pacco PaymentController::initiate, without its saved-card autofill or payment-proxy redirection — the operator types the card into the HyperPay widget themselves; VEO never sees or stores card details). Reuses a fresh valid checkout (<15 min, e.g. from centre reveal) because PACC rejects duplicate POST /payments while a prepared checkout is active; on POST failure falls back to the existing checkout, then to pending-recovery from GET /payments. Creates a checkout object only — no charge happens here.",
    request: z.object({
      token: tokenArg,
      bookingId: z.number().int().positive(),
      returnUrl: z.string().trim().url().max(500),
      forceNew: z.boolean().optional(),
    }),
    response: z.object({
      checkoutId: z.string(),
      hyperpayUrl: z.string(),
      reused: z.boolean(),
      booking: paccoBookingShape,
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.examBookings)
        .where(
          and(
            eq(schema.examBookings.id, args.bookingId),
            eq(schema.examBookings.veoUserId, user.id),
          ),
        )
        .limit(1);
      const booking = rows[0];
      if (!booking || !booking.bookingId)
        throw new Error("Booking not found.");
      if (booking.paymentStatus === "paid")
        throw new Error("This booking is already paid.");
      if (booking.paymentStatus === "cancelled")
        throw new Error("This booking is cancelled.");
      if (booking.paymentStatus === "draft")
        throw new Error(
          "This is still a centre-reveal draft — Reserve it first, then pay.",
        );
      // Balance gates before card payment starts (server-side).
      // Opening/reusing/closing/failing this checkout deducts
      // NOTHING: SVP Reservation + Only AppPayment fees deduct
      // only on proven payment success (paccoBookingPaymentStatus).
      await assertBookingBalance(db, user, bookingFlowOf(booking));
      await assertServiceBalance(db, user, "only-apppayment");
      const cred = booking.credentialId
        ? await paccoLoadCredential(ctx, user.id, booking.credentialId)
        : null;
      if (!cred || !cred.token)
        throw new Error(
          "The Qiwa credential for this booking is gone — reboot it first.",
        );
      const token = cred.token;
      const remoteId = booking.bookingId;
      const checkoutAgeMs =
        booking.checkoutCreatedAt !== null
          ? Date.now() - booking.checkoutCreatedAt
          : Date.now() - booking.updatedAt.getTime();
      if (
        !args.forceNew &&
        paccoValidCheckoutId(booking.checkoutId) &&
        checkoutAgeMs < 15 * 60 * 1000
      ) {
        return {
          checkoutId: (booking.checkoutId as string).trim(),
          hyperpayUrl: "https://eu-prod.oppwa.com",
          reused: true,
          booking: await paccoBookingPublic(db, booking),
        };
      }
      const post = await paccoCallApi(
        "POST",
        "/individual_labor_space/payments",
        {
          payment: {
            payable_type: "Reservation",
            payable_id: /^\d+$/.test(remoteId)
              ? Number(remoteId)
              : remoteId,
            payment_method: "card",
          },
          return_url: args.returnUrl,
        },
        token,
        { retries: 0, timeoutMs: 25_000 },
      );
      const saveCheckout = async (checkoutId: string) => {
        const updated = await db
          .update(schema.examBookings)
          .set({ checkoutId, checkoutCreatedAt: Date.now() })
          .where(eq(schema.examBookings.id, booking.id))
          .returning();
        return updated[0] ?? booking;
      };
      if (post.status >= 200 && post.status < 300) {
        const checkoutId = paccoCheckoutIdFromShape(post.data);
        if (!checkoutId) {
          throw new Error(
            "Qiwa created a payment but returned no valid HyperPay checkout id — try Pay again in a moment.",
          );
        }
        const hyperpayUrl =
          paccStr(paccObj(post.data)?.hyperpay_url)?.replace(/\/+$/, "") ??
          "https://eu-prod.oppwa.com";
        const saved = await saveCheckout(checkoutId);
        return {
          checkoutId,
          hyperpayUrl,
          reused: false,
          booking: await paccoBookingPublic(db, saved),
        };
      }
      // Fallback 1 (Pacco initiate): reuse the existing valid
      // checkout — PACC rejects a duplicate POST while the prepared
      // checkout is active, which is exactly this failure.
      if (paccoValidCheckoutId(booking.checkoutId)) {
        return {
          checkoutId: (booking.checkoutId as string).trim(),
          hyperpayUrl: "https://eu-prod.oppwa.com",
          reused: true,
          booking: await paccoBookingPublic(db, booking),
        };
      }
      // Fallback 2 (Pacco pending-recovery): recover the active
      // checkout for this reservation from paginated GET /payments
      // (never payable_type/payable_id params — PACC WAF 529).
      const list = await paccoCallApi(
        "GET",
        "/individual_labor_space/payments?per_page=25&page=1",
        null,
        token,
        { retries: 0, timeoutMs: 15_000 },
      );
      if (list.status >= 200 && list.status < 300) {
        for (const p of paccArr(paccObj(list.data)?.payments)) {
          const po = paccObj(p);
          if (!po) continue;
          const resId =
            paccIdStr(paccObj(po.reservation)?.id) ??
            paccIdStr(po.payable_id);
          if (resId !== remoteId) continue;
          const cand = paccoCheckoutIdFromShape(po);
          if (cand) {
            const saved = await saveCheckout(cand);
                return {
              checkoutId: cand,
              hyperpayUrl: "https://eu-prod.oppwa.com",
              reused: true,
              booking: await paccoBookingPublic(db, saved),
            };
          }
        }
      }
      paccoLogApiFailure("paccoBookingPaymentInit", post);
      const errMsg = paccBookingMessage(post.data);
      throw new Error(
        errMsg === "Qiwa gave no reason — try again."
          ? `Could not start payment. Qiwa answered HTTP ${post.status} with no error message — try again.`
          : `Could not start payment. Qiwa answered HTTP ${post.status}: ${errMsg}`,
      );
    },
  }),

  paccoBookingPaymentStatus: defineAction({
    description:
      "Payment/credit confirmation check for one booking: live payments/reservation paid evidence, OR credit used (credit-apply marker or credit-watch hint + consumed/0 credit + reservation/centre) proves confirmed immediately for redirect/card/ticket/balance once, no card payment. Never starts a checkout.",
    request: z.object({
      token: tokenArg,
      bookingId: z.number().int().positive(),
      creditAccepted: z.boolean().optional(),
    }),
    response: z.object({
      state: z.enum(["paid", "pending", "failed", "unknown"]),
      amount: z.number().nullable(),
      paid: z.boolean().nullable(),
      booking: paccoBookingShape,
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.examBookings)
        .where(
          and(
            eq(schema.examBookings.id, args.bookingId),
            eq(schema.examBookings.veoUserId, user.id),
          ),
        )
        .limit(1);
      let booking = rows[0];
      if (!booking || !booking.bookingId)
        throw new Error("Booking not found.");
      const cred = booking.credentialId
        ? await paccoLoadCredential(ctx, user.id, booking.credentialId)
        : null;
      if (!cred || !cred.token)
        throw new Error("The Qiwa credential for this booking is gone.");
      const s = await paccoPaymentStateForBooking(
        cred.token,
        booking.bookingId,
      );
      if (s.listStatus === 401 || s.listStatus === 403)
        throw new Error(
          "This Qiwa token is expired — reboot the credential first.",
        );
      // Credit used = booking done: marker/hint + consumed/0 +
      // centre proves paid even when payments list lags pending.
      // Local recorded paid also wins over a lagging pending read.
      const creditMarker = parseCreditApplyMarker(booking.notes);
      let creditProof = false;
      if (s.state !== "paid" && booking.paymentStatus !== "paid") {
        const proof = await paccoCreditProofForRow(cred.token, booking, {
          creditAcceptedHint: args.creditAccepted,
        });
        creditProof = proof.proven;
        if (creditProof && proof.centreName)
          booking.testCenterName = proof.centreName;
      }
      const ticketProof =
        s.state !== "paid" &&
        booking.paymentStatus !== "paid" &&
        !creditProof &&
        (await paccoTicketIssued(cred.token, booking.bookingId));
      const provenPaid =
        s.state === "paid" || booking.paymentStatus === "paid" || creditProof || ticketProof;
      if (provenPaid && booking.paymentStatus !== "paid") {
        const marker = creditMarker;
        const updated = await db
          .update(schema.examBookings)
          .set({
            paymentStatus: "paid",
            ...(booking.testCenterName
              ? { testCenterName: booking.testCenterName }
              : {}),
            ...(creditProof
              ? {
                  notes: creditApplyMarker({
                    state: "accepted",
                    creditsBefore: marker?.creditsBefore ?? null,
                    creditsAfter: null,
                    occupationId: marker?.occupationId ?? booking.occupation,
                    centreName: booking.testCenterName,
                    at: Date.now(),
                  }),
                }
              : {}),
          })
          .where(eq(schema.examBookings.id, booking.id))
          .returning();
        booking = updated[0] ?? booking;
      }
      if (provenPaid) {
        await chargeBookingBalance(db, user, booking.bookingId, bookingFlowOf(booking));
        // Only AppPayment fee: proven CARD payment success only,
        // once per reservation. Credit-used bookings never pay it,
        // even when a centre-reveal checkout id sits on the row.
        const creditUsed =
          creditProof || creditMarker?.state === "accepted" || Boolean(args.creditAccepted);
        if (!creditUsed && paccoValidCheckoutId(booking.checkoutId)) {
          await chargeServiceBalance(db, user, "only-apppayment", appPaymentChargeKey(booking.bookingId as string), { skipIfDisabled: true });
        }
        await logPaymentSuccess(db, user.id, booking);
      }
      return {
        state: provenPaid ? ("paid" as const) : s.state,
        amount: s.amount,
        paid: provenPaid ? true : s.paid,
        booking: await paccoBookingPublic(db, booking),
      };
    },
  }),

  paccoBookingTicket: defineAction({
    description:
      "Exam slip/ticket PDF for a paid booking (Pacco downloadTicket/slipDownloaderTicket): verify paid from a live payment read, GET exam_reservations/{id} for ticket.id (fallback GET tickets?reservation_id=), then GET tickets/{ticketId}/show_pdf and return the PDF as base64 for the browser to download. Refuses honestly when payment is not confirmed paid.",
    request: z.object({
      token: tokenArg,
      bookingId: z.number().int().positive(),
    }),
    response: z.object({
      filename: z.string(),
      contentType: z.string(),
      pdfBase64: z.string(),
    }),
    async handler(ctx, args) {
      const user = await requireUser(ctx, args.token);
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.examBookings)
        .where(
          and(
            eq(schema.examBookings.id, args.bookingId),
            eq(schema.examBookings.veoUserId, user.id),
          ),
        )
        .limit(1);
      let booking = rows[0];
      if (!booking || !booking.bookingId)
        throw new Error("Booking not found.");
      const remoteId = booking.bookingId;
      const cred = booking.credentialId
        ? await paccoLoadCredential(ctx, user.id, booking.credentialId)
        : null;
      if (!cred || !cred.token)
        throw new Error("The Qiwa credential for this booking is gone.");
      if (booking.paymentStatus !== "paid") {
        const s = await paccoPaymentStateForBooking(cred.token, remoteId);
        const creditProof =
          s.state !== "paid" &&
          (await paccoCreditProofForRow(cred.token, booking)).proven;
        if (s.state === "paid" || creditProof) {
          const updated = await db
            .update(schema.examBookings)
            .set({ paymentStatus: "paid" })
            .where(eq(schema.examBookings.id, booking.id))
            .returning();
          booking = updated[0] ?? booking;
        } else {
          throw new Error(
            `The exam slip is available after payment completes — current payment state: ${s.state}. Pay first, then download the slip.`,
          );
        }
      }
      await chargeBookingBalance(db, user, booking.bookingId, bookingFlowOf(booking));
      // Paid is proven above (live state or recorded paid): catch
      // up the Only AppPayment fee if the status watcher never ran.
      // Idempotent once per reservation; no checkout, no fee.
      if (
        parseCreditApplyMarker(booking.notes)?.state !== "accepted" &&
        paccoValidCheckoutId(booking.checkoutId)
      ) {
        await chargeServiceBalance(db, user, "only-apppayment", appPaymentChargeKey(remoteId), { skipIfDisabled: true });
      }
      await logPaymentSuccess(db, user.id, booking);
      return paccoTicketPdf(cred.token, remoteId, cred);
    },
  }),
} satisfies ActionsModule;
