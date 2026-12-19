// Balance gate for Exam Booking (incl. reschedule/credit)
// (2026-12-17): the SVP Reservation price-list service is the fee.
// Admin edits that price in Manage Price List; the catalogue value
// is only the fallback when no DB row exists yet. Balance is checked
// before booking starts and deducted exactly once when the booking
// is confirmed / payment succeeds / slip is ready — never for a
// reserve, pending, failed or cancelled booking.

export const BOOKING_BALANCE_SERVICE = "SVP Reservation";
export const BOOKING_BALANCE_DEFAULT_PRICE = 150;

export type BookingBalanceFlow = "booking" | "reschedule";

export interface BookingPriceRow {
  service: string;
  price: number;
  note?: string;
  enabled?: boolean | number;
}

export interface BookingPrice {
  service: string;
  price: number;
  enabled: boolean;
  configured: boolean;
}

export function normalizeBookingServiceName(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * Rows must arrive newest-first (listPrices order): the first
 * SVP Reservation row wins, matching the Price List merge where a
 * DB row overrides the catalogue entry.
 */
export function resolveBookingPrice(rows: BookingPriceRow[]): BookingPrice {
  const row = rows.find(
    (r) =>
      normalizeBookingServiceName(r.service) ===
      normalizeBookingServiceName(BOOKING_BALANCE_SERVICE),
  );
  if (!row) {
    return {
      service: BOOKING_BALANCE_SERVICE,
      price: BOOKING_BALANCE_DEFAULT_PRICE,
      enabled: true,
      configured: false,
    };
  }
  const enabled =
    typeof row.enabled === "boolean"
      ? row.enabled
      : typeof row.enabled === "number"
        ? row.enabled !== 0
        : !/\b(disabled|unavailable|off)\b/i.test(row.note ?? "");
  return {
    service: BOOKING_BALANCE_SERVICE,
    price: Math.max(0, Math.floor(row.price)),
    enabled,
    configured: true,
  };
}

export interface BookingBalanceGate {
  allowed: boolean;
  required: number;
  balance: number;
  service: string;
  enabled: boolean;
  /** Kept for response compatibility; nobody is exempt — admin
   *  booking deducts from the admin balance like an agent's
   *  (user live test 2026-12-17: admin booking showed no gate
   *  and no deduction, which read as the system not working). */
  exempt: boolean;
  reason: "ok" | "insufficient" | "disabled";
}

export function bookingBalanceGate(args: {
  role: string;
  balance: number;
  price: BookingPrice;
}): BookingBalanceGate {
  const base = {
    required: args.price.price,
    balance: args.balance,
    service: args.price.service,
    enabled: args.price.enabled,
  };
  void args.role;
  if (!args.price.enabled) {
    return { ...base, allowed: false, exempt: false, reason: "disabled" };
  }
  if (args.balance < args.price.price) {
    return { ...base, allowed: false, exempt: false, reason: "insufficient" };
  }
  return { ...base, allowed: true, exempt: false, reason: "ok" };
}

export function bookingBalanceGateMessage(
  gate: BookingBalanceGate,
  flow: BookingBalanceFlow,
): string {
  const what = flow === "reschedule" ? "reschedule" : "booking";
  if (gate.reason === "disabled") {
    return `Insufficient fund — ${gate.service} service ekhon disabled ache, tai ${what} kora jabe na. Required ৳${gate.required.toLocaleString("en-US")}, apnar balance ৳${gate.balance.toLocaleString("en-US")}.`;
  }
  return `Insufficient fund — ${gate.service} ${what} er jonno ৳${gate.required.toLocaleString("en-US")} lagbe, apnar balance ৳${gate.balance.toLocaleString("en-US")}. Balance top up kore abar try koro.`;
}

export function bookingChargeNote(
  flow: BookingBalanceFlow,
  reservationId: string,
): string {
  return flow === "reschedule"
    ? `SVP Reservation reschedule fee — Qiwa reservation ${reservationId}`
    : `SVP Reservation booking fee — Qiwa reservation ${reservationId}`;
}
