import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { Actions } from "../src/actions";
import { ADMIN_RECOVERY_ENV } from "../src/admin-recovery";
import { normalizePhoneNumber } from "../src/phone";
import * as schema from "../src/schema";

const MOCK_PASSWORD = "mock-phone-password";
const MOCK_RECOVERY_SECRET = "mock-recovery-secret-value-1234567890";
const originalRecoverySecret = process.env[ADMIN_RECOVERY_ENV];

afterEach(() => {
  if (originalRecoverySecret === undefined) {
    delete process.env[ADMIN_RECOVERY_ENV];
  } else {
    process.env[ADMIN_RECOVERY_ENV] = originalRecoverySecret;
  }
});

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
      identifier: "01712345678",
      password: MOCK_PASSWORD,
    });
    const loginIntl = await Actions.login.handler(ctx(db), {
      identifier: "+8801712345678",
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
      identifier: "+8801812345678",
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
      identifier: "01912345678",
      password: MOCK_PASSWORD,
    });
    expect(subLogin.user.role).toBe("sub_agent");
    const management = await Actions.getSubManagement.handler(ctx(db), {
      token: agent.token,
    });
    expect(management.subAgents[0]?.phoneNumber).toBe("+8801912345678");
  });

  test("legacy username login and admin recovery still work", async () => {
    process.env[ADMIN_RECOVERY_ENV] = MOCK_RECOVERY_SECRET;
    const db = makeDb();
    const salt = "legacy-salt";
    const hash = await mockHash(MOCK_PASSWORD, salt);
    const [legacy] = await db
      .insert(schema.users)
      .values({
        name: "Legacy Admin",
        username: "legacy-admin",
        phoneNumber: null,
        passwordHash: hash,
        passwordSalt: salt,
        role: "admin",
      })
      .returning();
    const login = await Actions.login.handler(ctx(db), {
      identifier: "legacy-admin",
      password: MOCK_PASSWORD,
    });
    expect(login.user.id).toBe(legacy!.id);
    expect(login.user.phoneNumber).toBeNull();

    await Actions.recoverAdminPassword.handler(ctx(db, "192.0.2.51"), {
      identifier: "legacy-admin",
      recoverySecret: MOCK_RECOVERY_SECRET,
      newPassword: "mock-new-password",
    });
    const recovered = await Actions.login.handler(ctx(db), {
      username: "legacy-admin",
      password: "mock-new-password",
    });
    expect(recovered.user.id).toBe(legacy!.id);
  });

  test("phone admin recovery accepts local form", async () => {
    process.env[ADMIN_RECOVERY_ENV] = MOCK_RECOVERY_SECRET;
    const db = makeDb();
    await Actions.register.handler(ctx(db), {
      name: "Phone Admin",
      phoneNumber: "+8801712345678",
      password: MOCK_PASSWORD,
      confirmPassword: MOCK_PASSWORD,
    });
    await Actions.recoverAdminPassword.handler(ctx(db, "192.0.2.52"), {
      identifier: "01712345678",
      recoverySecret: MOCK_RECOVERY_SECRET,
      newPassword: "mock-new-password",
    });
    const login = await Actions.login.handler(ctx(db), {
      identifier: "+8801712345678",
      password: "mock-new-password",
    });
    expect(login.user.role).toBe("admin");
  });
});
