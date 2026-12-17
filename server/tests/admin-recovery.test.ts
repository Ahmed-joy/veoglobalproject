import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Actions } from "../src/actions";

const app = readFileSync(
  new URL("../../client/src/App.tsx", import.meta.url),
  "utf8",
);
const fields = readFileSync(
  new URL("../../client/src/fields.ts", import.meta.url),
  "utf8",
);
const actionsSource = readFileSync(
  new URL("../src/actions.ts", import.meta.url),
  "utf8",
);
const readme = readFileSync(new URL("../../README.md", import.meta.url), "utf8");

describe("mobile-only login UI", () => {
  test("forgot-admin and old-username UI are removed", () => {
    expect(app).not.toContain("Forgot admin password?");
    expect(app).not.toContain("old username also works");
    expect(app).not.toContain("recoverAdminPassword");
    expect(fields).not.toContain("recoverAdminPassword");
    expect(actionsSource).not.toContain("recoverAdminPassword: defineAction");
    expect(readme).not.toContain("Forgot admin password");
    expect("recoverAdminPassword" in Actions).toBe(false);
  });
});
