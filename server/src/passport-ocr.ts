// Passport OCR field extraction — pure functions, no OCR engine here.
//
// The OCR engine itself (tesseract.js) is wired through `runOcrImage` in
// this same file. The engine runs server-side only: a lazily-created
// tesseract.js worker (English, LSTM) whose `eng.traineddata` is
// downloaded once from the jsDelivr CDN on first use and cached under
// `./data/tessdata` (or `$TESSDATA_CACHE`), then reused for later calls.
// The worker is never created in the browser. `runOcrImage` only supplies
// the raw recognized text — all field extraction, check-digit validation,
// confidences and issues live in the pure functions below, which is why a
// misread can never be silently trusted (see the MRZ section).
//
// What the parser does (never fakes a field):
// - TD3 MRZ (2 lines x 44 chars): passport number, surname, given names,
//   nationality, date of birth, sex, expiry. Every MRZ field carries a
//   check digit; a field whose check digit fails is NOT trusted — it is
//   reported with low confidence and an issue, and the operator corrects it.
// - Visual-zone labels (e.g. "Passport No:", "NID", "Mobile") are a
//   fallback only, and only when they agree with the MRZ where both exist.
// - NID number and mobile are NOT in the MRZ; they come from the visual
//   zone when printed there, otherwise they stay empty for the operator.

export type OcrField = { value: string; confidence: number };

export type OcrFields = {
  passport: OcrField;
  givenName: OcrField;
  surname: OcrField;
  dob: OcrField; // YYYY-MM-DD
  expiry: OcrField; // YYYY-MM-DD
  nid: OcrField;
  sex: OcrField; // "Male" | "Female" | ""
  mobile: OcrField;
  nationality: OcrField;
};

export type OcrResult = {
  fields: OcrFields;
  confidence: number; // 0-100, mean of present-field confidences
  isPassport: boolean;
  issues: string[];
};

const EMPTY: OcrField = { value: "", confidence: 0 };

export function emptyFields(): OcrFields {
  return {
    passport: { ...EMPTY },
    givenName: { ...EMPTY },
    surname: { ...EMPTY },
    dob: { ...EMPTY },
    expiry: { ...EMPTY },
    nid: { ...EMPTY },
    sex: { ...EMPTY },
    mobile: { ...EMPTY },
    nationality: { ...EMPTY },
  };
}

// ---------- ICAO 9303 check digits ----------

const MRZ_VALUES: Record<string, number> = {};
for (let i = 0; i < 10; i++) MRZ_VALUES[String(i)] = i;
for (let i = 0; i < 26; i++)
  MRZ_VALUES[String.fromCharCode(65 + i)] = 10 + i;
MRZ_VALUES["<"] = 0;
const MRZ_WEIGHTS = [7, 3, 1];

export function mrzCheckDigit(s: string): string {
  let total = 0;
  for (let i = 0; i < s.length; i++) {
    const v = MRZ_VALUES[s[i] ?? ""];
    if (v === undefined) return "?";
    total += v * (MRZ_WEIGHTS[i % 3] ?? 1);
  }
  return String(total % 10);
}

function mrzDateToIso(yymmdd: string): string {
  if (!/^\d{6}$/.test(yymmdd)) return "";
  const yy = Number(yymmdd.slice(0, 2));
  const mm = yymmdd.slice(2, 4);
  const dd = yymmdd.slice(4, 6);
  const year = yy >= 50 ? 1900 + yy : 2000 + yy;
  if (Number(mm) < 1 || Number(mm) > 12) return "";
  if (Number(dd) < 1 || Number(dd) > 31) return "";
  return `${year}-${mm}-${dd}`;
}

// ---------- TD3 MRZ parsing ----------

