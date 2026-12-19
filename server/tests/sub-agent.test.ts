import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  SUB_AGENT_MENUS,
  isSubAgentAllowedAction,
  parseSubSettings,
  validateShareBalance,
} from "../src/sub-agent";

const app = readFileSync(
  new URL("../../client/src/App.tsx", import.meta.url),
  "utf8",
);
const actions = readFileSync(
  new URL("../src/actions.ts", import.meta.url),
  "utf8",
);
const index = readFileSync(new URL("../index.ts", import.meta.url), "utf8");
const schema = readFileSync(
  new URL("../src/schema.ts", import.meta.url),
  "utf8",
);
const migration = readFileSync(
  new URL("../../drizzle/0021_sub_agents.sql", import.meta.url),
  "utf8",
);

describe("sub agent access", () => {
  test("only Exam Booking, Reschedule Booking and SVP Registration menus", () => {
    expect([...SUB_AGENT_MENUS]).toEqual([
      "examBooking",
      "rescheduleBooking",
      "registration",
    ]);
    expect(app).toContain("Reschedule Booking");
    expect(app).toContain("function RescheduleBookingView");
    expect(actions).toContain('user.role === "sub_agent"');
    expect(actions).toContain("[...SUB_AGENT_MENUS]");
    expect(app).toContain('user.role === "sub_agent"');
  });

  test("dispatch allowlist: booking/reschedule/registration yes, rest no", () => {
    for (const ok of [
      "getBootstrap",
      "paccoBookingReserve",
      "paccoRescheduleApplyCredit",
      "createRegistration",
      "makeRegistration",
      "paccoQiwaList",
    ]) {
      expect(isSubAgentAllowedAction(ok)).toBe(true);
    }
    for (const no of [
      "createSubAgent",
      "shareBalanceToSubAgent",
      "getSubManagement",
      "createPaymentRequest",
      "listTransactions",
      "listPrices",
      "listUsers",
      "getAdminOverview",
      "adminCentreStoreStart",
      "paccoQiwaMasterRefresh",
      "claimWork",
      "addCard",
    ]) {
      expect(isSubAgentAllowedAction(no)).toBe(false);
    }
    expect(index).toContain("isSubAgentAllowedAction(actionName)");
    expect(index).toContain('userRows[0]?.role === "sub_agent"');
    expect(index).toContain("status: 403");
  });

  test("parent scoping on every sub management action", () => {
    expect(actions).toContain("requireParentAgent");
    expect(actions).toContain('if (user.role === "sub_agent")');
    // create/update/delete/share all scope by parent_agent_id = caller
    const scopes = actions.match(
      /eq\(schema\.users\.parentAgentId, parent\.id\)/g,
    );
    expect((scopes ?? []).length).toBeGreaterThanOrEqual(5);
    expect(actions).toContain('role: "sub_agent"');
    expect(actions).toContain("parentAgentId: parent.id");
  });

  test("disable signs out, remove keeps history", () => {
    expect(actions).toContain("Sub agent disabled");
    expect(actions).toContain("hasHistory");
    expect(actions).toContain('status: "suspended", parentAgentId: null');
  });
});

describe("share balance", () => {
  test("validation: off, zero, cap, insufficient", () => {
    const on = { shareEnabled: true, maxShareAmount: 0 };
    expect(validateShareBalance({ parentBalance: 1000, amount: 500, settings: on })).toBeNull();
    expect(
      validateShareBalance({
        parentBalance: 1000,
        amount: 500,
        settings: { shareEnabled: false, maxShareAmount: 0 },
      }),
    ).toContain("turned off");
    expect(validateShareBalance({ parentBalance: 1000, amount: 0, settings: on })).toContain("above zero");
    expect(
      validateShareBalance({
        parentBalance: 1000,
        amount: 600,
        settings: { shareEnabled: true, maxShareAmount: 500 },
      }),
    ).toContain("at most");
    expect(validateShareBalance({ parentBalance: 100, amount: 500, settings: on })).toContain("Not enough balance");
  });

  test("settings parse defaults and guards", () => {
    expect(parseSubSettings(null)).toEqual({
      shareEnabled: true,
      maxShareAmount: 0,
    });
    expect(parseSubSettings("not json")).toEqual({
      shareEnabled: true,
      maxShareAmount: 0,
    });
    expect(
      parseSubSettings(JSON.stringify({ shareEnabled: false, maxShareAmount: 250 })),
    ).toEqual({ shareEnabled: false, maxShareAmount: 250 });
  });

  test("guarded debit + ledger + both transactions", () => {
    expect(actions).toContain("gte(schema.users.balance, args.amount)");
    expect(actions).toContain("insert(schema.subAgentTransfers)");
    expect(actions).toContain('type: "sub_share_out"');
    expect(actions).toContain('type: "sub_share_in"');
  });
});

