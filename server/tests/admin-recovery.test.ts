import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { Actions } from "../src/actions";
import {
  ADMIN_RECOVERY_ENV,
  AdminRecoveryRateLimiter,
  configuredAdminRecoverySecret,
  recoverySecretMatches,
} from "../src/admin-recovery";
import * as schema from "../src/schema";

const app = readFileSync(
  new URL("../../client/src/App.tsx", import.meta.url),
  "utf8",
);
const actionsSource = readFileSync(
  new URL("../src/actions.ts", import.meta.url),
  "utf8",
);
const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");

// Mock-only values for the in-memory database. They are not credentials
// for any real account or deployment.
const MOCK_RECOVERY_SECRET = "mock-recovery-secret-for-tests-123456";
const MOCK_OLD_PASSWORD = "mock-old-password";
const MOCK_NEW_PASSWORD = "mock-new-password";

const originalRecoverySecret = process.env[ADMIN_RECOVERY_ENV];

afterEach(() => {
  if (originalRecoverySecret === undefined) {
    delete process.env[ADMIN_RECOVERY_ENV];
  } else {
    process.env[ADMIN_RECOVERY_ENV] = originalRecoverySecret;
  }
});

async function mockHash(password: string, salt: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${salt}:${password}`),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

async function makeMockDb() {
  const sqlite = new Database(":memory:");
  sqlite.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      phone_number TEXT UNIQUE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'agent',
      parent_agent_id INTEGER,
      status TEXT NOT NULL DEFAULT 'active',
      balance INTEGER NOT NULL DEFAULT 0,
      rate INTEGER NOT NULL DEFAULT 0,
      loan_balance INTEGER NOT NULL DEFAULT 0,
      auto_payment_enabled INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      action TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE qiwa_credentials (id INTEGER PRIMARY KEY, label TEXT NOT NULL);
    CREATE TABLE session_collect_queue (id INTEGER PRIMARY KEY, label TEXT NOT NULL);
    INSERT INTO qiwa_credentials (id, label) VALUES (1, 'candidate-keep');
    INSERT INTO session_collect_queue (id, label) VALUES (1, 'collect-keep');
  `);
  const db = drizzle(sqlite, { schema });
  const salt = "mock-salt";
  const hash = await mockHash(MOCK_OLD_PASSWORD, salt);
  const admin = (
    await db
      .insert(schema.users)
      .values({
        name: "Existing Admin",
        username: "existing-admin",
        passwordHash: hash,
        passwordSalt: salt,
        role: "admin",
        balance: 777,
      })
      .returning()
  )[0]!;
  const agent = (
    await db
      .insert(schema.users)
      .values({
        name: "Existing Agent",
        username: "existing-agent",
        passwordHash: hash,
        passwordSalt: salt,
        role: "agent",
        balance: 111,
      })
      .returning()
  )[0]!;
  await db.insert(schema.sessions).values([
    { token: "mock-admin-session", userId: admin.id },
    { token: "mock-agent-session", userId: agent.id },
  ]);
  return { sqlite, db, admin, agent };
}

function mockCtx(db: Awaited<ReturnType<typeof makeMockDb>>["db"], ip: string) {
  return {
    db: (() => db) as never,
    invalidateQueries: () => {},
    clientIp: ip,
  };
}

describe("admin recovery guardrails", () => {
  test("requires a long server-only recovery secret", () => {
    expect(configuredAdminRecoverySecret({})).toBeNull();
    expect(
      configuredAdminRecoverySecret({ [ADMIN_RECOVERY_ENV]: "too-short" }),
    ).toBeNull();
    expect(
      configuredAdminRecoverySecret({
        [ADMIN_RECOVERY_ENV]: MOCK_RECOVERY_SECRET,
      }),
    ).toBe(MOCK_RECOVERY_SECRET);
    expect(recoverySecretMatches(MOCK_RECOVERY_SECRET, MOCK_RECOVERY_SECRET)).toBe(
      true,
    );
    expect(recoverySecretMatches("wrong", MOCK_RECOVERY_SECRET)).toBe(false);
  });

  test("failure limiter blocks, expires and clears", () => {
    const limiter = new AdminRecoveryRateLimiter(2, 1000);
    limiter.recordFailure("key", 100);
    expect(limiter.isLimited("key", 101)).toBe(false);
    limiter.recordFailure("key", 102);
    expect(limiter.isLimited("key", 103)).toBe(true);
    expect(limiter.isLimited("key", 1100)).toBe(false);
    limiter.recordFailure("key", 1200);
    limiter.recordFailure("key", 1201);
    limiter.clear("key");
    expect(limiter.isLimited("key", 1202)).toBe(false);
  });

  test("login page exposes secure recovery without chat password flow", () => {
    expect(app).toContain("Forgot admin password?");
    expect(app).toContain("api.recoverAdminPassword");
    expect(app).toContain("VEO_ADMIN_RECOVERY_SECRET");
    expect(app).toContain("candidate/collect data wipe");
    expect(app).toContain("Secret ba password chat e dio na");
    expect(readme).toContain("Forgot admin password");
    expect(actionsSource).toContain("recoverAdminPassword: defineAction");
    expect(actionsSource).not.toContain("console.log(args.recoverySecret");
    expect(actionsSource).not.toContain("console.log(args.newPassword");
  });
});

