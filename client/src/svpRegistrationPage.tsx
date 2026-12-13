import { useRef, useState } from "react";
import {
  ArrowLeftRight,
  CheckCircle2,
  Copy,
  Download,
  FileImage,
  KeyRound,
  Loader2,
  RefreshCw,
  ScanSearch,
  ShieldCheck,
  Upload,
  UserPlus,
} from "lucide-react";
import { api } from "./api";
import {
  buildSvpRegPayload,
  SVP_DEFAULT_EDUCATION,
  SVP_DEFAULT_EXPERIENCE,
  SVP_DEFAULT_INSTITUTE,
  SVP_DEFAULT_REFERENCE,
  SVP_EDUCATION_OPTIONS,
  SVP_EXPERIENCE_OPTIONS,
  SVP_INSTITUTE_OPTIONS,
  svpGeneratePassword,
  svpLaunchUrl,
} from "../../server/src/svp-registration-method";

// SVP Registration page rebuilt like the zip
// (resources/views/client/svp-registration/index.blade.php):
// hero + 4-step roadmap, Card 1 passport upload/OCR/MRZ + bio/face
// auto-crops, Card 2 Step 1/2/3 form + 1-Tap launcher, Card 3 save
// credential, right column quick-copy tray + official rules.
// Simple/practical: server OCR + existing VEO actions are reused;
// captcha + OTP stay manual on the real Qiwa site.

const COUNTRIES = [
  "Bangladesh", "India", "Pakistan", "Nepal", "Sri Lanka", "Philippines",
  "Egypt", "Indonesia", "Jordan", "Yemen", "Sudan", "Kenya", "Uganda",
  "Ethiopia", "Saudi Arabia",
];
const NATIONALITIES = COUNTRIES.filter((c) => c !== "Saudi Arabia");

type Img = { dataUrl: string; mimeType: string };
export type RecentCred = {
  email: string;
  name: string;
  passport: string;
  status: string;
};

const isoToDmy = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s || "";
};
const dmyToIso = (s: string) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((s || "").trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
};
const kb = (dataUrl: string) =>
  `${Math.max(1, Math.round((dataUrl.length * 0.75) / 1024))} KB`;

async function readImage(file: File): Promise<Img> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Could not read the image."));
    r.readAsDataURL(file);
  });
  const img = await loadImg(dataUrl);
  const scale = Math.min(1, 2200 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not process the image.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  for (const q of [0.92, 0.8, 0.65, 0.5]) {
    const out = canvas.toDataURL("image/jpeg", q);
    if (out.length * 0.75 <= 1.45 * 1024 * 1024)
      return { dataUrl: out, mimeType: "image/jpeg" };
  }
  return { dataUrl: canvas.toDataURL("image/jpeg", 0.5), mimeType: "image/jpeg" };
}
function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error("Could not load the image."));
    im.src = src;
  });
}
// Zip generateAutoCrops: bio = bottom half on 2-page scan else full,
// face = left portrait box of the bio page. JPG under Qiwa 2MB.
async function autoCrops(dataUrl: string): Promise<{ bio: string; face: string; double: boolean }> {
  const img = await loadImg(dataUrl);
  const w = img.naturalWidth, h = img.naturalHeight;
  const double = h > w * 1.02;
  const bioY = double ? Math.floor(h * 0.5) : 0;
  const bioH = h - bioY;
  const crop = (sx: number, sy: number, sw: number, sh: number, maxW: number) => {
    const scale = Math.min(1, maxW / sw);
    const c = document.createElement("canvas");
    c.width = Math.round(sw * scale);
    c.height = Math.round(sh * scale);
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
    for (const q of [0.9, 0.75, 0.6, 0.45]) {
      const out = c.toDataURL("image/jpeg", q);
      if (out.length * 0.75 <= 1.45 * 1024 * 1024) return out;
    }
    return c.toDataURL("image/jpeg", 0.45);
  };
  return {
    double,
    bio: crop(0, bioY, w, bioH, 1500),
    face: crop(w * 0.025, bioY + bioH * 0.21, w * 0.245, bioH * 0.46, 900),
  };
}
function download(dataUrl: string, name: string) {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = name;
  a.click();
}
// Simple TD3 MRZ parse (zip parseMrzText essentials).
export function parseMrz(raw: string) {
  const lines = raw.toUpperCase().split(/\r?\n/).map((l) => l.replace(/\s/g, "")).filter((l) => l.length >= 30);
  const l1 = lines.find((l) => l.startsWith("P"));
  const l2 = lines.find((l) => l !== l1 && /\d{6}/.test(l));
  if (!l1 || !l2) return null;
  const namePart = l1.slice(5);
  const [surnameRaw, givenRaw] = namePart.split("<<");
  const clean = (s = "") => s.replace(/</g, " ").trim().replace(/\s+/g, " ");
  const yymmdd = (s: string, future = false) => {
    if (!/^\d{6}$/.test(s)) return "";
    const yy = Number(s.slice(0, 2));
    const year = future ? 2000 + yy : yy > 30 ? 1900 + yy : 2000 + yy;
    return `${s.slice(4, 6)}/${s.slice(2, 4)}/${year}`;
  };
  return {
    surname: clean(surnameRaw),
    givenName: clean(givenRaw),
    passport: l2.slice(0, 9).replace(/</g, ""),
    dob: yymmdd(l2.slice(13, 19)),
    sex: l2[20] === "F" ? "Female" : "Male",
    expiry: yymmdd(l2.slice(21, 27), true),
    nid: l2.slice(28, 42).replace(/</g, ""),
  };
}

