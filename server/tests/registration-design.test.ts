import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
const registration = app.slice(
  app.indexOf("// ---------- svp registration ----------"),
  app.indexOf("// ---------- my logs ----------"),
);

describe("SVP Registration blue pill design", () => {
  test("registration uses site blue only, no green yellow or orange", () => {
    for (const colour of [
      "green-",
      "emerald-",
      "amber-",
      "yellow-",
      "orange-",
      "#e9f5f0",
      "#fde047",
      "#f5a623",
      "#e8960f",
      "#c77f0a",
      "#b45309",
    ]) {
      expect(registration).not.toContain(colour);
    }
    expect(registration).toContain("bg-[#eaf4fb]");
    expect(registration).toContain("bg-[#0b2a5b]");
    expect(registration).toContain("text-[#0ea5e9]");
    expect(registration).toContain("bg-[linear-gradient(transparent_62%,#bae6fd_62%)]");
  });

  test("Back is white pill and Save is navy pill", () => {
    expect(registration).toContain(
      'className="rounded-full bg-[#0b2a5b] px-6 py-2.5 text-sm font-extrabold text-white',
    );
    expect(registration).toContain(
      '"border-slate-200 text-[#0b2a5b] hover:bg-sky-50"',
    );
    expect(registration).toContain("rounded-full border bg-white px-6 py-2.5");
    expect(registration).toContain("<RegPrimaryButton onClick={saveSettings}>Save</RegPrimaryButton>");
    expect(registration).toMatch(/<RegGhostButton onClick=\{\(\) => setSettingsOpen\(false\)\}>\s+Back\s+<\/RegGhostButton>/);
  });

  test("New Passport Entry navy pill and Setting white pill, flow kept", () => {
    expect(registration).toContain(
      "rounded-full bg-[#0b2a5b] px-5 py-2.5 text-sm font-extrabold text-white",
    );
    expect(registration).toContain("New Passport Entry");
    expect(registration).toContain(
      "rounded-full border border-slate-200 bg-white px-5 py-2.5 text-sm font-extrabold text-[#0b2a5b]",
    );
    expect(registration).toContain("<Settings size={16} /> Setting");
    expect(registration).toContain("Verify & Create");
    expect(registration).toContain("No SVP registrations yet.");
  });
});
