// Sub Agent rules (2026-12-15): a parent agent creates sub-agent
// accounts that may ONLY use Exam Booking, Reschedule Booking and
// SVP Registration. The sidebar shows just those menus and the
// server dispatch (server/index.ts) refuses every other action for a
// sub-agent session, so hiding menus is never the only guard.

export const SUB_AGENT_MENUS = [
  "examBooking",
  "rescheduleBooking",
  "registration",
] as const;

// Actions a sub-agent session may call: shell/account basics plus the
// exact actions behind Exam Booking, Reschedule Booking and SVP
// Registration (Qiwa candidate login included — credentials stay
// scoped to the sub-agent's own user id in every handler).
export const SUB_AGENT_ALLOWED_ACTIONS = new Set<string>([
  "getBootstrap",
  "logout",
  "changePassword",
  // Qiwa candidate login (Exam Booking / Reschedule)
  "qiwaSvpWarmUp",
  "qiwaSvpLogin",
  "qiwaSvpOtp",
  "qiwaSvpLogout",
  "qiwaRealLogin",
  "qiwaRealOtp",
  "qiwaRealResend",
  "qiwaRealLogout",
  "qiwaRealUser",
  "paccoQiwaLogin",
  "paccoQiwaOtp",
  "paccoQiwaManualOtp",
  "paccoQiwaReboot",
  "paccoQiwaLogout",
  "paccoQiwaList",
  "paccoQiwaDelete",
  "paccoQiwaTokenValid",
  // Exam Booking
  "listOccupations",
  "listOccupationCities",
  "listTestCenters",
  "listExamSessions",
  "paccoBookingOccupations",
  "paccoBookingCities",
  "paccoBookingCenters",
  "paccoBookingDates",
  "paccoBookingSessions",
  "centerFinderFixSearch",
  "occupationCityCentreSessions",
  "loadedExamSessions",
  "takamolCentreSearchOptions",
  "takamolCentreSearch",
  "centerFinderSessions",
  "paccoBookingResolveSessions",
  "paccoProbeCleanup",
  "paccoProbeConfirmCleanup",
  "paccoBookingLanguages",
  "bookingBalanceGate",
  "serviceBalanceGate",
  "paccoBookingReserve",
  "paccoBookingList",
  "paccoCandidateBookingInfo",
  "paccoCandidateBookingTicket",
  "paccoCandidateBookingCertificate",
  "paccoBookingCancel",
  "paccoBookingPaymentInit",
  "paccoBookingPaymentStatus",
  "paccoBookingTicket",
  // Reschedule Booking
  "paccoRescheduleOwnSessions",
  "paccoNativeReschedulePrepare",
  "paccoBookingReschedule",
  "paccoBookingConfirmReschedule",
  "paccoBookingRevertReschedule",
  "paccoRescheduleCredits",
  "paccoVerifiedCenters",
  "paccoVerifiedCentersScan",
  "paccoRevealCandidate",
  "paccoRescheduleRevealCentres",
  "paccoRescheduleCancelSlip",
  "paccoRescheduleApplyCredit",
  // SVP Registration
  "createRegistration",
  "saveSvpCredential",
  "listRegistrations",
  "updateRegistrationStatus",
  "deleteRegistration",
  "getRegistration",
  "listRegistrationEvents",
  "updateRegistrationDetails",
  "extractPassportOcr",
  "uploadRegistrationDoc",
  "makeRegistration",
  "submitRegistrationOtp",
  "resendRegistrationOtp",
  "recordRegistrationConfirmation",
  "createTakamolEntryForRegistration",
  "resetRegistrationRun",
]);

export function isSubAgentAllowedAction(action: string): boolean {
  return SUB_AGENT_ALLOWED_ACTIONS.has(action);
}

export type SubShareSettings = {
  shareEnabled: boolean;
  maxShareAmount: number; // 0 = no per-transfer cap
};

export const DEFAULT_SUB_SETTINGS: SubShareSettings = {
  shareEnabled: true,
  maxShareAmount: 0,
};

export function parseSubSettings(raw: string | null | undefined): SubShareSettings {
  if (!raw) return { ...DEFAULT_SUB_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Partial<SubShareSettings>;
    return {
      shareEnabled: parsed.shareEnabled !== false,
      maxShareAmount:
        typeof parsed.maxShareAmount === "number" &&
        Number.isFinite(parsed.maxShareAmount) &&
        parsed.maxShareAmount > 0
          ? Math.floor(parsed.maxShareAmount)
          : 0,
    };
  } catch {
    return { ...DEFAULT_SUB_SETTINGS };
  }
}

/** Returns a plain-words error, or null when the share may proceed. */
export function validateShareBalance(args: {
  parentBalance: number;
  amount: number;
  settings: SubShareSettings;
}): string | null {
  if (!args.settings.shareEnabled) {
    return "Share Balance is turned off in Sub Management Settings.";
  }
  if (!Number.isInteger(args.amount) || args.amount <= 0) {
    return "Enter a whole amount above zero.";
  }
  if (
    args.settings.maxShareAmount > 0 &&
    args.amount > args.settings.maxShareAmount
  ) {
    return `One share can be at most ৳${args.settings.maxShareAmount.toLocaleString("en-US")} (Sub Management Settings).`;
  }
  if (args.amount > args.parentBalance) {
    return `Not enough balance. Your balance is ৳${args.parentBalance.toLocaleString("en-US")}.`;
  }
  return null;
}
