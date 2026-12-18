// Price List service balance gates (2026-12-17): admin Manage Price
// List price/enabled state controls every real VEO service button.
// Catalogue values are fallback only; newest DB row for the service
// wins. Free (price 0) services never gate or deduct. Disabled
// services block even when balance is enough.
//
// Safe charging semantics (2026-12-18, Shahariar approved):
// - SVP Auto Payment: gate + deduction only on the FIRST enable
//   ever per user (fixed charge key below). Later OFF -> ON never
//   gates or deducts again.
// - Only AppPayment: gate before checkout opens, but deduction
//   only on proven payment success, once per reservation. Opening,
//   closing or failing a checkout deducts nothing.

export interface ServiceDefinition {
  service: string;
  price: number;
  enabled: boolean;
}

export const SERVICE_DEFINITIONS: Record<string, ServiceDefinition> = {
  "svp-registration": { service: "SVP Registration", price: 17, enabled: true },
  "passport-ocr": { service: "Passport OCR", price: 3, enabled: true },
  "svp-auto-payment": { service: "SVP Auto Payment", price: 11200, enabled: true },
  certificate: { service: "Certificate", price: 3, enabled: true },
  "choice-work": { service: "Choice Work", price: 0, enabled: true },
  "only-apppayment": { service: "Only AppPayment", price: 20, enabled: true },
  "result-marksheet": { service: "Result Marksheet", price: 0, enabled: false },
  "3-times-failedpay": { service: "3 Times FailedPay", price: 0, enabled: false },
  "reset-search-count": { service: "Reset Search Count", price: 100, enabled: true },
  "takamol-work": { service: "Takamol Work", price: 0, enabled: false },
};

export type ServiceKey = keyof typeof SERVICE_DEFINITIONS;

export interface ServicePriceRow {
  service: string;
  price: number;
  note?: string;
  enabled?: boolean | number;
}

export interface ServicePrice extends ServiceDefinition {
  key: ServiceKey;
  configured: boolean;
}

export interface ServiceBalanceGate {
  allowed: boolean;
  required: number;
  balance: number;
  service: string;
  serviceKey: ServiceKey;
  enabled: boolean;
  reason: "ok" | "insufficient" | "disabled";
}

export function normalizeServiceName(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function resolveServicePrice(
  key: ServiceKey,
  rows: ServicePriceRow[],
): ServicePrice {
  const def = SERVICE_DEFINITIONS[key] as ServiceDefinition;
  const row = rows.find(
    (r) => normalizeServiceName(r.service) === normalizeServiceName(def.service),
  );
  if (!row) return { ...def, key, configured: false };
  const enabled =
    typeof row.enabled === "boolean"
      ? row.enabled
      : typeof row.enabled === "number"
        ? row.enabled !== 0
        : !/\b(disabled|unavailable|off)\b/i.test(row.note ?? "");
  return {
    service: def.service,
    price: Math.max(0, Math.floor(row.price)),
    enabled,
    key,
    configured: true,
  };
}

export function serviceBalanceGate(args: {
  balance: number;
  price: ServicePrice;
}): ServiceBalanceGate {
  const base = {
    required: args.price.price,
    balance: args.balance,
    service: args.price.service,
    serviceKey: args.price.key,
    enabled: args.price.enabled,
  };
  if (!args.price.enabled) return { ...base, allowed: false, reason: "disabled" };
  if (args.price.price > 0 && args.balance < args.price.price) {
    return { ...base, allowed: false, reason: "insufficient" };
  }
  return { ...base, allowed: true, reason: "ok" };
}

export function serviceBalanceGateMessage(gate: ServiceBalanceGate): string {
  const required = gate.required.toLocaleString("en-US");
  const balance = gate.balance.toLocaleString("en-US");
  if (gate.reason === "disabled") {
    return `Insufficient fund — ${gate.service} service ekhon disabled ache, tai button kaj korbe na. Required ৳${required}, apnar balance ৳${balance}.`;
  }
  return `Insufficient fund — ${gate.service} er jonno ৳${required} lagbe, apnar balance ৳${balance}. Balance top up kore abar try koro.`;
}

export function serviceChargeNote(service: string, chargeKey: string): string {
  return `${service} fee — ${chargeKey}`;
}

// Fixed (never timestamped) so the unique ledger index makes the
// Auto Payment fee once-ever per user.
export const AUTO_PAYMENT_FIRST_ENABLE_CHARGE_KEY = "auto-payment:first-enable";

// Once per reservation, charged only on proven payment success.
export function appPaymentChargeKey(bookingId: string): string {
  return `app-payment:${bookingId}`;
}