const inputCls =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 outline-none placeholder:font-normal placeholder:text-slate-400 focus:border-[#0ea5e9]";
const labelCls = "mb-1 block text-sm font-bold text-slate-700";
const cardCls = "rounded-2xl border border-slate-100 bg-white shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]";

export function SvpRegistrationAssistant({
  token,
  defaultNationality,
  recent,
  onCreated,
}: {
  token: string;
  defaultNationality: string;
  recent: RecentCred[];
  onCreated: (email: string, name: string, id: number) => void;
}) {
  const [img, setImg] = useState<Img | null>(null);
  const [bio, setBio] = useState("");
  const [face, setFace] = useState("");
  const [doublePage, setDoublePage] = useState<boolean | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [confidence, setConfidence] = useState(0);
  const [mrz, setMrz] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [noFirst, setNoFirst] = useState(false);
  const [noLast, setNoLast] = useState(false);
  const [passport, setPassport] = useState("");
  const [sex, setSex] = useState("Male");
  const [country, setCountry] = useState(defaultNationality || "Bangladesh");
  const [nationality, setNationality] = useState(defaultNationality || "Bangladesh");
  const [dob, setDob] = useState("");
  const [expiry, setExpiry] = useState("");
  const [nid, setNid] = useState("");
  const [education, setEducation] = useState(SVP_DEFAULT_EDUCATION);
  const [experience, setExperience] = useState(SVP_DEFAULT_EXPERIENCE);
  const [institute, setInstitute] = useState(SVP_DEFAULT_INSTITUTE);
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [reference, setReference] = useState(SVP_DEFAULT_REFERENCE);
  const [saveOtp, setSaveOtp] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);
  const faceRef = useRef<HTMLInputElement | null>(null);

  const emailValue =
    email.trim() ||
    `${((noFirst ? "" : firstName) + passport).toLowerCase().replace(/[^a-z0-9]/g, "")}@yopmail.com`;
  const passwordValue =
    password.trim() ||
    svpGeneratePassword(noFirst ? "" : firstName, noLast ? "" : lastName, passport);

  const applyFields = (f: Partial<Record<string, string>>) => {
    if (f.passport) setPassport(f.passport);
    if (f.givenName !== undefined) { setFirstName(f.givenName); setNoFirst(!f.givenName); }
    if (f.surname !== undefined) { setLastName(f.surname); setNoLast(!f.surname); }
    if (f.dob) setDob(isoToDmy(f.dob));
    if (f.expiry) setExpiry(isoToDmy(f.expiry));
    if (f.nid) setNid(f.nid);
    if (f.sex) setSex(f.sex === "Female" ? "Female" : "Male");
    if (f.mobile) setPhone(f.mobile);
    if (f.nationality) { setNationality(f.nationality); setCountry(f.nationality); }
  };

  const scan = async (image: Img) => {
    setScanning(true);
    setScanNote("Auto-scan cholche — passport OCR/MRZ pora hocche…");
    try {
      const res = await api.extractPassportOcr({
        token,
        dataBase64: image.dataUrl.split(",")[1] ?? "",
        mimeType: image.mimeType,
      });
      if (!res.engineAvailable) {
        setScanNote(res.reason || "OCR engine unavailable — MRZ paste korun ba manually fill korun.");
        return;
      }
      if (res.fields) applyFields(res.fields);
      setConfidence(res.confidence);
      setScanNote(
        res.isPassport
          ? `Scan complete (${res.confidence}% confidence). Step 1, 2, 3 check kore nin.`
          : "Image ta passport data page mone hocche na — check korun.",
      );
    } catch (e) {
      setScanNote(e instanceof Error ? e.message : "Scan failed — MRZ paste korun.");
    } finally {
      setScanning(false);
    }
  };

  const takeFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const image = await readImage(file);
      setImg(image);
      const crops = await autoCrops(image.dataUrl);
      setBio(crops.bio);
      setFace(crops.face);
      setDoublePage(crops.double);
      void scan(image);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read the image.");
    }
  };

  const payloadOrError = () => {
    const { payload, errors } = buildSvpRegPayload({
      firstName, noFirstName: noFirst, lastName, noLastName: noLast,
      passportNumber: passport, country, nationality, dob, sex,
      passportExpiry: expiry, nationalId: nid, educationLevel: education,
      experienceLevel: experience, institute, password: passwordValue,
      email: emailValue, phone,
    });
    if (!payload) setError(errors.join(" "));
    return payload;
  };

  const launch = () => {
    setError(null);
    const payload = payloadOrError();
    if (!payload) return;
    window.open(svpLaunchUrl(payload), "_blank", "noopener");
    setNote("SVP register page opened — Step 1 + Step 2 + Step 3 packed for autofill. Photo upload, reCAPTCHA ar OTP Qiwa te manually din, tarpor niche Save credential korun.");
  };

  const verifyCreate = async () => {
    setError(null);
    if (!payloadOrError()) return;
    const fullName = `${noFirst ? "" : firstName} ${noLast ? "" : lastName}`.trim() || passport.toUpperCase();
    setSaving(true);
    try {
      const res = await api.createRegistration({
        token, candidateName: fullName, passportNo: passport.trim().toUpperCase(),
        nationality, firstName: noFirst ? "" : firstName.trim(),
        lastName: noLast ? "" : lastName.trim(), dob: dmyToIso(dob), sex,
        passportExpiry: dmyToIso(expiry), nid, mobile: phone, phone,
        education, experience, institute, reference,
        email: emailValue, password: passwordValue, residence: country,
        passportDocUrl: bio || img?.dataUrl || "", pictureDocUrl: face,
      });
      onCreated(res.email, fullName, res.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the entry.");
    } finally { setSaving(false); }
  };

  const saveCredential = async () => {
    setError(null);
    setSaving(true);
    try {
      const res = await api.saveSvpCredential({
        token, email: emailValue, password: passwordValue,
        name: `${noFirst ? "" : firstName} ${noLast ? "" : lastName}`.trim(),
        passport: passport.trim().toUpperCase(), phone, reference,
        otp: saveOtp.trim() || undefined,
      });
      setNote(res.message);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save credential.");
    } finally { setSaving(false); }
  };

  const reset = () => {
    setImg(null); setBio(""); setFace(""); setDoublePage(null); setMrz("");
    setFirstName(""); setLastName(""); setNoFirst(false); setNoLast(false);
    setPassport(""); setSex("Male"); setCountry("Bangladesh"); setNationality("Bangladesh");
    setDob(""); setExpiry(""); setNid(""); setEducation(SVP_DEFAULT_EDUCATION);
    setExperience(SVP_DEFAULT_EXPERIENCE); setInstitute(SVP_DEFAULT_INSTITUTE);
    setPassword(""); setEmail(""); setPhone(""); setReference(SVP_DEFAULT_REFERENCE);
    setSaveOtp(""); setError(null); setNote(null); setScanNote(null); setConfidence(0);
  };

  const copy = async (label: string, value: string) => {
    try { await navigator.clipboard.writeText(value); setCopied(label); setTimeout(() => setCopied(""), 1500); }
    catch { setError("Copy failed — manually copy korun."); }
  };
  const copyRows: [string, string][] = [
    ["First Name", noFirst ? "" : firstName], ["Last Name", noLast ? "" : lastName],
    ["Passport No.", passport], ["National ID", nid], ["Date of Birth", dob],
    ["Passport Expiry", expiry], ["Email", emailValue], ["Password", passwordValue],
    ["Mobile", phone],
  ];
  const steps = [
    ["1", "Passport Information", "Auto-Fill Step 1"],
    ["2", "Other Details + NID", "Auto-Fill + Face Crop"],
    ["3", "Contact Information", "Auto-Fill Email & Phone"],
    ["4", "Account Verification", "OTP Verify + Save"],
  ];

  return (
    <div id="svp-registration-assistant" className="space-y-4">
      {/* Hero (zip) */}
      <div className="rounded-2xl bg-[#0b2a5b] p-5 text-white shadow-sm">
        <div className="flex flex-wrap gap-2">
          <span className="flex items-center gap-1 rounded-full bg-white px-3 py-1 text-xs font-bold text-slate-800">
            <ShieldCheck size={13} className="text-green-600" /> Official SVP Portal: svp-international.qiwa.sa
          </span>
          <span className="rounded-full bg-[#0ea5e9] px-3 py-1 text-xs font-extrabold text-white">
            ⚡ SVP 1-Tap Registration (Step 1–3 + Auto Photo)
          </span>
        </div>
        <h3 className="mt-3 flex items-center gap-2 text-2xl font-black">
          <UserPlus size={24} /> SVP 1-Tap Registration Assistant
        </h3>
        <p className="mt-1 max-w-3xl text-sm font-semibold text-white/70">
          শুধু পাসপোর্টের ছবি (১ পেজ বা ২ পেজ e-Passport) আপলোড করুন → নাম, পাসপোর্ট নং, NID, জন্ম তারিখ, এক্সপায়ারি, মোবাইল, Bio Page ও Face Photo সব অটো রেডি হয়ে Step 1, 2 ও 3 অটো-ফিল হয়ে যাবে!
        </p>
      </div>

      {/* 4-step roadmap (zip) */}
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {steps.map(([n, title, detail]) => (
          <div key={n} className={`${cardCls} flex items-center gap-3 px-4 py-3`}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0b2a5b] text-sm font-black text-white">{n}</span>
            <span>
              <span className="block text-sm font-extrabold text-slate-800">{title}</span>
              <span className="block text-xs font-bold text-[#0ea5e9]">⚡ {detail}</span>
            </span>
          </div>
        ))}
      </div>

      {error ? <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-700">{error}</p> : null}
      {note ? <p className="rounded-2xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-bold text-green-800">{note}</p> : null}

      <div className="grid items-start gap-4 xl:grid-cols-[7fr_5fr]">
        <div className="space-y-4">
          {/* Card 1: upload + OCR/MRZ + crops */}
          <section className={cardCls}>
            <div className="border-b border-slate-100 px-5 py-4">
              <h4 className="flex items-center gap-2 font-black text-slate-900">
                <ScanSearch size={18} className="text-[#0ea5e9]" />
                1. পাসপোর্ট ছবি দিন (অটো স্ক্যান + NID + মোবাইল + ফটো ক্রপ)
              </h4>
              <p className="mt-0.5 text-xs font-semibold text-slate-500">
                বাংলাদেশ e-Passport (ডাবল পেজ বা সিঙ্গেল পেজ) দিলেই সাথে সাথে অটো-স্ক্যান শুরু হবে!
              </p>
            </div>
            <div className="p-5">
              <div
                onClick={() => fileRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => { e.preventDefault(); setDragOver(false); void takeFile(e.dataTransfer.files?.[0]); }}
                className={`cursor-pointer rounded-xl border-2 border-dashed px-4 py-8 text-center ${dragOver ? "border-[#0ea5e9] bg-sky-50" : "border-slate-300"}`}
              >
                {img ? (
                  <>
                    <img src={img.dataUrl} alt="Passport Preview" className="mx-auto max-h-72 rounded-lg" />
                    <div className="mt-3 flex flex-wrap justify-center gap-2 text-xs font-extrabold">
                      <span className="rounded-full border border-slate-200 px-3 py-1">{kb(img.dataUrl)} JPG</span>
                      {doublePage !== null ? (
                        <span className="rounded-full bg-sky-100 px-3 py-1 text-sky-800">
                          {doublePage ? "2-Page e-Passport Detected" : "Single Bio Page Detected"}
                        </span>
                      ) : null}
                    </div>
                  </>
                ) : (
                  <>
                    <FileImage size={42} className="mx-auto text-[#0ea5e9]" />
                    <p className="mt-2 font-extrabold text-slate-800">
                      যেকোনো ফরম্যাটের পাসপোর্ট ছবি ড্র্যাগ বা সিলেক্ট করুন (WEBP / PNG / JPG / &gt;2MB সব চলবে!)
                    </p>
                    <p className="mt-1 text-xs font-semibold text-slate-500">Click or drag &amp; drop passport image</p>
                  </>
                )}
              </div>
              <input ref={fileRef} type="file" accept="image/*" className="hidden"
                onChange={(e) => void takeFile(e.target.files?.[0])} />
              <input ref={faceRef} type="file" accept="image/*" className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void readImage(f).then((i) => setFace(i.dataUrl)).catch(() => setError("Could not read the face photo."));
                }} />

              {bio || face ? (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {([["Step 1: Passport Bio Page", bio, "passport-bio-page.jpg"], ["Step 2: Personal Photo", face, "personal-photo.jpg"]] as const).map(([title, src, name]) => (
                    <div key={title} className="rounded-xl border border-slate-100 p-3 text-center">
                      <p className="text-sm font-extrabold text-slate-800">{title}</p>
                      {src ? <span className="mt-1 inline-block rounded-full bg-green-50 px-2 py-0.5 text-[11px] font-extrabold text-green-700">✓ {kb(src)} • JPG • SVP OK</span> : null}
                      {src ? <img src={src} alt={title} className="mx-auto mt-2 max-h-44 rounded-lg" /> : null}
                      <div className="mt-2 flex gap-2">
                        <button type="button" disabled={!src} onClick={() => download(src, name)}
                          className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-[#0b2a5b] px-2 py-2 text-xs font-extrabold text-white disabled:opacity-40">
                          <Download size={13} /> Download
                        </button>
                        {title.startsWith("Step 2") ? (
                          <button type="button" onClick={() => faceRef.current?.click()} title="আলাদা ফেস ছবি দিন"
                            className="flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-2 text-xs font-extrabold text-slate-600">
                            <Upload size={13} /> Face
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                  <button type="button" onClick={() => { if (bio) download(bio, "passport-bio-page.jpg"); if (face) setTimeout(() => download(face, "personal-photo.jpg"), 300); }}
                    className="rounded-lg bg-slate-900 px-3 py-2.5 text-sm font-extrabold text-white sm:col-span-2">
                    Download Both Photos (Bio + Face)
                  </button>
                </div>
              ) : null}

              {img ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" disabled={scanning} onClick={() => void scan(img)}
                    className="flex items-center gap-1.5 rounded-full bg-[#0b2a5b] px-4 py-2 text-sm font-extrabold text-white disabled:opacity-50">
                    {scanning ? <Loader2 size={15} className="animate-spin" /> : <ScanSearch size={15} />}
                    Re-Scan Passport (OCR + MRZ)
                  </button>
                  <button type="button" onClick={() => fileRef.current?.click()}
                    className="flex items-center gap-1.5 rounded-full border border-slate-200 px-4 py-2 text-sm font-extrabold text-slate-600">
                    <RefreshCw size={15} /> Change Photo
                  </button>
                </div>
              ) : null}
              {scanning || scanNote ? (
                <div className="mt-3">
                  <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                    <div className="h-full rounded-full bg-[#0ea5e9] transition-all" style={{ width: scanning ? "60%" : `${confidence || 100}%` }} />
                  </div>
                  <p className="mt-1 text-xs font-bold text-slate-600">{scanNote}</p>
                </div>
              ) : null}

              <div className="mt-5 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="svp-mrz" className="text-sm font-extrabold text-slate-700">
                    Passport MRZ 2-Line Output / Manual Paste
                  </label>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-extrabold text-slate-500">
                    {passport ? "MRZ / OCR Ready" : "Waiting for Passport / MRZ"}
                  </span>
                </div>
                <textarea id="svp-mrz" rows={2} value={mrz} onChange={(e) => setMrz(e.target.value)}
                  placeholder={"P<BGD…\n…"}
                  className={`${inputCls} mt-2 font-mono text-xs`} />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <small className="font-semibold text-slate-500">পাসপোর্ট ছবি দিলেই অটো পূরণ হবে — চাইলে ২ লাইন MRZ সরাসরি পেস্টও করতে পারেন</small>
                  <button type="button" onClick={() => {
                    const parsed = parseMrz(mrz);
                    if (!parsed) { setError("২ লাইনের সঠিক Passport MRZ পাওয়া যায়নি।"); return; }
                    setError(null); applyFields(parsed); setScanNote("MRZ parse complete — Step 1, 2, 3 check kore nin.");
                  }} className="rounded-full border border-[#0b2a5b] px-4 py-1.5 text-sm font-extrabold text-[#0b2a5b]">
                    Parse MRZ
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Card 2: Step 1/2/3 form + launcher */}
          <section className={cardCls}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
              <h4 className="font-black text-slate-900">2. SVP Step 1, Step 2 &amp; Step 3 Auto-Fill Data</h4>
              <button type="button" onClick={reset} className="rounded-full border border-red-200 px-3 py-1.5 text-xs font-extrabold text-red-600">
                Reset Form
              </button>
            </div>
            <div className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-sky-50 px-3 py-1.5 text-xs font-black text-[#0b2a5b]">STEP 1 — Passport Information</span>
                <button type="button" onClick={() => { const f = firstName; setFirstName(lastName); setLastName(f); }}
                  className="flex items-center gap-1 rounded-full border border-slate-200 px-3 py-1.5 text-xs font-extrabold text-[#0b2a5b]">
                  <ArrowLeftRight size={13} /> Swap Names
                </button>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelCls} htmlFor="svp-first">First Name (Given Names) <span className="text-red-500">*</span> <span className="float-right text-xs text-slate-400">{firstName.length}/50</span></label>
                  <input id="svp-first" value={firstName} disabled={noFirst} maxLength={50}
                    onChange={(e) => setFirstName(e.target.value.toUpperCase())} placeholder="e.g. SHAH" className={`${inputCls} uppercase`} />
                  <label className="mt-1 flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-500">
                    <input type="checkbox" checked={noFirst} onChange={(e) => { setNoFirst(e.target.checked); if (e.target.checked) setFirstName(""); }} className="h-3.5 w-3.5 accent-[#0b2a5b]" />
                    I do not have a first name
                  </label>
                </div>
                <div>
                  <label className={labelCls} htmlFor="svp-last">Last Name (Surname) <span className="text-red-500">*</span> <span className="float-right text-xs text-slate-400">{lastName.length}/50</span></label>
                  <input id="svp-last" value={lastName} disabled={noLast} maxLength={50}
                    onChange={(e) => setLastName(e.target.value.toUpperCase())} placeholder="e.g. ALAM" className={`${inputCls} uppercase`} />
                  <label className="mt-1 flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-500">
                    <input type="checkbox" checked={noLast} onChange={(e) => { setNoLast(e.target.checked); if (e.target.checked) setLastName(""); }} className="h-3.5 w-3.5 accent-[#0b2a5b]" />
                    I do not have a last name
                  </label>
                </div>
                <div>
                  <label className={labelCls} htmlFor="svp-passport">Passport No. <span className="text-red-500">*</span></label>
                  <input id="svp-passport" value={passport} maxLength={20}
                    onChange={(e) => setPassport(e.target.value.toUpperCase())} placeholder="e.g. A01234567" className={`${inputCls} uppercase`} />
                </div>
                <div>
                  <span className={labelCls}>Sex <span className="text-red-500">*</span></span>
                  <div className="grid grid-cols-2 gap-2">
                    {["Male", "Female"].map((s) => (
                      <button key={s} type="button" onClick={() => setSex(s)}
                        className={`rounded-lg border px-3 py-2.5 text-sm font-extrabold ${sex === s ? "border-[#0b2a5b] bg-[#0b2a5b] text-white" : "border-slate-200 text-slate-600"}`}>
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className={labelCls} htmlFor="svp-country">Country of Residence <span className="text-red-500">*</span></label>
                  <select id="svp-country" value={country} onChange={(e) => setCountry(e.target.value)} className={inputCls}>
                    {COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className={labelCls} htmlFor="svp-nationality">Nationality <span className="text-red-500">*</span></label>
                  <select id="svp-nationality" value={nationality} onChange={(e) => setNationality(e.target.value)} className={inputCls}>
                    {NATIONALITIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                {([["Date of Birth (DD/MM/YYYY)", dob, setDob, "svp-dob"], ["Passport Expiry (DD/MM/YYYY)", expiry, setExpiry, "svp-expiry"]] as const).map(([label, value, setter, id]) => (
                  <div key={id}>
                    <label className={labelCls} htmlFor={id}>{label} <span className="text-red-500">*</span></label>
                    <div className="flex gap-1">
                      <input id={id} value={value} maxLength={10} placeholder="DD/MM/YYYY"
                        onChange={(e) => setter(e.target.value)} className={inputCls} />
                      <input type="date" aria-label={`${label} picker`} value={dmyToIso(value)}
                        onChange={(e) => setter(isoToDmy(e.target.value))}
                        className="w-11 shrink-0 rounded-lg border border-slate-200 px-1" />
                    </div>
                    <small className="font-semibold text-slate-500">
                      {id === "svp-dob" ? "Format: DD/MM/YYYY" : "Format: DD/MM/YYYY (৬+ মাস মেয়াদ নিরাপদ)"}
                    </small>
                  </div>
                ))}
              </div>

              <hr className="my-5 border-slate-100" />
              <span className="rounded-full bg-sky-50 px-3 py-1.5 text-xs font-black text-[#0b2a5b]">STEP 2 — Other Details (Auto-Filled on SVP!)</span>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelCls} htmlFor="svp-nid">National ID / Personal No. (MRZ থেকে অটো)</label>
                  <input id="svp-nid" value={nid} maxLength={25} onChange={(e) => setNid(e.target.value)} placeholder="National ID number" className={inputCls} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="svp-education">Education Level</label>
                  <select id="svp-education" value={education} onChange={(e) => setEducation(e.target.value)} className={inputCls}>
                    {SVP_EDUCATION_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
                <div>
                  <label className={labelCls} htmlFor="svp-experience">Experience Level</label>
                  <select id="svp-experience" value={experience} onChange={(e) => setExperience(e.target.value)} className={inputCls}>
                    {SVP_EXPERIENCE_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
                <div>
                  <label className={labelCls} htmlFor="svp-institute">Certifications / Training</label>
                  <select id="svp-institute" value={institute} onChange={(e) => setInstitute(e.target.value)} className={inputCls}>
                    {SVP_INSTITUTE_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls} htmlFor="svp-password">SVP Account Password (Step 2 Password + Confirm Auto-Fill)</label>
                  <div className="flex gap-1">
                    <input id="svp-password" value={password} onChange={(e) => setPassword(e.target.value)}
                      placeholder="Auto-generated strong SVP password" className={inputCls} />
                    <button type="button" onClick={() => setPassword(svpGeneratePassword(noFirst ? "" : firstName, noLast ? "" : lastName, passport))}
                      className="flex shrink-0 items-center gap-1 rounded-lg border border-[#0b2a5b] px-3 text-sm font-extrabold text-[#0b2a5b]">
                      <KeyRound size={15} /> Auto Generate
                    </button>
                  </div>
                  {!password && passport ? <small className="font-semibold text-slate-500">Auto: {passwordValue}</small> : null}
                </div>
              </div>

              <hr className="my-5 border-slate-100" />
              <span className="rounded-full bg-sky-50 px-3 py-1.5 text-xs font-black text-[#0b2a5b]">STEP 3 — Contact Information &amp; Save</span>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <label className={labelCls} htmlFor="svp-email">Candidate Email</label>
                  <input id="svp-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="candidate@example.com" className={inputCls} />
                  {!email && passport ? <small className="font-semibold text-slate-500">Auto: {emailValue}</small> : null}
                </div>
                <div>
                  <label className={labelCls} htmlFor="svp-phone">Mobile Number (Emergency Page থেকে অটো)</label>
                  <input id="svp-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+8801XXXXXXXXX" className={inputCls} />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls} htmlFor="svp-reference">Reference / Agent Note (Save)</label>
                  <input id="svp-reference" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. Dhaka Agent / Batch 1" className={inputCls} />
                </div>
              </div>

              <div className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
                1-Tap button SVP register page khulbe Step 1+2+3 data soho. Autofill extension thakle auto-fill hobe; na thakle dan pasher Copy Tray theke copy kore bosan. Photo upload, reCAPTCHA ar OTP Qiwa te manually dite hobe.
              </div>
              <div className="mt-3 grid gap-2">
                <button type="button" onClick={launch}
                  className="rounded-xl bg-[#0b2a5b] px-4 py-3.5 text-base font-black text-white hover:bg-[#0a1f45]">
                  1-Tap Open SVP &amp; Auto-Fill Step 1 + Step 2 + Step 3
                </button>
                <button type="button" disabled={saving} onClick={() => void verifyCreate()}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-green-600 px-4 py-2.5 text-sm font-extrabold text-green-700 disabled:opacity-50">
                  {saving ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                  Verify &amp; Create (VEO entry)
                </button>
              </div>
            </div>
          </section>

          {/* Card 3: save credential */}
          <section className={cardCls}>
            <div className="border-b border-slate-100 px-5 py-4">
              <h4 className="font-black text-slate-900">3. Registration শেষে Credentials-এ Save করুন</h4>
              <p className="mt-0.5 text-xs font-semibold text-slate-500">
                SVP একাউন্ট তৈরি হয়ে গেলে এখানে ১ ক্লিকে সেভ করুন (ইমেইল, পাসওয়ার্ড, নাম, পাসপোর্ট, মোবাইল অটো সিঙ্ক)
              </p>
            </div>
            <div className="p-5">
              <div className="grid items-end gap-3 sm:grid-cols-[5fr_7fr]">
                <div>
                  <label className={labelCls} htmlFor="svp-save-otp">Login OTP (ঐচ্ছিক — Active করতে চাইলে)</label>
                  <input id="svp-save-otp" value={saveOtp} maxLength={10} onChange={(e) => setSaveOtp(e.target.value)}
                    placeholder="Optional 6-digit OTP" className={inputCls} />
                </div>
                <button type="button" disabled={saving} onClick={() => void saveCredential()}
                  className="rounded-xl bg-[#0ea5e9] px-4 py-2.5 text-sm font-black text-white disabled:opacity-50">
                  Save to VEO Credentials
                </button>
              </div>
              {recent.length ? (
                <div className="mt-4 overflow-x-auto">
                  <p className="mb-2 text-xs font-black uppercase tracking-wide text-slate-500">Recent Saved Credentials</p>
                  <table className="w-full min-w-[520px] text-left text-sm">
                    <thead><tr className="bg-slate-50 text-slate-600">
                      <th className="px-3 py-2 font-extrabold">Email</th><th className="px-3 py-2 font-extrabold">Name</th>
                      <th className="px-3 py-2 font-extrabold">Passport</th><th className="px-3 py-2 font-extrabold">Status</th>
                    </tr></thead>
                    <tbody>
                      {recent.slice(0, 5).map((r, i) => (
                        <tr key={`${r.email}-${i}`} className="border-t border-slate-100">
                          <td className="px-3 py-2 font-bold">{r.email}</td>
                          <td className="px-3 py-2">{r.name || "—"}</td>
                          <td className="px-3 py-2 font-mono">{r.passport || "—"}</td>
                          <td className="px-3 py-2"><span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-extrabold text-sky-700">{r.status}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          </section>
        </div>

        {/* Right column: copy tray + rules */}
        <div className="space-y-4">
          <section className={cardCls}>
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h4 className="font-black text-slate-900">1-Click Copy Tray (সব তথ্য লাইভ)</h4>
                <p className="text-xs font-semibold text-slate-500">Extension ছাড়া বা যেকোনো ধাপে দ্রুত কপি করতে</p>
              </div>
              <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-extrabold text-sky-700">Live Sync</span>
            </div>
            <div className="space-y-2 p-5">
              {copyRows.map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2">
                  <span className="text-xs font-bold text-slate-500">{label}</span>
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-sm font-bold text-slate-800">{value || "—"}</span>
                    <button type="button" disabled={!value} onClick={() => void copy(label, value)}
                      className="flex shrink-0 items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-extrabold text-slate-600 disabled:opacity-40">
                      <Copy size={11} /> {copied === label ? "Copied" : "Copy"}
                    </button>
                  </span>
                </div>
              ))}
            </div>
          </section>
          <section className={cardCls}>
            <div className="border-b border-slate-100 px-5 py-4">
              <h4 className="font-black text-slate-900">SVP Registration-এর অফিসিয়াল নিয়মাবলী</h4>
            </div>
            <div className="space-y-3 p-5 text-sm">
              <div><p className="font-extrabold text-red-600">১. তথ্য একবার সাবমিট হলে পরিবর্তনযোগ্য নয়</p>
                <p className="font-semibold text-slate-600">একাউন্ট তৈরি হয়ে গেলে নাম, পাসপোর্ট নং, জন্ম তারিখ ও মেয়াদ আর এডিট করা যায় না।</p></div>
              <div><p className="font-extrabold text-amber-600">২. পাসপোর্ট ও পার্সোনাল ছবির শর্ত</p>
                <p className="font-semibold text-slate-600">দুটো ছবিই PNG/JPG/JPEG এবং ≤ 2 MB হতে হবে। ডাবল-পেজ পাসপোর্ট আপলোড করলে সিস্টেম অটো Bio Page ও Face Photo আলাদা করে দেবে!</p></div>
              <div><p className="font-extrabold text-teal-700">৩. NID, Single Name ও তারিখ (DD/MM/YYYY)</p>
                <p className="font-semibold text-slate-600">বাংলাদেশ e-Passport-এর MRZ থেকে Personal No. (NID) অটো পড়ে নেওয়া হয়। এক অংশের নাম হলে I do not have first/last name সিলেক্ট করুন।</p></div>
              <div><p className="font-extrabold text-[#0b2a5b]">৪. reCAPTCHA ও OTP সম্পূর্ণ নিরাপদ</p>
                <p className="font-semibold text-slate-600">প্রতি ধাপে শুধু ছবি আপলোড করে Google reCAPTCHA টিক দিয়ে Continue চাপুন এবং Step 4-এ OTP দিন।</p></div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
