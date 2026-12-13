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

function mrzLineScore(l1: string, l2: string): {
  score: number;
  compositeOk: boolean;
  digitZonesClean: boolean;
} {
  // How well a candidate MRZ pair validates: the "P<" start, a known
  // nationality code, and the four ICAO check digits. This score is the
  // arbiter for a reassembled MRZ — random text cannot pass several
  // check digits at once. Maximum 6.
  let score = 0;
  if (l1.startsWith("P<")) score += 1;
  const nat = l2.slice(10, 13);
  if (/^[A-Z]{3}$/.test(nat) && ISO_ALPHA3_CODES.has(nat)) score += 1;
  let compositeOk = false;
  if (l2.length >= 44) {
    if (mrzCheckDigit(l2.slice(0, 9)) === l2[9]) score += 1;
    if (mrzCheckDigit(l2.slice(13, 19)) === l2[19]) score += 1;
    if (mrzCheckDigit(l2.slice(21, 27)) === l2[27]) score += 1;
    const composite =
      l2.slice(0, 10) + l2.slice(13, 20) + l2.slice(21, 28) + l2.slice(28, 42);
    compositeOk = Boolean(l2[43]) && mrzCheckDigit(composite) === l2[43];
    if (compositeOk) score += 1;
  }
  // The digit-only zones (DOB, expiry and every check digit) must hold
  // digits. A letter there proves a misread, so an un-normalized pair
  // with dirty digit zones is never trusted on score alone.
  const digitZonesClean =
    /^\d$/.test(l2[9] ?? "") &&
    /^\d{6}$/.test(l2.slice(13, 19)) &&
    /^\d$/.test(l2[19] ?? "") &&
    /^\d{6}$/.test(l2.slice(21, 27)) &&
    /^\d$/.test(l2[27] ?? "") &&
    /^\d$/.test(l2[43] ?? "");
  return { score, compositeOk, digitZonesClean };
}

// Normalize tesseract's common digit misreads inside MRZ line 2's
// digit-only zones (passport number, DOB, expiry and their check digits):
// 0 read as O, 1 as I, 5 as S. The check digits arbitrate — a
// substitution is only kept when it makes the digits validate.
function normalizeMrzDigits(
  l2: string,
  map: Record<string, string>,
): string {
  const zones: Array<[number, number]> = [
    [0, 10],
    [13, 20],
    [21, 28],
  ];
  const chars = l2.split("");
  for (const [from, to] of zones) {
    for (let i = from; i < to && i < chars.length; i++) {
      const c = chars[i] ?? "";
      const rep = map[c];
      if (rep) chars[i] = rep;
    }
  }
  return chars.join("");
}

function padMrzLine(s: string): string {
  // A dropped filler ("<") makes a line 43 chars; pad with fillers.
  return (s + "<".repeat(44)).slice(0, 44);
}

function isMrzMaterial(s: string): boolean {
  if (s.length < 15) return false;
  return s.replace(/[^A-Z0-9<]/g, "").length / s.length >= 0.8;
}