// ISO 3166-1 alpha-3 country codes. The MRZ has no check digit over the
// nationality, so a misread code must never be trusted — see parseMrz.
const ISO_ALPHA3_CODES = new Set(
  (
    "AFG ALA ALB DZA ASM AND AGO AIA ATA ATG ARG ARM ABW AUS AUT AZE BHS BHR BGD BRB BLR BEL BLZ BEN BMU BTN BOL BES BIH BWA BVT BRA IOT BRN BGR BFA BDI CPV KHM CMR CAN CYM CAF TCD CHL CHN CXR CCK COL COM COG COD COK CRI CIV HRV CUB CUW CYP CZE DNK DJI DMA DOM ECU EGY SLV GNQ ERI EST SWZ ETH FLK FRO FJI FIN FRA GUF PYF ATF GAB GMB GEO DEU GHA GIB GRC GRL GRD GLP GUM GTM GGY GIN GNB GUY HTI HMD VAT HND HKG HUN ISL IND IDN IRN IRQ IRL IMN ISR ITA JAM JPN JEY JOR KAZ KEN KIR PRK KOR KWT KGZ LAO LVA LBN LSO LBR LBY LIE LTU LUX MAC MDG MWI MYS MDV MLI MLT MHL MKD MTQ MRT MUS MYT MEX FSM MDA MCO MNG MNE MSR MAR MOZ MMR NAM NRU NPL NLD NCL NZL NIC NER NGA NIU NFK MNP NOR OMN PAK PLW PSE PAN PNG PRY PER PHL PCN POL PRT PRI QAT REU ROU RUS RWA BLM SHN KNA LCA MAF SPM VCT WSM SMR STP SAU SEN SRB SYC SLE SGP SXM SVK SVN SLB SOM ZAF SGS SSD ESP LKA SDN SUR SJM SWE CHE SYR TWN TJK TZA THA TLS TGO TKL TON TTO TUN TUR TKM TCA TUV UGA UKR ARE GBR USA UMI URY UZB VUT VEN VNM VGB VIR WLF ESH YEM ZMB ZWE"
  ).split(" "),
);

function findMrzLines(text: string): [string, string] | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/\s+/g, ""))
    .filter((l) => l.length >= 30);
  for (let i = 0; i + 1 < lines.length; i++) {
    const a = lines[i] ?? "";
    const b = lines[i + 1] ?? "";
    if (a.length >= 44 && b.length >= 44 && a.startsWith("P<")) {
      return [a.slice(0, 44), b.slice(0, 44)];
    }
  }
  return null;
}

function parseNames(line1: string): { surname: string; given: string } {
  // P<XXXSURNAME<<GIVEN<NAMES<<<<<<<<<<<<<<
  const rest = line1.slice(5);
  const parts = rest.split("<<");
  const surname = (parts[0] ?? "").replace(/</g, " ").trim();
  const given = (parts[1] ?? "").replace(/</g, " ").trim();
  return { surname, given };
}

export function parseMrz(text: string): {
  fields: OcrFields;
  issues: string[];
  found: boolean;
} {
  const fields = emptyFields();
  const issues: string[] = [];
  const mrz = findMrzLines(text);
  if (!mrz) return { fields, issues: ["No machine-readable zone (MRZ) found on the image"], found: false };
  const [l1, l2] = mrz;

  const { surname, given } = parseNames(l1);
  if (surname) fields.surname = { value: surname, confidence: 0.9 };
  if (given) fields.givenName = { value: given, confidence: 0.9 };

  const nationality = l2.slice(10, 13).replace(/</g, "");
  // The MRZ carries no check digit over the nationality, so a misread
  // (e.g. "BGD" read as "OBG" when a neighbouring 0 is read as O) would
  // otherwise be trusted. Only accept a real ISO 3166-1 alpha-3 country
  // code; anything else is left empty with an issue for the operator.
  if (/^[A-Z]{3}$/.test(nationality)) {
    if (ISO_ALPHA3_CODES.has(nationality))
      fields.nationality = { value: nationality, confidence: 0.9 };
    else
      issues.push(
        `Nationality code "${nationality}" is not a known country code — please correct it`,
      );
  }

  const passportRaw = l2.slice(0, 9).replace(/</g, "");
  const passportCheck = l2[9] ?? "";
  if (passportRaw) {
    const ok = mrzCheckDigit(l2.slice(0, 9)) === passportCheck;
    fields.passport = { value: passportRaw, confidence: ok ? 1 : 0.3 };
    if (!ok)
      issues.push(
        "Passport number failed the MRZ check digit — it may be misread, please correct it",
      );
  }

  const dobRaw = l2.slice(13, 19);
  const dobCheck = l2[19] ?? "";
  const dobIso = mrzDateToIso(dobRaw);
  if (dobIso) {
    const ok = mrzCheckDigit(dobRaw) === dobCheck;
    fields.dob = { value: dobIso, confidence: ok ? 1 : 0.3 };
    if (!ok) issues.push("Date of birth failed the MRZ check digit — please correct it");
  }

  const sexRaw = l2[20] ?? "";
  if (sexRaw === "M") fields.sex = { value: "Male", confidence: 1 };
  else if (sexRaw === "F") fields.sex = { value: "Female", confidence: 1 };

  const expRaw = l2.slice(21, 27);
  const expCheck = l2[27] ?? "";
  const expIso = mrzDateToIso(expRaw);
  if (expIso) {
    const ok = mrzCheckDigit(expRaw) === expCheck;
    fields.expiry = { value: expIso, confidence: ok ? 1 : 0.3 };
    if (!ok) issues.push("Passport expiry failed the MRZ check digit — please correct it");
  }

  // Composite check digit (position 43) over the whole line 2 payload.
  const composite = l2.slice(0, 10) + l2.slice(13, 20) + l2.slice(21, 28) + l2.slice(28, 42);
  if (l2[43] && mrzCheckDigit(composite) !== l2[43])
    issues.push("MRZ composite check digit failed — some fields may be misread");

  return { fields, issues, found: true };
}

