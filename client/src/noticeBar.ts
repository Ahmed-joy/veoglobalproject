export type NoticeBarItem = {
  id: number;
  text: string;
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
    .map((n) => ({ id: n.id, text: n.text.trim() }))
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