function findMrzLines(text: string): {
  pair: [string, string] | null;
  fragments: boolean;
} {
  const norm = text
    .split(/\r?\n/)
    .map((l) => l.trim().toUpperCase().replace(/\s+/g, ""));
  const candidates: Array<[string, string]> = [];
  // (a) Adjacent raw lines: the common case, tolerating a dropped filler
  // ("<" read as K/L/S, or one filler dropped so the line is 43 chars).
  // Kept raw here — padding and single-deletion retries happen below.
  for (let i = 0; i + 1 < norm.length; i++) {
    const a = norm[i] ?? "";
    if (a.startsWith("P")) {
      candidates.push([a, norm[i + 1] ?? ""]);
    }
  }
  // (b) Reassembled fragments: tesseract sometimes splits an MRZ line in
  // two or merges the two lines. Join consecutive MRZ-material fragments
  // and read the 88 chars after the "P<" start.
  const frags = norm.filter(isMrzMaterial);
  const fragments = frags.length > 0;
  for (let i = 0; i < frags.length; i++) {
    const blob = frags.slice(i).join("");
    let at = blob.indexOf("P<");
    if (at < 0) {
      const m = blob.match(/P[<K][A-Z]{3}/);
      at = m?.index ?? -1;
    }
    if (at < 0) continue;
    const window = (blob.slice(at) + "<".repeat(88)).slice(0, 88);
    candidates.push([window.slice(0, 44), window.slice(44, 88)]);
  }
  // Holder object (not a plain variable) so the closure updates below are
  // visible to the type checker.
  const bestRef: { cur: { l1: string; l2: string; score: number } | null } = {
    cur: null,
  };
  const normalizations: Array<Record<string, string>> = [
    {},
    { O: "0" },
    { O: "0", I: "1" },
    { O: "0", I: "1", S: "5" },
    // "0" is also read as C or G in this font. The check digits
    // arbitrate: a substitution only wins when it makes digits validate,
    // and the un-normalized attempt is tried first and wins ties.
    { O: "0", I: "1", S: "5", C: "0", G: "0" },
  ];
  const consider = (a: string, b: string, modified: boolean, rawFirstChar: string) => {
    for (const map of normalizations) {
      const l2n = normalizeMrzDigits(b, map);
      const { score, compositeOk, digitZonesClean } = mrzLineScore(a, l2n);
      // A pair is acceptable on score alone only when it is unmodified
      // AND its digit zones are clean. A modified pair — normalized
      // (a letter read as a digit) or reassembled (a character deleted
      // or fragments joined) — must ALSO pass the composite check digit:
      // the independent witness that the reconstruction is the true
      // line, not a fabrication that happens to satisfy one check digit
      // (e.g. a real "C" read as 0 making a corrupted check digit match
      // by coincidence).
      const scoreOk =
        score >= 5 ||
        (score >= 4 && a.startsWith("P<") && /^[A-Z]{3}$/.test(l2n.slice(10, 13)) && ISO_ALPHA3_CODES.has(l2n.slice(10, 13)));
      if (!scoreOk) continue;
      const mapModified = modified || Object.keys(map).length > 0;
      if (mapModified && !compositeOk) continue;
      if (!digitZonesClean && !compositeOk) continue;
      // A reconstruction must not destroy the document number's leading
      // letter: deleting it (e.g. the "A" of a Bangladeshi passport
      // number) leaves an all-digit number whose all-zero check digit
      // trivially validates, so a confidently-wrong passport number
      // would be trusted. If the raw line starts with a letter, the
      // reconstructed passport number must still contain one.
      const passportNo = l2n.slice(0, 9).replace(/</g, "");
      if (/^[A-Z]/.test(rawFirstChar) && !/[A-Z]/.test(passportNo)) continue;
      if (!bestRef.cur || score > bestRef.cur.score)
        bestRef.cur = { l1: a, l2: l2n, score };
    }
  };
  for (const [a, b] of candidates) {
    consider(padMrzLine(a), padMrzLine(b), false, b.charAt(0));
    // Single-insertion retry: tesseract sometimes inserts one extra
    // character, shifting the whole line so no check digit validates.
    // Try deleting each character once from the RAW line; the check
    // digits arbitrate.
    if (a.length >= 43) {
      for (let i = 0; i < a.length; i++)
        consider(padMrzLine(a.slice(0, i) + a.slice(i + 1)), padMrzLine(b), true, b.charAt(0));
    }
    if (b.length >= 43) {
      for (let i = 0; i < b.length; i++)
        consider(padMrzLine(a), padMrzLine(b.slice(0, i) + b.slice(i + 1)), true, b.charAt(0));
    }
  }
  // Accept the best acceptable pair. `consider` already enforces the
  // score and composite/digit-zone rules, so anything stored here is
  // a genuinely validated MRZ — never a reassembled guess.
  const best = bestRef.cur;
  if (!best) return { pair: null, fragments };
  return { pair: [best.l1, best.l2], fragments };
}

function parseNames(line1: string): { surname: string; given: string } {
  // P<XXXSURNAME<<GIVEN<NAMES<<<<<<<<<<<<<<
  const rest = line1.slice(5);
  const parts = rest.split("<<");
  const surname = (parts[0] ?? "").replace(/</g, " ").trim();
  // Given names end at the first "<<": a single "<" separates words, a
  // double "<" is the filler run. Tesseract often misreads the filler
  // tail ("<" as K/L/S), so the given name is the leading run of letters
  // and single-"<" separators only — the filler tail is never trusted.
  let givenRaw = parts[1] ?? "";
  const end = givenRaw.indexOf("<<");
  if (end >= 0) givenRaw = givenRaw.slice(0, end);
  const m = givenRaw.match(/^[A-Za-z]+(?:<[A-Za-z]+)*/);
  const given = (m?.[0] ?? "").replace(/</g, " ").trim();
  return { surname, given };
}