// ---------- Visual-zone fallback (labels printed on the passport) ----------

function visualField(text: string, label: RegExp): string {
  const m = text.match(label);
  return (m?.[1] ?? "").trim();
}

function toIsoDate(s: string): string {
  // Accepts DD-MM-YYYY, DD/MM/YYYY, YYYY-MM-DD.
  let m = s.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = s.match(/^(\d{4})[-/](\d{2})[-/](\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return "";
}

export function extractFieldsFromText(text: string): OcrResult {
  const { fields, issues, found } = parseMrz(text);
  const allIssues = [...issues];

  // Visual-zone fallbacks, only where the MRZ did not already give a
  // trusted value. Never overwrite a check-digit-valid MRZ field.
  const norm = text.replace(/\r/g, "");
  if (!fields.passport.value) {
    const v = visualField(norm, /passport\s*no[:\s]*([A-Z0-9]{5,12})/i);
    if (v) fields.passport = { value: v.toUpperCase(), confidence: 0.5 };
  }
  if (!fields.dob.value) {
    const v = visualField(
      norm,
      /date\s*of\s*birth[:\s]*(\d{2}[-/]\d{2}[-/]\d{4})/i,
    );
    const iso = toIsoDate(v);
    if (iso) fields.dob = { value: iso, confidence: 0.5 };
  }
  if (!fields.expiry.value) {
    const v = visualField(norm, /expir\w*[:\s]*(\d{2}[-/]\d{2}[-/]\d{4})/i);
    const iso = toIsoDate(v);
    if (iso) fields.expiry = { value: iso, confidence: 0.5 };
  }
  if (!fields.surname.value) {
    const v = visualField(norm, /surname[:\s]*([A-Za-z][A-Za-z' -]{1,40})/i);
    if (v) fields.surname = { value: v.toUpperCase(), confidence: 0.5 };
  }
  if (!fields.givenName.value) {
    const v = visualField(norm, /given\s*name[:\s]*([A-Za-z][A-Za-z' -]{1,40})/i);
    if (v) fields.givenName = { value: v.toUpperCase(), confidence: 0.5 };
  }
  const nid = visualField(norm, /NID[:\s]*(\d{6,17})/i);
  if (nid) fields.nid = { value: nid, confidence: 0.6 };
  const mobile = visualField(norm, /mobile[:\s]*(\+?\d[\d\s-]{7,15})/i);
  if (mobile) fields.mobile = { value: mobile.replace(/[\s-]/g, ""), confidence: 0.6 };
  if (!fields.sex.value) {
    const v = visualField(norm, /sex[:\s]*(male|female|M|F)\b/i);
    if (/^male$/i.test(v) || v === "M") fields.sex = { value: "Male", confidence: 0.5 };
    else if (/^female$/i.test(v) || v === "F") fields.sex = { value: "Female", confidence: 0.5 };
  }

  const present = Object.values(fields).filter((f) => f.value);
  const confidence =
    present.length === 0
      ? 0
      : Math.round(
          (present.reduce((s, f) => s + f.confidence, 0) / present.length) * 100,
        );
  const isPassport =
    found || /passport/i.test(text) || Boolean(fields.passport.value);
  if (!isPassport)
    allIssues.push("This image does not look like a passport data page");
  if (present.length === 0)
    allIssues.push("No passport fields could be read — type them manually");
  return { fields, confidence, isPassport, issues: allIssues };
}

// ---------- OCR engine boundary ----------

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createWorker, OEM, type Worker } from "tesseract.js";

export type OcrEngineStatus =
  | { available: true }
  | { available: false; reason: string };

// The English language data (`eng.traineddata`, ~4.5MB) is downloaded
// once from the jsDelivr CDN on the first OCR call and cached here, so
// later calls — and later server restarts on the same deploy — reuse it.
// On Railway the cache lives next to the SQLite file, so a redeploy
// (which wipes the data dir, no Volume attached) re-downloads it on the
// first OCR after the deploy; that first call takes longer (tens of
// seconds) while later calls take a few seconds. Override with
// $TESSDATA_CACHE to point the cache elsewhere.
function tessdataCacheDir(): string {
  return process.env.TESSDATA_CACHE ?? join(process.cwd(), "data", "tessdata");
}

// One worker for the server's lifetime, created lazily on first use.
// Recognize calls are serialized through a promise chain: a tesseract
// worker handles one job at a time, and two concurrent `recognize` calls
// on the same worker would interleave. If worker creation or a recognize
// fails, the worker is terminated and dropped so the next call starts
// fresh instead of reusing a wedged worker.
let workerPromise: Promise<Worker> | null = null;
let ocrQueue: Promise<void> = Promise.resolve();

function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const cachePath = tessdataCacheDir();
      mkdirSync(cachePath, { recursive: true });
      return createWorker("eng", OEM.LSTM_ONLY, {
        cacheMethod: "write",
        cachePath,
      });
    })();
    workerPromise.catch(() => {
      workerPromise = null;
    });
  }
  return workerPromise;
}

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)),
      ms,
    );
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = ocrQueue.then(fn, fn);
  ocrQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function engineError(reason: string): {
  ok: false;
  engineAvailable: false;
  reason: string;
} {
  return {
    ok: false,
    engineAvailable: false,
    reason:
      `Automatic OCR failed on this server: ${reason} ` +
      "Read the passport in the zoom viewer and fill the form manually (Manual Entry).",
  };
}

