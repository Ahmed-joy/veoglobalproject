// Qiwa ticket download filename (2026-12-17): the downloaded slip
// must carry Qiwa's own ticket title/filename, not an invented VEO
// name. Priority: show_pdf Content-Disposition filename, then the
// ticket object's file_name/filename, then its title/name, and
// only when Qiwa sent none of those the old ticket_{id}.pdf
// fallback. Everything is sanitized to a plain basename so an
// upstream value can never traverse paths or break the download.

const MAX_FILENAME = 180;

export function sanitizePdfFilename(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let name = raw.trim();
  // Strip any directory part (both separators) and control chars.
  name = name.split(/[\\/]/).pop() ?? "";
  name = name.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  name = name.replace(/^\.+/, "").trim();
  if (!name) return null;
  if (!/\.pdf$/i.test(name)) name = `${name}.pdf`;
  if (name.length > MAX_FILENAME) {
    name = `${name.slice(0, MAX_FILENAME - 4).trim()}.pdf`;
  }
  // A bare ".pdf" or punctuation-only name is not a Qiwa title.
  if (!/[^\s._-]/u.test(name.replace(/\.pdf$/i, ""))) return null;
  return name;
}

// filename from a Content-Disposition header, RFC 5987
// filename*=UTF-8''... first, then plain filename="..." / filename=...
export function filenameFromContentDisposition(
  header: string | null | undefined,
): string | null {
  if (!header) return null;
  const star = header.match(/filename\*\s*=\s*([^;]+)/i)?.[1]?.trim();
  if (star) {
    const encoded = star.replace(/^[^']*'[^']*'/, "").replace(/^"|"$/g, "");
    try {
      const decoded = decodeURIComponent(encoded);
      const clean = sanitizePdfFilename(decoded);
      if (clean) return clean;
    } catch {
      // fall through to plain filename
    }
  }
  const plain = header.match(/filename\s*=\s*("[^"]*"|[^;]+)/i)?.[1]?.trim();
  if (plain) return sanitizePdfFilename(plain.replace(/^"|"$/g, ""));
  return null;
}

type Obj = Record<string, unknown>;
const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null;

// Title/filename fields a Qiwa ticket object may carry, in order.
export function ticketTitleFromObject(ticket: unknown): string | null {
  if (!ticket || typeof ticket !== "object" || Array.isArray(ticket))
    return null;
  const t = ticket as Obj;
  for (const key of [
    "file_name",
    "filename",
    "fileName",
    "pdf_name",
    "pdf_filename",
    "ticket_title",
    "title",
    "name",
  ]) {
    const clean = sanitizePdfFilename(str(t[key]));
    if (clean) return clean;
  }
  return null;
}

export function qiwaTicketFilename(args: {
  contentDisposition?: string | null;
  ticketObjects?: unknown[];
  reservationId: string;
}): string {
  const fromHeader = filenameFromContentDisposition(args.contentDisposition);
  if (fromHeader) return fromHeader;
  for (const ticket of args.ticketObjects ?? []) {
    const fromTicket = ticketTitleFromObject(ticket);
    if (fromTicket) return fromTicket;
  }
  return `ticket_${args.reservationId}.pdf`;
}