export function parseMrz(text: string): {
  fields: OcrFields;
  issues: string[];
  found: boolean;
  mrzFragments: boolean;
} {
  const fields = emptyFields();
  const issues: string[] = [];
  const found = findMrzLines(text);
  if (!found.pair) {
    if (found.fragments)
      issues.push(
        "The passport's machine-readable zone was only partly readable — check the MRZ lines and fill in any missing fields",
      );
    else issues.push("No machine-readable zone (MRZ) found on the image");
    return { fields, issues, found: false, mrzFragments: found.fragments };
  }
  const [l1, l2] = found.pair;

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

  return { fields, issues, found: true, mrzFragments: true };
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
  const { fields, issues, found, mrzFragments } = parseMrz(text);
  const allIssues = [...issues];

  // Visual-zone fallbacks, only where the MRZ did not already give a
  // trusted value. Never overwrite a check-digit-valid MRZ field.
  const norm = text.replace(/\r/g, "");
  if (!fields.passport.value) {
    // "Passport No." carries a period after "No" on real passports, and
    // some print "Passport Number" — both must match.
    const v = visualField(
      norm,
      /passport\s*(?:no\.?|number)\s*:?\s*([A-Z0-9]{5,12})/i,
    );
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
    // Passports print "Given Names" (plural) — the old pattern missed it
    // and captured the trailing "s" as part of the name ("S FAKE").
    const v = visualField(
      norm,
      /given\s*names?\s*:?\s*([A-Za-z][A-Za-z' -]{1,40})/i,
    );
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
  // MRZ fragments count as passport evidence even when the word
  // "passport" never appears in the OCR text (e.g. a two-page photo
  // where the header is cropped or misread).
  const isPassport =
    found ||
    mrzFragments ||
    /passport/i.test(text) ||
    Boolean(fields.passport.value);
  if (!isPassport)
    allIssues.push("This image does not look like a passport data page");
  if (present.length === 0)
    allIssues.push("No passport fields could be read — type them manually");
  return { fields, confidence, isPassport, issues: allIssues };
}

// ---------- OCR engine boundary ----------

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createWorker, OEM, PSM, type Worker } from "tesseract.js";
import { resolveDataDir } from "./db";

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
  // Next to the SQLite file, so a Railway Volume (/data) keeps the cache
  // across redeploys too. $TESSDATA_CACHE still overrides.
  return process.env.TESSDATA_CACHE ?? join(resolveDataDir(), "tessdata");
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
 * Server-side only (tesseract.js worker). The image is read twice with
 * different page-segmentation modes (PSM 3, the automatic default, then
 * PSM 6, uniform text block) and the pass whose parsed result is
 * strongest wins — a two-page or skewed photo reads differently per
 * mode, and the MRZ check digits arbitrate which pass to trust. A fully
 * check-digit-valid MRZ on the first pass stops the second pass early.
 * The raw recognized text is passed to `extractFieldsFromText`; a field
 * whose MRZ check digit fails is reported at low confidence with an
 * issue, never trusted. An image with no readable text returns an honest
 * empty result (isPassport false, no fields, issues listed) — never fake
 * fields. A worker/start failure returns engine-unavailable with a plain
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
    const result = await enqueue(async () => {
      const worker = await withTimeout(getWorker(), 180_000, "OCR engine start");
      let best: OcrResult | null = null;
      let bestScore = -1;
      try {
        for (const psm of [PSM.AUTO, PSM.SINGLE_BLOCK]) {
          await worker.setParameters({ tessedit_pageseg_mode: psm });
          const out = await withTimeout(
            worker.recognize(Buffer.from(image)),
            180_000,
            "OCR read",
          );
          const parsed = extractFieldsFromText(out.data?.text ?? "");
          // Score a pass by its trusted (MRZ check-digit-valid) fields.
          const score = Object.values(parsed.fields).reduce(
            (s, f) => s + (f.value && f.confidence >= 0.9 ? 2 : f.value ? 1 : 0),
            0,
          );
          if (score > bestScore) {
            bestScore = score;
            best = parsed;
          }
          // A fully valid MRZ needs no second pass.
          const f = parsed.fields;
          if (
            f.passport.confidence === 1 &&
            f.dob.confidence === 1 &&
            f.expiry.confidence === 1
          )
            break;
        }
      } catch (err) {
        // The worker may be wedged — drop it so the next call starts fresh.
        workerPromise = null;
        await worker.terminate().catch(() => undefined);
        throw err;
      }
      return best ?? extractFieldsFromText("");
    });
    return { ok: true, result };
  } catch (err) {
    workerPromise = null;
    return engineError(err instanceof Error ? err.message : String(err));
  }
}
