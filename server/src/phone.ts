// VEO account login identifiers are mobile numbers. Bangladesh numbers
// may be entered in local form (01XXXXXXXXX) or international form;
// both normalize to +8801XXXXXXXXX. Other countries must use the
// international +country form. This is format validation only — no
// SMS provider is configured, so a number is never claimed verified.

const BD_LOCAL = /^01[3-9]\d{8}$/;
const BD_INTERNATIONAL = /^\+8801[3-9]\d{8}$/;
const INTERNATIONAL = /^\+[1-9]\d{7,14}$/;

export function normalizePhoneNumber(input: string): string | null {
  const compact = input.trim().replace(/[\s().-]/g, "");
  if (BD_LOCAL.test(compact)) return `+880${compact.slice(1)}`;
  if (/^8801[3-9]\d{8}$/.test(compact)) return `+${compact}`;
  const international = compact.startsWith("00")
    ? `+${compact.slice(2)}`
    : compact;
  if (international.startsWith("+880")) {
    return BD_INTERNATIONAL.test(international) ? international : null;
  }
  return INTERNATIONAL.test(international) ? international : null;
}

export function phoneLoginVariants(normalized: string): string[] {
  const variants = new Set([normalized, normalized.slice(1)]);
  if (BD_INTERNATIONAL.test(normalized)) {
    variants.add(`0${normalized.slice(4)}`);
  }
  return [...variants];
}

export function maskPhoneNumber(phone: string | null | undefined): string {
  if (!phone) return "";
  return phone.length <= 4 ? "****" : `***${phone.slice(-4)}`;
}

export const PHONE_FORMAT_ERROR =
  "Enter a valid mobile number, for example 01XXXXXXXXX or +8801XXXXXXXXX.";
export const PHONE_DUPLICATE_ERROR =
  "This mobile number is already registered. Log in with that number or use another number.";
