// SVP registration method adapted from the operator's Pacco zip
// (SvpRegistrationController + client/svp-registration/index.blade.php).
//
// Zip method, end to end:
//   1. Passport photo upload -> browser OCR/MRZ (ICAO TD3 checks,
//      NID from MRZ personal number, emergency-page phone) and
//      bio-page / face-photo auto-crops compressed under Qiwa's 2MB.
//   2. Step 1 Passport Information, Step 2 Other Details, Step 3
//      Contact Information collected in one form with zip defaults.
//   3. "1-Tap Open SVP" packs Step 1+2+3 into the real Qiwa register
//      URL hash (#pacco_reg=<base64>) for the operator's autofill
//      extension; the operator uploads photos, solves reCAPTCHA and
//      enters the OTP manually on the real Qiwa site.
//   4. After registration, "Save to PACCO Credentials" stores the
//      account (email/password/name/passport/expiry/phone/reference)
//      and optionally activates it with a manually entered login OTP.
//
// VEO keeps its server validate -> awaiting_otp (manual OTP) ->
// create path as well; Success only on a real Qiwa Confirmation ID.
// No captcha bypass anywhere: captcha + OTP stay manual on Qiwa.

export const SVP_EDUCATION_OPTIONS = [
  "Secondary (12 years and more)",
  "Middle (10 - 12 years)",
  "Primary (6 – 8 years)",
  "Diploma or more",
  "Learned (Can read and write)",
  "Unlearned (Can not read or write)",
] as const;

export const SVP_EXPERIENCE_OPTIONS = [
  "Less than 3 years.",
  "3 – 5 years",
  "More than 5 years",
  "I don't have experience",
] as const;

export const SVP_INSTITUTE_OPTIONS = [
  "No, I don’t have any certifications or training",
  "Bureau of Manpower, Employment and Training (BMET)",
] as const;

export const SVP_DEFAULT_EDUCATION: string = SVP_EDUCATION_OPTIONS[0];
export const SVP_DEFAULT_EXPERIENCE: string = SVP_EXPERIENCE_OPTIONS[0];
export const SVP_DEFAULT_INSTITUTE: string = SVP_INSTITUTE_OPTIONS[0];
export const SVP_DEFAULT_COUNTRY = "Bangladesh";
export const SVP_DEFAULT_REFERENCE = "SVP 1-Tap Reg";

// Zip generateStrongPassword(): TitleFirst + lowerlast + "@" +
// passport, guaranteeing upper/lower/digit/symbol and length >= 8
// (Qiwa's 5 password-strength checks).
export function svpGeneratePassword(
  firstName: string,
  lastName: string,
  passportNo: string,
): string {
  const fn = (firstName || "").replace(/[^A-Za-z]/g, "");
  const ln = (lastName || "").replace(/[^A-Za-z]/g, "");
  const pp = (passportNo || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  const title = (s: string) =>
    s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : "";
  let namePart = "";
  if (fn && ln) namePart = title(fn.slice(0, 8)) + ln.slice(0, 8).toLowerCase();
  else if (fn) namePart = title(fn.slice(0, 10));
  else if (ln) namePart = title(ln.slice(0, 10));
  else namePart = "SvpUser";
  const passPart = pp || "123456";
  let pwd = `${namePart}@${passPart}`;
  if (!/[A-Z]/.test(pwd)) pwd = "A" + pwd;
  if (!/[a-z]/.test(pwd)) pwd = pwd.replace("@", "a@");
  if (!/[0-9]/.test(pwd)) pwd = pwd + "2026";
  return pwd;
}

export type SvpRegPayloadInput = {
  firstName: string;
  noFirstName: boolean;
  lastName: string;
  noLastName: boolean;
  passportNumber: string;
  country: string;
  nationality: string;
  dob: string; // DD/MM/YYYY (zip form) or YYYY-MM-DD (VEO form)
  sex: string;
  passportExpiry: string;
  nationalId?: string;
  educationLevel?: string;
  experienceLevel?: string;
  institute?: string;
  password: string;
  email: string;
  phone?: string;
};

export type SvpRegPayload = Required<
  Omit<SvpRegPayloadInput, "nationalId" | "phone">
> & { nationalId: string; phone: string };

function toDmy(s: string): string {
  const t = (s || "").trim();
  const iso = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  return t;
}

function parseDmy(s: string): Date | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((s || "").trim());
  if (!m) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return d.getFullYear() === Number(m[3]) &&
    d.getMonth() === Number(m[2]) - 1 &&
    d.getDate() === Number(m[1])
    ? d
    : null;
}

// Zip collectAndValidateRegPayload(): same validation + defaults.
export function buildSvpRegPayload(
  input: SvpRegPayloadInput,
  now: Date = new Date(),
): { payload: SvpRegPayload | null; errors: string[] } {
  const errors: string[] = [];
  const firstName = input.noFirstName
    ? ""
    : (input.firstName || "").trim().toUpperCase();
  const lastName = input.noLastName
    ? ""
    : (input.lastName || "").trim().toUpperCase();
  const passportNumber = (input.passportNumber || "").trim().toUpperCase();
  const dob = toDmy(input.dob);
  const passportExpiry = toDmy(input.passportExpiry);
  if (input.noFirstName && input.noLastName)
    errors.push("First Name and Last Name cannot both be empty.");
  if (!input.noFirstName && !firstName)
    errors.push('Enter First Name or tick "I do not have a first name".');
  if (!input.noLastName && !lastName)
    errors.push('Enter Last Name or tick "I do not have a last name".');
  if (!passportNumber || passportNumber.length < 5)
    errors.push("Enter a correct Passport No.");
  if (!parseDmy(dob)) errors.push("Date of Birth must be DD/MM/YYYY.");
  const exp = parseDmy(passportExpiry);
  if (!exp) errors.push("Passport Expiry must be DD/MM/YYYY.");
  else if (exp.getTime() <= now.getTime())
    errors.push("Passport is expired — use a valid passport.");
  if (errors.length) return { payload: null, errors };
  return {
    errors,
    payload: {
      firstName,
      noFirstName: input.noFirstName,
      lastName,
      noLastName: input.noLastName,
      passportNumber,
      country: input.country || SVP_DEFAULT_COUNTRY,
      nationality: input.nationality || SVP_DEFAULT_COUNTRY,
      dob,
      sex: /^female$/i.test(input.sex) ? "Female" : "Male",
      passportExpiry,
      nationalId: (input.nationalId || "").trim(),
      educationLevel: input.educationLevel || SVP_DEFAULT_EDUCATION,
      experienceLevel: input.experienceLevel || SVP_DEFAULT_EXPERIENCE,
      institute: input.institute || SVP_DEFAULT_INSTITUTE,
      password: input.password,
      email: (input.email || "").trim(),
      phone: (input.phone || "").trim(),
    },
  };
}

function encodeBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin);
}

// Zip 1-Tap launcher: real Qiwa register page with the packed
// Step 1+2+3 payload in the hash for the operator's autofill
// extension. Operator solves reCAPTCHA + OTP manually on Qiwa.
export function svpLaunchUrl(payload: SvpRegPayload): string {
  const encoded = encodeURIComponent(
    encodeBase64Utf8(JSON.stringify(payload)),
  );
  return `https://svp-international.qiwa.sa/auth/register#pacco_reg=${encoded}`;
}

// Zip saveCredential expiry parsing: DD/MM/YYYY or YYYY-MM-DD.
export function svpExpiryToIso(raw: string): string {
  const t = (raw || "").trim();
  const dmy = t.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) return parseDmy(t) ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  return "";
}
