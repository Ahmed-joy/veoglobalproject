import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CollectDb,
  resolveCollectDbPath,
  isCollectableSession,
  type CollectedSessionRow,
} from "../src/collect-db";

const row = (over: Partial<CollectedSessionRow> = {}): CollectedSessionRow => ({
  sessionId: "12345", token: "tok", centreName: "Bangladesh German TTC",
  centreAddress: "Mirpur-2", centreCity: "Dhaka", occupationId: "2061",
  categoryId: 159, city: "Dhaka", date: "2026-12-28", time: "9:30 AM",
  language: "LOABB", availableSeats: 7, source: "probe_payment",
  updatedAt: 1000, ...over,
});

describe("separate centre collect database", () => {
  test("path next to main DB (/data Volume) + env override", () => {
    expect(resolveCollectDbPath({}, "/data/app.db")).toBe("/data/centre-collect.db");
    expect(resolveCollectDbPath({}, "/app/data/app.db")).toBe("/app/data/centre-collect.db");
    expect(resolveCollectDbPath({ CENTRE_COLLECT_DB_PATH: "/x/c.db" }, "/data/app.db")).toBe("/x/c.db");
  });

  test("upsert dedupe/update, imported sources refused", () => {
    const dir = mkdtempSync(join(tmpdir(), "collect-db-"));
    const db = new CollectDb(join(dir, "centre-collect.db"));
    expect(db.upsertSessions([row(), row({ availableSeats: 5, updatedAt: 2000 })])).toBe(2);
    expect(db.counts().sessions).toBe(1);
    expect(db.upsertSessions([row({ sessionId: "999", source: "imported_database" })])).toBe(0);
    expect(db.upsertSessions([row({ sessionId: "998", source: "verified_import" })])).toBe(0);
    expect(isCollectableSession({ sessionId: "", centreName: "X" })).toBe(false);
    const found = db.readFixSearch({ categoryId: 159, occupationId: "2061", city: "Dhaka", date: "2026-12-28", today: "2026-12-14" });
    expect(found.length).toBe(1);
    expect(found[0]!.availableSeats).toBe(5);
    expect(found[0]!.centreName).toBe("Bangladesh German TTC");
    db.close(); rmSync(dir, { recursive: true, force: true });
  });

  test("fix search filters occupation/city/date/past/non-numeric", () => {
    const dir = mkdtempSync(join(tmpdir(), "collect-db-"));
    const db = new CollectDb(join(dir, "centre-collect.db"));
    db.upsertSessions([
      row(),
      row({ sessionId: "222", categoryId: 52, occupationId: "2021" }),
      row({ sessionId: "333", centreCity: "Khulna", city: "Khulna" }),
      row({ sessionId: "444", date: "2026-12-29" }),
      row({ sessionId: "hash-token" }),
    ]);
    const q = { categoryId: 159, occupationId: "2061", city: "Dhaka", date: "2026-12-28", today: "2026-12-14" };
    expect(db.readFixSearch(q).map(r => r.sessionId)).toEqual(["12345"]);
    expect(db.readFixSearch({ ...q, today: "2026-12-29" }).length).toBe(0);
    db.close(); rmSync(dir, { recursive: true, force: true });
  });

  test("queue mirror + export/import roundtrip, junk rejected", () => {
    const dir = mkdtempSync(join(tmpdir(), "collect-db-"));
    const a = new CollectDb(join(dir, "a.db"));
    a.upsertSessions([row()]);
    a.mirrorQueue([{ veoUserId: 1, occupationId: "2061", occupationName: "Load and Unload Worker", categoryId: 159, city: "Dhaka", examDate: "2026-12-28", status: "done", attempts: 1, collectedCount: 1, lastError: null, lastCollectedAt: 1000, nextRunAt: null, updatedAt: 1000 }]);
    expect(a.counts()).toEqual({ sessions: 1, queue: 1, lastCollectedAt: 1000 });
    const json = a.exportJson();
    const b = new CollectDb(join(dir, "b.db"));
    expect(b.importJson(json)).toEqual({ sessions: 1, queue: 1, rejected: 0 });
    expect(b.counts().sessions).toBe(1);
    const bad = JSON.parse(json);
    bad.sessions.push({ sessionId: "777", centreName: "Old", source: "imported_database" }, { junk: true });
    expect(b.importJson(JSON.stringify(bad)).rejected).toBe(2);
    expect(() => b.importJson("not json")).toThrow();
    expect(() => b.importJson('{"kind":"other","sessions":[]}')).toThrow();
    a.close(); b.close(); rmSync(dir, { recursive: true, force: true });
  });

  test("survives main DB wipe (separate file persists)", () => {
    const dir = mkdtempSync(join(tmpdir(), "collect-db-"));
    const mainPath = join(dir, "app.db");
    const collectPath = resolveCollectDbPath({}, mainPath);
    writeFileSync(mainPath, "main");
    const db = new CollectDb(collectPath);
    db.upsertSessions([row()]);
    db.close();
    rmSync(mainPath); // main DB wiped by redeploy
    expect(existsSync(mainPath)).toBe(false);
    expect(existsSync(collectPath)).toBe(true);
    const reopened = new CollectDb(collectPath);
    expect(reopened.counts().sessions).toBe(1);
    expect(reopened.readFixSearch({ categoryId: 159, occupationId: "2061", city: "Dhaka", date: "2026-12-28", today: "2026-12-14" }).length).toBe(1);
    reopened.close(); rmSync(dir, { recursive: true, force: true });
  });
});
