// Qiwa ticket download filename (2026-12-17): use a real upstream
// Content-Disposition/ticket title only when it is not generic
// (ticket.pdf / ticket_{id}.pdf). Otherwise use the original
// Qiwa/Pacco format Candidate_Name_PassportNumber.pdf, built from
// the live reservation labor full_name/passport_number with the
// saved candidate record as fallback. Everything is sanitized to
// a plain basename so upstream values cannot traverse paths.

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
  candidateName?: string | null;
  passportNumber?: string | null;
}): string {
  const fromHeader = filenameFromContentDisposition(args.contentDisposition);
  if (fromHeader && !isGenericTicketFilename(fromHeader, args.reservationId))
    return fromHeader;
  for (const ticket of args.ticketObjects ?? []) {
    const fromTicket = ticketTitleFromObject(ticket);
    if (
      fromTicket &&
      !isGenericTicketFilename(fromTicket, args.reservationId)
    )
      return fromTicket;
  }
  return (
    candidateTicketFilename(args.candidateName, args.passportNumber) ??
    `ticket_${args.reservationId}.pdf`
  );
}


// Generic upstream names carry no candidate identity, so they must
// not win over Candidate_Name_PassportNumber.pdf.
export function isGenericTicketFilename(
  filename: string | null | undefined,
  reservationId?: string,
): boolean {
  if (!filename) return true;
  const base = filename.trim().toLowerCase();
  if (base === "ticket.pdf" || base === "ticket") return true;
  if (/^ticket[_-]?\d+\.pdf$/.test(base)) return true;
  return Boolean(
    reservationId &&
      (base === `ticket_${reservationId}.pdf` ||
        base === `ticket-${reservationId}.pdf`),
  );
}

// Pacco makeSafeFileName: non-alphanumeric runs become one
// underscore, trimmed from both ends.
export function makeSafeFileNamePart(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const safe = raw
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  return safe || null;
}

export function candidateTicketFilename(
  candidateName: string | null | undefined,
  passportNumber: string | null | undefined,
): string | null {
  const name = makeSafeFileNamePart(candidateName);
  const passport = makeSafeFileNamePart(passportNumber);
  if (!name || !passport) return null;
  return sanitizePdfFilename(`${name}_${passport}.pdf`);
}