describe("admin recovery action (mock DB)", () => {
  test("unconfigured recovery refuses before changing the account", async () => {
    delete process.env[ADMIN_RECOVERY_ENV];
    const { db, admin } = await makeMockDb();
    await expect(
      Actions.recoverAdminPassword.handler(mockCtx(db, "192.0.2.10"), {
        username: admin.username,
        recoverySecret: MOCK_RECOVERY_SECRET,
        newPassword: MOCK_NEW_PASSWORD,
      }),
    ).rejects.toThrow("Admin recovery is not configured");
    const rows = await db.select().from(schema.users);
    expect(rows.find((u) => u.id === admin.id)?.passwordSalt).toBe("mock-salt");
  });

  test("wrong secret and non-admin account get the same generic refusal", async () => {
    process.env[ADMIN_RECOVERY_ENV] = MOCK_RECOVERY_SECRET;
    const { db, admin, agent } = await makeMockDb();
    await expect(
      Actions.recoverAdminPassword.handler(mockCtx(db, "192.0.2.11"), {
        username: admin.username,
        recoverySecret: "wrong-recovery-secret-value-123456",
        newPassword: MOCK_NEW_PASSWORD,
      }),
    ).rejects.toThrow("Admin recovery failed");
    await expect(
      Actions.recoverAdminPassword.handler(mockCtx(db, "192.0.2.12"), {
        username: agent.username,
        recoverySecret: MOCK_RECOVERY_SECRET,
        newPassword: MOCK_NEW_PASSWORD,
      }),
    ).rejects.toThrow("Admin recovery failed");
  });

  test("recovers same admin, revokes only admin sessions, keeps data", async () => {
    process.env[ADMIN_RECOVERY_ENV] = MOCK_RECOVERY_SECRET;
    const { sqlite, db, admin, agent } = await makeMockDb();

    await expect(
      Actions.recoverAdminPassword.handler(mockCtx(db, "192.0.2.13"), {
        username: admin.username,
        recoverySecret: MOCK_RECOVERY_SECRET,
        newPassword: MOCK_NEW_PASSWORD,
      }),
    ).resolves.toEqual({ ok: true });

    const users = await db.select().from(schema.users);
    const recovered = users.find((u) => u.id === admin.id)!;
    expect(recovered.id).toBe(admin.id);
    expect(recovered.name).toBe("Existing Admin");
    expect(recovered.role).toBe("admin");
    expect(recovered.balance).toBe(777);
    expect(recovered.passwordSalt).not.toBe("mock-salt");

    const sessions = await db.select().from(schema.sessions);
    expect(sessions.map((s) => s.userId)).toEqual([agent.id]);
    expect(
      sqlite.query("SELECT label FROM qiwa_credentials").get(),
    ).toEqual({ label: "candidate-keep" });
    expect(
      sqlite.query("SELECT label FROM session_collect_queue").get(),
    ).toEqual({ label: "collect-keep" });

    const logs = await db.select().from(schema.activityLogs);
    expect(logs).toHaveLength(1);
    expect(logs[0]?.action).toBe("Admin password recovered");
    expect(JSON.stringify(logs)).not.toContain(MOCK_RECOVERY_SECRET);
    expect(JSON.stringify(logs)).not.toContain(MOCK_NEW_PASSWORD);

    await expect(
      Actions.login.handler(mockCtx(db, "192.0.2.13"), {
        username: admin.username,
        password: MOCK_OLD_PASSWORD,
      }),
    ).rejects.toThrow("Wrong password");
    const login = await Actions.login.handler(mockCtx(db, "192.0.2.13"), {
      username: admin.username,
      password: MOCK_NEW_PASSWORD,
    });
    expect(login.user.id).toBe(admin.id);
    expect(login.user.role).toBe("admin");
  });

  test("repeated failures are rate limited", async () => {
    process.env[ADMIN_RECOVERY_ENV] = MOCK_RECOVERY_SECRET;
    const { db, admin } = await makeMockDb();
    for (let i = 0; i < 5; i += 1) {
      await expect(
        Actions.recoverAdminPassword.handler(mockCtx(db, "192.0.2.14"), {
          username: admin.username,
          recoverySecret: "wrong-recovery-secret-value-123456",
          newPassword: MOCK_NEW_PASSWORD,
        }),
      ).rejects.toThrow("Admin recovery failed");
    }
    await expect(
      Actions.recoverAdminPassword.handler(mockCtx(db, "192.0.2.14"), {
        username: admin.username,
        recoverySecret: MOCK_RECOVERY_SECRET,
        newPassword: MOCK_NEW_PASSWORD,
      }),
    ).rejects.toThrow("Too many recovery attempts");
  });
});
