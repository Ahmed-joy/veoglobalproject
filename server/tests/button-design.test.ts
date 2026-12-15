import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
const bookingBoxes = readFileSync(
  new URL("../../client/src/bookingBoxes.tsx", import.meta.url),
  "utf8",
);
const theme = readFileSync(new URL("../../client/src/theme.css", import.meta.url), "utf8");

describe("site-wide pill button design", () => {
  test("global rule makes every button a pill, choice cards stay boxes", () => {
    expect(theme).toContain("button,\n[role=\"button\"],\ninput[type=\"button\"],\ninput[type=\"submit\"]");
    expect(theme).toContain("border-radius: 9999px");
    expect(theme).toContain("button.veo-choice-card");
    expect(theme).toContain("border-radius: 1rem");
    expect(theme).toContain("button:disabled");
    expect(theme).toContain("cursor: not-allowed");
    expect(theme).toContain("outline: 2px solid #0ea5e9");
    expect(bookingBoxes).toContain("veo-choice-card group relative");
    expect(app).toContain("veo-choice-card min-h-[72px]");
    expect(app).toContain("veo-choice-card rounded-2xl border p-4");
  });

  test("Save and primary actions are navy pills", () => {
    expect(app).toContain(
      'className="rounded-full bg-[#0b2a5b] px-6 py-2.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#0a1f45] disabled:cursor-not-allowed disabled:opacity-50"',
    );
    expect(app).toContain("rounded-full bg-[#0b2a5b] px-4 py-2");
    expect(app).not.toContain("bg-emerald-600 px-4 py-2");
  });

  test("Back and secondary actions are white pills", () => {
    expect(app).toContain(
      "rounded-full border bg-white px-6 py-2.5 text-sm font-extrabold shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50",
    );
    expect(app).toContain('"border-slate-200 text-[#0b2a5b] hover:bg-sky-50"');
    expect(app).toContain("rounded-full border bg-white border-[#0b2a5b]");
  });

  test("old square action-button classes are gone", () => {
    for (const oldClass of [
      'className="rounded-xl bg-[var(--accent)] px-4 py-2',
      'className={`rounded-lg border px-3 py-1.5',
      'className="rounded-lg bg-[#0b2a5b]',
      'className="rounded-lg border border-slate-200 px-3 py-2',
      'className="rounded-xl bg-[#0b2a5b] px-4 py-2',
      'className="rounded-xl border border-[#0b2a5b] px-4 py-2',
      'className="mt-4 w-full rounded-xl bg-[var(--accent)]',
    ]) {
      expect(app).not.toContain(oldClass);
    }
  });
});
