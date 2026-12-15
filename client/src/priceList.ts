// Price List presentation model: screenshot service catalogue merged with
// admin-managed price rows. A DB row with the same service name overrides
// the catalogue price/note, so Manage Price List keeps working; extra
// admin services are appended. Nothing here invents a charge — the total
// is only the sum of services the agent tapped "Add to total" on.

export type PriceServiceStatus = "available" | "disabled";
export type PriceFilter = "all" | "available" | "disabled";

export interface PriceCatalogueItem {
  service: string;
  price: number;
  badge: string | null;
  status: PriceServiceStatus;
}

export interface PriceDbRow {
  id: number;
  service: string;
  price: number;
  note: string;
}

export interface PriceService extends PriceCatalogueItem {
  /** Stable key for selection: DB id when saved, else catalogue slug. */
  key: string;
  /** DB row id, or null for a catalogue-only service. */
  dbId: number | null;
  note: string;
}

export const PRICE_CATALOGUE: PriceCatalogueItem[] = [
  { service: "SVP Reservation", price: 100, badge: null, status: "available" },
  { service: "SVP Registration", price: 17, badge: null, status: "available" },
  { service: "Passport OCR", price: 3, badge: null, status: "available" },
  { service: "SVP Auto Payment", price: 11200, badge: "Enabled", status: "available" },
  { service: "Result Marksheet", price: 0, badge: "Disabled", status: "disabled" },
  { service: "Certificate", price: 3, badge: "Choice Work Free", status: "available" },
  { service: "Only AppPayment", price: 20, badge: null, status: "available" },
  { service: "3 Times FailedPay", price: 0, badge: "Disabled", status: "disabled" },
  { service: "Reset Search Count", price: 100, badge: null, status: "available" },
  { service: "Takamol Work", price: 0, badge: "Disabled", status: "disabled" },
];

export function normalizeServiceName(name: string): string {
  return name.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function statusFromNote(note: string, fallback: PriceServiceStatus): PriceServiceStatus {
  const n = note.toLowerCase();
  if (/\b(disabled|unavailable|off)\b/.test(n)) return "disabled";
  if (/\b(enabled|available)\b/.test(n)) return "available";
  return fallback;
}

function badgeFromNote(note: string, fallback: string | null, status: PriceServiceStatus): string | null {
  const trimmed = note.trim();
  if (/choice work free/i.test(trimmed)) return "Choice Work Free";
  if (status === "disabled") return "Disabled";
  if (/\benabled\b/i.test(trimmed)) return "Enabled";
  return fallback;
}

export function mergePriceServices(rows: PriceDbRow[]): PriceService[] {
  const byName = new Map<string, PriceDbRow>();
  for (const row of rows) {
    const key = normalizeServiceName(row.service);
    if (key && !byName.has(key)) byName.set(key, row);
  }
  const used = new Set<number>();
  const services: PriceService[] = PRICE_CATALOGUE.map((item) => {
    const row = byName.get(normalizeServiceName(item.service));
    if (!row) {
      return {
        ...item,
        key: `catalogue:${normalizeServiceName(item.service)}`,
        dbId: null,
        note: item.badge ?? "",
      };
    }
    used.add(row.id);
    const status = statusFromNote(row.note, item.status);
    return {
      service: item.service,
      price: row.price,
      status,
      badge: badgeFromNote(row.note, item.badge, status),
      key: `db:${row.id}`,
      dbId: row.id,
      note: row.note,
    };
  });
  for (const row of rows) {
    if (used.has(row.id)) continue;
    const status = statusFromNote(row.note, "available");
    services.push({
      service: row.service,
      price: row.price,
      status,
      badge: badgeFromNote(row.note, null, status),
      key: `db:${row.id}`,
      dbId: row.id,
      note: row.note,
    });
  }
  return services;
}

export function filterPriceServices(
  services: PriceService[],
  filter: PriceFilter,
  search: string,
): PriceService[] {
  const q = normalizeServiceName(search);
  return services.filter((s) => {
    if (filter !== "all" && s.status !== filter) return false;
    if (q && !normalizeServiceName(s.service).includes(q)) return false;
    return true;
  });
}

export function priceTotal(services: PriceService[], selectedKeys: string[]): number {
  const selected = new Set(selectedKeys);
  return services
    .filter((s) => selected.has(s.key) && s.status === "available")
    .reduce((sum, s) => sum + s.price, 0);
}