describe("sub management UI + schema", () => {
  test("screenshot sidebar pages exist", () => {
    for (const label of [
      "Sub Agents",
      "Sub Agent Payments",
      "Sub Agent Bill",
      "Sub Agent Balance",
      "Sub Agent Report",
      "Share Balance",
      "Payment Method",
      "Settings",
    ]) {
      expect(app).toContain(label);
    }
    expect(app).toContain('title: "Sub Management"');
    expect(app).toContain("SubManagementView");
  });

  test("migration + schema parent link and ledger", () => {
    expect(migration).toContain("parent_agent_id");
    expect(migration).toContain("CREATE TABLE sub_agent_transfers");
    expect(schema).toContain('"sub_agent"');
    expect(schema).toContain("subAgentTransfers");
  });

  test("admin overview counts sub agents and shared total", () => {
    expect(actions).toContain("totalSubAgents");
    expect(actions).toContain("sharedTotalAll");
    expect(app).toContain("Sub Agents");
    expect(app).toContain("parentAgentName");
  });
});

describe("sub agent add fix (2026-12-15)", () => {
  test("agent panel only: admin cannot add/manage/share sub agents", () => {
    // Server gate: parent must be an agent account.
    expect(actions).toContain('if (user.role !== "agent")');
    expect(actions).toContain(
      "Sub Management is in the Agent Panel. Log in with an agent account to add or manage sub agents.",
    );
    expect(actions).toContain(
      "Sub agent accounts cannot add or manage other sub agents.",
    );
    // Agent Panel keeps the Sub Management section + add/share render.
    const agentNav = app.slice(
      app.indexOf("AGENT_NAV_SECTIONS"),
      app.indexOf("ADMIN_NAV_SECTIONS"),
    );
    expect(agentNav).toContain('title: "Sub Management"');
    expect(agentNav).toContain('key: "subShare"');
    const agentPanel = app.slice(
      app.indexOf("function AgentPanel("),
      app.indexOf("function AdminRolesView("),
    );
    expect(agentPanel).toContain(
      '<SubManagementView token={token} tab="agents" />',
    );
    expect(agentPanel).toContain(
      '<SubManagementView token={token} tab="share" />',
    );
    // Admin Panel: no Sub Management nav section, no add/share render —
    // only the read-only Overview & Sub Agents count/table.
    const adminNav = app.slice(
      app.indexOf("ADMIN_NAV_SECTIONS"),
      app.indexOf("function PanelShell("),
    );
    expect(adminNav).not.toContain('title: "Sub Management"');
    expect(adminNav).not.toContain('key: "subAgents"');
    expect(adminNav).not.toContain('key: "subShare"');
    expect(adminNav).toContain('label: "Overview & Sub Agents"');
    const adminPanel = app.slice(
      app.indexOf("function AdminPanel("),
      app.indexOf("function PendingBadge("),
    );
    expect(adminPanel).not.toContain("SubManagementView");
    expect(adminPanel).toContain("<SubView token={token} />");
  });

  test("menus saved before Sub Management still show it", () => {
    expect(actions).toContain('keys.push("sub")');
    expect(actions).toContain("agent_menus_sub_seen");
  });

  test("add form clear errors + mobile number login", () => {
    expect(app).toContain("phoneNumber: phoneNumber.trim()");
    expect(app).toContain("Rate must be a whole number");
    expect(app).toContain("Enter a valid mobile number");
    expect(actions).toContain("requiredPhoneNumber(args.phoneNumber)");
    expect(actions).toContain("assertPhoneAvailable(db, phoneNumber)");
  });
});
