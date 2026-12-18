import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  bookingBalanceGate,
  bookingBalanceGateMessage,
  bookingChargeNote,
  resolveBookingPrice,
} from "../src/booking-balance";

const actions = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
const schema = readFileSync(new URL("../src/schema.ts", import.meta.url), "utf8");
const migration = readFileSync(
  new URL("../../drizzle/0027_booking_balance_charges.sql", import.meta.url),
  "utf8",
);
const priceMigration = readFileSync(
  new URL("../../drizzle/0028_svp_reservation_price_150.sql", import.meta.url),
  "utf8",
);

describe("SVP Reservation balance price", () => {
  test("configured price-list value wins, catalogue is fallback only", () => {
    expect(resolveBookingPrice([])).toMatchObject({ price: 150, enabled: true, configured: false });
    expect(
      resolveBookingPrice([{ service: "SVP Reservation", price: 150, note: "", enabled: 1 }]),
    ).toMatchObject({ price: 150, enabled: true, configured: true });
    // Newest row first (listPrices order): first match wins.
    expect(
      resolveBookingPrice([
        { service: "svp-reservation", price: 150, enabled: true },
        { service: "SVP Reservation", price: 100, enabled: true },
      ]).price,
    ).toBe(150);
  });

  test("agent balance 100 blocked, 150 allowed at default fee (live regression)", () => {
    const price = resolveBookingPrice([]);
    expect(bookingBalanceGate({ role: "agent", balance: 100, price })).toMatchObject({
      allowed: false,
      required: 150,
      balance: 100,
      reason: "insufficient",
    });
    expect(bookingBalanceGate({ role: "agent", balance: 149, price }).allowed).toBe(false);
    expect(bookingBalanceGate({ role: "agent", balance: 150, price }).allowed).toBe(true);
    // Existing old-catalogue DB row migrates 100 -> 150; custom prices preserved.
    expect(priceMigration).toContain("SET price = 150");
    expect(priceMigration).toContain("WHERE price = 100");
    expect(priceMigration).toContain("'svp reservation'");
  });

  test("disabled service blocks agent/sub-agent/admin alike", () => {
    const price = resolveBookingPrice([
      { service: "SVP Reservation", price: 150, enabled: 0 },
    ]);
    expect(bookingBalanceGate({ role: "agent", balance: 500, price }).allowed).toBe(false);
    expect(bookingBalanceGate({ role: "sub_agent", balance: 500, price }).reason).toBe("disabled");
    expect(bookingBalanceGate({ role: "admin", balance: 500, price })).toMatchObject({
      allowed: false,
      exempt: false,
      reason: "disabled",
    });
  });

  test("admin booking gates and deducts like agent (live-test regression)", () => {
    const price = resolveBookingPrice([
      { service: "SVP Reservation", price: 150, enabled: 1 },
    ]);
    expect(bookingBalanceGate({ role: "admin", balance: 0, price })).toMatchObject({
      allowed: false,
      exempt: false,
      reason: "insufficient",
      required: 150,
      balance: 0,
    });
    expect(bookingBalanceGate({ role: "admin", balance: 150, price }).allowed).toBe(true);
    // Charge path must not skip admin.
    expect(actions).not.toContain('user.role === "admin") return null');
    expect(actions).toContain("if (!reservationId) return null;");
    expect(actions).not.toContain("Admin booking — balance gate nai");
  });

  test("insufficient fund message carries required and current balance", () => {
    const gate = bookingBalanceGate({
      role: "agent",
      balance: 90,
      price: resolveBookingPrice([{ service: "SVP Reservation", price: 150, enabled: 1 }]),
    });
    expect(gate.allowed).toBe(false);
    const msg = bookingBalanceGateMessage(gate, "booking");
    expect(msg).toContain("Insufficient fund");
    expect(msg).toContain("৳150");
    expect(msg).toContain("৳90");
    expect(
      bookingBalanceGate({
        role: "sub_agent",
        balance: 150,
        price: resolveBookingPrice([{ service: "SVP Reservation", price: 150, enabled: 1 }]),
      }).allowed,
    ).toBe(true);
  });

  test("charge note names flow and reservation", () => {
    expect(bookingChargeNote("booking", "6612051")).toContain("booking fee");
    expect(bookingChargeNote("reschedule", "6612051")).toContain("reschedule fee");
  });
});

describe("balance gate wiring", () => {
  test("idempotent ledger schema + migration", () => {
    expect(schema).toContain("bookingBalanceCharges");
    expect(migration).toContain("CREATE UNIQUE INDEX booking_balance_charges_unique_idx");
    expect(migration).toContain("(user_id, reservation_id, flow)");
    expect(actions).toContain("onConflictDoNothing");
    expect(actions).toContain('type: "bill"');
  });

  test("server enforces gate at reserve/confirm/payment-init", () => {
    expect(actions).toContain("await assertBookingBalance(db, user, requestArgs.balanceFlow)");
    expect(actions).toContain('await assertBookingBalance(db, user, "reschedule")');
    expect(actions).toContain("await assertBookingBalance(db, user, args.balanceFlow)");
    expect(actions).toContain("await assertBookingBalance(db, user, bookingFlowOf(booking))");
  });

  test("deduction only on success paths", () => {
    // Reserve already-paid, proven-paid draft, native confirm,
    // credit paid-verified/already-paid, payment status, ticket.
    expect(actions.match(/await chargeBookingBalance\(/g)?.length).toBeGreaterThanOrEqual(10);
    expect(actions).toContain("if (paidVerified) {\n        await chargeBookingBalance");
    expect(actions).toContain('if (s.state === "paid") {\n        await chargeBookingBalance');
    // Dashboard-delayed / ticket-download discovery also charges once.
    expect(actions).toContain("Deduction is tied to proven payment success");
    expect(actions).toContain("dashboard-only bookings made outside VEO");
  });

  test("UI popup on Booking/New Appointment/Reschedule", () => {
    expect(app).toContain('title="Insufficient fund"');
    expect(app).toContain('balanceGate.check("booking")');
    expect(app).toContain('balanceGate.check("reschedule")');
    expect(app).toContain("Your balance");
    expect(app).toContain("Required");
    // Candidate Booking button itself gates before navigating to
    // Booking Info: balance below fee shows popup, no navigation.
    const openBookingFor = app.slice(
      app.indexOf("const openBookingFor"),
      app.indexOf("const startBookingFromLogin"),
    );
    expect(openBookingFor.indexOf('balanceGate.check("booking")')).toBeGreaterThan(-1);
    expect(openBookingFor.indexOf('balanceGate.check("booking")')).toBeLessThan(
      openBookingFor.indexOf("setBookingInfoOpen(true)"),
    );
    expect(openBookingFor).toContain("if (!(await balanceGate.check");
    // Payment Request sits beside OK, closes the popup first, then
    // opens the existing Payments Request page (agent: payments,
    // admin: myPayments). Sub-agents have no payment-request access
    // (server allowlist), so they get no button.
    expect(app).toContain("Payment Request");
    expect(app).toContain("onClose();\n              onPaymentRequest();");
    expect(app).toContain('onGoToPaymentRequest={isSubAgent ? undefined : () => setView("payments")}');
    expect(app).toContain('onGoToPaymentRequest={() => setView("myPayments")}');
    expect(app.match(/onPaymentRequest=\{onGoToPaymentRequest\}/g)?.length).toBeGreaterThanOrEqual(2);
  });
});
