import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { Actions } from "../src/actions";
import { normalizePhoneNumber } from "../src/phone";
import * as schema from "../src/schema";

const MOCK_PASSWORD = "mock-phone-password";

function makeDb() {
  const sqlite = new Database(":memory:");
  const dir = join(import.meta.dir, "..", "..", "drizzle");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    const sql = readFileSync(join(dir, file), "utf8");
    for (const stmt of sql.split("--> statement-breakpoint")) {
      if (stmt.trim()) sqlite.exec(stmt);
    }
  }
  return drizzle(sqlite, { schema });
}

function ctx(db: ReturnType<typeof makeDb>, ip = "192.0.2.50") {
  return { db: (() => db) as never, invalidateQueries: () => {}, clientIp: ip };
}

async function mockHash(password: string, salt: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${salt}:${password}`),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

describe("mobile-number VEO auth", () => {
  test("normalizes Bangladesh and international numbers, rejects invalid", () => {
    expect(normalizePhoneNumber("01712345678")).toBe("+8801712345678");
    expect(normalizePhoneNumber("+880 1712-345678")).toBe("+8801712345678");
    expect(normalizePhoneNumber("8801712345678")).toBe("+8801712345678");
    expect(normalizePhoneNumber("+14155552671")).toBe("+14155552671");
    expect(normalizePhoneNumber("01212345678")).toBeNull();
    expect(normalizePhoneNumber("+8801212345678")).toBeNull();
    expect(normalizePhoneNumber("017123")).toBeNull();
    expect(normalizePhoneNumber("not-a-number")).toBeNull();
  });

  test("register/login/duplicate/first-admin/agent/staff/sub-agent", async () => {
    const db = makeDb();
    const admin = await Actions.register.handler(ctx(db), {
      name: "Mock Admin",
      phoneNumber: "01712345678",
      password: MOCK_PASSWORD,
      confirmPassword: MOCK_PASSWORD,
    });
    expect(admin.user.role).toBe("admin");
    expect(admin.user.phoneNumber).toBe("+8801712345678");

    await expect(
      Actions.register.handler(ctx(db), {
        name: "Duplicate",
        phoneNumber: "+8801712345678",
        password: MOCK_PASSWORD,
        confirmPassword: MOCK_PASSWORD,
      }),
    ).rejects.toThrow("already registered");

    const loginLocal = await Actions.login.handler(ctx(db), {
      phoneNumber: "01712345678",
      password: MOCK_PASSWORD,
    });
    const loginIntl = await Actions.login.handler(ctx(db), {
      phoneNumber: "+8801712345678",
      password: MOCK_PASSWORD,
    });
    expect(loginLocal.user.id).toBe(admin.user.id);
    expect(loginIntl.user.id).toBe(admin.user.id);

    const agent = await Actions.register.handler(ctx(db), {
      name: "Mock Agent",
      phoneNumber: "+14155552671",
      password: MOCK_PASSWORD,
      confirmPassword: MOCK_PASSWORD,
    });
    expect(agent.user.role).toBe("agent");

    await Actions.createStaffUser.handler(ctx(db), {
      token: admin.token,
      name: "Mock Staff",
      phoneNumber: "01812345678",
      password: MOCK_PASSWORD,
      role: "agent",
      rate: 0,
    });
    const staffLogin = await Actions.login.handler(ctx(db), {
      phoneNumber: "+8801812345678",
      password: MOCK_PASSWORD,
    });
    expect(staffLogin.user.phoneNumber).toBe("+8801812345678");

    await Actions.createSubAgent.handler(ctx(db), {
      token: agent.token,
      name: "Mock Sub",
      phoneNumber: "01912345678",
      password: MOCK_PASSWORD,
      rate: 0,
    });
    await expect(
      Actions.createSubAgent.handler(ctx(db), {
        token: agent.token,
        name: "Mock Sub Duplicate",
        phoneNumber: "+8801912345678",
        password: MOCK_PASSWORD,
        rate: 0,
      }),
    ).rejects.toThrow("already registered");
    const subLogin = await Actions.login.handler(ctx(db), {
      phoneNumber: "01912345678",
      password: MOCK_PASSWORD,
    });
    expect(subLogin.user.role).toBe("sub_agent");
    const management = await Actions.getSubManagement.handler(ctx(db), {
      token: agent.token,
    });
    expect(management.subAgents[0]?.phoneNumber).toBe("+8801912345678");
  });

  test("username-only accounts cannot log in and recovery is removed", async () => {
    const db = makeDb();
    const salt = "legacy-salt";
    const hash = await mockHash(MOCK_PASSWORD, salt);
    await db.insert(schema.users).values([
      {
        name: "Legacy Admin",
        username: "legacy-admin",
        phoneNumber: null,
        passwordHash: hash,
        passwordSalt: salt,
        role: "admin",
      },
      {
        name: "Number Username Only",
        username: "+8801712345678",
        phoneNumber: null,
        passwordHash: hash,
        passwordSalt: salt,
        role: "agent",
      },
    ]);

    await expect(
      Actions.login.handler(ctx(db), {
        phoneNumber: "legacy-admin",
        password: MOCK_PASSWORD,
      }),
    ).rejects.toThrow("valid mobile number");
    await expect(
      Actions.login.handler(ctx(db), {
        phoneNumber: "01712345678",
        password: MOCK_PASSWORD,
      }),
    ).rejects.toThrow("No account with that mobile number");
    expect("recoverAdminPassword" in Actions).toBe(false);
  });
});
