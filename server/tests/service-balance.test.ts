import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  AUTO_PAYMENT_FIRST_ENABLE_CHARGE_KEY,
  appPaymentChargeKey,
  resolveServicePrice,
  serviceBalanceGate,
  serviceBalanceGateMessage,
} from "../src/service-balance";

const actions = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
const schema = readFileSync(new URL("../src/schema.ts", import.meta.url), "utf8");
const migration = readFileSync(
  new URL("../../drizzle/0029_service_balance_charges.sql", import.meta.url),
  "utf8",
);
const subAgent = readFileSync(new URL("../src/sub-agent.ts", import.meta.url), "utf8");

describe("Price List service balance gates", () => {
  test("admin price change controls gate; catalogue fallback only", () => {
    expect(resolveServicePrice("passport-ocr", [])).toMatchObject({ price: 3, enabled: true });
    const changed = resolveServicePrice("passport-ocr", [
      { service: "Passport OCR", price: 50, enabled: 1 },
    ]);
    expect(changed.price).toBe(50);
    expect(serviceBalanceGate({ balance: 49, price: changed }).allowed).toBe(false);
    expect(serviceBalanceGate({ balance: 50, price: changed }).allowed).toBe(true);
  });

  test("disabled blocks, free never gates", () => {
    const disabled = resolveServicePrice("certificate", [
      { service: "Certificate", price: 3, enabled: 0 },
    ]);
    expect(serviceBalanceGate({ balance: 9999, price: disabled }).reason).toBe("disabled");
    const free = resolveServicePrice("choice-work", []);
    expect(free.price).toBe(0);
    expect(serviceBalanceGate({ balance: 0, price: free }).allowed).toBe(true);
  });

  test("message carries service, required and balance for popup", () => {
    const gate = serviceBalanceGate({
      balance: 10,
      price: resolveServicePrice("svp-registration", [
        { service: "SVP Registration", price: 17, enabled: 1 },
      ]),
    });
    const msg = serviceBalanceGateMessage(gate);
    expect(msg).toContain("Insufficient fund");
    expect(msg).toContain("SVP Registration");
    expect(msg).toContain("৳17");
    expect(msg).toContain("৳10");
  });

  test("idempotent ledger schema + migration + bill transaction", () => {
    expect(schema).toContain("serviceBalanceCharges");
    expect(migration).toContain("CREATE UNIQUE INDEX service_balance_charges_unique_idx");
    expect(migration).toContain("(user_id, service_key, charge_key)");
    expect(actions).toContain("chargeServiceBalance");
    expect(actions).toContain("serviceChargeNote(gate.service, chargeKey)");
  });

  test("real service actions gated and charged on success", () => {
    for (const key of [
      "svp-registration", "passport-ocr", "svp-auto-payment", "certificate",
      "choice-work", "only-apppayment",
    ]) {
      expect(actions).toContain(`assertServiceBalance(db, user, "${key}")`);
      expect(actions).toMatch(new RegExp(`chargeServiceBalance\\(\\s*db, user, "${key}"`));
      expect(app).toContain(`checkService("${key}")`);
    }
    expect(actions).toContain("serviceBalanceGate: defineAction");
    expect(subAgent).toContain('"serviceBalanceGate"');
    // Sub-agent popup has no Payment Request button.
    expect(app).toContain("onGoToPaymentRequest={isSubAgent ? undefined");
  });

  test("safe: Auto Payment first enable ever only, fixed charge key", () => {
    expect(AUTO_PAYMENT_FIRST_ENABLE_CHARGE_KEY).toBe("auto-payment:first-enable");
    // No timestamped per-enable charge key anywhere.
    expect(actions).not.toContain("auto-payment:${user.id}:${Date.now()}");
    expect(actions).toContain("AUTO_PAYMENT_FIRST_ENABLE_CHARGE_KEY");
    expect(actions).toContain("autoPaymentAlreadyFirstEnabled");
    // Prior ledger row OR pre-gate enable log = never gate/charge again.
    expect(actions).toContain('eq(schema.activityLogs.action, "Auto payment enabled")');
    expect(actions).toContain("required: 0");
    // Free first enable still claims the key.
    expect(actions).toContain("{ recordZero: true }");
  });

  test("safe: AppPayment deducts on proven success only, not checkout open", () => {
    expect(appPaymentChargeKey("123")).toBe("app-payment:123");
    const init = actions.slice(
      actions.indexOf("paccoBookingPaymentInit: defineAction"),
      actions.indexOf("paccoBookingPaymentStatus: defineAction"),
    );
    // Gate stays before checkout; no deduction in any init path
    // (fresh, reused, fallback, recovery).
    expect(init).toContain('assertServiceBalance(db, user, "only-apppayment")');
    expect(init).not.toContain("chargeServiceBalance");
    const status = actions.slice(
      actions.indexOf("paccoBookingPaymentStatus: defineAction"),
      actions.indexOf("paccoBookingTicket: defineAction"),
    );
    expect(status).toContain('if (s.state === "paid")');
    expect(status).toContain('chargeServiceBalance(db, user, "only-apppayment", appPaymentChargeKey(booking.bookingId as string), { skipIfDisabled: true })');
    // Ticket download (paid proven) catches up idempotently.
    const ticket = actions.slice(actions.indexOf("paccoBookingTicket: defineAction"));
    expect(ticket).toContain('chargeServiceBalance(db, user, "only-apppayment", appPaymentChargeKey(remoteId), { skipIfDisabled: true })');
  });
});

describe("disabled Only AppPayment (2026-12-19 live bug)", () => {
  test("disabled gate blocks checkout but fee never deducts; booking fee separate", () => {
    const disabled = resolveServicePrice("only-apppayment", [
      { service: "Only AppPayment", price: 20, enabled: 0 },
    ]);
    // Balance 200,000 still blocked: disabled, not insufficient.
    expect(serviceBalanceGate({ balance: 200000, price: disabled })).toMatchObject({
      allowed: false, reason: "disabled", required: 20, balance: 200000,
    });
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    // Success-path AppPayment charges skip when disabled...
    expect(act).toContain("skipIfDisabled");
    expect(act.match(/skipIfDisabled: true/g)?.length).toBe(2);
    // ...while the SVP Reservation fee still deducts on proven
    // confirm in the same payment-status path.
    const status = act.slice(
      act.indexOf("paccoBookingPaymentStatus: defineAction"),
      act.indexOf("paccoBookingTicket: defineAction"),
    );
    expect(status).toContain("await chargeBookingBalance(db, user, booking.bookingId, bookingFlowOf(booking));");
  });
});