/**
 * Runs the OCR engine over a passport image and extracts the fields.
 *
 * Server-side only (tesseract.js worker). The raw recognized text is
 * passed to `extractFieldsFromText`; a field whose MRZ check digit
 * fails is reported at low confidence with an issue, never trusted.
 * An image with no readable text returns an honest empty result
 * (isPassport false, no fields, issues listed) — never fake fields.
 * A worker/start failure returns engine-unavailable with a plain
 * reason, and the modal falls back to Manual Entry.
 */
export async function runOcrImage(
  image: Uint8Array,
  _mimeType: string,
): Promise<
  | { ok: true; result: OcrResult }
  | { ok: false; engineAvailable: false; reason: string }
> {
  if (image.length === 0) {
    return engineError("the passport image is empty");
  }
  try {
    const text = await enqueue(async () => {
      const worker = await withTimeout(getWorker(), 180_000, "OCR engine start");
      let out;
      try {
        out = await withTimeout(
          worker.recognize(Buffer.from(image)),
          180_000,
          "OCR read",
        );
      } catch (err) {
        // The worker may be wedged — drop it so the next call starts fresh.
        workerPromise = null;
        await worker.terminate().catch(() => undefined);
        throw err;
      }
      return out.data?.text ?? "";
    });
    return { ok: true, result: extractFieldsFromText(text) };
  } catch (err) {
    workerPromise = null;
    return engineError(err instanceof Error ? err.message : String(err));
  }
}
