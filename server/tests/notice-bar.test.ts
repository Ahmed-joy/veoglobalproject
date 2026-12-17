import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  DEFAULT_NOTICE_COLOR,
  NOTICE_COLOR_PRESETS,
  hasNoticeBar,
  normalizeNoticeColor,
  noticeTickerDurationSeconds,
  noticeTickerItems,
} from "../../client/src/noticeBar";

const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
const theme = readFileSync(new URL("../../client/src/theme.css", import.meta.url), "utf8");
const actions = readFileSync(
  new URL("../src/actions.ts", import.meta.url),
  "utf8",
);

describe("bottom NOTICE bar", () => {
  test("no active notice means no bar, nothing invented", () => {
    expect(hasNoticeBar([])).toBe(false);
    expect(hasNoticeBar([{ id: 1, text: "   " }])).toBe(false);
    expect(noticeTickerItems([])).toEqual([]);
    expect(app).toContain("{showNoticeBar ? (");
  });

  test("admin notices duplicate once for a seamless loop, blanks dropped", () => {
    const items = noticeTickerItems([
      { id: 1, text: "  prothom notice  " },
      { id: 2, text: "" },
      { id: 3, text: "ditiyo notice" },
    ]);
    expect(items.map((n) => n.id)).toEqual([1, 3, 1, 3]);
    expect(items[0]?.text).toBe("prothom notice");
    expect(hasNoticeBar([{ id: 1, text: "notice" }])).toBe(true);
  });

  test("each notice keeps its own color, invalid defaults site blue", () => {
    const items = noticeTickerItems([
      { id: 1, text: "lal", color: "#DC2626" },
      { id: 2, text: "sobuj", color: "#15803d" },
      { id: 3, text: "purano" },
      { id: 4, text: "bhul", color: "red" },
    ]);
    expect(items.slice(0, 4).map((n) => n.color)).toEqual([
      "#dc2626",
      "#15803d",
      DEFAULT_NOTICE_COLOR,
      DEFAULT_NOTICE_COLOR,
    ]);
    expect(normalizeNoticeColor("#ABCDEF")).toBe("#abcdef");
    expect(NOTICE_COLOR_PRESETS.length).toBeGreaterThanOrEqual(6);
    expect(app).toContain("NoticeColorPicker");
    expect(app).toContain('type="color"');
    expect(app).toContain("api.updateNoticeColor");
    expect(actions).toContain("updateNoticeColor");
    expect(actions).toContain("color: n.color");
  });

  test("longer notices scroll slower, faster bounds (8-31s)", () => {
    expect(noticeTickerDurationSeconds([{ id: 1, text: "choto" }])).toBe(8);
    const long = noticeTickerDurationSeconds([
      { id: 1, text: "x".repeat(200) },
    ]);
    expect(long).toBe(20);
    expect(
      noticeTickerDurationSeconds([{ id: 1, text: "x".repeat(5000) }]),
    ).toBe(31);
  });

  test("navy NOTICE label, sky dot, pause on hover, no orange", () => {
    expect(app).toContain("veo-notice-bar fixed inset-x-0 bottom-0");
    expect(app).toContain("rounded-r-lg bg-[#0b2a5b]");
    expect(app).toContain("uppercase tracking-[0.08em] text-white");
    expect(app).toContain("style={{ color: normalizeNoticeColor(n.color) }}");
    expect(app).toContain("backgroundColor: normalizeNoticeColor(n.color)");
    expect(app).not.toContain("#f59e0b");
    expect(theme).not.toContain("#f59e0b");
    expect(theme).toContain(".veo-notice-bar:hover .ticker-track");
    expect(theme).toContain(".veo-notice-bar:focus-within .ticker-track");
    expect(theme).toContain("animation-play-state: paused");
    // Old navy label / red warning text design is gone.
    expect(app).not.toContain("⚠ {n.text}");
  });

  test("notices come from admin Notice Manager active rows only", () => {
    expect(actions).toContain("eq(schema.notices.active, 1)");
    expect(app).toContain("hasNoticeBar(notices)");
    expect(app).toContain("noticeTickerItems(notices)");
  });

  test("price total bar sits above the notice bar, clear of sidebar", () => {
    expect(app).toContain("veo-price-total-bar fixed z-40");
    expect(app).not.toContain("fixed inset-x-3 bottom-3 z-40");
    expect(app).toContain('"--veo-notice-height": showNoticeBar');
    expect(app).toContain('"--veo-sidebar-width": collapsed ? "76px" : "280px"');
    expect(theme).toContain(
      "bottom: calc(var(--veo-notice-height) + 0.75rem)",
    );
    expect(theme).toContain(
      "left: calc(var(--veo-sidebar-width) + 1.5rem)",
    );
  });
});
