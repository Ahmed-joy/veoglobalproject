export const DEFAULT_NOTICE_COLOR = "#0a1f45";

export const NOTICE_COLOR_PRESETS = [
  { label: "Site Blue", value: DEFAULT_NOTICE_COLOR },
  { label: "Sky Blue", value: "#0369a1" },
  { label: "Green", value: "#15803d" },
  { label: "Red", value: "#dc2626" },
  { label: "Purple", value: "#7c3aed" },
  { label: "Pink", value: "#db2777" },
  { label: "Orange", value: "#c2410c" },
  { label: "Teal", value: "#0f766e" },
] as const;

export function normalizeNoticeColor(color?: string | null): string {
  const value = color?.trim().toLowerCase() ?? "";
  return /^#[0-9a-f]{6}$/.test(value) ? value : DEFAULT_NOTICE_COLOR;
}

export type NoticeBarItem = {
  id: number;
  text: string;
  color?: string;
};

/**
 * Bottom NOTICE ticker items from the admin Notice Manager (bootstrap
 * already returns active notices only). Blank rows are dropped, so an
 * empty list means no bar at all — no placeholder notice is invented.
 * Items are duplicated once so the CSS -50% loop is seamless.
 */
export function noticeTickerItems(
  notices: readonly NoticeBarItem[],
): NoticeBarItem[] {
  const clean = notices
    .map((n) => ({
      id: n.id,
      text: n.text.trim(),
      color: normalizeNoticeColor(n.color),
    }))
    .filter((n) => n.text.length > 0);
  return [...clean, ...clean];
}

export function hasNoticeBar(notices: readonly NoticeBarItem[]): boolean {
  return notices.some((n) => n.text.trim().length > 0);
}

/**
 * Longer Bangla notices scroll slower so they stay readable — but
 * faster than before (user 2026-12-17: "notice ta r aktu fast"):
 * ~10 chars/sec, clamped 8–31s (was ~7 chars/sec, 12–45s).
 */
export function noticeTickerDurationSeconds(
  notices: readonly NoticeBarItem[],
): number {
  const chars = notices.reduce((sum, n) => sum + n.text.trim().length, 0);
  return Math.min(31, Math.max(8, Math.round(chars / 10)));
}
