import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
const actions = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
const schema = readFileSync(new URL("../src/schema.ts", import.meta.url), "utf8");
const fields = readFileSync(new URL("../../client/src/fields.ts", import.meta.url), "utf8");
const migration = readFileSync(
  new URL("../../drizzle/0026_payment_rejection_reason.sql", import.meta.url),
  "utf8",
);

describe("payment rejection reason", () => {
  test("schema and migration persist rejection_reason with empty default", () => {
    expect(schema).toContain('rejectionReason: text("rejection_reason").notNull().default("")');
    expect(migration).toContain(
      "ALTER TABLE payment_requests ADD COLUMN rejection_reason TEXT NOT NULL DEFAULT '';",
    );
    expect(fields).toContain('rejectionReason: text("rejectionReason", 1, 300)');
  });

  test("server requires a reason only for rejection and preserves approve credit", () => {
    expect(actions).toContain("rejectionReason: z.string().trim().max(300).optional()");
    expect(actions).toContain('if (args.decision === "rejected" && !rejectionReason)');
    expect(actions).toContain('throw new Error("Reject korar reason likho.")');
    expect(actions).toContain(
      'rejectionReason: args.decision === "rejected" ? rejectionReason : ""',
    );
    expect(actions).toContain("balance: owner.balance + req.amount");
    expect(actions).toContain("rejectionReason: r.rejectionReason");
  });

  test("admin reject opens required reason modal, lists show Reason", () => {
    const monitor = app.slice(
      app.indexOf("function MonitorView"),
      app.indexOf("// ---------- staff users (admin) ----------"),
    );
    expect(monitor).toContain('title="Reject payment?"');
    expect(monitor).toContain("FIELDS.decidePaymentRequest.rejectionReason");
    expect(monitor).toContain(
      'placeholder="Reason likho — e.g. Txn ID vul / payment pawa jayni"',
    );
    expect(monitor).toContain("disabled={decide.isPending || !rejectionReason.trim()}");
    expect(monitor).toContain("Reason: {r.rejectionReason}");
    expect(monitor).not.toContain('decide.mutate({ id: r.id, decision: "rejected" })');

    const payments = app.slice(
      app.indexOf("function PaymentsView"),
      app.indexOf("// ---------- transaction & bill reports ----------"),
    );
    expect(payments).toContain("Reason: {r.rejectionReason}");
    expect(app).toContain("Reason: {r.rejectionReason}");
  });
});
