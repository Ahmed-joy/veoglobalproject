import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type TouchEvent as ReactTouchEvent,
} from "react";
import {
useMutation,
useQuery,
useQueryClient,
} from "@tanstack/react-query";
import {
AlertTriangle,
ArrowLeftRight,
Award,
Bell,
Briefcase,
Building2,
CalendarCheck,
CheckCircle2,
ChevronDown,
ChevronLeft,
ChevronRight,
ChevronUp,
ChevronsLeft,
ChevronsRight,
ClipboardList,
Copy,
CreditCard,
Crop,
Eye,
EyeOff,
FileImage,
FileText,
Filter,
Globe,
HandCoins,
Home,
Hourglass,
KeyRound,
LayoutGrid,
LayoutList,
Loader2,
LogOut,
Mail,
Megaphone,
Menu as MenuIcon,
MonitorSmartphone,
Smartphone,
Paperclip,
PlayCircle,
Plus,
ReceiptText,
RefreshCw,
RotateCcw,
Repeat,
ScanSearch,
ScrollText,
Search,
Settings,
ShieldCheck,
Tags,
Trash2,
Upload,
UserPlus,
Users,
Wallet,
X,
ZoomIn,
ZoomOut,
} from "lucide-react";
import { api, type ApiResponse } from "./api";
import {
  filterPriceServices,
  mergePriceServices,
  priceTotal,
  type PriceFilter,
  type PriceService,
} from "./priceList";
import { FIELDS } from "./fields";
import {
  DEFAULT_NOTICE_COLOR,
  NOTICE_COLOR_PRESETS,
  hasNoticeBar,
  normalizeNoticeColor,
  noticeTickerDurationSeconds,
  noticeTickerItems,
} from "./noticeBar";
import {
  bookingInfoHasConfirmedBooking,
  bookingInfoSyncDelayed,
  bookingInfoSyncShouldPoll,
  parsePendingConfirmedWatch,
  paymentConfirmationDelayed,
  paymentConfirmationShouldPoll,
  PENDING_CONFIRMED_WATCH_KEY,
  BOOKING_INFO_SYNC_INTERVAL_MS,
  PAYMENT_CONFIRM_POLL_INTERVAL_MS,
  centreDisplayName,
  CREDIT_CENTRE_UNKNOWN_LABEL,
  creditContextFor,
  isCreditCentreUnknown,
  mergeRevealedSessions,
  mergeCentreSessions,
  cleanBookingUiMessage,
  reserveCentreCheck,
  liveExamBookingSessions,
  liveExamSessionSelectable,
  loadedLiveMismatchNote,
  matchLoadedSessionToLive,
  liveSessionNeedsSeatCheck,
  matchLiveSessionAfterSeatCheck,
  mergeLoadedLiveSessions,
  type ConfirmedBookingTarget,
} from "./bookingList";
import {
  BookingDateBoxes,
  BookingReviewBox,
  BookingSelectField,
  BookingSessionBoxes,
  OccupationSearchSelect,
  bookingDateParts,
} from "./bookingBoxes";
import {
  buildSvpRegPayload,
  SVP_DEFAULT_EDUCATION,
  SVP_DEFAULT_EXPERIENCE,
  SVP_DEFAULT_INSTITUTE,
  SVP_EDUCATION_OPTIONS,
  SVP_EXPERIENCE_OPTIONS,
  SVP_INSTITUTE_OPTIONS,
  svpGeneratePassword,
  svpLaunchUrl,
} from "../../server/src/svp-registration-method";
const TOKEN_KEY = "takamol_svp_token";
function savePendingConfirmedWatch(w: { bookingId: number; credentialId: number | null; reservationId: string | null; startedAt: number; kind?: "credit" | "payment" }) {
  try { sessionStorage.setItem(PENDING_CONFIRMED_WATCH_KEY, JSON.stringify(w)); } catch {}
}
function clearPendingConfirmedWatch(bookingId?: number) {
  try {
    const cur = parsePendingConfirmedWatch(sessionStorage.getItem(PENDING_CONFIRMED_WATCH_KEY));
    if (!bookingId || cur?.bookingId === bookingId) sessionStorage.removeItem(PENDING_CONFIRMED_WATCH_KEY);
  } catch {}
}

type Bootstrap = ApiResponse<typeof api, "getBootstrap">;
type SessionUser = Bootstrap["user"];
type Stats = Bootstrap["stats"];
const fmt = (n: number) => n.toLocaleString("en-US");
const taka = (n: number) => `৳ ${fmt(n)}`;
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

function initial(name: string) {
  return (name.trim()[0] ?? "?").toUpperCase();
}

// Qiwa OTP: Sign in tries the REAL SVPI login FIRST — exactly like the
// main SVPI site (https://svp-international.qiwa.sa): POST /sessions/login
// on svp-international-api.pacc.sa with the same id/pass the candidate
// signed up with on the real site (qiwaRealLogin, fe_app: "legislator"),
// which sends the OTP to the candidate's email and, on verify, saves the
// credential (token + encrypted password) on the server for the Labor
// Listing. A 401 from the real API does NOT stop the chain — the Pacco
// login (paccoQiwaLogin, POST /sessions/login Pacco's way: no fe_app, no
// recaptcha_response) is tried next, then the SVP panel API (qiwaSvpLogin,
// POST /svp-login). Only when every path has failed is an error shown,
// saying which logins were checked. The operator's reCAPTCHA token
// (solved manually on VEO) goes with the real login as recaptcha_response
// when it solves; Sign in is never blocked on the captcha — Google only
// allows Qiwa's sitekey on Qiwa's own domain, so the widget fails to load
// on VEO and the login tries without a token instead. If Qiwa then
// demands a reCAPTCHA, the operator is told to get the code from the
// real Qiwa site instead. The "Send OTP via Qiwa" / "I already have the
// code" buttons are always visible under the login form, so the operator
// is never stuck.
const QIWA_LOGIN_URL =
  "https://svp-international.qiwa.sa/auth/login?role=labor";
const YOPMAIL_URL = "https://yopmail.com/en/";

// A real Qiwa registration Confirmation ID is UUID-shaped. The success
// box must never display anything else as a Confirmation ID — an email
// address was once shown there as a fake Success.
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Manual-OTP fallback: the SVP panel API only knows SVP-panel accounts,
// so a real Qiwa labor account gets a 401 from /svp-login even though the
// same email + password work on the real Qiwa site. In that case the
// operator gets the code from the real Qiwa site and enters it here
// manually — and the code IS verified against Qiwa for real
// (paccoQiwaManualOtp, POST /sessions/otp) and the credential saved on
// success, exactly like the Pacco path. "Continue without saving" is the
// only unverified way through, and only when the operator picks it
// explicitly: that view is recorded only as a local manual entry in this
// browser, never claimed as a saved credential, and cannot be used for
// booking.

// ---------- shared UI ----------

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[13px] font-bold text-[var(--dim)]">
        {label}
      </span>
      {children}
    </label>
  );
}

// 16px on phones: smaller input text makes mobile browsers auto-zoom
// on focus, which delays the keyboard opening.
const inputCls =
  "w-full touch-manipulation rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-base font-semibold text-[var(--text)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] sm:text-[15px]";

// Pill inputs for the VEO GLOBAL login / create-account card.
const authInputCls =
  "w-full touch-manipulation rounded-full border border-[var(--border)] bg-white px-5 py-3 text-base font-semibold text-[var(--text)] outline-none focus:border-[#0b2a5b] focus:ring-2 focus:ring-[#0b2a5b]/30 sm:text-[15px]";

// Format check only (server normalizes/validates again). No SMS
// verification is configured or claimed.
function isValidPhoneNumber(input: string): boolean {
  const compact = input.trim().replace(/[\s().-]/g, "");
  if (/^01[3-9]\d{8}$/.test(compact)) return true;
  if (/^8801[3-9]\d{8}$/.test(compact)) return true;
  const international = compact.startsWith("00") ? `+${compact.slice(2)}` : compact;
  if (international.startsWith("+880")) return /^\+8801[3-9]\d{8}$/.test(international);
  return /^\+[1-9]\d{7,14}$/.test(international);
}

function accountDisplayId(u: { phoneNumber?: string | null }): string {
  return u.phoneNumber ?? "No mobile number";
}

// VEO account fields must not be browser/password-manager autofilled.
// Each field stays read-only until the operator taps that field.
// The unlock must happen synchronously on pointerdown/touchstart,
// before focus: mobile browsers decide whether to open the keyboard
// from the readonly state at tap time, so unlocking only in onFocus
// (a React state update + re-render) left the keyboard closed or
// late on the first tap. Clearing readOnly directly on the DOM node
// here makes the same tap focus an editable field; the state update
// keeps React in sync for later renders. Manual typing and paste
// then work normally, and fields still start empty.
function useAutofillLock() {
  const [locked, setLocked] = useState(true);
  const unlock = (el: HTMLInputElement) => {
    el.readOnly = false;
    setLocked(false);
  };
  return {
    reset: () => setLocked(true),
    props: {
      readOnly: locked,
      onPointerDown: (e: ReactPointerEvent<HTMLInputElement>) =>
        unlock(e.currentTarget),
      onTouchStart: (e: ReactTouchEvent<HTMLInputElement>) =>
        unlock(e.currentTarget),
      onFocus: (e: { currentTarget: HTMLInputElement }) =>
        unlock(e.currentTarget),
      autoCapitalize: "none" as const,
      spellCheck: false,
      "data-lpignore": "true",
      "data-1p-ignore": "true",
      "data-bwignore": "true",
      "data-form-type": "other",
    },
  };
}

function PrimaryButton({
  children,
  disabled,
  type = "submit",
  onClick,
}: {
  children: ReactNode;
  disabled?: boolean;
  type?: "submit" | "button";
  onClick?: () => void;
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className="rounded-full bg-[#0b2a5b] px-6 py-2.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#0a1f45] disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </button>
  );
}

function GhostButton({
  children,
  onClick,
  danger,
  ariaLabel,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  danger?: boolean;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      disabled={disabled}
      className={`rounded-full border bg-white px-6 py-2.5 text-sm font-extrabold shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${
        danger
          ? "border-red-200 text-red-600 hover:bg-red-50"
          : "border-slate-200 text-[#0b2a5b] hover:bg-sky-50"
      }`}
    >
      {children}
    </button>
  );
}

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-[var(--red)]">
      {message}
    </p>
  );
}

function FormOk({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="status" className="flex items-center gap-2 rounded-xl bg-[var(--accent-soft)] px-3 py-2 text-sm font-bold text-[var(--accent)]">
      <CheckCircle2 size={16} /> {message}
    </p>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-[var(--border)] bg-white px-4 py-10 text-center text-[15px] font-semibold text-[var(--dim)]">
      {text}
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  const styles: Record<string, string> = {
    active: "bg-green-100 text-green-700",
    approved: "bg-green-100 text-green-700",
    completed: "bg-green-100 text-green-700",
    done: "bg-green-100 text-green-700",
    open: "bg-green-100 text-green-700",
    ready: "bg-sky-100 text-sky-700",
    processing: "bg-sky-100 text-sky-700",
    pending: "bg-sky-100 text-sky-700",
    paid: "bg-green-100 text-green-700",
    draft: "bg-slate-200 text-slate-600",
    submitted: "bg-sky-100 text-sky-700",
    claimed: "bg-sky-100 text-sky-700",
    suspended: "bg-red-100 text-red-600",
    rejected: "bg-red-100 text-red-600",
    closed: "bg-slate-200 text-slate-600",
  };
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-extrabold capitalize ${styles[status] ?? "bg-slate-100 text-slate-600"}`}
    >
      {status}
    </span>
  );
}

function PageTitle({ children, sub }: { children: ReactNode; sub?: string }) {
  return (
    <div className="mb-5">
      <h2 className="text-[26px] font-black leading-tight text-[var(--accent)]">
        <span className="underline decoration-[#0ea5e9] decoration-4 underline-offset-4">
          {children}
        </span>
      </h2>
      {sub ? (
        <p className="mt-1 text-sm font-semibold text-[var(--dim)]">{sub}</p>
      ) : null}
    </div>
  );
}

// ---------- auth screen ----------

function AuthScreen({ onAuthed }: { onAuthed: (token: string) => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const nameAutofill = useAutofillLock();
  const mobileAutofill = useAutofillLock();
  const passwordAutofill = useAutofillLock();
  const confirmAutofill = useAutofillLock();

  const clearAuthFields = () => {
    setName("");
    setPhoneNumber("");
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    nameAutofill.reset();
    mobileAutofill.reset();
    passwordAutofill.reset();
    confirmAutofill.reset();
  };

  const login = useMutation({
    mutationFn: async () => await api.login({ phoneNumber: phoneNumber.trim(), password }),
    onSuccess: (res) => onAuthed(res.token),
    onError: (e) => setError(e instanceof Error ? e.message : "Login failed."),
  });
  const register = useMutation({
    mutationFn: async () =>
      await api.register({
        name,
        phoneNumber: phoneNumber.trim(),
        password,
        confirmPassword,
      }),
    onSuccess: (res) => onAuthed(res.token),
    onError: (e) =>
      setError(e instanceof Error ? e.message : "Could not create the account."),
  });
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    setError(null);
    setOk(null);
    if (mode === "register" && name.trim().length < 2) {
      setError("Please enter your full name.");
      return;
    }
    if (!isValidPhoneNumber(phoneNumber)) {
      setError("Enter a valid mobile number, for example 01XXXXXXXXX or +8801XXXXXXXXX.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (mode === "register" && password !== confirmPassword) {
      setError("Password and confirm password do not match.");
      return;
    }
    if (mode === "login") login.mutate();
    else register.mutate();
  };

  const busy = login.isPending || register.isPending;

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10 [background:linear-gradient(135deg,#0a1f45_0%,#0b2a5b_55%,#123a75_100%)]">
      {/* decorative navy glow + shapes */}
      <div aria-hidden="true" className="pointer-events-none absolute -left-24 -top-24 hidden h-80 w-80 rounded-full bg-[#0ea5e9]/30 blur-3xl sm:block" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 -right-20 hidden h-96 w-96 rounded-full bg-[#0ea5e9]/25 blur-3xl sm:block" />
      <div aria-hidden="true" className="pointer-events-none absolute right-[12%] top-[10%] hidden h-24 w-24 rounded-[22px] bg-white/10 ring-1 ring-white/20 sm:block" />
      <div aria-hidden="true" className="pointer-events-none absolute bottom-[12%] left-[10%] hidden h-16 w-16 rounded-full border-[10px] border-[#0ea5e9]/40 sm:block" />

      <div className="relative z-10 w-full max-w-md">
        <div className="mb-6 text-center">
          {/* VEO GLOBAL logo, recreated as inline SVG from the original
              logo (VEO with globe/people O, GLOBAL, tagline), using dark
              sky blue #0ea5e9 as the accent; no image file. */}
          <svg
            role="img"
            aria-label="VEO GLOBAL — Connecting Talent, Building Futures"
            viewBox="0 0 480 190"
            className="mx-auto h-auto w-[340px] max-w-full"
          >
            <defs>
              <clipPath id="veo-globe-clip">
                <circle cx="367" cy="60" r="24" />
              </clipPath>
            </defs>
            {/* V with sky-blue triangle in its notch, as in the original.
                V, E and globe share the same cap height: top y=24, bottom y=96. */}
            <polygon
              points="77,24 127,24 157,64 187,24 237,24 173,96 141,96"
              fill="#ffffff"
            />
            <polygon points="127,24 187,24 157,64" fill="#0ea5e9" />
            {/* E drawn as a path (not text) so its cap height matches V exactly */}
            <path
              d="M247,24 H317 V42 H265 V51 H303 V69 H265 V78 H317 V96 H247 Z"
              fill="#ffffff"
            />
            {/* O: ring + globe disc, 72 tall like V and E (top y=24, bottom y=96),
                centred x=367 so the whole VEO row is centred on x=240. */}
            <circle cx="367" cy="60" r="30" fill="none" stroke="#ffffff" strokeWidth="12" />
            <circle cx="367" cy="60" r="24" fill="#ffffff" />
            <g clipPath="url(#veo-globe-clip)" transform="translate(367 60) scale(0.686) translate(-400 -60)" stroke="#0b2a5b" strokeWidth="1.5" fill="none">
              <line x1="400" y1="25" x2="400" y2="95" />
              <line x1="365" y1="60" x2="435" y2="60" />
              <ellipse cx="400" cy="60" rx="13" ry="35" />
              <ellipse cx="400" cy="60" rx="35" ry="13" />
            </g>
            <g clipPath="url(#veo-globe-clip)" transform="translate(367 60) scale(0.686) translate(-400 -60)">
              <circle cx="386" cy="70" r="5" fill="#0ea5e9" />
              <path
                d="M376,88 C378,76 394,76 396,88"
                stroke="#0ea5e9"
                strokeWidth="5"
                strokeLinecap="round"
                fill="none"
              />
              <circle cx="414" cy="64" r="6" fill="#0b2a5b" />
              <path
                d="M404,90 C406,74 422,74 424,90"
                stroke="#0b2a5b"
                strokeWidth="5.5"
                strokeLinecap="round"
                fill="none"
              />
            </g>
            {/* swoosh wrapping under the O, inside its 72-tall bounds */}
            <path
              d="M333,88 Q367,106 401,88"
              stroke="#0ea5e9"
              strokeWidth="5"
              strokeLinecap="round"
              fill="none"
            />
            {/* GLOBAL with rules either side */}
            <line x1="18" y1="140" x2="108" y2="140" stroke="#0ea5e9" strokeWidth="2" />
            <line x1="372" y1="140" x2="462" y2="140" stroke="#0ea5e9" strokeWidth="2" />
            <text
              x="240"
              y="150"
              textAnchor="middle"
              fontFamily="Nunito, sans-serif"
              fontSize="30"
              fontWeight="800"
              letterSpacing="16"
              fill="#0ea5e9"
            >
              GLOBAL
            </text>
            {/* tagline */}
            <text
              x="240"
              y="180"
              textAnchor="middle"
              fontFamily="Nunito, sans-serif"
              fontSize="12.5"
              fontWeight="700"
              letterSpacing="3.5"
              fill="#0ea5e9"
            >
              CONNECTING TALENT, BUILDING FUTURES
            </text>
          </svg>
          <p className="mt-2 text-[15px] font-semibold text-white/75">
            Agent dashboard — sign in to continue
          </p>
        </div>

        <div className="rounded-[28px] bg-white/95 p-6 shadow-[0_24px_60px_rgba(4,12,32,0.45)] ring-1 ring-white/40 sm:p-8 sm:backdrop-blur">
          <div
            role="tablist"
            aria-label="Login or create account"
            className="mb-5 grid grid-cols-2 gap-1 rounded-2xl bg-[var(--surface-soft)] p-1"
          >
            {(["login", "register"] as const).map((m) => (
              <button
                key={m}
                role="tab"
                aria-selected={mode === m}
                type="button"
                onClick={() => {
                  setMode(m);
                  clearAuthFields();
                  setError(null);
                  setOk(null);
                }}
                className={`rounded-full px-3 py-2 text-[15px] font-extrabold transition ${
                  mode === m
                    ? "bg-[#0b2a5b] text-white shadow"
                    : "text-[var(--dim)]"
                }`}
              >
                {m === "login" ? "Log In" : "Create Account"}
              </button>
            ))}
          </div>

          <form onSubmit={submit} className="space-y-4" autoComplete="off">
            {mode === "register" ? (
              <Field label="Full name">
                <input
                  {...FIELDS.register.name}
                  name="veo-account-display-name"
                  className={authInputCls}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Md Rahim Uddin"
                  autoComplete="off"
                  {...nameAutofill.props}
                />
              </Field>
            ) : null}
            <Field label="Mobile number">
              <input
                {...(mode === "register"
                  ? FIELDS.register.phoneNumber
                  : FIELDS.login.phoneNumber)}
                name="veo-account-mobile"
                className={`${authInputCls} placeholder:translate-x-1`}
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="01XXXXXXXXX or +8801XXXXXXXXX"
                autoComplete="off"
                inputMode="tel"
                type="tel"
                {...mobileAutofill.props}
              />
            </Field>
            <Field label="Password">
              <div className="relative">
                {mode === "register" ? (
                  <input
                    {...FIELDS.register.password}
                    name="veo-account-secret"
                    className={`${authInputCls} pr-12`}
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Your password"
                    autoComplete="new-password"
                    {...passwordAutofill.props}
                  />
                ) : (
                  <input
                    {...FIELDS.login.password}
                    name="veo-account-secret"
                    className={`${authInputCls} pr-12`}
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Your password"
                    autoComplete="off"
                    {...passwordAutofill.props}
                  />
                )}
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  title={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((v) => !v)}
                  onMouseDown={(e) => e.preventDefault()}
                  className="absolute right-4 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-[#5a6b84] transition hover:text-[#0b2a5b]"
                >
                  {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
            </Field>
            {mode === "register" ? (
              <Field label="Confirm password">
                <input
                  name="veo-account-secret-confirm"
                  className={authInputCls}
                  type={showPassword ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repeat your password"
                  autoComplete="new-password"
                  required
                  {...confirmAutofill.props}
                />
              </Field>
            ) : null}
            <FormError message={error} />
            <FormOk message={ok} />
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-full bg-[#0b2a5b] px-4 py-3.5 text-base font-black text-white shadow-lg shadow-[#0b2a5b]/30 transition hover:bg-[#0a1f45] disabled:opacity-50"
            >
              {busy
                ? "Please wait…"
                : mode === "login"
                  ? "Log In & Open Dashboard"
                  : "Create Account & Open Dashboard"}
            </button>
          </form>

          <div aria-hidden="true" className="mx-auto mt-5 h-[3px] w-16 rounded-full bg-[#0b2a5b]" />
          <p className="mt-4 text-center text-[13px] font-semibold text-[var(--dim)]">
            {mode === "login"
              ? "New here? Switch to Create Account — the first account created becomes the admin."
              : "After creating your account you go straight into the dashboard."}
          </p>
        </div>
      </div>
    </div>
  );
}

// ---------- dashboard home ----------

function StatCard({
  label,
  value,
  sub,
  rail,
  valueClass = "text-[var(--text)]",
}: {
  label: string;
  value: string;
  sub: ReactNode;
  rail: string;
  valueClass?: string;
}) {
  return (
    <div
      className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
      style={{ borderLeft: `4px solid ${rail}` }}
    >
      <p className="text-xs font-extrabold uppercase tracking-wider text-[var(--dim)]">
        {label}
      </p>
      <p className={`mt-1 text-[34px] font-black leading-none ${valueClass}`}>
        {value}
      </p>
      <div className="mt-2 text-sm font-semibold text-[var(--dim)]">{sub}</div>
    </div>
  );
}

function NoticeColorPicker({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (color: string) => void;
  label: string;
}) {
  const color = normalizeNoticeColor(value);
  return (
    <div className="flex shrink-0 items-center gap-1.5" aria-label={label}>
      {NOTICE_COLOR_PRESETS.map((preset) => (
        <button
          key={preset.value}
          type="button"
          title={preset.label}
          aria-label={`${label}: ${preset.label}`}
          aria-pressed={color === preset.value}
          onClick={() => onChange(preset.value)}
          className={`h-6 w-6 rounded-full border-2 ${
            color === preset.value
              ? "border-[#0b2a5b] ring-2 ring-[#0ea5e9]/40"
              : "border-white ring-1 ring-black/15"
          }`}
          style={{ backgroundColor: preset.value }}
        />
      ))}
      <label
        title="Custom color"
        className="relative h-6 w-6 cursor-pointer overflow-hidden rounded-full border-2 border-white ring-1 ring-black/15"
        style={{ backgroundColor: color }}
      >
        <input
          type="color"
          aria-label={`${label}: custom color`}
          value={color}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}

function NoticesAdmin({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [color, setColor] = useState(DEFAULT_NOTICE_COLOR);
  const [error, setError] = useState<string | null>(null);
  const notices = useQuery({
    queryKey: ["notices-all", token],
    queryFn: () => api.listAllNotices({ token }),
  });
  const add = useMutation({
    mutationFn: async () => await api.addNotice({ token, text, color }),
    onSuccess: () => {
      setText("");
      void queryClient.invalidateQueries({ queryKey: ["notices-all"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });
  const toggle = useMutation({
    mutationFn: async (v: { id: number; active: boolean }) =>
      await api.setNoticeActive({ token, id: v.id, active: v.active }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notices-all"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
  });
  const recolor = useMutation({
    mutationFn: async (v: { id: number; color: string }) =>
      await api.updateNoticeColor({ token, id: v.id, color: v.color }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notices-all"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });
  const del = useMutation({
    mutationFn: async (id: number) => await api.deleteNotice({ token, id }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notices-all"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
  });

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]">
      <h3 className="mb-3 flex items-center gap-2 text-lg font-black text-[var(--text)]">
        <Megaphone size={19} className="text-[#0ea5e9]" /> Publish a Notice
      </h3>
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(ev) => {
          ev.preventDefault();
          setError(null);
          if (text.trim().length < 3) {
            setError("Write a notice first (at least 3 characters).");
            return;
          }
          add.mutate();
        }}
      >
        <input
          {...FIELDS.addNotice.text}
          aria-label="New notice text"
          className={inputCls}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Write a notice for all agents…"
        />
        <NoticeColorPicker
          value={color}
          onChange={setColor}
          label="New notice color"
        />
        <PrimaryButton disabled={add.isPending}>Publish</PrimaryButton>
      </form>
      <FormError message={error} />
      <ul className="mt-3 divide-y divide-[var(--border)]">
        {(notices.data?.notices ?? []).map((n) => (
          <li key={n.id} className="flex items-center gap-3 py-2.5">
            <span
              className="min-w-0 flex-1 text-[15px] font-semibold"
              style={{ color: normalizeNoticeColor(n.color) }}
            >
              {n.text}
            </span>
            <NoticeColorPicker
              value={n.color}
              onChange={(next) => recolor.mutate({ id: n.id, color: next })}
              label={`Notice ${n.id} color`}
            />
            <GhostButton
              onClick={() => toggle.mutate({ id: n.id, active: !n.active })}
            >
              {n.active ? "Hide" : "Show"}
            </GhostButton>
            <GhostButton danger onClick={() => del.mutate(n.id)}>
              Delete
            </GhostButton>
          </li>
        ))}
      </ul>
      {notices.data && notices.data.notices.length === 0 ? (
        <p className="mt-2 text-sm font-semibold text-[var(--dim)]">
          No notices yet. Published notices scroll in the notice bar at the
          bottom of the dashboard.
        </p>
      ) : null}
    </section>
  );
}

function DashboardHome({ stats }: { stats: Stats }) {
  return (
    <div>
      <PageTitle>Agent Dashboard</PageTitle>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Balance"
          value={taka(stats.balance)}
          sub="Available"
          rail="#12a150"
          valueClass="text-[var(--green)]"
        />
        <StatCard
          label="Rate"
          value={taka(stats.rate)}
          sub={`Last Work: ${stats.lastWork}`}
          rail="#0ea5e9"
        />
        <StatCard
          label="Loan Balance"
          value={taka(stats.loanBalance)}
          sub={
            stats.loanBalance > 0 ? "Outstanding loan" : "No outstanding loan"
          }
          rail="#0ea5e9"
        />
        <StatCard
          label="Total Billed"
          value={fmt(stats.totalBilled)}
          sub="All-time bill (BDT)"
          rail="#a78bfa"
        />
        <StatCard
          label="Total Paid"
          value={fmt(stats.totalPaid)}
          sub="Payments received"
          rail="#14b8a6"
        />
        <StatCard
          label="Balance Due"
          value={fmt(stats.balanceDue)}
          sub="Outstanding amount"
          rail="#f87171"
          valueClass={
            stats.balanceDue > 0
              ? "text-[var(--red)]"
              : "text-[var(--green)]"
          }
        />
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <div
          className="flex overflow-hidden rounded-2xl bg-white shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)] sm:col-span-2"
          style={{ borderLeft: "4px solid #f87171" }}
        >
          <div className="flex-1 p-5">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[var(--dim)]">
              SVP Auto Payment
            </p>
            <p className="mt-1 text-[26px] font-black leading-none text-[var(--text)]">
              {taka(stats.autoPaymentAmount)}
            </p>
            <span
              className={`mt-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
                stats.autoPaymentEnabled
                  ? "bg-green-100 text-green-700"
                  : "bg-slate-200 text-slate-600"
              }`}
            >
              {stats.autoPaymentEnabled ? "Enabled" : "Disabled"}
            </span>
          </div>
          <div className="flex-1 border-l border-[var(--border)] p-5">
            <p className="text-xs font-extrabold uppercase tracking-wider text-[var(--dim)]">
              Pax Ready
            </p>
            <p className="mt-1 text-[26px] font-black leading-none text-[var(--red)]">
              {stats.paxReady}
            </p>
            <p className="mt-2 text-sm font-semibold text-[var(--dim)]">
              {stats.paxReady > 0
                ? "Registrations ready"
                : "No pax available right now"}
            </p>
          </div>
        </div>
        <StatCard
          label="My Work"
          value={fmt(stats.entriesCount + stats.registrationsCount)}
          sub={`${stats.entriesCount} Takamol entries · ${stats.registrationsCount} SVP registrations`}
          rail="#0B2A5B"
        />
      </div>

    </div>
  );
}

function NoticesPage({ token }: { token: string }) {
  return (
    <div>
      <PageTitle sub="Notices you publish here scroll in the notice bar on every agent's dashboard.">
        Notice Manager
      </PageTitle>
      <NoticesAdmin token={token} />
    </div>
  );
}

// ---------- centers ----------

function AdminSessionLoadPanel({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const status = useQuery({ queryKey: ["admin-session-load", token], queryFn: () => api.adminCentreStoreStatus({ token }), refetchInterval: (q) => (q.state.data?.running || q.state.data?.prepareRunning ? 3000 : 10000) });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["admin-session-load"] });
  const act = async (fn: () => Promise<{ note?: string } | unknown>) => {
    setBusy(true);
    try { const r = await fn() as { note?: string }; if (r?.note) setMsg(r.note); refresh(); }
    catch (e) { setMsg(e instanceof Error ? e.message : "Failed."); }
    finally { setBusy(false); }
  };
  const d = status.data;
  return (
    <div className="mb-5 rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08)]">
      <h3 className="text-[17px] font-black text-[var(--text)]">Session Load (Admin backend)</h3>
      <p className="mt-1 text-sm font-bold text-[var(--dim)]">Admin Panel theke backend Active credit-charai candidate diye sob session load hobe — prottek candidate alada parallel worker (max 30), popular occupation/city age, fresh loaded combo skip, available date first. Agent Panel e loaded session select korle live verify kore exact centre+time match holei slip/Reserve hobe. Load e credit/card katbe na.</p>
      {d ? <>
        <p className="mt-2 text-sm font-bold text-[var(--dim)]">Queue {d.queueTotal} · pending {d.queuePending} · done {d.queueDone} · no session {d.queueNoSession} · lock {d.queueLock} · rate {d.queueRateLimit} · failed {d.queueFailed} · expected {d.queueExpected} · saved {d.queueSaved} · missing {d.queueMissing} ({d.queueMissingCombos} combo) · stored fresh {d.storedFresh}/stale {d.storedStale} · {d.running ? `cholche (${d.scope}, ${d.workers} worker parallel)` : "bondho"}{d.lastRunAt ? ` · last run: ${new Date(d.lastRunAt).toLocaleString()}` : ""}</p>
        <p className="mt-2 rounded-xl bg-sky-50 p-3 text-sm font-bold text-[#0b2a5b]">Queue, loaded rows ar backend candidate VPS database e save thake; collect loop server restart hole theme jabe, Start dile stale running combo abar resume hobe. All session / ajkei sesh / offline complete guarantee nai — lock/rate-limit e oi candidate wait kore retry hobe, baki worker cholte thakbe.</p>
        <h4 className="mt-4 text-sm font-black text-[var(--text)]">Backend candidate (Active, credit run er age check hobe)</h4>
        <div className="mt-2 grid gap-2">
          {d.candidates.length === 0 ? <p className="text-sm font-bold text-[var(--dim)]">Admin candidate nai — My Exam Booking e candidate login kore Active koro, tarpor ekhane select koro.</p> :
            d.candidates.map(c => (
              <label key={c.candidateRef} className="flex items-center gap-2 text-sm font-bold">
                <input type="checkbox" checked={c.selected} disabled={busy || !c.eligible} onChange={(e) => {
                  const refs = e.target.checked
                    ? [...d.candidates.filter((x) => x.selected).map((x) => x.candidateRef), c.candidateRef]
                    : d.candidates.filter((x) => x.selected && x.candidateRef !== c.candidateRef).map((x) => x.candidateRef);
                  void act(() => api.adminCentreStoreSetCandidates({ token, candidateRefs: refs }));
                }} />
                {c.name || "Candidate"} ({c.status}){c.eligible ? "" : " — Active na, select hobe na"}
              </label>))}
        </div>
        {d.prepareRunning ? <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm font-bold text-[#7c4a03]">Prepare cholche ({d.prepareScope}): {d.prepareDone}/{d.prepareTotal || "?"} category · {d.prepareCombos} combo queue · {d.prepareQueued} new — popular small batch age, background e expand hocche. Start ekhoni dite paro, wait lagbe na.</p> : null}
        <div className="mt-4 flex flex-wrap gap-2">
          <PrimaryButton type="button" disabled={busy || d.prepareRunning} onClick={() => void act(() => api.adminCentreStorePrepare({ token, scope: "small" }))}>Prepare Small</PrimaryButton>
          <PrimaryButton type="button" disabled={busy || d.prepareRunning} onClick={() => void act(() => api.adminCentreStorePrepare({ token, scope: "all" }))}>Prepare All</PrimaryButton>
          <PrimaryButton type="button" disabled={busy} onClick={() => void act(() => api.adminCentreStoreStart({ token, running: !d.running, scope: "all" }))}>{d.running ? "Pause Collect" : "Start All Collect"}</PrimaryButton>
          <PrimaryButton type="button" disabled={busy} onClick={() => void act(() => api.adminCentreStoreRunOnce({ token }))}>Run 1 Combo</PrimaryButton>
        </div>
        {msg || d.note ? <p className="mt-2 text-sm font-semibold text-[var(--dim)]">{msg || d.note}</p> : null}
        <h4 className="mt-5 text-sm font-black text-[var(--text)]">Loaded sessions ({d.loadedSessions.length})</h4>
        {d.loadedGroups.length ? <p className="mt-1 text-sm font-bold text-[var(--dim)]">{d.loadedGroups.map(g => `${g.occupationName ?? "Occupation"} · ${g.searchCity} · ${g.date}: ${g.count} (fresh ${g.fresh}/stale ${g.stale})`).join(" · ")}</p> : <p className="mt-1 text-sm font-bold text-[var(--dim)]">Loaded session ekhono nai — Small prepare/run kore age ekta live row save prove koro.</p>}
        {d.loadedSessions.length ? (
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            {d.loadedSessions.slice(0, 60).map(x => (
              <div key={x.selectionRef} className="rounded-xl border border-[var(--border)] p-3 text-sm font-semibold">
                <b>{x.centreName}</b>
                <p className="text-[var(--dim)]">{x.occupationName ?? "Occupation"} · search {x.searchCity}{x.centreCity ? ` · centre city ${x.centreCity}` : ""} · {x.date} · {x.time}{x.availableSeats !== null ? ` · ${x.availableSeats} seats` : " · seats stale/unknown"}{x.language ? ` · ${x.language}` : ""} · {x.loadedLabel}</p>
              </div>
            ))}
          </div>
        ) : null}
      </> : <p className="mt-2 text-sm font-bold text-[var(--dim)]">Loading…</p>}
    </div>
  );
}

function SessionLoadPage({ token }: { token: string }) {
  return (
    <div>
      <PageTitle sub="Admin backend theke sob session load — agent slip er age live verify hobe.">Session Load</PageTitle>
      <AdminSessionLoadPanel token={token} />
    </div>
  );
}

// Agent Takamol Center only. The admin centre-management section
// was closed 2026-12-15 (user direction) — centre work lives in
// Exam Booking (occupation + city sessions); the Admin Centre
// Session Load lives on its own Admin Panel page (2026-12-17).
function CentersView({
  token,
  onGoToExamBooking,
}: {
  token: string;
  onGoToExamBooking: () => void;
}) {
  // Two tabs: the finder (default — check centers for an occupation,
  // city and date) and the static center list the admin publishes.
  // The finder lives inside this Takamol Center page, not as a
  // separate menu page.
  const [tab, setTab] = useState<"finder" | "list">("finder");

  const centers = useQuery({
    queryKey: ["centers", token],
    queryFn: () => api.listCenters({ token }),
  });

  return (
    <div>
      <PageTitle sub="Takamol test centers you can book work against.">
        Takamol Center
      </PageTitle>
      <div className="mb-5 flex gap-2">
        <button
          type="button"
          onClick={() => setTab("finder")}
          className={
            tab === "finder"
              ? "rounded-full bg-[#0b2a5b] px-4 py-2 text-[14px] font-extrabold text-white shadow-sm"
              : "rounded-full border border-[var(--border)] bg-white px-4 py-2 text-[14px] font-extrabold text-[var(--text)]"
          }
        >
          Find Exam Center
        </button>
        <button
          type="button"
          onClick={() => setTab("list")}
          className={
            tab === "list"
              ? "rounded-full bg-[#0b2a5b] px-4 py-2 text-[14px] font-extrabold text-white shadow-sm"
              : "rounded-full border border-[var(--border)] bg-white px-4 py-2 text-[14px] font-extrabold text-[var(--text)]"
          }
        >
          Center List
        </button>
      </div>
      {tab === "finder" ? (
        <CenterFinderView
          token={token}
          embedded
          onGoToExamBooking={onGoToExamBooking}
        />
      ) : (
        <>
      {centers.isPending ? (
        <p className="font-semibold text-[var(--dim)]">Loading centers…</p>
      ) : (centers.data?.centers.length ?? 0) === 0 ? (
        <EmptyState
          text="No centers yet. Centre sessions load inside Exam Booking from occupation + city."
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {centers.data?.centers.map((c) => (
            <article
              key={c.id}
              className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="flex items-center gap-2 text-[17px] font-black text-[var(--text)]">
                  <Building2 size={18} className="shrink-0 text-[var(--accent)]" />
                  {c.name}
                </h3>
                <StatusPill status={c.active ? "active" : "closed"} />
              </div>
              {c.city ? (
                <p className="mt-1.5 text-sm font-bold text-[var(--dim)]">{c.city}</p>
              ) : null}
              {c.address ? (
                <p className="text-sm font-semibold text-[var(--dim)]">{c.address}</p>
              ) : null}
            </article>
          ))}
        </div>
      )}
        </>
      )}
    </div>
  );
}

// ---------- price list ----------

function priceServiceIcon(service: string) {
  const name = service.toLowerCase();
  const cls = "h-5 w-5";
  if (name.includes("reservation")) return <CalendarCheck className={cls} />;
  if (name.includes("registration")) return <UserPlus className={cls} />;
  if (name.includes("ocr") || name.includes("passport")) return <ScanSearch className={cls} />;
  if (name.includes("auto payment") || name.includes("card")) return <CreditCard className={cls} />;
  if (name.includes("marksheet") || name.includes("result")) return <FileText className={cls} />;
  if (name.includes("certificate")) return <Award className={cls} />;
  if (name.includes("apppayment") || name.includes("app payment")) return <Smartphone className={cls} />;
  if (name.includes("failed")) return <AlertTriangle className={cls} />;
  if (name.includes("reset")) return <RotateCcw className={cls} />;
  if (name.includes("takamol") || name.includes("work")) return <Briefcase className={cls} />;
  return <Tags className={cls} />;
}

function PricesView({ token, manage }: { token: string; manage: boolean }) {
  const queryClient = useQueryClient();
  const [service, setService] = useState("");
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [editing, setEditing] = useState<PriceService | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<PriceFilter>("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [showDetails, setShowDetails] = useState(false);

  const prices = useQuery({
    queryKey: ["prices", token],
    queryFn: () => api.listPrices({ token }),
  });
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: ["prices"] });

  const save = useMutation({
    mutationFn: async () => {
      const amount = Number(price);
      // Editing a catalogue-only service saves an admin row that then
      // overrides the catalogue price/note (mergePriceServices).
      return editing?.dbId
        ? await api.updatePrice({ token, id: editing.dbId, service, price: amount, note, enabled })
        : await api.addPrice({ token, service, price: amount, note, enabled });
    },
    onSuccess: () => {
      setEditing(null);
      setService("");
      setPrice("");
      setNote("");
      setEnabled(true);
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });
  const toggleEnabled = useMutation({
    mutationFn: async (item: PriceService) =>
      await api.setPriceEnabled({
        token,
        service: item.service,
        price: item.price,
        note: item.note,
        enabled: item.status === "disabled",
      }),
    onSuccess: (_data, item) => {
      if (item.status !== "disabled") setSelected((prev) => prev.filter((key) => key !== item.key));
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });
  const del = useMutation({
    mutationFn: async (id: number) => await api.deletePrice({ token, id }),
    onSuccess: refresh,
  });

  const services = mergePriceServices(prices.data?.items ?? []);
  const visible = filterPriceServices(services, filter, search);
  const total = priceTotal(services, selected);
  const selectedServices = services.filter(
    (s) => selected.includes(s.key) && s.status === "available",
  );
  const toggleSelected = (item: PriceService) => {
    if (item.status !== "available") return;
    setSelected((prev) =>
      prev.includes(item.key) ? prev.filter((k) => k !== item.key) : [...prev, item.key],
    );
  };

  return (
    <div className="pb-28">
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-xl font-black tracking-tight text-[#0b2a5b]">
          VEO <span className="text-[#0ea5e9]">GLOBAL</span>
        </p>
        <button
          type="button"
          className="inline-flex items-center gap-2 rounded-full bg-[#0b2a5b] px-5 py-2.5 text-sm font-extrabold text-white shadow-[0_8px_20px_rgba(11,42,91,0.25)] transition hover:bg-[#0a1f45]"
        >
          <span className="h-2 w-2 rounded-full bg-[#0ea5e9]" />
          Contact Us
        </button>
      </div>

      <section className="rounded-[28px] bg-[#e3f0fb] px-5 py-10 text-center sm:px-10 sm:py-14">
        <h2 className="mx-auto max-w-2xl text-4xl font-black leading-[1.08] tracking-tight text-[#0b2a5b] sm:text-6xl">
          Find your service. <span className="text-[#0284c7]">See the price.</span>
        </h2>
        <p className="mx-auto mt-4 max-w-md text-[15px] font-semibold leading-relaxed text-[#33506e]">
          Search the VEO GLOBAL price list and add services to get your total.
        </p>
        <label className="relative mx-auto mt-7 block max-w-xl">
          <Search className="pointer-events-none absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-[#7d97b5]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search a service, e.g. Certificate"
            className="w-full rounded-full border-2 border-[#0b2a5b] bg-white py-3.5 pl-12 pr-5 text-[15px] font-semibold text-[#0b2a5b] outline-none placeholder:text-[#8aa3bd] focus:ring-4 focus:ring-[#0ea5e9]/25"
          />
        </label>
      </section>

      {manage ? (
        <form
          className="mt-5 rounded-3xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
          onSubmit={(ev) => {
            ev.preventDefault();
            setError(null);
            if (service.trim().length < 2) {
              setError("Enter the service name.");
              return;
            }
            if (!/^\d+$/.test(price.trim())) {
              setError("Enter the price in BDT (numbers only).");
              return;
            }
            save.mutate();
          }}
        >
          <h3 className="mb-3 text-base font-black">
            {editing ? "Edit Price Item" : "Manage Price List — Add Price Item"}
          </h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Service">
              <input
                {...FIELDS.addPrice.service}
                className={inputCls}
                value={service}
                onChange={(e) => setService(e.target.value)}
                placeholder="e.g. SVP Registration"
              />
            </Field>
            <Field label="Price (BDT)">
              <input
                {...FIELDS.addPrice.price}
                className={inputCls}
                inputMode="numeric"
                value={price}
                onChange={(e) => setPrice(e.target.value.replace(/[^\d]/g, ""))}
                placeholder="0"
              />
            </Field>
            <Field label="Note (optional)">
              <input
                {...FIELDS.addPrice.note}
                className={inputCls}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Enabled / Disabled / Choice Work Free"
              />
            </Field>
          </div>
          <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl bg-[#f4f8fc] px-4 py-3">
            <span className="text-sm font-extrabold text-[#0b2a5b]">Service status</span>
            <button
              type="button"
              aria-pressed={enabled}
              onClick={() => setEnabled((value) => !value)}
              className={enabled ? "rounded-full bg-[#16a34a] px-5 py-2 text-sm font-extrabold text-white" : "rounded-full bg-[#dc2626] px-5 py-2 text-sm font-extrabold text-white"}
            >
              {enabled ? "Enabled" : "Disabled"}
            </button>
          </div>
          <div className="mt-3 flex gap-2">
            <PrimaryButton disabled={save.isPending}>
              {editing ? "Save Changes" : "Add Item"}
            </PrimaryButton>
            {editing ? (
              <GhostButton
                onClick={() => {
                  setEditing(null);
                  setService("");
                  setPrice("");
                  setNote("");
                  setEnabled(true);
                }}
              >
                Cancel
              </GhostButton>
            ) : null}
          </div>
          <div className="mt-2">
            <FormError message={error} />
          </div>
        </form>
      ) : null}

      <div className="mt-7 flex flex-wrap justify-center gap-2.5">
        {(
          [
            ["all", "All services"],
            ["available", "Available"],
            ["disabled", "Disabled"],
          ] as [PriceFilter, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={
              filter === key
                ? "rounded-full bg-[#0b2a5b] px-6 py-2.5 text-sm font-extrabold text-white shadow-[0_8px_20px_rgba(11,42,91,0.25)]"
                : "rounded-full border-2 border-[#0b2a5b] bg-white px-6 py-2.5 text-sm font-extrabold text-[#0b2a5b] transition hover:bg-[#e3f0fb]"
            }
          >
            {label}
          </button>
        ))}
      </div>

      {prices.isPending ? (
        <p className="mt-8 text-center font-semibold text-[var(--dim)]">Loading price list…</p>
      ) : visible.length === 0 ? (
        <div className="mt-8">
          <EmptyState text="No service matches your search." />
        </div>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {visible.map((item) => {
            const disabled = item.status === "disabled";
            const isSelected = selected.includes(item.key);
            return (
              <article
                key={item.key}
                className={
                  disabled
                    ? "rounded-3xl border-2 border-dashed border-[#c7d7ea] bg-[#f4f8fc] p-5"
                    : `rounded-3xl border-2 bg-white p-5 shadow-[0_2px_10px_rgba(11,42,91,0.06)] transition ${
                        isSelected ? "border-[#0ea5e9] ring-4 ring-[#0ea5e9]/15" : "border-[#d7e5f3]"
                      }`
                }
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="grid h-11 w-11 place-items-center rounded-2xl bg-[#0b2a5b] text-[#38bdf8]">
                    {priceServiceIcon(item.service)}
                  </span>
                  {item.badge ? (
                    <span
                      className={
                        disabled
                          ? "rounded-full bg-[#fee2e2] px-2.5 py-1 text-[11px] font-extrabold text-[#dc2626]"
                          : item.badge === "Enabled"
                            ? "rounded-full bg-[#dcfce7] px-2.5 py-1 text-[11px] font-extrabold text-[#16a34a]"
                            : "rounded-full bg-[#e0f2fe] px-2.5 py-1 text-[11px] font-extrabold text-[#0284c7]"
                      }
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </div>
                <h3 className="mt-4 text-[17px] font-extrabold text-[#0b2a5b]">{item.service}</h3>
                <p className="mt-2 text-[34px] font-black leading-none tracking-tight text-[#0b2a5b]">
                  {item.price === 0 ? "Free" : taka(item.price)}
                </p>
                {disabled ? (
                  <button
                    type="button"
                    disabled
                    className="mt-5 w-full cursor-not-allowed rounded-full bg-[#e8eef5] py-3 text-sm font-extrabold text-[#7d97b5]"
                  >
                    Unavailable
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => toggleSelected(item)}
                    className={
                      isSelected
                        ? "mt-5 w-full rounded-full bg-[#0b2a5b] py-3 text-sm font-extrabold text-white transition hover:bg-[#0a1f45]"
                        : "mt-5 w-full rounded-full bg-[#0ea5e9] py-3 text-sm font-extrabold text-white transition hover:bg-[#0284c7]"
                    }
                  >
                    {isSelected ? "✓ Added — tap to remove" : "+ Add to total"}
                  </button>
                )}
                {manage ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <GhostButton
                      onClick={() => {
                        setEditing(item);
                        setService(item.service);
                        setPrice(String(item.price));
                        setNote(item.note);
                        setEnabled(item.status === "available");
                      }}
                    >
                      Edit
                    </GhostButton>
                    <button
                      type="button"
                      disabled={toggleEnabled.isPending}
                      aria-pressed={!disabled}
                      onClick={() => toggleEnabled.mutate(item)}
                      className={disabled ? "rounded-full bg-[#16a34a] px-4 py-2 text-sm font-extrabold text-white disabled:opacity-60" : "rounded-full bg-[#dc2626] px-4 py-2 text-sm font-extrabold text-white disabled:opacity-60"}
                    >
                      {disabled ? "Enable" : "Disable"}
                    </button>
                    {item.dbId ? (
                      <GhostButton danger onClick={() => del.mutate(item.dbId as number)}>
                        Delete
                      </GhostButton>
                    ) : null}
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}

      <div className="veo-price-total-bar fixed z-40 mx-auto max-w-5xl rounded-[22px] bg-[#0b2a5b] px-5 py-3.5 text-white shadow-[0_18px_40px_rgba(11,42,91,0.35)]">
        {showDetails && selectedServices.length > 0 ? (
          <ul className="mb-3 space-y-1.5 border-b border-white/15 pb-3 text-sm font-semibold">
            {selectedServices.map((s) => (
              <li key={s.key} className="flex items-center justify-between gap-3">
                <span>{s.service}</span>
                <span className="font-extrabold">{s.price === 0 ? "Free" : taka(s.price)}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold text-[#bcd6f2]">
            {selectedServices.length === 0
              ? "Add a service · Total"
              : `${selectedServices.length} service${selectedServices.length === 1 ? "" : "s"} · Total`}{" "}
            <span className="ml-1 align-middle text-[26px] font-black text-[#38bdf8]">
              {taka(total)}
            </span>
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setShowDetails((v) => !v)}
              className="rounded-full bg-white px-5 py-2.5 text-sm font-extrabold text-[#0b2a5b] transition hover:bg-[#e3f0fb]"
            >
              Details
            </button>
            <button
              type="button"
              onClick={() => {
                setSelected([]);
                setShowDetails(false);
              }}
              className="rounded-full border border-white/40 px-5 py-2.5 text-sm font-extrabold text-white transition hover:bg-white/10"
            >
              Clear
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- tutorial ----------

type TutorialRow = ApiResponse<typeof api, "listTutorials">["tutorials"][number];

function TutorialView({ token }: { token: string }) {
  const published = useQuery({
    queryKey: ["tutorials", token],
    queryFn: () => api.listTutorials({ token }),
  });
  const adminTutorials = published.data?.tutorials ?? [];
  const steps = [
    {
      title: "1. Top up your balance",
      body: "Go to Payments Request, send money by bKash / Nagad / bank, and submit the amount with the transaction ID. Once the admin approves it, the money lands in your Balance on the dashboard.",
    },
    {
      title: "2. Add a candidate in Exam Booking",
      body: "Open Exam Booking and sign in to a candidate's Qiwa SVP account — email + password, reCAPTCHA, then the 6-digit code. Accounts you sign in with show up in the candidate list below the login; press Booking on a candidate to book for them.",
    },
    {
      title: "3. Register a candidate for SVP",
      body: "Open SVP Registration and enter the candidate's passport details. The system prepares the candidate email from the passport number. When the work is done, the registration moves to Ready and then Completed with a Confirmation ID.",
    },
    {
      title: "4. Take Choice Works",
      body: "Choice Works are extra jobs published by the admin. Claim a slot, finish the job, then mark it complete — the work rate is billed to your account and your dashboard Rate card shows your last work.",
    },
    {
      title: "5. Set up SVP Auto Payment",
      body: "In Card Management, save your Visa / MasterCard (only the last 4 digits are kept) and switch Auto Payment on so SVP fees can be charged automatically.",
    },
    {
      title: "6. Track everything",
      body: "Transaction Report shows every taka in and out, Bill Report shows only bills, and My Logs shows only successful payment and slip bookings.",
    },
  ];
  return (
    <div>
      <PageTitle sub="How this dashboard works, step by step.">Tutorial</PageTitle>
      {adminTutorials.length > 0 ? (
        <section className="mb-6">
          <h3 className="mb-3 text-base font-black text-[var(--text)]">
            Tutorials from the admin
          </h3>
          <div className="grid gap-4 md:grid-cols-2">
            {adminTutorials.map((t) => (
              <article
                key={t.id}
                className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
              >
                <h4 className="flex items-center gap-2 text-[17px] font-black text-[var(--text)]">
                  <PlayCircle size={19} className="shrink-0 text-[#0ea5e9]" />
                  {t.title}
                </h4>
                {t.body ? (
                  <p className="mt-2 whitespace-pre-line text-[15px] font-semibold leading-relaxed text-[var(--dim)]">
                    {t.body}
                  </p>
                ) : null}
                {t.link ? (
                  <a
                    href={t.link}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-block rounded-full bg-[var(--accent-soft)] px-3 py-1.5 text-[13px] font-extrabold text-[var(--accent)]"
                  >
                    Open tutorial link
                  </a>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}
      <h3 className="mb-3 text-base font-black text-[var(--text)]">
        Getting started guide
      </h3>
      <div className="grid gap-4 md:grid-cols-2">
        {steps.map((s) => (
          <article
            key={s.title}
            className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
          >
            <h3 className="flex items-center gap-2 text-[17px] font-black text-[var(--text)]">
              <PlayCircle size={19} className="shrink-0 text-[var(--accent)]" />
              {s.title}
            </h3>
            <p className="mt-2 text-[15px] font-semibold leading-relaxed text-[var(--dim)]">
              {s.body}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}

// ---------- tutorials admin (Admin Panel) ----------

function TutorialsAdmin({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [link, setLink] = useState("");
  const [editing, setEditing] = useState<TutorialRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const tutorials = useQuery({
    queryKey: ["tutorials", token],
    queryFn: () => api.listTutorials({ token }),
  });
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: ["tutorials"] });

  const save = useMutation({
    mutationFn: async () =>
      editing
        ? await api.updateTutorial({ token, id: editing.id, title, body, link })
        : await api.addTutorial({ token, title, body, link }),
    onSuccess: () => {
      setOk(editing ? "Tutorial updated." : "Tutorial published — agents can see it now.");
      setEditing(null);
      setTitle("");
      setBody("");
      setLink("");
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });
  const del = useMutation({
    mutationFn: async (id: number) => await api.deleteTutorial({ token, id }),
    onSuccess: refresh,
  });

  return (
    <div>
      <PageTitle sub="Admin Panel — add tutorials here and they appear on the Tutorial page of every agent.">
        Manage Tutorials
      </PageTitle>
      <form
        className="mb-5 rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
        onSubmit={(ev) => {
          ev.preventDefault();
          setError(null);
          setOk(null);
          if (title.trim().length < 2) {
            setError("Enter the tutorial title.");
            return;
          }
          if (link.trim() && !/^https?:\/\//i.test(link.trim())) {
            setError("The link must start with http:// or https://");
            return;
          }
          save.mutate();
        }}
      >
        <h3 className="mb-3 text-base font-black">
          {editing ? "Edit Tutorial" : "Add Tutorial"}
        </h3>
        <div className="grid gap-3">
          <Field label="Title">
            <input
              {...FIELDS.addTutorial.title}
              className={inputCls}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. How to submit a Takamol entry"
            />
          </Field>
          <Field label="Details">
            <textarea
              {...FIELDS.addTutorial.body}
              className={`${inputCls} min-h-24`}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write the steps the agent should follow…"
            />
          </Field>
          <Field label="Video / page link (optional)">
            <input
              {...FIELDS.addTutorial.link}
              className={inputCls}
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://…"
            />
          </Field>
        </div>
        <div className="mt-3 flex gap-2">
          <PrimaryButton disabled={save.isPending}>
            {editing ? "Save Changes" : "Publish Tutorial"}
          </PrimaryButton>
          {editing ? (
            <GhostButton
              onClick={() => {
                setEditing(null);
                setTitle("");
                setBody("");
                setLink("");
              }}
            >
              Cancel
            </GhostButton>
          ) : null}
        </div>
        <div className="mt-2 space-y-2">
          <FormError message={cleanBookingUiMessage(error)} />
          <FormOk message={cleanBookingUiMessage(ok)} />
        </div>
      </form>

      {tutorials.isPending ? (
        <p className="font-semibold text-[var(--dim)]">Loading tutorials…</p>
      ) : (tutorials.data?.tutorials.length ?? 0) === 0 ? (
        <EmptyState text="No tutorials published yet. Add the first one with the form above." />
      ) : (
        <div className="space-y-3">
          {tutorials.data?.tutorials.map((t) => (
            <article
              key={t.id}
              className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
            >
              <h3 className="flex items-center gap-2 text-[16px] font-black">
                <PlayCircle size={18} className="shrink-0 text-[var(--accent)]" />
                {t.title}
              </h3>
              {t.body ? (
                <p className="mt-1 whitespace-pre-line text-sm font-semibold text-[var(--dim)]">
                  {t.body}
                </p>
              ) : null}
              {t.link ? (
                <p className="mt-1 truncate text-sm font-bold text-[var(--accent)]">
                  {t.link}
                </p>
              ) : null}
              <div className="mt-2 flex gap-2">
                <GhostButton
                  onClick={() => {
                    setEditing(t);
                    setTitle(t.title);
                    setBody(t.body);
                    setLink(t.link);
                  }}
                >
                  Edit
                </GhostButton>
                <GhostButton danger onClick={() => del.mutate(t.id)}>
                  Delete
                </GhostButton>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- qiwa login clone (inside Exam Booking) ----------
//
// Clone of the real Qiwa SVP labour login flow, verified live 2026-12-05:
// Email + Password -> 6-digit email OTP -> candidate list / booking direct (no
// reCAPTCHA box on VEO — Google only allows Qiwa's key on Qiwa's own
// domain; if Qiwa demands the check, a one-line error at that moment
// points to "Send OTP via Qiwa" on the real site). Sign in really
// triggers the OTP: it calls
// Qiwa's own API (POST /sessions/login) through the server, which sends
// the code to the email and returns a pending token kept server-side.
// The OTP step only appears when the API says a code was sent; a wrong
// email/password (401) shows an error and no OTP step.

function QiwaLoginPanel({
  token,
  rebootTarget,
  onLoginSuccess,
  onCredentialsChanged,
}: {
  token: string;
  // Set by the candidate list's Reboot button: the panel calls
  // paccoQiwaReboot for this saved credential and opens its OTP step.
  rebootTarget?: { credentialId: number; email: string; at: number } | null;
  onLoginSuccess?: (a: {
    email: string;
    name: string;
    savedOnServer?: boolean;
  }) => void;
  onCredentialsChanged?: () => void;
  // Login hole candidate list e add — direct booking na.
  onStartBooking?: (credentialId: number | null, email: string) => void;
}) {
  const [step, setStep] = useState<"login" | "otp">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Qiwa candidate id/pass must never auto-fill. Fields start empty
  // on every mount and stay read-only until the operator taps one,
  // which discourages browser/password-manager autofill while
  // keeping manual typing, the eye toggle and OTP buttons intact.
  // Unlock synchronously on pointerdown/touchstart (before focus)
  // and clear readOnly on the DOM node itself: unlocking only in
  // onFocus made mobile keyboards open late/not at all on first tap.
  const [autofillLocked, setAutofillLocked] = useState(true);
  const unlockAutofill = (el: HTMLInputElement) => {
    el.readOnly = false;
    setAutofillLocked(false);
  };
  const [showPassword, setShowPassword] = useState(false);
  const [otp, setOtp] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(120);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Manual-OTP fallback: true when the SVP API answered 401 for a real
  // Qiwa labor account (it is not an SVP-panel account, so the API cannot
  // send its code). The operator then gets the code from the real Qiwa
  // site and enters it here — the code is verified against Qiwa for real
  // (paccoQiwaManualOtp) and the credential saved on success.
  const [apiRejected, setApiRejected] = useState(false);
  const [manualOtp, setManualOtp] = useState(false);
  // Real Qiwa API: true when the OTP step was opened by Qiwa's own API
  // (POST /sessions/login) instead of the SVP panel API. The code is
  // then verified with POST /sessions/otp and resent with
  // POST /sessions/resend_otp.
  const [realLogin, setRealLogin] = useState(false);
  // Pacco login: true when the OTP step was opened by the Pacco login
  // system (paccoQiwaLogin / paccoQiwaReboot — POST /sessions/login with
  // no fe_app and no recaptcha_response, exactly like Pacco). The code
  // is then verified with paccoQiwaOtp, which saves the credential
  // (token + encrypted password) on the server.
  const [paccoLogin, setPaccoLogin] = useState(false);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);

  const displayName =
    (email.split("@")[0] ?? "")
      .replace(/[._-]+/g, " ")
      .trim()
      .toUpperCase() || "LABOR";

  // Login success: no dashboard, no direct booking page — candidate
  // list e add hobe, okhan theke Booking click kore booking.
  const finishLogin = (_credentialId: number | null) => {
    setStep("login");
    setEmail("");
    setPassword("");
    setAutofillLocked(true);
    setOtp("");
    setError(null);
    setLoginNotice(
      "Login hoiche — candidate niche list e add hoiche, Booking button theke booking koro.",
    );
  };

  // Reboot from the candidate list: the server asks Qiwa for a fresh
  // code for the saved credential (decrypted password, POST
  // /sessions/login), then the OTP step opens in Pacco mode.
  useEffect(() => {
    if (!rebootTarget) return;
    let cancelled = false;
    setBusy(true);
    setError(null);
    void api
      .paccoQiwaReboot({ token, credentialId: rebootTarget.credentialId })
      .then((r) => {
        if (cancelled) return;
        if (!r.otpSent) {
          setError(r.message);
          return;
        }
        setEmail(rebootTarget.email);
        setPassword("");
            setPaccoLogin(true);
        setRealLogin(false);
        setManualOtp(false);
        setApiRejected(false);
        setOtp("");
        setSecondsLeft(120);
        setResendCooldown(0);
        setStep("otp");
      })
      .catch((e) => {
        if (!cancelled)
          setError(
            e instanceof Error
              ? e.message
              : "Could not reach the server. Try again.",
          );
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rebootTarget?.at]);

  // Wake the SVP API while the operator is still typing, so Sign in
  // does not pay the free-tier cold start. Silent on failure.
  useEffect(() => {
    void api.qiwaSvpWarmUp({ token }).catch(() => undefined);
    // Warm up once when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (step !== "otp" || secondsLeft <= 0) return;
    const t = setInterval(
      () => setSecondsLeft((s) => Math.max(0, s - 1)),
      1000,
    );
    return () => clearInterval(t);
  }, [step, secondsLeft]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = setInterval(
      () => setResendCooldown((s) => Math.max(0, s - 1)),
      1000,
    );
    return () => clearInterval(t);
  }, [resendCooldown]);

  const mmss = (s: number) =>
    `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  // Real SVPI login FIRST, exactly like the main SVPI site: the same
  // id/pass the candidate signed up with on the real site
  // (qiwaRealLogin, POST /sessions/login, fe_app: "legislator") is the
  // step that sends the OTP. No captcha token is sent (the check
  // cannot run on VEO). The OTP step only appears when a code was
  // sent. A 401 here does NOT stop the chain — a real SVPI labor account
  // is tried next through the Pacco login, then the SVP panel API. Only
  // when every path has failed is the "wrong email or password" error
  // shown, saying which logins were checked. If Qiwa demands a
  // reCAPTCHA (for example the token was rejected), the operator is told
  // to get the code from the real Qiwa site instead.
  const requestOtp = async (): Promise<boolean> => {
    try {
      const real = await api.qiwaRealLogin({
        token,
        email: email.trim(),
        password,
      });
      if (real.otpSent) {
        setRealLogin(true);
        setPaccoLogin(false);
        setApiRejected(false);
        return true;
      }
      if (real.recaptchaRequired) {
        setRealLogin(false);
        setPaccoLogin(false);
        setError(real.message);
        setApiRejected(true);
        return false;
      }
      // Real SVPI login did not send a code — try the Pacco login
      // (POST /sessions/login Pacco's way: no fe_app, no
      // recaptcha_response). A 401 here does not stop the chain either.
      const pacco = await api.paccoQiwaLogin({
        token,
        email: email.trim(),
        password,
      });
      if (pacco.otpSent) {
        setPaccoLogin(true);
        setRealLogin(false);
        setApiRejected(false);
        return true;
      }
      // Pacco did not send a code either — try the SVP panel API as
      // the last fallback.
      const r = await api.qiwaSvpLogin({
        token,
        email: email.trim(),
        password,
      });
      if (r.otpSent) {
        setRealLogin(false);
        setPaccoLogin(false);
        setApiRejected(false);
        return true;
      }
      // Every login path failed — only now say the login was not
      // accepted, and say which logins were checked. A 401 does not
      // always mean the credentials are wrong: the SVP panel API only
      // knows SVP-panel accounts, so a real Qiwa labor account gets a
      // 401 even though it logs in fine on the real Qiwa site. Offer
      // the manual-OTP fallback instead of leaving the operator stuck.
      if (r.status === 401) {
        setError(
          "Qiwa did not accept this login — the real SVPI login, the Pacco login and the panel login were all checked. Get the code from the real Qiwa site, then enter it here.",
        );
      } else {
        setError(r.message);
      }
      setApiRejected(r.status === 401);
      // The "Send OTP via Qiwa" / "I already have the code" buttons
      // are always visible under the login form, so the operator is
      // never stuck with the API's generic error text and no way
      // forward — no special handling is needed for a 5xx here.
      return false;
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not reach the server. Try again, or use Send OTP via Qiwa below.",
      );
      return false;
    }
  };

  // Manual-OTP fallback: open the OTP step without a pending SVP token.
  // The operator already has a code from the real Qiwa site.
  const openManualOtp = () => {
    // The code is verified together with the password
    // (paccoQiwaManualOtp) — opening the step with an empty password
    // used to fail with a raw validation error. Ask for it first, in
    // plain words.
    if (password.length === 0) {
      setError(
        "Please enter your Qiwa password first — the code can only be checked together with the password.",
      );
      return;
    }
    setOtp("");
    setSecondsLeft(120);
    setResendCooldown(0);
    setManualOtp(true);
    setRealLogin(false);
    setError(null);
    setStep("otp");
  };

  const signIn = async (ev: FormEvent) => {
    ev.preventDefault();
    setError(null);
    setApiRejected(false);
    setManualOtp(false);
    setRealLogin(false);
    setPaccoLogin(false);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError("Enter the candidate's Qiwa email address.");
      return;
    }
    if (password.length < 6) {
      setError("Enter the candidate's Qiwa password.");
      return;
    }
    // Sign in tries without a captcha token (the check cannot run on
    // VEO); if Qiwa demands it, the server's one-line error says so
    // and "Send OTP via Qiwa" below gets the code from the real site.
    setBusy(true);
    try {
      const sent = await requestOtp();
      if (!sent) return;
      setOtp("");
      setSecondsLeft(120);
      setResendCooldown(0);
      setStep("otp");
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = async (ev: FormEvent) => {
    ev.preventDefault();
    setError(null);
    if (!/^\d{6}$/.test(otp.trim())) {
      setError("Enter the 6-digit code sent to the email above.");
      return;
    }
    if (secondsLeft <= 0) {
      setError("The code expired. Ask for a new code with Resend code.");
      return;
    }
    // Manual-OTP fallback: the code came from the real Qiwa site. It
    // is now verified against Qiwa for real (paccoQiwaManualOtp) and
    // the credential is saved on success — the old code accepted ANY
    // 6-digit code here without calling the server at all, so the
    // candidate list stayed empty and booking could not start. A wrong
    // code stays on this step with Qiwa's real error.
    if (manualOtp && password.length === 0) {
      setError(
        "Please enter your Qiwa password first — the code can only be checked together with the password.",
      );
      return;
    }
    if (manualOtp) {
      setBusy(true);
      try {
        const r = await api.paccoQiwaManualOtp({
          token,
          email: email.trim(),
          password,
          otp: otp.trim(),
        });
        if (!r.loggedIn) {
          setError(r.message);
          return;
        }
        onLoginSuccess?.({
          email: email.trim(),
          name: r.name || displayName,
          savedOnServer: true,
        });
        onCredentialsChanged?.();
        setPaccoLogin(true);
        setManualOtp(false);
        finishLogin(r.credentialId);
      } catch (e) {
        setError(
          e instanceof Error
            ? e.message
            : "Could not reach the server. Try again.",
        );
      } finally {
        setBusy(false);
      }
      return;
    }
    // Pacco login in progress: verify the code with paccoQiwaOtp
    // (POST /sessions/otp, Pacco's way). On success the credential is
    // saved on the server and the real name + passport from Qiwa's
    // profile replace the values guessed from the email.
    if (paccoLogin) {
      setBusy(true);
      try {
        const r = await api.paccoQiwaOtp({
          token,
          email: email.trim(),
          otp: otp.trim(),
        });
        if (!r.loggedIn) {
          setError(r.message);
          return;
        }
        onLoginSuccess?.({
          email: email.trim(),
          name: r.name || displayName,
          savedOnServer: true,
        });
        onCredentialsChanged?.();
        finishLogin(r.credentialId);
      } catch (e) {
        setError(
          e instanceof Error
            ? e.message
            : "Could not reach the server. Try again.",
        );
      } finally {
        setBusy(false);
      }
      return;
    }
    setBusy(true);
    try {
      // Real Qiwa login in progress: verify the code with Qiwa's own
      // API (POST /sessions/otp). The server now saves the credential
      // as well (qiwaRealOtp), so the account appears in the Labor
      // Listing and can be used for booking. SVP-panel login: verify
      // with the SVP server instead — its token is not a PACC token,
      // so it stays a local manual entry, honestly labelled.
      if (realLogin) {
        const r = await api.qiwaRealOtp({
          token,
          email: email.trim(),
          otp: otp.trim(),
        });
        if (!r.loggedIn) {
          setError(r.message);
          return;
        }
        onLoginSuccess?.({
          email: email.trim(),
          name: r.name || displayName,
          savedOnServer: true,
        });
        onCredentialsChanged?.();
        finishLogin(r.credentialId);
        return;
      }
      const r = await api.qiwaSvpOtp({
        token,
        email: email.trim(),
        otp: otp.trim(),
      });
      if (!r.loggedIn) {
        setError(r.message);
        return;
      }
      onLoginSuccess?.({ email: email.trim(), name: displayName });
      finishLogin(null);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Could not reach the server. Try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  const openQiwaLogin = () => {
    window.open(QIWA_LOGIN_URL, "_blank", "noopener,noreferrer");
  };
  const openYopmail = () => {
    window.open(YOPMAIL_URL, "_blank", "noopener,noreferrer");
  };

  // Resend = a fresh code from whichever API opened the OTP step.
  // Real Qiwa login: POST /sessions/resend_otp through the server.
  // SVP-panel login: a fresh /svp-login through the server. (The
  // fallback "Send OTP via Qiwa" button does the same thing on the real
  // Qiwa site instead.)
  const resend = async () => {
    if (resendCooldown > 0 || busy) return;
    // Manual-OTP fallback: the SVP server cannot send a code for this
    // account, so Resend re-opens the real Qiwa login for a fresh code.
    if (manualOtp) {
      openQiwaLogin();
      setOtp("");
      setSecondsLeft(120);
      setResendCooldown(60);
      setError(null);
      return;
    }
    // Pacco login in progress: Pacco has no resend endpoint — a fresh
    // /sessions/login (requestOtp, real SVPI login first) sends a new
    // code.
    if (paccoLogin) {
      setBusy(true);
      try {
        const sent = await requestOtp();
        if (!sent) return;
        setOtp("");
        setSecondsLeft(120);
        setResendCooldown(60);
        setError(null);
      } finally {
        setBusy(false);
      }
      return;
    }
    // Real Qiwa login in progress: ask Qiwa for a new code directly.
    if (realLogin) {
      setBusy(true);
      try {
        const r = await api.qiwaRealResend({
          token,
          email: email.trim(),
          });
        if (!r.otpSent) {
          setError(r.message);
          return;
        }
        setOtp("");
        setSecondsLeft(120);
        setResendCooldown(60);
        setError(null);
      } finally {
        setBusy(false);
      }
      return;
    }
    setBusy(true);
    try {
      const sent = await requestOtp();
      if (!sent) return;
      setOtp("");
      setSecondsLeft(120);
      setResendCooldown(60);
      setError(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mb-5 rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-[18px] font-black text-[var(--accent)]">
            Qiwa Login — SVP
          </h3>
        </div>
        <span className="rounded-full bg-sky-100 px-2.5 py-1 text-xs font-extrabold text-sky-700">
          SVP International · role: labor
        </span>
      </div>

      {loginNotice ? (
        <p className="mt-4 rounded-xl bg-sky-50 px-3 py-2 text-sm font-bold text-[var(--accent)]">
          {loginNotice}
        </p>
      ) : null}
      {step === "login" ? (
        <form className="mt-4 space-y-3" onSubmit={signIn} autoComplete="off">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Email">
              <input
                type="email"
                name="qiwa-candidate-email"
                className={inputCls}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                readOnly={autofillLocked}
                onPointerDown={(e) => unlockAutofill(e.currentTarget)}
                onTouchStart={(e) => unlockAutofill(e.currentTarget)}
                onFocus={(e) => unlockAutofill(e.currentTarget)}
                data-lpignore="true"
                data-1p-ignore="true"
                data-bwignore="true"
                data-form-type="other"
              />
            </Field>
            <Field label="Password">
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  name="qiwa-candidate-password"
                  className={`${inputCls} pr-12`}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  readOnly={autofillLocked}
                  onPointerDown={(e) => unlockAutofill(e.currentTarget)}
                  onTouchStart={(e) => unlockAutofill(e.currentTarget)}
                  onFocus={(e) => unlockAutofill(e.currentTarget)}
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-bwignore="true"
                  data-form-type="other"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  title={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--dim)] hover:text-[var(--accent)]"
                >
                  {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <PrimaryButton disabled={busy}>
              {busy ? "Sending code…" : "Sign in"}
            </PrimaryButton>
          </div>
          {/* Always visible: the operator is never stuck on this form.
              "Send OTP via Qiwa" opens the real Qiwa login for a code
              from Qiwa itself; "I already have the code" opens the OTP
              step for a code the operator already got there. */}
          <div className="flex flex-wrap items-center gap-3">
            <PrimaryButton type="button" onClick={openQiwaLogin}>
              Send OTP via Qiwa
            </PrimaryButton>
            <GhostButton onClick={openManualOtp}>
              I already have the code
            </GhostButton>
            <GhostButton onClick={openYopmail}>
              <span className="inline-flex items-center gap-1.5">
                <Mail size={15} /> Open Yopmail inbox
              </span>
            </GhostButton>
          </div>
          <FormError message={error} />
          {apiRejected ? (
            <div className="rounded-xl bg-sky-50 px-3 py-3">
              <p className="text-sm font-bold text-[var(--accent)]">
                Qiwa did not accept this login here — the real SVPI login
                and the panel login were both checked. This account may
                still log in on the real Qiwa site, so get the code from
                there, then enter it here.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <PrimaryButton type="button" onClick={openQiwaLogin}>
                  Get the code from the real Qiwa site
                </PrimaryButton>
                <GhostButton onClick={openManualOtp}>
                  I already have the code
                </GhostButton>
              </div>
            </div>
          ) : null}
        </form>
      ) : null}

      {step === "otp" ? (
        <form className="mt-4 space-y-3" onSubmit={verifyOtp}>
          <div className="flex items-center gap-2 text-[15px] font-extrabold text-[var(--text)]">
            <KeyRound size={18} className="text-[#0ea5e9]" />
            Please enter the verification code sent to {email.trim()}
          </div>
          <p className="text-sm font-semibold text-[var(--dim)]">
            Code expires in{" "}
            <span className="font-black text-[var(--accent)]">
              {mmss(secondsLeft)}
            </span>
            {secondsLeft <= 0 ? " — expired, ask for a new code below." : ""}
          </p>
          {manualOtp ? null : paccoLogin ? (
            <p className="rounded-xl bg-sky-50 px-3 py-2 text-sm font-bold text-[var(--accent)]">
              The code was sent to your email by Qiwa (Pacco login). Enter
              the 6-digit code here — when it checks out, this account is
              saved in the candidate list below with its token, so it can be
              rebooted later without the password.
            </p>
          ) : realLogin ? (
            <p className="rounded-xl bg-sky-50 px-3 py-2 text-sm font-bold text-[var(--accent)]">
              The code was sent to your email by the real Qiwa site. Enter
              the 6-digit code here — when it checks out, this account is
              saved in the candidate list below with its token. Or get a
              code from the real Qiwa site with the buttons below.
            </p>
          ) : (
            <p className="rounded-xl bg-sky-50 px-3 py-2 text-sm font-bold text-[var(--accent)]">
              The code was sent to your email by the SVP server. Enter the
              6-digit code here — or get a code from the real Qiwa site with
              the buttons below.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <PrimaryButton type="button" onClick={openQiwaLogin}>
              Send OTP via Qiwa
            </PrimaryButton>
            <GhostButton onClick={openYopmail}>
              <span className="inline-flex items-center gap-1.5">
                <Mail size={15} /> Open Yopmail inbox
              </span>
            </GhostButton>
          </div>
          <Field label="Verification code (6 digits)">
            <input
              className={`${inputCls} tracking-[0.4em]`}
              value={otp}
              onChange={(e) =>
                setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
              placeholder="••••••"
              inputMode="numeric"
              autoComplete="one-time-code"
            />
          </Field>
          <div className="flex flex-wrap items-center gap-3">
            <PrimaryButton disabled={busy}>
              {busy ? "Verifying…" : "Verify & sign in"}
            </PrimaryButton>
            <GhostButton onClick={resend}>
              {resendCooldown > 0
                ? `Resend code (${resendCooldown}s)`
                : "Resend code"}
            </GhostButton>
            <GhostButton onClick={() => { setStep("login"); setEmail(""); setPassword(""); setOtp(""); setAutofillLocked(true); }}>
              Back to login
            </GhostButton>
            {manualOtp ? (
              <GhostButton
                onClick={() => {
                  // Explicit opt-in only: continue WITHOUT the code
                  // being verified and WITHOUT saving the account.
                  // It appears as a manual candidate below and
                  // cannot be used for booking.
                  onLoginSuccess?.({
                    email: email.trim(),
                    name: displayName,
                  });
                  setStep("login");
                  setLoginNotice(
                    "Manual candidate niche list e ache — saved na bole booking hobe na, login kore save koro.",
                  );
                }}
              >
                Continue without saving
              </GhostButton>
            ) : null}
          </div>
          <FormError message={error} />
        </form>
      ) : null}

    </section>
  );
}

// ---------- candidate list (under the Exam Booking Qiwa login) ----------
//
// Saved Qiwa labor accounts for this agent, kept on the server
// (qiwa_credentials — Pacco Flow A): token + AES-GCM-encrypted password,
// status Active/Expired, Reboot for expired ones, live token check, and
// Delete. Each candidate row's Booking button opens the Exam Booking
// stepper for that candidate; Delete asks for confirmation first.
// Manual logins (code entered after a real Qiwa login, never verified
// by a server) still live in this browser's local storage and are shown
// underneath as "Manual" — they have no saved token, so Booking is
// disabled with the reason until the candidate is logged in and saved.
// Nothing is fabricated — with no saved login the list is empty.

type LaborAccount = {
  email: string;
  name: string;
  role: string;
  lastLogin: string;
};

type SavedCredential = {
  id: number;
  email: string;
  name: string;
  passportNo: string;
  phone: string;
  photoUrl: string;
  passportUrl: string;
  status: "Active" | "Expired";
  lastLoginAt: string | null;
  createdAt: string;
};

// Candidate photo from the Qiwa profile (personal_photo_url, stored on
// the saved credential at login). No photo / load failure -> clean
// initials avatar. Never an invented image.
function CandidateAvatar({
  name,
  photoUrl,
  onView,
}: {
  name: string;
  photoUrl: string;
  onView?: () => void;
}) {
  const [failed, setFailed] = useState(false);
  if (!photoUrl || failed) {
    return (
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0b2a5b] text-xs font-black text-white">
        {initial(name)}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={onView}
      title="View photo"
      className="shrink-0 overflow-hidden rounded-full ring-1 ring-[var(--border)]"
    >
      <img
        src={photoUrl}
        alt=""
        className="h-9 w-9 object-cover"
        loading="lazy"
        onError={() => setFailed(true)}
      />
    </button>
  );
}

// Passport shown as written text only (no copy thumbnail inline);
// clicking the number smoothly opens the passport image popup.
function CandidatePassportText({
  passportNo,
  passportUrl,
  onView,
}: {
  passportNo: string;
  passportUrl: string;
  onView: () => void;
}) {
  if (!passportUrl) {
    return <span>{passportNo || "—"}</span>;
  }
  return (
    <button
      type="button"
      onClick={onView}
      title="Passport click kore view koro"
      aria-label={`View passport ${passportNo || ""}`.trim()}
      className="rounded-full px-1 py-0.5 font-extrabold text-[#0b2a5b] underline decoration-[#0ea5e9] decoration-2 underline-offset-4 transition hover:bg-sky-50 hover:text-[#0ea5e9] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0ea5e9]/40"
    >
      {passportNo || "View passport"}
    </button>
  );
}

function LaborListing({
  credentials,
  manualAccounts,
  busyId,
  error,
  onBooking,
  onReboot,
  onDelete,
  onDeleteManual,
  onLogout,
  onCheck,
  onAutoRefresh,
}: {
  credentials: SavedCredential[];
  manualAccounts: LaborAccount[];
  busyId: number | null;
  error: string | null;
  onBooking: (credential: SavedCredential) => void;
  onReboot: (id: number, email: string) => void;
  onDelete: (id: number) => void;
  onDeleteManual: (email: string) => void;
  onLogout: (id: number) => void;
  onCheck: (id: number) => void;
  onAutoRefresh: (id: number) => void;
}) {
  const isDakbox = (email: string) =>
    email.toLowerCase().endsWith("@dakbox.net");
  // Delete is confirmed in a popup modal before anything is removed — the
  // existing credential delete flow only runs after Confirm delete.
  const [viewImage, setViewImage] = useState<{
    title: string;
    url: string;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<
    | { kind: "saved"; credential: SavedCredential }
    | { kind: "manual"; account: LaborAccount }
    | null
  >(null);
  return (
    <section className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]">
      <h3 className="text-[18px] font-black text-[var(--accent)]">
        Candidates
      </h3>
      {viewImage ? (
        <ListModal title={viewImage.title} onClose={() => setViewImage(null)}>
          <img
            src={viewImage.url}
            alt=""
            className="max-h-[70vh] w-full rounded-xl object-contain"
          />
        </ListModal>
      ) : null}
      {confirmDelete ? (
        <ListModal
          title={`Delete candidate ${
            confirmDelete.kind === "saved"
              ? confirmDelete.credential.name ||
                confirmDelete.credential.email
              : confirmDelete.account.name || confirmDelete.account.email
          }?`}
          onClose={() => setConfirmDelete(null)}
        >
          <p className="text-sm font-semibold text-[var(--text)]">
            {confirmDelete.kind === "saved"
              ? "This removes the saved Qiwa login (token and encrypted password) from VEO. The Qiwa account itself and any bookings already made on Qiwa are not deleted. Log the candidate in again above to add them back."
              : "This removes the manual entry from this browser only. The Qiwa account itself is not deleted."}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={
                confirmDelete.kind === "saved" &&
                busyId === confirmDelete.credential.id
              }
              onClick={() => {
                if (confirmDelete.kind === "saved") {
                  onDelete(confirmDelete.credential.id);
                } else {
                  onDeleteManual(confirmDelete.account.email);
                }
                setConfirmDelete(null);
              }}
              className="rounded-full bg-red-600 px-3 py-1.5 text-[13px] font-extrabold text-white transition hover:brightness-110 disabled:opacity-50"
            >
              Confirm delete
            </button>
            <GhostButton onClick={() => setConfirmDelete(null)}>
              Keep candidate
            </GhostButton>
          </div>
        </ListModal>
      ) : null}
      {credentials.length === 0 && manualAccounts.length === 0 ? (
        <div className="mt-3">
          <EmptyState text="No candidates yet — candidates appear here after a successful Qiwa login above." />
        </div>
      ) : (
        <>
          {credentials.length > 0 ? (
            <div className="mt-3 overflow-x-auto rounded-xl border border-[var(--border)]">
              <table className="w-full min-w-[940px] text-left text-sm">
                <colgroup>
                  <col className="w-[16%]" />
                  <col className="w-[19%]" />
                  <col className="w-[16%]" />
                  <col className="w-[10%]" />
                  <col className="w-[8%]" />
                  <col className="w-[31%]" />
                </colgroup>
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--dim)]">
                    {["Name", "Email", "Passport", "Last login", "Status", ""].map(
                      (h) => (
                        <th key={h} className="px-2.5 py-2 font-extrabold">
                          {h}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {credentials.map((c) => (
                    <tr
                      key={c.id}
                      className="border-b border-[var(--border)] last:border-0"
                    >
                      <td className="px-2.5 py-2">
                        <span className="flex items-center gap-2 font-extrabold text-[var(--text)]">
                          <CandidateAvatar
                            name={c.name || c.email}
                            photoUrl={c.photoUrl}
                            onView={() =>
                              setViewImage({
                                title: "Candidate photo",
                                url: c.photoUrl,
                              })
                            }
                          />
                          {c.name || "—"}
                        </span>
                      </td>
                      <td className="break-all px-2.5 py-2 font-semibold text-[var(--text)]">
                        {c.email}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 font-semibold text-[var(--dim)]">
                        <CandidatePassportText
                          passportNo={c.passportNo}
                          passportUrl={c.passportUrl}
                          onView={() =>
                            setViewImage({
                              title: "Passport",
                              url: c.passportUrl,
                            })
                          }
                        />
                      </td>
                      <td className="px-2.5 py-2 font-semibold text-[var(--dim)]">
                        {c.lastLoginAt ? fmtDate(c.lastLoginAt) : "—"}
                      </td>
                      <td className="px-2.5 py-2">
                        <span
                          className={
                            c.status === "Active"
                              ? "rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-extrabold text-emerald-700"
                              : "rounded-full bg-amber-100 px-2.5 py-1 text-xs font-extrabold text-amber-700"
                          }
                        >
                          {c.status}
                        </span>
                        {c.status !== "Active" ? (
                          <span className="mt-1 block text-[11px] font-bold text-[var(--dim)]">
                            Reboot to book
                          </span>
                        ) : null}
                      </td>
                      <td className="px-2.5 py-2 text-right">
                        <div className="flex flex-nowrap items-center justify-end gap-1 [&>button]:whitespace-nowrap [&>button]:px-3 [&>button]:py-1.5 [&>button]:text-[13px]">
                          <PrimaryButton
                            type="button"
                            disabled={c.status !== "Active" || busyId === c.id}
                            onClick={() => onBooking(c)}
                          >
                            Booking
                          </PrimaryButton>
                          {c.status === "Expired" ? (
                            <>
                              <GhostButton
                                disabled={busyId === c.id}
                                onClick={() => onReboot(c.id, c.email)}
                              >
                                Reboot
                              </GhostButton>
                              {isDakbox(c.email) ? (
                                <GhostButton
                                  disabled={busyId === c.id}
                                  onClick={() => onAutoRefresh(c.id)}
                                >
                                  Auto-refresh
                                </GhostButton>
                              ) : null}
                            </>
                          ) : (
                            <>
                              <GhostButton
                                disabled={busyId === c.id}
                                onClick={() => onCheck(c.id)}
                              >
                                Check token
                              </GhostButton>
                              <GhostButton
                                disabled={busyId === c.id}
                                onClick={() => onLogout(c.id)}
                              >
                                Log out
                              </GhostButton>
                            </>
                          )}
                          <GhostButton
                            danger
                            disabled={busyId === c.id}
                            onClick={() =>
                              setConfirmDelete({ kind: "saved", credential: c })
                            }
                          >
                            Delete
                          </GhostButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {manualAccounts.length > 0 ? (
            <div className="mt-3 overflow-x-auto rounded-xl border border-[var(--border)]">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--dim)]">
                    {["Name", "Email", "Role", "Last login", "Status", ""].map(
                      (h) => (
                        <th key={h} className="px-3 py-2 font-extrabold">
                          {h}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {manualAccounts.map((a) => (
                    <tr
                      key={a.email}
                      className="border-b border-[var(--border)] last:border-0"
                    >
                      <td className="px-3 py-2">
                        <span className="flex items-center gap-2 font-extrabold text-[var(--text)]">
<CandidateAvatar name={a.name} photoUrl="" />
                          {a.name}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-semibold text-[var(--text)]">
                        {a.email}
                      </td>
                      <td className="px-3 py-2 font-semibold text-[var(--dim)]">
                        {a.role}
                      </td>
                      <td className="px-3 py-2 font-semibold text-[var(--dim)]">
                        {fmtDate(a.lastLogin)}
                      </td>
                      <td className="px-3 py-2">
                        <span className="rounded-full bg-sky-100 px-2.5 py-1 text-xs font-extrabold text-sky-700">
                          Manual
                        </span>
                        <span className="mt-1 block text-[11px] font-bold text-[var(--dim)]">
                          Log in above to save &amp; book
                        </span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="flex flex-nowrap items-center justify-end gap-1.5">
                          <PrimaryButton type="button" disabled>
                            Booking
                          </PrimaryButton>
                          <GhostButton
                            danger
                            onClick={() =>
                              setConfirmDelete({ kind: "manual", account: a })
                            }
                          >
                            Delete
                          </GhostButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {error ? (
            <p className="mt-3 text-sm font-bold text-[var(--red)]">{error}</p>
          ) : null}
        </>
      )}
    </section>
  );
}

// ---------- Qiwa login + candidates (inside Exam Booking) ----------
//
// User direction 2026-12-13: no separate Takamol Entry page. The Qiwa
// login lives at the top of Exam Booking; a successful login adds the
// candidate to the list below it, and each candidate row's Booking
// button opens the booking stepper for that candidate (Delete removes
// the saved login after confirmation). Login logic is the existing
// QiwaLoginPanel exactly — real SVPI first, Pacco, SVP panel, manual
// OTP fallback.

function QiwaCandidatesPanel({
  token,
  onBooking,
  onStartBooking,
  onCredentialDeleted,
}: {
  token: string;
  onBooking: (credential: SavedCredential) => void;
  onStartBooking: (credentialId: number | null, email: string) => void;
  onCredentialDeleted: (credentialId: number) => void;
}) {
  const queryClient = useQueryClient();
  // Candidate list: saved Qiwa labor accounts for this operator,
  // added only after a successful Qiwa login in the panel above.
  // Manual (unsaved) logins are kept in this browser's local storage.
  // Reboot requested from the candidate list: the panel asks the server
  // for a fresh code for this saved credential and opens its OTP step.
  const [rebootTarget, setRebootTarget] = useState<{
    credentialId: number;
    email: string;
    at: number;
  } | null>(null);
  // Saved Qiwa credentials (Pacco Flow A) for this agent, from the
  // server — token + encrypted password, status Active/Expired.
  const savedCreds = useQuery({
    queryKey: ["pacco-credentials", token],
    queryFn: () => api.paccoQiwaList({ token }),
  });
  const [credBusyId, setCredBusyId] = useState<number | null>(null);
  const [credError, setCredError] = useState<string | null>(null);
  const refreshCreds = () => {
    void queryClient.invalidateQueries({
      queryKey: ["pacco-credentials", token],
    });
  };
  const runCredAction = async (
    id: number,
    fn: () => Promise<unknown>,
  ): Promise<void> => {
    setCredBusyId(id);
    setCredError(null);
    try {
      await fn();
      refreshCreds();
    } catch (e) {
      setCredError(
        e instanceof Error
          ? e.message
          : "Could not reach the server. Try again.",
      );
    } finally {
      setCredBusyId(null);
    }
  };
  const checkCred = async (id: number): Promise<void> => {
    setCredBusyId(id);
    setCredError(null);
    try {
      const r = await api.paccoQiwaTokenValid({ token, credentialId: id });
      setCredError(r.valid ? null : r.message);
      refreshCreds();
    } catch (e) {
      setCredError(
        e instanceof Error
          ? e.message
          : "Could not reach the server. Try again.",
      );
    } finally {
      setCredBusyId(null);
    }
  };
  const [laborAccounts, setLaborAccounts] = useState<LaborAccount[]>(() => {
    try {
      const parsed = JSON.parse(
        localStorage.getItem("veo-labor-accounts") ?? "[]",
      ) as LaborAccount[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  // Manual local-storage accounts that are not saved on the server are
  // shown underneath the server list — they have no token to reboot.
  const serverEmails = new Set(
    (savedCreds.data?.credentials ?? []).map((c) =>
      c.email.toLowerCase(),
    ),
  );
  const manualAccounts = laborAccounts.filter(
    (a) => !serverEmails.has(a.email.toLowerCase()),
  );
  const saveLaborAccount = (a: {
    email: string;
    name: string;
    savedOnServer?: boolean;
  }) => {
    refreshCreds();
    // Pacco logins are already saved on the server — no local copy.
    if (a.savedOnServer) return;
    setLaborAccounts((prev) => {
      const next = [
        {
          email: a.email,
          name: a.name,
          role: "Labor",
          lastLogin: new Date().toISOString(),
        },
        ...prev.filter(
          (p) => p.email.toLowerCase() !== a.email.toLowerCase(),
        ),
      ];
      try {
        localStorage.setItem("veo-labor-accounts", JSON.stringify(next));
      } catch {
        // Storage unavailable — the list just won't persist.
      }
      return next;
    });
  };

  const deleteManualAccount = (email: string) => {
    setLaborAccounts((prev) => {
      const next = prev.filter(
        (a) => a.email.toLowerCase() !== email.toLowerCase(),
      );
      try {
        localStorage.setItem("veo-labor-accounts", JSON.stringify(next));
      } catch {
        // Storage unavailable — the entry returns on reload.
      }
      return next;
    });
  };

  return (
    <div>
      <QiwaLoginPanel
        token={token}
        onStartBooking={onStartBooking}
        rebootTarget={rebootTarget}
        onLoginSuccess={saveLaborAccount}
        onCredentialsChanged={refreshCreds}
      />
      <LaborListing
        credentials={savedCreds.data?.credentials ?? []}
        manualAccounts={manualAccounts}
        busyId={credBusyId}
        error={credError}
        onBooking={onBooking}
        onReboot={(id, email) =>
          setRebootTarget({ credentialId: id, email, at: Date.now() })
        }
        onDelete={(id) =>
          void runCredAction(id, async () => {
            await api.paccoQiwaDelete({ token, credentialId: id });
            onCredentialDeleted(id);
          })
        }
        onDeleteManual={deleteManualAccount}
        onLogout={(id) =>
          void runCredAction(id, () =>
            api.paccoQiwaLogout({ token, credentialId: id }),
          )
        }
        onCheck={(id) => void checkCred(id)}
        onAutoRefresh={(id) =>
          void runCredAction(id, async () => {
            const r = await api.paccoQiwaMasterRefresh({
              token,
              credentialId: id,
            });
            if (!r.ok) setCredError(r.message);
          })
        }
      />
    </div>
  );
}

// ---------- all takamol entries (Admin Panel only) ----------

function EntryView({
  token,
  user,
}: {
  token: string;
  user: SessionUser;
  stats: Stats;
}) {
  const queryClient = useQueryClient();
  const isAdmin = user.role === "admin";

  // Every agent's Takamol entry records, for status updates. (The Qiwa
  // login / candidate list that used to be the agent Takamol Entry page
  // now lives inside Exam Booking — see QiwaCandidatesPanel above.)
  const entries = useQuery({
    queryKey: ["entries", token, "all"],
    queryFn: () => api.listEntries({ token, scope: "all" }),
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["entries"] });
    void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
  };
  const setStatus = useMutation({
    mutationFn: async (v: {
      id: number;
      status: "submitted" | "processing" | "done" | "rejected";
    }) => await api.updateEntryStatus({ token, id: v.id, status: v.status }),
    onSuccess: refresh,
  });

  return (
    <div>
      <PageTitle sub="Admin Panel — every agent's Takamol entries. Update a status as the work moves.">
        All Takamol Entries
      </PageTitle>

      {entries.isPending ? (
        <p className="font-semibold text-[var(--dim)]">Loading entries…</p>
      ) : (entries.data?.entries.length ?? 0) === 0 ? (
        <EmptyState text="No Takamol entries from any agent yet." />
      ) : (
        <div className="space-y-3">
          {entries.data?.entries.map((e) => (
            <article
              key={e.id}
              className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[16px] font-black">{e.candidateName}</h3>
                <StatusPill status={e.status} />
              </div>
              <p className="mt-1 text-sm font-semibold text-[var(--dim)]">
                Passport {e.passportNo}
                {e.occupation ? ` · ${e.occupation}` : ""}
                {e.center ? ` · ${e.center}` : ""}
                {e.phone ? ` · ${e.phone}` : ""}
              </p>
              <p className="mt-1 text-sm font-semibold text-[var(--dim)]">
                Fee {taka(e.fee)} · {fmtDate(e.createdAt)}
                {isAdmin ? ` · Agent: ${e.agentName}` : ""}
              </p>
              {isAdmin ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {(
                    ["submitted", "processing", "done", "rejected"] as const
                  ).map((s) => (
                    <GhostButton
                      key={s}
                      onClick={() => setStatus.mutate({ id: e.id, status: s })}
                    >
                      Mark {s}
                    </GhostButton>
                  ))}
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- svp registration ----------

// Takamol-style SVP Registration list page (screenshot: SVP Registration
// > List). The rows are the SVP-backed registrations VEO already stores
// (registrations table), newest first. + New Passport Entry opens the
// Passport Info modal (passport upload + server OCR + review form);
// Manage opens the full registration run for an entry.

type RegRow = ApiResponse<typeof api, "listRegistrations">["registrations"][number];
type RegSortKey = "name" | "status";

const REG_PER_PAGE_KEY = "veo-reg-per-page";
const REG_NATIONALITY_KEY = "veo-reg-nationality";
const REG_COMPACT_KEY = "veo-reg-compact";

function readStoredPerPage(): number {
  const raw = Number(window.localStorage.getItem(REG_PER_PAGE_KEY) ?? "10");
  return raw === 20 || raw === 50 ? raw : 10;
}

function readStoredNationality(): string {
  return window.localStorage.getItem(REG_NATIONALITY_KEY) ?? "Bangladesh";
}

function pageNumbers(total: number, current: number): (number | "…")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set<number>([
    1,
    2,
    3,
    4,
    total - 1,
    total,
    current - 1,
    current,
    current + 1,
  ]);
  const sorted = [...pages]
    .filter((p) => p >= 1 && p <= total)
    .sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i];
    if (p === undefined) continue;
    const prev = sorted[i - 1];
    if (prev !== undefined && p - prev > 1) out.push("…");
    out.push(p);
  }
  return out;
}

function ListModal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="veo-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="veo-modal-pop max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="text-lg font-black text-[var(--accent)]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-[var(--dim)] hover:bg-sky-50"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}



// SVP Reservation balance gate popup (2026-12-17): every account
// balance must cover the Price List fee before booking/reschedule
// starts; the fee deducts once on confirm/payment success.
type InsufficientFund = { required: number; balance: number; message: string };

function insufficientFundFromError(e: unknown): InsufficientFund | null {
  const message = e instanceof Error ? e.message : "";
  if (!/insufficient fund/i.test(message)) return null;
  const amounts = [...message.matchAll(/৳\s*([\d,]+)/g)].map((m) =>
    Number((m[1] ?? "0").replace(/,/g, "")),
  );
  return {
    required: amounts[0] ?? 0,
    balance: amounts[1] ?? 0,
    message,
  };
}

function InsufficientFundModal({
  fund,
  onClose,
  onPaymentRequest,
}: {
  fund: InsufficientFund | null;
  onClose: () => void;
  onPaymentRequest?: () => void;
}) {
  if (!fund) return null;
  return (
    <ListModal title="Insufficient fund" onClose={onClose}>
      <p className="text-sm font-semibold text-[var(--text)]">{fund.message}</p>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-red-50 px-4 py-3">
          <p className="text-xs font-extrabold uppercase tracking-wide text-red-500">Required</p>
          <p className="text-lg font-black text-red-700">{taka(fund.required)}</p>
        </div>
        <div className="rounded-xl bg-[var(--accent-soft)] px-4 py-3">
          <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--dim)]">Your balance</p>
          <p className="text-lg font-black text-[#0b2a5b]">{taka(fund.balance)}</p>
        </div>
      </div>
      <p className="mt-3 text-sm font-semibold text-[var(--dim)]">
        Balance top up kore abar try koro. Service success holei balance theke fee katbe.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <PrimaryButton type="button" onClick={onClose}>OK</PrimaryButton>
        {onPaymentRequest ? (
          <GhostButton
            onClick={() => {
              onClose();
              onPaymentRequest();
            }}
          >
            Payment Request
          </GhostButton>
        ) : null}
      </div>
    </ListModal>
  );
}

type ServiceKey =
  | "svp-registration" | "passport-ocr" | "svp-auto-payment" | "certificate"
  | "choice-work" | "only-apppayment" | "result-marksheet"
  | "3-times-failedpay" | "reset-search-count" | "takamol-work";

function useServiceBalanceGate(token: string) {
  const [fund, setFund] = useState<InsufficientFund | null>(null);
  const checkService = async (serviceKey: ServiceKey): Promise<boolean> => {
    try {
      const gate = await api.serviceBalanceGate({ token, serviceKey });
      if (gate.allowed) return true;
      setFund({ required: gate.required, balance: gate.balance, message: gate.message });
      return false;
    } catch (e) {
      const parsed = insufficientFundFromError(e);
      if (parsed) { setFund(parsed); return false; }
      return true; // server action still enforces
    }
  };
  const check = async (flow: "booking" | "reschedule"): Promise<boolean> => {
    try {
      const gate = await api.bookingBalanceGate({ token, flow });
      if (gate.allowed) return true;
      setFund({ required: gate.required, balance: gate.balance, message: gate.message });
      return false;
    } catch (e) {
      const parsed = insufficientFundFromError(e);
      if (parsed) { setFund(parsed); return false; }
      return true;
    }
  };
  const showError = (e: unknown): boolean => {
    const parsed = insufficientFundFromError(e);
    if (!parsed) return false;
    setFund(parsed);
    return true;
  };
  return { fund, setFund, check, checkService, showError };
}

function useBookingBalanceGate(token: string) {
  return useServiceBalanceGate(token);
}

function RegPrimaryButton({
  children,
  disabled,
  type = "button",
  onClick,
}: {
  children: ReactNode;
  disabled?: boolean;
  type?: "submit" | "button";
  onClick?: () => void;
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className="rounded-full bg-[#0b2a5b] px-6 py-2.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#0a1f45] disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </button>
  );
}

function RegGhostButton({
  children,
  onClick,
  danger,
  ariaLabel,
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  danger?: boolean;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      disabled={disabled}
      className={`rounded-full border bg-white px-6 py-2.5 text-sm font-extrabold shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${
        danger
          ? "border-red-200 text-red-600 hover:bg-red-50"
          : "border-slate-200 text-[#0b2a5b] hover:bg-sky-50"
      }`}
    >
      {children}
    </button>
  );
}

// ---------- Passport Info modal (SVP Registration) ----------
//
// Matches the user's screenshots: two-pane Passport Info modal — left
// the passport image (drag & drop, circular zoom magnifier, Crop /
// Change / Reset, Upload & Extract OCR), right the extracted form with
// OCR confidence and blue checks, or the same form empty in Manual
// Entry. Verify & Create (navy) saves the entry. Colours here are
// VEO blue only (navy #0b2a5b / sky #0ea5e9) with no green/yellow/orange
// registration colours; checks and confidence use sky blue.
//
// Extraction runs SERVER-SIDE (api.extractPassportOcr) — the browser
// only shrinks the image first (Qiwa's 2MB limit) and shows the zoom
// viewer. Never fake extracted fields: a field the server cannot read
// stays empty for the operator to type.

const REG_RUN_STEPS = [
  { n: 1, title: "Navigate", detail: "Opening registration page" },
  { n: 2, title: "Passport Info", detail: "Submitting passport info" },
  { n: 3, title: "Other Details", detail: "Submitting other details" },
  { n: 4, title: "Contact Info", detail: "Submitting contact info" },
  { n: 5, title: "OTP", detail: "Waiting for OTP email" },
  { n: 6, title: "Contact Confirmation", detail: "Confirming OTP" },
  { n: 7, title: "Final Registration", detail: "Registration Success" },
] as const;

const QIWA_REGISTER_URL =
  "https://svp-international.qiwa.sa/auth/register?role=labor";

function defaultRegEmail(firstName: string, passportNo: string): string {
  return `${(firstName + passportNo).toLowerCase().replace(/[^a-z0-9]/g, "")}@yopmail.com`;
}

function defaultRegPassword(
  firstName: string,
  passportNo: string,
  lastName = "",
): string {
  return svpGeneratePassword(firstName, lastName, passportNo);
}

// Shrink a passport photo in the browser (longest side 2200px, JPEG
// quality stepped down) so the upload stays under Qiwa's 2MB limit.
async function shrinkImageFile(
  file: File,
): Promise<{ dataUrl: string; mimeType: string }> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Could not read the image."));
    r.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error("Could not load the image."));
    im.src = dataUrl;
  });
  const maxSide = 2200;
  const scale = Math.min(
    1,
    maxSide / Math.max(img.naturalWidth, img.naturalHeight),
  );
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not process the image.");
  ctx.drawImage(img, 0, 0, w, h);
  for (const q of [0.92, 0.8, 0.65, 0.5]) {
    const out = canvas.toDataURL("image/jpeg", q);
    if (out.length * 0.75 <= 2 * 1024 * 1024)
      return { dataUrl: out, mimeType: "image/jpeg" };
  }
  return { dataUrl: canvas.toDataURL("image/jpeg", 0.5), mimeType: "image/jpeg" };
}

// Passport image with a circular zoom magnifier lens that follows the
// cursor, plus zoom controls (100%–400%). Used by the entry modal and
// the Manage / OCR View panels.
function PassportImageViewer({ src, alt }: { src: string; alt: string }) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [lens, setLens] = useState<{
    lx: number;
    ly: number;
    ix: number;
    iy: number;
    iw: number;
    ih: number;
  } | null>(null);
  const [zoom, setZoom] = useState(1);
  const onMove = (e: React.MouseEvent) => {
    const wrap = wrapRef.current;
    const img = imgRef.current;
    if (!wrap || !img) return;
    const wr = wrap.getBoundingClientRect();
    const ir = img.getBoundingClientRect();
    const ix = e.clientX - ir.left;
    const iy = e.clientY - ir.top;
    if (ix < 0 || iy < 0 || ix > ir.width || iy > ir.height) {
      setLens(null);
      return;
    }
    setLens({
      lx: e.clientX - wr.left,
      ly: e.clientY - wr.top,
      ix,
      iy,
      iw: ir.width,
      ih: ir.height,
    });
  };
  const Z = 2.5;
  const R = 88;
  return (
    <div>
      <div
        ref={wrapRef}
        onMouseMove={onMove}
        onMouseLeave={() => setLens(null)}
        className="relative max-h-[420px] overflow-auto rounded-xl bg-slate-900"
      >
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          draggable={false}
          className="mx-auto block"
          style={{ width: `${zoom * 100}%`, maxWidth: "none" }}
        />
        {lens ? (
          <div
            className="pointer-events-none absolute z-10 h-44 w-44 overflow-hidden rounded-full border-4 border-white shadow-2xl"
            style={{
              left: lens.lx,
              top: lens.ly,
              transform: "translate(-50%, -50%)",
            }}
          >
            <img
              src={src}
              alt=""
              aria-hidden
              draggable={false}
              className="absolute max-w-none"
              style={{
                width: lens.iw * Z,
                height: lens.ih * Z,
                left: -(lens.ix * Z - R),
                top: -(lens.iy * Z - R),
              }}
            />
          </div>
        ) : null}
      </div>
      <div className="mt-2 flex items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(1, +(z - 0.5).toFixed(1)))}
          className="rounded-full border bg-white border-slate-200 p-1.5 text-[#0b2a5b] hover:bg-sky-50"
          aria-label="Zoom out"
        >
          <ZoomOut size={15} />
        </button>
        <span className="w-12 text-center text-xs font-extrabold text-slate-600">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(4, +(z + 0.5).toFixed(1)))}
          className="rounded-full border bg-white border-slate-200 p-1.5 text-[#0b2a5b] hover:bg-sky-50"
          aria-label="Zoom in"
        >
          <ZoomIn size={15} />
        </button>
        <button
          type="button"
          onClick={() => setZoom(1)}
          className="rounded-full border bg-white border-slate-200 px-2 py-1.5 text-xs font-bold text-[#0b2a5b] hover:bg-sky-50"
        >
          Reset
        </button>
      </div>
      <p className="mt-1 text-center text-xs font-semibold text-slate-400">
        Move the cursor over the image to magnify it.
      </p>
    </div>
  );
}

type PassportImage = { dataUrl: string; mimeType: string };


function PassportEntryModal({
  token,
  user,
  defaultNationality,
  onClose,
  onCreated,
  onGoToPaymentRequest,
}: {
  token: string;
  user: SessionUser;
  defaultNationality: string;
  onClose: () => void;
  onGoToPaymentRequest?: () => void;
  onCreated: (email: string, name: string, id: number) => void;
}) {
  const [manual, setManual] = useState(false);
  const [img, setImg] = useState<PassportImage | null>(null);
  const [origImg, setOrigImg] = useState<PassportImage | null>(null);
  const [picture, setPicture] = useState<PassportImage | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [extracted, setExtracted] = useState(false);
  const [confidence, setConfidence] = useState(0);
  const [issues, setIssues] = useState<string[]>([]);
  const [engineNote, setEngineNote] = useState<string | null>(null);
  const [passport, setPassport] = useState("");
  const [givenName, setGivenName] = useState("");
  const [surname, setSurname] = useState("");
  const [noFirstName, setNoFirstName] = useState(false);
  const [noLastName, setNoLastName] = useState(false);
  const [dob, setDob] = useState("");
  const [expiry, setExpiry] = useState("");
  const [nid, setNid] = useState("");
  const [sex, setSex] = useState("");
  const [mobile, setMobile] = useState("");
  const [nationality, setNationality] = useState(defaultNationality);
  const [education, setEducation] = useState(SVP_DEFAULT_EDUCATION);
  const [experience, setExperience] = useState(SVP_DEFAULT_EXPERIENCE);
  const [institute, setInstitute] = useState(SVP_DEFAULT_INSTITUTE);
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [reference, setReference] = useState("");
  const [saveOtp, setSaveOtp] = useState("");
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [cropMode, setCropMode] = useState(false);
  const [cropSel, setCropSel] = useState<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const pictureRef = useRef<HTMLInputElement | null>(null);
  const cropImgRef = useRef<HTMLImageElement | null>(null);
  const cropDrag = useRef<{ x: number; y: number } | null>(null);
  const serviceGate = useServiceBalanceGate(token);

  const takeFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.type !== "image/png" && file.type !== "image/jpeg") {
      setError("Passport upload must be a PNG or JPG/JPEG image");
      return;
    }
    setError(null);
    try {
      const shrunk = await shrinkImageFile(file);
      setImg(shrunk);
      setOrigImg(shrunk);
      setExtracted(false);
      setConfidence(0);
      setIssues([]);
      setEngineNote(null);
      setCropMode(false);
      setCropSel(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read the image.");
    }
  };

  const runExtract = async () => {
    if (!img) {
      setError("Upload a passport image first.");
      return;
    }
    if (!(await serviceGate.checkService("passport-ocr"))) return;
    setError(null);
    setEngineNote(null);
    setExtracting(true);
    try {
      const res = await api.extractPassportOcr({
        token,
        dataBase64: img.dataUrl.split(",")[1] ?? "",
        mimeType: img.mimeType,
        chargeKey: crypto.randomUUID(),
      });
      if (!res.engineAvailable) {
        setEngineNote(res.reason);
        setIssues(res.issues);
        return;
      }
      if (res.fields) {
        const f = res.fields;
        setPassport(f.passport);
        setGivenName(f.givenName);
        setSurname(f.surname);
        setDob(f.dob);
        setExpiry(f.expiry);
        setNid(f.nid);
        setSex(f.sex);
        setMobile(f.mobile);
        if (f.nationality) setNationality(f.nationality);
      }
      setConfidence(res.confidence);
      setIssues(res.issues);
      setExtracted(true);
      if (!res.isPassport)
        setError("This image does not look like a passport data page.");
    } catch (e) {
      if (!serviceGate.showError(e)) setError(e instanceof Error ? e.message : "Extraction failed.");
    } finally {
      setExtracting(false);
    }
  };

  const cropPos = (e: React.MouseEvent) => {
    const im = cropImgRef.current;
    if (!im) return null;
    const r = im.getBoundingClientRect();
    return {
      x: Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)),
      y: Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)),
    };
  };

  const applyCrop = async () => {
    if (!img || !cropSel) return;
    const x0 = Math.min(cropSel.x0, cropSel.x1);
    const x1 = Math.max(cropSel.x0, cropSel.x1);
    const y0 = Math.min(cropSel.y0, cropSel.y1);
    const y1 = Math.max(cropSel.y0, cropSel.y1);
    if (x1 - x0 < 5 || y1 - y0 < 5) {
      setError("Select a larger crop area.");
      return;
    }
    const im = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not load the image."));
      el.src = img.dataUrl;
    });
    const sx = (x0 / 100) * im.naturalWidth;
    const sy = (y0 / 100) * im.naturalHeight;
    const sw = ((x1 - x0) / 100) * im.naturalWidth;
    const sh = ((y1 - y0) / 100) * im.naturalHeight;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(sw);
    canvas.height = Math.round(sh);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(im, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    const out = canvas.toDataURL("image/jpeg", 0.92);
    setImg({ dataUrl: out, mimeType: "image/jpeg" });
    setCropMode(false);
    setCropSel(null);
    setExtracted(false);
    setIssues(["Image cropped — run Extract OCR again."]);
  };

  const verifyCreate = async () => {
    setError(null);
    if (passport.trim().length < 4) {
      setError("Enter the passport number.");
      return;
    }
    if (!noFirstName && givenName.trim().length < 1) {
      setError("Enter the given name, or tick 'I do not have a first name'.");
      return;
    }
    if (!noLastName && surname.trim().length < 1) {
      setError("Enter the surname, or tick 'I do not have a last name'.");
      return;
    }
    if (!dob) {
      setError("Enter the date of birth.");
      return;
    }
    if (!expiry) {
      setError("Enter the passport expiry date.");
      return;
    }
    const fullName =
      `${noFirstName ? "" : givenName} ${noLastName ? "" : surname}`
        .trim()
        .replace(/\s+/g, " ") || passport.trim().toUpperCase();
    if (!(await serviceGate.checkService("svp-registration"))) return;
    setSaving(true);
    try {
      const res = await api.createRegistration({
        token,
        candidateName: fullName,
        passportNo: passport.trim().toUpperCase(),
        nationality: nationality || "Bangladesh",
        firstName: noFirstName ? "" : givenName.trim(),
        lastName: noLastName ? "" : surname.trim(),
        dob,
        sex,
        passportExpiry: expiry,
        nid,
        mobile,
        phone: mobile,
        education,
        experience,
        institute,
        reference,
        email: regEmail.trim() || undefined,
        password: regPassword.trim() || undefined,
        residence: nationality || "Bangladesh",
        passportDocUrl: img?.dataUrl ?? "",
        pictureDocUrl: picture?.dataUrl ?? "",
      });
      onCreated(res.email, fullName, res.id);
    } catch (e) {
      if (!serviceGate.showError(e)) setError(e instanceof Error ? e.message : "Could not save the entry.");
    } finally {
      setSaving(false);
    }
  };

  const launchSvp = () => {
    const email = regEmail.trim() || defaultRegEmail(noFirstName ? "" : givenName, passport);
    const password = regPassword.trim() || defaultRegPassword(noFirstName ? "" : givenName, passport, noLastName ? "" : surname);
    const { payload, errors } = buildSvpRegPayload({
      firstName: givenName, noFirstName, lastName: surname, noLastName,
      passportNumber: passport, country: nationality || "Bangladesh",
      nationality: nationality || "Bangladesh", dob, sex: sex || "Male",
      passportExpiry: expiry, nationalId: nid, educationLevel: education,
      experienceLevel: experience, institute, password, email, phone: mobile,
    });
    if (!payload) { setError(errors.join(" ")); return; }
    window.open(svpLaunchUrl(payload), "_blank", "noopener");
    setSaveNote("SVP register page opened with Step 1+2+3 packed for the autofill extension. Upload photos, solve reCAPTCHA and enter OTP manually on Qiwa, then Save credential below.");
  };
  const saveCredential = async () => {
    const email = regEmail.trim() || defaultRegEmail(noFirstName ? "" : givenName, passport);
    const password = regPassword.trim() || defaultRegPassword(noFirstName ? "" : givenName, passport, noLastName ? "" : surname);
    setSaving(true); setError(null);
    try {
      const res = await api.saveSvpCredential({ token, email, password,
        name: `${noFirstName ? "" : givenName} ${noLastName ? "" : surname}`.trim(),
        passport: passport.trim().toUpperCase(), phone: mobile, reference,
        otp: saveOtp.trim() || undefined });
      setSaveNote(res.message);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save credential."); }
    finally { setSaving(false); }
  };
  const emailPreview = defaultRegEmail(
    noFirstName ? "" : givenName,
    passport,
  );
  const showForm = manual || extracted;
  const formRow = (
    label: string,
    value: string,
    onChange: (v: string) => void,
    opts?: { type?: string; placeholder?: string; select?: string[] },
  ) => (
    <div className="grid grid-cols-[104px_1fr_20px] items-center gap-2 py-1.5">
      <span className="text-[11px] font-bold tracking-wide text-slate-500">
        {label}
      </span>
      {opts?.select ? (
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-[#0ea5e9]"
        >
          <option value="">Select</option>
          {opts.select.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      ) : (
        <input
          type={opts?.type ?? "text"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={opts?.placeholder}
          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm font-semibold text-slate-800 outline-none placeholder:font-normal placeholder:text-slate-400 focus:border-[#0ea5e9]"
        />
      )}
      {value ? (
        <CheckCircle2 size={16} className="text-[#0ea5e9]" />
      ) : (
        <span />
      )}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 pt-4">
          <h3 className="text-lg font-black text-slate-900">Passport Info</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-500 hover:bg-sky-50"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="grid gap-0 md:grid-cols-2">
          {/* Left: image */}
          <div className="border-b border-slate-100 p-5 md:border-b-0 md:border-r">
            {!img ? (
              <>
                <div
                  onClick={() => fileRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    void takeFile(e.dataTransfer.files?.[0]);
                  }}
                  className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-10 text-center ${
                    dragOver
                      ? "border-[#0ea5e9] bg-sky-50"
                      : "border-slate-300 bg-white"
                  }`}
                >
                  <p className="flex items-center gap-2 text-sm font-bold text-slate-700">
                    <FileImage size={16} className="text-[#0ea5e9]" />
                    Click or drag &amp; drop passport image
                  </p>
                  <p className="mt-1 text-xs font-semibold text-slate-400">
                    JPG, PNG supported
                  </p>
                </div>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg"
                  className="hidden"
                  onChange={(e) => void takeFile(e.target.files?.[0])}
                />
              </>
            ) : cropMode ? (
              <div>
                <div className="relative inline-block max-w-full rounded-xl bg-slate-900 p-2">
                  <img
                    ref={cropImgRef}
                    src={img.dataUrl}
                    alt="Passport to crop"
                    draggable={false}
                    className="block max-h-[380px] w-auto max-w-full cursor-crosshair select-none"
                    onMouseDown={(e) => {
                      const p = cropPos(e);
                      if (!p) return;
                      cropDrag.current = p;
                      setCropSel({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
                    }}
                    onMouseMove={(e) => {
                      if (!cropDrag.current) return;
                      const p = cropPos(e);
                      if (!p) return;
                      setCropSel((s) =>
                        s ? { ...s, x1: p.x, y1: p.y } : null,
                      );
                    }}
                    onMouseUp={() => {
                      cropDrag.current = null;
                    }}
                  />
                  {cropSel ? (
                    <div
                      className="pointer-events-none absolute border-2 border-[#0ea5e9] bg-[#0ea5e9]/15"
                      style={{
                        left: `${Math.min(cropSel.x0, cropSel.x1)}%`,
                        top: `${Math.min(cropSel.y0, cropSel.y1)}%`,
                        width: `${Math.abs(cropSel.x1 - cropSel.x0)}%`,
                        height: `${Math.abs(cropSel.y1 - cropSel.y0)}%`,
                      }}
                    />
                  ) : null}
                </div>
                <p className="mt-2 text-xs font-semibold text-slate-500">
                  Drag over the image to select the crop area.
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => void applyCrop()}
                    className="flex-1 rounded-full bg-[#0b2a5b] px-3 py-2 text-sm font-extrabold text-white hover:brightness-110"
                  >
                    Apply crop
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCropMode(false);
                      setCropSel(null);
                    }}
                    className="flex-1 rounded-full border bg-white border-slate-200 px-3 py-2 text-sm font-bold text-[#0b2a5b] hover:bg-sky-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <PassportImageViewer src={img.dataUrl} alt="Passport" />
            )}
            {img && !cropMode ? (
              <div className="mt-3 grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCropMode(true);
                    setCropSel(null);
                  }}
                  className="flex items-center justify-center gap-1 rounded-full border bg-white border-slate-200 px-2 py-2 text-sm font-bold text-[#0b2a5b] hover:bg-sky-50"
                >
                  <Crop size={14} /> Crop
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="flex items-center justify-center gap-1 rounded-full border bg-white border-slate-200 px-2 py-2 text-sm font-bold text-[#0b2a5b] hover:bg-sky-50"
                >
                  <Repeat size={14} /> Change
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (origImg) setImg(origImg);
                    setCropMode(false);
                    setCropSel(null);
                  }}
                  className="flex items-center justify-center gap-1 rounded-full border bg-white border-slate-200 px-2 py-2 text-sm font-bold text-[#0b2a5b] hover:bg-sky-50"
                >
                  <RefreshCw size={14} /> Reset
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg"
                  className="hidden"
                  onChange={(e) => void takeFile(e.target.files?.[0])}
                />
              </div>
            ) : null}
            <button
              type="button"
              onClick={() => void runExtract()}
              disabled={!img || extracting}
              className={`mt-3 flex w-full items-center justify-center gap-2 rounded-full px-3 py-2.5 text-sm font-extrabold text-white ${
                !img
                  ? "cursor-not-allowed bg-[#0b2a5b]/15 text-[#0b2a5b]/50"
                  : "bg-[#0b2a5b] hover:brightness-110"
              }`}
            >
              {extracting ? (
                <>
                  <Hourglass size={15} className="animate-pulse" />
                  Extracting...
                </>
              ) : (
                <>
                  <ScanSearch size={15} />
                  Upload &amp; Extract OCR
                </>
              )}
            </button>
            {extracting ? (
              <p className="mt-2 text-center text-xs font-bold text-[#0ea5e9]">
                Extracting passport data...
              </p>
            ) : null}
            {extracted ? (
              <p className="mt-2 text-center text-xs font-bold text-[#0ea5e9]">
                Extraction complete. Review and correct below.
              </p>
            ) : null}
            {issues.length > 0 ? (
              <div className="mt-2 space-y-1">
                {issues.map((iss, i) => (
                  <p
                    key={i}
                    className="rounded-lg bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800"
                  >
                    {iss}
                  </p>
                ))}
              </div>
            ) : null}
          </div>

          {/* Right: form */}
          <div className="p-5">
            <div className="flex flex-wrap items-center justify-end gap-3 border-b border-slate-100 pb-3">
              <label className="flex cursor-pointer items-center gap-1.5 text-xs font-bold text-slate-700">
                <input
                  type="checkbox"
                  checked={manual}
                  onChange={(e) => setManual(e.target.checked)}
                  className="h-4 w-4 accent-[#0b2a5b]"
                />
                Manual Entry (skip OCR, fill form manually)
              </label>
              <span className="text-xs font-semibold text-slate-500">
                Agent: <span className="font-bold text-slate-700">{user.name}</span>
              </span>
            </div>

            {!showForm ? (
              <div className="flex min-h-[300px] flex-col items-center justify-center text-center">
                <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-[#0b2a5b] text-white">
                  <FileImage size={26} />
                </span>
                <p className="mt-4 max-w-xs text-sm font-semibold text-slate-500">
                  Upload a passport image to extract data, or tick Manual
                  Entry above
                </p>
                {engineNote ? (
                  <div className="mt-4 rounded-xl bg-sky-50 px-3 py-2 text-left text-xs font-semibold text-sky-800">
                    {engineNote}
                    <button
                      type="button"
                      onClick={() => setManual(true)}
                      className="mt-1 block font-extrabold text-[#0b2a5b] hover:underline"
                    >
                      Fill the form manually →
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <div>
                {extracted ? (
                  <>
                    <div className="mt-1 flex items-center justify-between text-[11px] font-extrabold tracking-wide text-slate-500">
                      <span>OCR CONFIDENCE</span>
                      <span>{confidence}%</span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-200">
                      <div
                        className="h-full rounded-full bg-[#0b2a5b] transition-all"
                        style={{ width: `${confidence}%` }}
                      />
                    </div>
                    <h4 className="mt-4 border-b border-slate-100 pb-2 text-[13px] font-black tracking-wide text-[#0b2a5b]">
                      EXTRACTED DATA — REVIEW &amp; CORRECT
                    </h4>
                  </>
                ) : (
                  <h4 className="mt-1 border-b border-slate-100 pb-2 text-[13px] font-black tracking-wide text-[#0b2a5b]">
                    MANUAL ENTRY — FILL THE FORM
                  </h4>
                )}
                <div className="mt-2">
                  {formRow("PASSPORT", passport, setPassport, {
                    placeholder: "e.g. A01234567",
                  })}
                  {formRow("GIVEN NAME", givenName, setGivenName, {
                    placeholder: "First name as on passport",
                  })}
                  <label className="mb-1 ml-[104px] flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-500">
                    <input
                      type="checkbox"
                      checked={noFirstName}
                      onChange={(e) => {
                        setNoFirstName(e.target.checked);
                        if (e.target.checked) setGivenName("");
                      }}
                      className="h-3.5 w-3.5 accent-[#0b2a5b]"
                    />
                    I do not have a first name
                  </label>
                  {formRow("SURNAME", surname, setSurname, {
                    placeholder: "Surname as on passport",
                  })}
                  <label className="mb-1 ml-[104px] flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-500">
                    <input
                      type="checkbox"
                      checked={noLastName}
                      onChange={(e) => {
                        setNoLastName(e.target.checked);
                        if (e.target.checked) setSurname("");
                      }}
                      className="h-3.5 w-3.5 accent-[#0b2a5b]"
                    />
                    I do not have a last name
                  </label>
                  {formRow("DATE OF BIRTH", dob, setDob, { type: "date" })}
                  {formRow("PASSPORT EXPIRY", expiry, setExpiry, {
                    type: "date",
                  })}
                  {formRow("NID NUMBER", nid, setNid, {
                    placeholder: "National ID number",
                  })}
                  {formRow("SEX", sex, setSex, {
                    select: ["Male", "Female"],
                  })}
                  {formRow("MOBILE", mobile, setMobile, {
                    placeholder: "e.g. 01700000000",
                  })}
                  {formRow("EDUCATION", education, setEducation, { select: [...SVP_EDUCATION_OPTIONS] })}
                  {formRow("EXPERIENCE", experience, setExperience, { select: [...SVP_EXPERIENCE_OPTIONS] })}
                  {formRow("CERTIFICATION", institute, setInstitute, { select: [...SVP_INSTITUTE_OPTIONS] })}
                  {formRow("EMAIL", regEmail, setRegEmail, { placeholder: "Blank = Yopmail default" })}
                  {formRow("PASSWORD", regPassword, setRegPassword, { placeholder: "Blank = auto strong password" })}
                  {formRow("REFERENCE", reference, setReference, { placeholder: "Agent note (optional)" })}
                  <div className="grid grid-cols-[104px_1fr_20px] items-center gap-2 py-1.5">
                    <span className="text-[11px] font-bold tracking-wide text-slate-500">
                      PICTURE DOC (OPTIONAL)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => pictureRef.current?.click()}
                        className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#0b2a5b] hover:bg-sky-50"
                      >
                        <Upload size={13} /> Choose File
                      </button>
                      <span className="truncate text-xs font-semibold text-slate-400">
                        {picture ? "Picture attached" : "No file chosen"}
                      </span>
                      <input
                        ref={pictureRef}
                        type="file"
                        accept="image/png,image/jpeg"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          void shrinkImageFile(f)
                            .then(setPicture)
                            .catch((err) =>
                              setError(
                                err instanceof Error
                                  ? err.message
                                  : "Could not read the picture.",
                              ),
                            );
                        }}
                      />
                    </div>
                    {picture ? (
                      <CheckCircle2 size={16} className="text-[#0ea5e9]" />
                    ) : (
                      <span />
                    )}
                  </div>
                  <div className="mt-3 rounded-xl bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800">
                    Email:{" "}
                    <span className="font-extrabold">
                      {emailPreview || "—"}
                    </span>
                    <br />
                    Password auto: Firstname + lastname + @ + passport (zip method).
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-5 py-3">
          <div className="min-w-0">
            {error ? (
              <p role="alert" className="text-xs font-bold text-red-600">
                {error}
              </p>
            ) : saveNote ? (
              <p className="text-xs font-bold text-[#0b2a5b]">{saveNote}</p>
            ) : (
              <p className="text-xs font-semibold text-slate-400">
                Nationality / residence defaults to {nationality || "Bangladesh"}.
              </p>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button type="button" onClick={launchSvp} className="rounded-full bg-[#0b2a5b] px-5 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#0a1f45]">1-Tap Open SVP Auto-Fill</button>
            <input value={saveOtp} onChange={(e) => setSaveOtp(e.target.value)} placeholder="Login OTP (optional)" className="w-36 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold outline-none" />
            <button type="button" onClick={() => void saveCredential()} disabled={saving} className="rounded-full border bg-white border-[#0b2a5b] px-3 py-2.5 text-xs font-extrabold text-[#0b2a5b] hover:bg-sky-50 disabled:opacity-50">Save Credential</button>
          </div>
          <button
            type="button"
            onClick={() => void verifyCreate()}
            disabled={saving}
            className="flex shrink-0 items-center gap-1.5 rounded-full bg-[#0b2a5b] px-4 py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-[#0a1f45] disabled:opacity-50"
          >
            {saving ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <span aria-hidden>✓</span>
            )}
            {saving ? "Saving..." : "Verify & Create"}
          </button>
        </div>
      </div>
      <InsufficientFundModal fund={serviceGate.fund} onClose={() => serviceGate.setFund(null)} onPaymentRequest={onGoToPaymentRequest} />
    </div>
  );
}

// Manage one registration: edit the payload, see the documents, run
// Make Registration (Takamol 7-step board), and — when the run stops at
// the submit step — finish it on the real Qiwa site and record the
// Confirmation ID Qiwa issued. The OTP is never entered here: it goes
// to the candidate's Yopmail inbox and is used on the real site.
function ManageRegistrationModal({
  token,
  user,
  reg,
  onClose,
  onChanged,
  onDeleteRequest,
}: {
  token: string;
  user: SessionUser;
  reg: RegRow;
  onClose: () => void;
  onChanged: () => void;
  // Asks the list to open its delete confirmation for this row. Only
  // offered for Failed rows (see the Delete button below).
  onDeleteRequest?: (row: RegRow) => void;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [firstName, setFirstName] = useState(reg.firstName);
  const [lastName, setLastName] = useState(reg.lastName);
  const [dob, setDob] = useState(reg.dob);
  const [sex, setSex] = useState(reg.sex);
  const [expiry, setExpiry] = useState(reg.passportExpiry);
  const [nid, setNid] = useState(reg.nid);
  const [mobile, setMobile] = useState(reg.mobile);
  const [phone, setPhone] = useState(reg.phone);
  const [education, setEducation] = useState(reg.education);
  const [residence, setResidence] = useState(reg.residence || "Bangladesh");
  const [nationality, setNationality] = useState(reg.nationality);
  const [email, setEmail] = useState(reg.email);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [confirmationId, setConfirmationId] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [copied, setCopied] = useState("");
  const docFileRef = useRef<HTMLInputElement | null>(null);
  const [docKind, setDocKind] = useState<"passport" | "picture">("passport");

  const detail = useQuery({
    queryKey: ["registration", token, reg.id],
    queryFn: () => api.getRegistration({ token, id: reg.id }),
  });
  const events = useQuery({
    queryKey: ["registration-events", token, reg.id],
    queryFn: () => api.listRegistrationEvents({ token, id: reg.id }),
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["registration"] });
    void queryClient.invalidateQueries({ queryKey: ["registration-events"] });
    void queryClient.invalidateQueries({ queryKey: ["registrations"] });
    onChanged();
  };

  const row = detail.data?.registration ?? reg;
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(""), 2000);
    } catch {
      setError("Could not copy — select and copy it manually.");
    }
  };

  const saveDetails = useMutation({
    mutationFn: async () =>
      await api.updateRegistrationDetails({
        token,
        id: reg.id,
        firstName,
        lastName,
        candidateName: `${firstName} ${lastName}`.trim() || row.candidateName,
        dob,
        sex,
        passportExpiry: expiry,
        nid,
        mobile,
        phone,
        education,
        residence,
        nationality,
        email,
        password: password || undefined,
      }),
    onSuccess: (res) => {
      setOk(
        res.missing.length === 0
          ? "Details saved — entry is Ready for Make Registration."
          : `Details saved, but still missing: ${res.missing.join(" ")}`,
      );
      setPassword("");
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });

  const makeReg = useMutation({
    mutationFn: async () => await api.makeRegistration({ token, id: reg.id }),
    onSuccess: (res) => {
      if (res.blocked) {
        setError(null);
        setOk("Run stopped at the reCAPTCHA check — finish it on the real Qiwa site below.");
      } else if (res.needsOtp) {
        setError(null);
        setOk(res.detail);
      } else {
        setOk("Run finished.");
      }
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });

  const submitOtp = useMutation({
    mutationFn: async () =>
      await api.submitRegistrationOtp({ token, id: reg.id, code: otpCode }),
    onSuccess: (res) => {
      if (res.runState === "success") {
        setOk(res.detail);
        setOtpCode("");
      } else {
        setError(res.detail);
      }
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });

  const resendOtp = useMutation({
    mutationFn: async () =>
      await api.resendRegistrationOtp({ token, id: reg.id }),
    onSuccess: (res) => {
      if (res.ok) setOk(res.detail);
      else setError(res.detail);
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });

  const recordConf = useMutation({
    mutationFn: async () =>
      await api.recordRegistrationConfirmation({
        token,
        id: reg.id,
        confirmationId: confirmationId.trim(),
      }),
    onSuccess: (res) => {
      setOk(`SVP Registration Status: Success — Confirmation ID ${res.confirmationId}`);
      setConfirmationId("");
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });

  const createTakamol = useMutation({
    mutationFn: async () =>
      await api.createTakamolEntryForRegistration({ token, id: reg.id }),
    onSuccess: () => {
      setOk("Takamol entry created.");
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });

  const resetRun = useMutation({
    mutationFn: async () => await api.resetRegistrationRun({ token, id: reg.id }),
    onSuccess: () => {
      setOk("Run reset — fix the data and run again.");
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });

  const uploadDoc = useMutation({
    mutationFn: async (f: { kind: "passport" | "picture"; dataUrl: string; mimeType: string }) =>
      await api.uploadRegistrationDoc({
        token,
        registrationId: reg.id,
        kind: f.kind,
        dataBase64: f.dataUrl.split(",")[1] ?? "",
        mimeType: f.mimeType,
      }),
    onSuccess: () => {
      setOk("Document attached.");
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });

  const runState = row.runState;
  const doneSteps =
    runState === "success" ? 7 : Math.max(0, row.currentStep);
  const preparedPassword = defaultRegPassword(
    row.firstName || row.candidateName.split(/\s+/)[0] || "",
    row.passportNo,
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="text-lg font-black text-[var(--accent)]">
            Manage Registration — {row.candidateName}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-[var(--dim)] hover:bg-sky-50"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {error ? <FormError message={error} /> : null}
        {ok ? <FormOk message={ok} /> : null}

        {/* Passport info */}
        <h4 className="mb-2 text-sm font-black text-[#0b2a5b]">
          Passport Info
        </h4>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Given name">
            <input className={inputCls} value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          </Field>
          <Field label="Surname">
            <input className={inputCls} value={lastName} onChange={(e) => setLastName(e.target.value)} />
          </Field>
          <Field label="Date of birth">
            <input type="date" className={inputCls} value={dob} onChange={(e) => setDob(e.target.value)} />
          </Field>
          <Field label="Passport expiry">
            <input type="date" className={inputCls} value={expiry} onChange={(e) => setExpiry(e.target.value)} />
          </Field>
          <Field label="Sex">
            <select className={inputCls} value={sex} onChange={(e) => setSex(e.target.value)}>
              <option value="">Select</option>
              <option value="Male">Male</option>
              <option value="Female">Female</option>
            </select>
          </Field>
          <Field label="NID number">
            <input className={inputCls} value={nid} onChange={(e) => setNid(e.target.value)} />
          </Field>
          <Field label="Mobile">
            <input className={inputCls} value={mobile} onChange={(e) => setMobile(e.target.value)} />
          </Field>
          <Field label="Phone">
            <input className={inputCls} value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <Field label="Education level">
            <input className={inputCls} value={education} onChange={(e) => setEducation(e.target.value)} placeholder="e.g. SSC" />
          </Field>
          <Field label="Nationality / residence">
            <input className={inputCls} value={nationality} onChange={(e) => setNationality(e.target.value)} />
          </Field>
          <Field label="Country of residence">
            <input className={inputCls} value={residence} onChange={(e) => setResidence(e.target.value)} />
          </Field>
          <Field label="Email (Yopmail)">
            <input className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Qiwa password (blank = keep)">
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                className={inputCls}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={preparedPassword}
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </Field>
        </div>
        <p className="mt-2 rounded-xl bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800">
          Email defaults to {defaultRegEmail(row.firstName || row.candidateName.split(/\s+/)[0] || "", row.passportNo)}.
          Password defaults to first name + passport number.
          <button
            type="button"
            onClick={() => void copy(preparedPassword, "password")}
            className="ml-2 font-extrabold text-[#0b2a5b] hover:underline"
          >
            {copied === "password" ? "Copied!" : "Copy password"}
          </button>
        </p>
        <div className="mt-3 flex justify-end">
          <RegPrimaryButton onClick={() => saveDetails.mutate()} disabled={saveDetails.isPending}>
            {saveDetails.isPending ? "Saving..." : "Save Details"}
          </RegPrimaryButton>
        </div>

        {/* Documents */}
        <h4 className="mb-2 mt-5 text-sm font-black text-[#0b2a5b]">Documents</h4>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 p-3">
            <p className="text-xs font-extrabold text-slate-500">PASSPORT DOC</p>
            {row.passportDocUrl ? (
              <div className="mt-2">
                <PassportImageViewer src={row.passportDocUrl} alt="Passport document" />
              </div>
            ) : (
              <p className="mt-2 text-sm font-semibold text-slate-400">Not attached yet</p>
            )}
            <button
              type="button"
              onClick={() => {
                setDocKind("passport");
                docFileRef.current?.click();
              }}
              className="mt-2 rounded-full border bg-white border-slate-200 px-3 py-1.5 text-xs font-bold text-[#0b2a5b] hover:bg-sky-50"
            >
              {row.passportDocUrl ? "Replace passport doc" : "Attach passport doc"}
            </button>
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <p className="text-xs font-extrabold text-slate-500">PICTURE DOC</p>
            {row.pictureDocUrl ? (
              <div className="mt-2">
                <PassportImageViewer src={row.pictureDocUrl} alt="Picture document" />
              </div>
            ) : (
              <p className="mt-2 text-sm font-semibold text-slate-400">Not attached yet</p>
            )}
            <button
              type="button"
              onClick={() => {
                setDocKind("picture");
                docFileRef.current?.click();
              }}
              className="mt-2 rounded-full border bg-white border-slate-200 px-3 py-1.5 text-xs font-bold text-[#0b2a5b] hover:bg-sky-50"
            >
              {row.pictureDocUrl ? "Replace picture doc" : "Attach picture doc"}
            </button>
          </div>
        </div>
        <input
          ref={docFileRef}
          type="file"
          accept="image/png,image/jpeg"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            void shrinkImageFile(f)
              .then((shrunk) => uploadDoc.mutate({ kind: docKind, ...shrunk }))
              .catch((err) =>
                setError(err instanceof Error ? err.message : "Could not read the image."),
              );
          }}
        />

        {/* Run board */}
        <h4 className="mb-2 mt-5 text-sm font-black text-[#0b2a5b]">
          Make Registration
        </h4>
        <ol className="space-y-1.5">
          {REG_RUN_STEPS.map((s) => {
            const done = s.n <= doneSteps;
            const current =
              !done &&
              ((runState === "validating" && s.n === doneSteps + 1) ||
                (runState === "awaiting_otp" && s.n === 5) ||
                (runState === "blocked" && s.n === doneSteps + 1));
            return (
              <li
                key={s.n}
                className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm ${
                  done
                    ? "bg-sky-50 font-bold text-[#0b2a5b]"
                    : current
                      ? "bg-sky-50 font-bold text-[#0b2a5b]"
                      : "bg-slate-50 font-semibold text-slate-500"
                }`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-black ${
                    done
                      ? "bg-[#0b2a5b] text-white"
                      : current
                        ? "bg-[#0ea5e9] text-white"
                        : "bg-slate-200 text-slate-500"
                  }`}
                >
                  {done ? "✓" : s.n}
                </span>
                <span className="flex-1">
                  {s.title}
                  <span className="ml-2 font-semibold opacity-70">{s.detail}</span>
                </span>
                <span className="text-xs font-extrabold">
                  {done ? "Done" : current ? "Waiting" : "—"}
                </span>
              </li>
            );
          })}
        </ol>
        {events.data?.events?.length ? (
          <div className="mt-2 max-h-32 space-y-1 overflow-y-auto rounded-xl bg-slate-50 p-3">
            {events.data.events.map((ev) => (
              <p key={ev.id} className="text-xs font-semibold text-slate-600">
                <span className="font-extrabold text-slate-800">
                  {ev.step > 0 ? `Step ${ev.step} — ` : ""}
                </span>
                {ev.detail}
              </p>
            ))}
          </div>
        ) : null}

        {runState === "awaiting_otp" ? (
          <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3">
            <p className="text-sm font-black text-sky-900">
              Enter the 6-digit code
            </p>
            <p className="mt-1 text-sm font-semibold text-sky-900">
              {row.runDetail ||
                `Qiwa sent the code to ${row.email} — read it from the Yopmail inbox and enter it below.`}
            </p>
            <div className="mt-3 flex gap-2">
              <input
                value={otpCode}
                onChange={(e) =>
                  setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                placeholder="6-digit code"
                inputMode="numeric"
                className="min-w-0 flex-1 rounded-xl border border-sky-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-[#0ea5e9]"
              />
              <button
                type="button"
                onClick={() => submitOtp.mutate()}
                disabled={submitOtp.isPending || otpCode.length !== 6}
                className="shrink-0 rounded-full bg-[#0b2a5b] px-3 py-2 text-sm font-extrabold text-white hover:brightness-110 disabled:opacity-50"
              >
                {submitOtp.isPending ? "Verifying..." : "Verify code"}
              </button>
            </div>
            <p className="mt-2 text-xs font-semibold text-sky-900">
              The code goes to this Yopmail inbox —{" "}
              <a
                href={YOPMAIL_URL}
                target="_blank"
                rel="noreferrer"
                className="font-extrabold text-[#0b2a5b] hover:underline"
              >
                Open Yopmail inbox →
              </a>{" "}
              <button
                type="button"
                onClick={() => resendOtp.mutate()}
                disabled={resendOtp.isPending}
                className="ml-2 font-extrabold text-[#0b2a5b] hover:underline disabled:opacity-50"
              >
                {resendOtp.isPending ? "Resending..." : "Resend code"}
              </button>
            </p>
          </div>
        ) : null}

        {runState === "success" && row.confirmationId ? (
          UUID_RE.test(row.confirmationId) ? (
          <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3">
            <p className="text-sm font-black text-[#0b2a5b]">
              SVP Registration Status: Success
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-sm font-bold text-[#0b2a5b]">
              Confirmation ID: {row.confirmationId}
              <button
                type="button"
                onClick={() => void copy(row.confirmationId, "confirmation")}
                className="flex items-center gap-1 rounded-full border bg-white border-sky-300 px-2 py-1 text-xs font-extrabold text-[#0b2a5b] hover:bg-sky-100"
              >
                <Copy size={12} /> {copied === "confirmation" ? "Copied!" : "Copy"}
              </button>
            </p>
            {row.takamolEntryCreated === 1 ? (
              <p className="mt-2 text-xs font-bold text-[#0b2a5b]">
                Takamol entry created.
              </p>
            ) : (
              <button
                type="button"
                onClick={() => createTakamol.mutate()}
                disabled={createTakamol.isPending}
                className="mt-2 rounded-full bg-[#0b2a5b] px-3 py-2 text-sm font-extrabold text-white hover:bg-[#0a1f45] disabled:opacity-50"
              >
                {createTakamol.isPending ? "Creating..." : "Create Takamol Entry"}
              </button>
            )}
          </div>
          ) : (
            <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3">
              <p className="text-sm font-black text-[#0b2a5b]">
                This Success is not verified
              </p>
              <p className="mt-1 text-sm font-bold text-[#0b2a5b]">
                The stored Confirmation ID does not look like one Qiwa
                issued (it should be a UUID) — no account was created
                on the main Qiwa site from this run. Ask an admin to
                reset the run and register for real.
              </p>
              {user.role === "admin" ? (
                <button
                  type="button"
                  onClick={() => resetRun.mutate()}
                  disabled={resetRun.isPending}
                  className="mt-2 rounded-full bg-[#0b2a5b] px-3 py-2 text-sm font-extrabold text-white hover:bg-[#0a1f45] disabled:opacity-50"
                >
                  {resetRun.isPending ? "Resetting..." : "Reset this run"}
                </button>
              ) : null}
            </div>
          )
        ) : (
          <>
            <div className="mt-3 flex flex-wrap gap-2">
              <RegPrimaryButton
                onClick={() => makeReg.mutate()}
                disabled={makeReg.isPending || runState === "success"}
              >
                {makeReg.isPending ? "Running..." : "Make Registration"}
              </RegPrimaryButton>
              {runState === "failed" || runState === "blocked" ? (
                <>
                  <RegGhostButton onClick={() => resetRun.mutate()} disabled={resetRun.isPending}>
                    Reset run
                  </RegGhostButton>
                  {onDeleteRequest ? (
                    <button
                      type="button"
                      onClick={() => onDeleteRequest(reg)}
                      className="flex items-center gap-1 rounded-full border border-red-200 px-3 py-2 text-sm font-extrabold text-red-600 hover:bg-red-50"
                    >
                      <Trash2 size={14} /> Delete entry
                    </button>
                  ) : null}
                </>
              ) : null}
            </div>
            {runState === "blocked" ? (
              <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3">
                <p className="text-sm font-bold text-sky-900">{row.runDetail}</p>
                <a
                  href={QIWA_REGISTER_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-block rounded-full bg-[#0b2a5b] px-3 py-2 text-sm font-extrabold text-white hover:brightness-110"
                >
                  Open the real Qiwa register page →
                </a>
                <div className="mt-3 space-y-1 text-sm font-semibold text-sky-900">
                  <p>
                    Email: {row.email}{" "}
                    <button
                      type="button"
                      onClick={() => void copy(row.email, "email")}
                      className="font-extrabold text-[#0b2a5b] hover:underline"
                    >
                      {copied === "email" ? "Copied!" : "Copy"}
                    </button>
                  </p>
                  <p>
                    Password: {preparedPassword}{" "}
                    <button
                      type="button"
                      onClick={() => void copy(preparedPassword, "password2")}
                      className="font-extrabold text-[#0b2a5b] hover:underline"
                    >
                      {copied === "password2" ? "Copied!" : "Copy"}
                    </button>
                  </p>
                  <p>
                    OTP: the 6-digit code goes to this Yopmail inbox — read it
                    there and enter it on the real Qiwa site.{" "}
                    <a
                      href={YOPMAIL_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="font-extrabold text-[#0b2a5b] hover:underline"
                    >
                      Open Yopmail inbox →
                    </a>
                  </p>
                </div>
                <div className="mt-3 flex gap-2">
                  <input
                    value={confirmationId}
                    onChange={(e) => setConfirmationId(e.target.value)}
                    placeholder="Paste the UUID Confirmation ID Qiwa gave you"
                    className="min-w-0 flex-1 rounded-xl border border-sky-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-[#0ea5e9]"
                  />
                  <button
                    type="button"
                    onClick={() => recordConf.mutate()}
                    disabled={recordConf.isPending || confirmationId.trim().length < 8}
                    className="shrink-0 rounded-full bg-[#0b2a5b] px-3 py-2 text-sm font-extrabold text-white hover:bg-[#0a1f45] disabled:opacity-50"
                  >
                    {recordConf.isPending ? "Saving..." : "Record Confirmation ID"}
                  </button>
                </div>
              </div>
            ) : null}
            {runState === "failed" && row.runDetail ? (
              <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-600">
                {row.runDetail}
              </p>
            ) : null}
            {runState === "idle" || runState === "ready" ? (
              <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-500">
                Make Registration submits the data to the real Qiwa site,
                step by step — Qiwa then sends the 6-digit code to the
                Yopmail inbox, which you enter here. If Qiwa asks for the
                reCAPTCHA check, the run stops here with the real
                register-page link: the captcha can only be solved on the
                real Qiwa site. VEO never fakes a submit or a Confirmation
                ID.
              </p>
            ) : null}
          </>
        )}
        <p className="mt-3 text-xs font-semibold text-slate-400">
          Signed in as {user.name} ({user.role}).
        </p>
      </div>
    </div>
  );
}

function RegistrationView({
  token,
  user,
  adminPanel = false,
  onGoToPaymentRequest,
}: {
  token: string;
  user: SessionUser;
  adminPanel?: boolean;
  onGoToPaymentRequest?: () => void;
}) {
  const queryClient = useQueryClient();
  const isAdmin = adminPanel && user.role === "admin";
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "success" | "failed" | "processing" | "ready"
  >("all");
  const [filterOpen, setFilterOpen] = useState(false);
  const [sortKey, setSortKey] = useState<RegSortKey | null>(null);
  const [sortDir, setSortDir] = useState<1 | -1>(1);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(readStoredPerPage);
  const [compact, setCompact] = useState(
    () => window.localStorage.getItem(REG_COMPACT_KEY) === "1",
  );
  const [entryOpen, setEntryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [infoReg, setInfoReg] = useState<RegRow | null>(null);
  const [ocrReg, setOcrReg] = useState<RegRow | null>(null);
  const [docReg, setDocReg] = useState<{
    row: RegRow;
    kind: "passport" | "picture";
  } | null>(null);
  const [deleteReg, setDeleteReg] = useState<RegRow | null>(null);
  const [manageReg, setManageReg] = useState<RegRow | null>(null);
  const [adminConfirmId, setAdminConfirmId] = useState("");
  const [nationality, setNationality] = useState(readStoredNationality);
  const [settingsNationality, setSettingsNationality] =
    useState(readStoredNationality);
  const [settingsPerPage, setSettingsPerPage] = useState(readStoredPerPage);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const regs = useQuery({
    queryKey: ["registrations", token, adminPanel ? "all" : "mine"],
    queryFn: () =>
      api.listRegistrations({ token, scope: adminPanel ? "all" : "mine" }),
  });
  // Cancel any in-flight list fetch before invalidating: a fetch that
  // started before the mutation snapshots the old list, and on a slow
  // connection its late answer can leave the list showing stale data
  // until the next navigation.
  const refresh = async () => {
    try {
      await queryClient.cancelQueries({ queryKey: ["registrations"] });
    } catch {
      // Cancellation failing must not block the invalidation below.
    }
    void queryClient.invalidateQueries({ queryKey: ["registrations"] });
    void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
  };

  const setStatus = useMutation({
    mutationFn: async (v: {
      id: number;
      status: "processing" | "ready" | "completed" | "rejected";
      confirmationId?: string;
    }) =>
      await api.updateRegistrationStatus({
        token,
        id: v.id,
        status: v.status,
        confirmationId: v.confirmationId ?? "",
      }),
    onSuccess: () => {
      setInfoReg(null);
      setAdminConfirmId("");
      refresh();
    },
  });
  const removeReg = useMutation({
    mutationFn: async (id: number) =>
      await api.deleteRegistration({ token, id }),
    onSuccess: () => {
      setDeleteReg(null);
      setOk("Failed entry deleted from the list.");
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });

  // List Status shows the real run outcome: Success only when Qiwa
  // confirmed (Confirmation ID recorded), Failed with the reason when
  // the run failed or is blocked at the submit step, Processing while a
  // run is in flight, Ready otherwise. The OCR result stays visible in
  // OCR View and View Info.
  const regRunDisplay = (
    r: RegRow,
  ): { key: string; label: string; cls: string } => {
    const st = r.runState;
    if (st === "success")
      return { key: "success", label: "Success", cls: "bg-sky-100 text-[#0b2a5b]" };
    if (st === "failed" || st === "blocked")
      return { key: "failed", label: "Failed", cls: "bg-red-100 text-red-600" };
    if (st === "validating" || st === "awaiting_otp")
      return {
        key: "processing",
        label: "Processing",
        cls: "bg-sky-100 text-[#0b2a5b]",
      };
    return { key: "ready", label: "Ready", cls: "bg-sky-100 text-sky-700" };
  };

  const rows = regs.data?.registrations ?? [];
  const activeFilters =
    (search.trim() ? 1 : 0) + (statusFilter === "all" ? 0 : 1);
  const filtered = rows.filter((r) => {
    if (statusFilter !== "all" && regRunDisplay(r).key !== statusFilter)
      return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.candidateName.toLowerCase().includes(q) ||
      r.passportNo.toLowerCase().includes(q) ||
      r.email.toLowerCase().includes(q)
    );
  });
  const sorted = [...filtered].sort((a, b) => {
    if (!sortKey) return 0;
    if (sortKey === "name")
      return sortDir * a.candidateName.localeCompare(b.candidateName);
    return (
      sortDir *
      regRunDisplay(a).label.localeCompare(regRunDisplay(b).label)
    );
  });
  const totalPages = Math.max(1, Math.ceil(sorted.length / perPage));
  const currentPage = Math.max(1, Math.min(page, totalPages));
  const from = sorted.length === 0 ? 0 : (currentPage - 1) * perPage + 1;
  const to = Math.min(sorted.length, currentPage * perPage);
  const pageRows = sorted.slice(
    (currentPage - 1) * perPage,
    currentPage * perPage,
  );

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, perPage]);

  const toggleSort = (key: RegSortKey) => {
    if (sortKey === key) setSortDir((d) => (d === 1 ? -1 : 1));
    else {
      setSortKey(key);
      setSortDir(1);
    }
  };
  const toggleCompact = () => {
    setCompact((c) => {
      window.localStorage.setItem(REG_COMPACT_KEY, c ? "0" : "1");
      return !c;
    });
  };
  const saveSettings = () => {
    const nat = settingsNationality.trim() || "Bangladesh";
    window.localStorage.setItem(REG_NATIONALITY_KEY, nat);
    window.localStorage.setItem(REG_PER_PAGE_KEY, String(settingsPerPage));
    setNationality(nat);
    setPerPage(settingsPerPage);
    setSettingsOpen(false);
    setOk("Settings saved.");
  };
  const cellPad = compact ? "px-4 py-2" : "px-4 py-3.5";

  return (
    <div className="-mx-4 -my-6 min-h-[75vh] bg-[#eaf4fb] px-4 py-6 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
      <nav className="text-sm font-semibold text-slate-500">
        SVP Registration <span className="mx-1 text-slate-400">›</span> List
      </nav>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[28px] font-black leading-tight text-[#0b2a5b]">
          <span className="bg-[linear-gradient(transparent_62%,#bae6fd_62%)] px-0.5">
            SVP Registration
          </span>
        </h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setError(null);
              setEntryOpen(true);
            }}
            className="flex items-center gap-1.5 rounded-full bg-[#0b2a5b] px-5 py-2.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#0a1f45]"
          >
            <Plus size={16} /> New Passport Entry
          </button>
          <button
            type="button"
            onClick={() => {
              setSettingsNationality(nationality);
              setSettingsPerPage(perPage);
              setSettingsOpen(true);
            }}
            className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-5 py-2.5 text-sm font-extrabold text-[#0b2a5b] shadow-sm transition hover:bg-sky-50"
          >
            <Settings size={16} /> Setting
          </button>
        </div>
      </div>

      <div className="mt-4 space-y-2">
        <FormError message={error} />
        {ok ? (
          <div className="flex items-start justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm font-bold text-[#0b2a5b]">
            <span>{ok}</span>
            <button
              type="button"
              onClick={() => setOk(null)}
              className="rounded-full p-1 hover:bg-sky-100"
              aria-label="Dismiss"
            >
              <X size={16} />
            </button>
          </div>
        ) : null}
      </div>

      <div className="mt-4 overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]">
        <div className="flex items-center justify-end gap-2 px-4 py-3">
          <div className="relative">
            <Search
              size={16}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search"
              aria-label="Search registrations"
              className="w-56 rounded-full border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm font-semibold text-[var(--text)] outline-none placeholder:text-slate-400 focus:border-[#0ea5e9]"
            />
          </div>
          <div className="relative">
            <button
              type="button"
              onClick={() => setFilterOpen((o) => !o)}
              className="relative rounded-full p-2.5 text-slate-500 hover:bg-sky-50"
              aria-label="Filter by status"
            >
              <Filter size={18} />
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0b2a5b] px-1 text-[10px] font-black text-white">
                {activeFilters}
              </span>
            </button>
            {filterOpen ? (
              <div className="absolute right-0 z-20 mt-1 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                {(
                  ["all", "success", "failed", "processing", "ready"] as const
                ).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setStatusFilter(s);
                      setFilterOpen(false);
                    }}
                    className={`flex w-full items-center justify-between px-4 py-2 text-left text-sm font-bold hover:bg-sky-50 ${
                      statusFilter === s
                        ? "text-[#0b2a5b]"
                        : "text-[#0b2a5b]"
                    }`}
                  >
                    {s === "all"
                      ? "All statuses"
                      : s === "success"
                        ? "Success"
                        : s === "failed"
                          ? "Failed"
                          : s === "processing"
                            ? "Processing"
                            : "Ready"}
                    {statusFilter === s ? <CheckCircle2 size={15} /> : null}
                  </button>
                ))}
                {activeFilters > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch("");
                      setStatusFilter("all");
                      setFilterOpen(false);
                    }}
                    className="w-full border-t border-slate-100 px-4 py-2 text-left text-sm font-bold text-red-600 hover:bg-sky-50"
                  >
                    Clear filters
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
          <button
            type="button"
            onClick={toggleCompact}
            className={`rounded-full p-2.5 hover:bg-sky-50 ${
              compact ? "text-[#0b2a5b]" : "text-slate-500"
            }`}
            aria-label="Toggle compact rows"
            title="Toggle compact rows"
          >
            <LayoutList size={18} />
          </button>
        </div>

        {regs.isPending ? (
          <p className="px-4 py-8 text-center font-semibold text-[var(--dim)]">
            Loading registrations…
          </p>
        ) : rows.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <p className="font-bold text-[var(--text)]">
              No SVP registrations yet.
            </p>
            <p className="mt-1 text-sm font-semibold text-[var(--dim)]">
              Add the first one with + New Passport Entry.
            </p>
          </div>
        ) : sorted.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <p className="font-bold text-[var(--text)]">
              No registrations match this search or filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setStatusFilter("all");
              }}
              className="mt-2 text-sm font-bold text-[#0ea5e9] hover:underline"
            >
              Clear search and filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr className="bg-[#eaf4fb] text-[#0b2a5b]">
                  <th className="px-4 py-3 font-extrabold">Entry</th>
                  <th className="px-4 py-3 font-extrabold">
                    <button
                      type="button"
                      onClick={() => toggleSort("name")}
                      className="flex items-center gap-1 hover:text-[#0ea5e9]"
                    >
                      Name
                      {sortKey === "name" ? (
                        sortDir === 1 ? (
                          <ChevronUp size={14} />
                        ) : (
                          <ChevronDown size={14} />
                        )
                      ) : (
                        <ChevronDown size={14} className="opacity-40" />
                      )}
                    </button>
                  </th>
                  <th className="px-4 py-3 font-extrabold">Passport</th>
                  <th className="px-4 py-3 font-extrabold">Passport Doc</th>
                  <th className="px-4 py-3 font-extrabold">Picture Doc</th>
                  <th className="px-4 py-3 font-extrabold">
                    <button
                      type="button"
                      onClick={() => toggleSort("status")}
                      className="flex items-center gap-1 hover:text-[#0ea5e9]"
                    >
                      Status
                      {sortKey === "status" ? (
                        sortDir === 1 ? (
                          <ChevronUp size={14} />
                        ) : (
                          <ChevronDown size={14} />
                        )
                      ) : (
                        <ChevronDown size={14} className="opacity-40" />
                      )}
                    </button>
                  </th>
                  <th className="px-4 py-3">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((r) => {
                  // "Failed" is the run outcome (runState failed/blocked) —
                  // the same state the status pill shows. The old gate used
                  // ocrStatus, which is always "success" on a created row,
                  // so no Failed row ever showed Delete.
                  const failed = regRunDisplay(r).key === "failed";
                  return (
                    <tr
                      key={r.id}
                      className="border-t border-slate-100 hover:bg-slate-50/60"
                    >
                      <td className={cellPad}>
                        <span className="inline-block rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-[11px] font-extrabold text-sky-600">
                          {r.entrySource || "OCR"}
                        </span>
                      </td>
                      <td className={cellPad}>
                        <p className="font-bold uppercase text-[var(--text)]">
                          {r.candidateName}
                        </p>
                        {isAdmin && r.agentName ? (
                          <p className="text-xs font-semibold text-[var(--dim)]">
                            Agent: {r.agentName}
                          </p>
                        ) : null}
                      </td>
                      <td className={`${cellPad} font-bold text-[var(--text)]`}>
                        {r.passportNo}
                      </td>
                      <td className={cellPad}>
                        {r.passportDocUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              setDocReg({ row: r, kind: "passport" })
                            }
                            className="rounded-full p-1 hover:bg-sky-50"
                            title="View passport document"
                            aria-label="View passport document"
                          >
                            <Paperclip size={18} className="text-[#0ea5e9]" />
                          </button>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className={cellPad}>
                        {r.pictureDocUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              setDocReg({ row: r, kind: "picture" })
                            }
                            className="rounded-full p-1 hover:bg-sky-50"
                            title="View picture document"
                            aria-label="View picture document"
                          >
                            <Paperclip size={18} className="text-[#0ea5e9]" />
                          </button>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className={cellPad}>
                        <span
                          title={r.runDetail || undefined}
                          className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-extrabold ${regRunDisplay(r).cls}`}
                        >
                          {regRunDisplay(r).label}
                        </span>
                      </td>
                      <td className={cellPad}>
                        <div className="flex items-center justify-end gap-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setManageReg(r)}
                            className="flex items-center gap-1 font-bold text-[#0b2a5b] hover:underline"
                          >
                            <Settings size={14} /> Manage
                          </button>
                          <button
                            type="button"
                            onClick={() => setInfoReg(r)}
                            className="flex items-center gap-1 font-bold text-[#0ea5e9] hover:underline"
                          >
                            <FileText size={14} /> View Info
                          </button>
                          <button
                            type="button"
                            onClick={() => setOcrReg(r)}
                            className="flex items-center gap-1 font-bold text-sky-600 hover:underline"
                          >
                            <Search size={14} /> OCR View
                          </button>
                          {failed ? (
                            <button
                              type="button"
                              onClick={() => setDeleteReg(r)}
                              className="flex items-center gap-1 font-bold text-red-600 hover:underline"
                            >
                              <Trash2 size={14} /> Delete
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {sorted.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold text-slate-600">
              Showing {from} to {to} of {sorted.length} results
            </p>
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-600">
              Per page
              <select
                value={perPage}
                onChange={(e) => setPerPage(Number(e.target.value))}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm font-bold text-[var(--text)] outline-none focus:border-[#0ea5e9]"
                aria-label="Results per page"
              >
                {[10, 20, 50].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
                className="rounded-full border bg-white border-slate-200 p-2 text-[#0b2a5b] hover:bg-sky-50 disabled:opacity-40"
                aria-label="Previous page"
              >
                <ChevronLeft size={16} />
              </button>
              {pageNumbers(totalPages, currentPage).map((p, i) =>
                p === "…" ? (
                  <span
                    key={`gap-${i}`}
                    className="px-1 text-sm font-bold text-slate-400"
                  >
                    …
                  </span>
                ) : (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPage(p)}
                    className={`min-w-9 rounded-full border px-2 py-1.5 text-sm font-extrabold ${
                      p === currentPage
                        ? "border-[#0ea5e9] bg-sky-50 text-[#0b2a5b]"
                        : "border-slate-200 text-[#0b2a5b] hover:bg-sky-50"
                    }`}
                  >
                    {p}
                  </button>
                ),
              )}
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages}
                className="rounded-full border bg-white border-slate-200 p-2 text-[#0b2a5b] hover:bg-sky-50 disabled:opacity-40"
                aria-label="Next page"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {entryOpen ? (
        <PassportEntryModal
          onGoToPaymentRequest={onGoToPaymentRequest}
          token={token}
          user={user}
          defaultNationality={nationality}
          onClose={() => setEntryOpen(false)}
          onCreated={async (email, name, id) => {
            setEntryOpen(false);
            setPage(1);
            setOk(
              `Registration saved for ${name}. Candidate email prepared: ${email}. Open Manage to run Make Registration.`,
            );
            // Put the new row in the list cache right away: the list must
            // show it on page 1 immediately, without waiting for a
            // background refetch — a slow or failed refetch left the list
            // showing "No SVP registrations yet" until navigation.
            try {
              await queryClient.cancelQueries({
                queryKey: ["registrations"],
              });
              const full = await api.getRegistration({ token, id });
              const created: RegRow = {
                ...full.registration,
                agentName: user.name,
              };
              const key = [
                "registrations",
                token,
                adminPanel ? "all" : "mine",
              ] as const;
              queryClient.setQueryData<{
                registrations: RegRow[];
              }>(key, (old) => ({
                registrations: [
                  created,
                  ...(old?.registrations ?? []).filter(
                    (r) => r.id !== created.id,
                  ),
                ],
              }));
            } catch {
              // Fall through to the invalidation below; the refetch will
              // pick the new row up.
            }
            refresh();
          }}
        />
      ) : null}

      {settingsOpen ? (
        <ListModal title="Setting" onClose={() => setSettingsOpen(false)}>
          <div className="space-y-3">
            <Field label="Default nationality / residence">
              <input
                className={inputCls}
                value={settingsNationality}
                onChange={(e) => setSettingsNationality(e.target.value)}
                placeholder="Bangladesh"
              />
            </Field>
            <Field label="Default entries per page">
              <select
                className={inputCls}
                value={settingsPerPage}
                onChange={(e) => setSettingsPerPage(Number(e.target.value))}
              >
                {[10, 20, 50].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </Field>
            <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-[var(--dim)]">
              Saved in this browser and applied to the list.
            </p>
            <div className="flex justify-end gap-2">
              <RegGhostButton onClick={() => setSettingsOpen(false)}>
                Back
              </RegGhostButton>
              <RegPrimaryButton onClick={saveSettings}>Save</RegPrimaryButton>
            </div>
          </div>
        </ListModal>
      ) : null}

      {infoReg ? (
        <ListModal
          title="Registration Info"
          onClose={() => setInfoReg(null)}
        >
          <dl className="space-y-2 text-sm">
            {(
              [
                ["Candidate", infoReg.candidateName],
                ["Passport", infoReg.passportNo],
                ["Nationality / residence", infoReg.nationality],
                ["Email", infoReg.email],
                ["Entry", infoReg.entrySource || "OCR"],
                [
                  "Passport doc",
                  infoReg.passportDocUrl ? "Attached" : "Not attached yet",
                ],
                [
                  "Picture doc",
                  infoReg.pictureDocUrl ? "Attached" : "Not attached yet",
                ],
                ["Created", fmtDate(infoReg.createdAt)],
                ...(isAdmin ? [["Agent", infoReg.agentName || "—"]] : []),
              ] as [string, string][]
            ).map(([label, value]) => (
              <div
                key={label}
                className="flex items-start justify-between gap-4 border-b border-slate-100 pb-2"
              >
                <dt className="font-semibold text-[var(--dim)]">{label}</dt>
                <dd className="text-right font-bold text-[var(--text)]">
                  {value}
                </dd>
              </div>
            ))}
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-2">
              <dt className="font-semibold text-[var(--dim)]">OCR result</dt>
              <dd>
                <span
                  className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
                    infoReg.ocrStatus === "failed"
                      ? "bg-red-100 text-red-600"
                      : "bg-sky-100 text-[#0b2a5b]"
                  }`}
                >
                  {infoReg.ocrStatus === "failed" ? "Failed" : "Success"}
                </span>
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-2">
              <dt className="font-semibold text-[var(--dim)]">
                Workflow status
              </dt>
              <dd>
                <StatusPill status={infoReg.status} />
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4">
              <dt className="font-semibold text-[var(--dim)]">
                Confirmation ID
              </dt>
              <dd className="text-right font-bold text-[var(--text)]">
                {infoReg.confirmationId
                  ? UUID_RE.test(infoReg.confirmationId)
                    ? infoReg.confirmationId
                    : "Not verified — not a Qiwa-issued ID"
                  : "—"}
              </dd>
            </div>
          </dl>
          {isAdmin ? (
            <div className="mt-4 space-y-2">
              <input
                value={adminConfirmId}
                onChange={(e) => setAdminConfirmId(e.target.value)}
                placeholder="Qiwa Confirmation ID (required to mark completed)"
                className={inputCls}
              />
              <div className="flex flex-wrap gap-2">
                {(["processing", "ready", "completed", "rejected"] as const).map(
                  (s) => (
                    <RegGhostButton
                      key={s}
                      onClick={() => {
                        if (
                          s === "completed" &&
                          adminConfirmId.trim().length < 8
                        ) {
                          setError(
                            "Marking completed needs the Confirmation ID Qiwa issued.",
                          );
                          return;
                        }
                        setStatus.mutate({
                          id: infoReg.id,
                          status: s,
                          confirmationId: adminConfirmId.trim(),
                        });
                      }}
                    >
                      Mark {s}
                    </RegGhostButton>
                  ),
                )}
              </div>
              <p className="text-xs font-semibold text-slate-400">
                A Confirmation ID is never invented here — paste the one Qiwa
                issued.
              </p>
            </div>
          ) : null}
        </ListModal>
      ) : null}

      {ocrReg ? (
        <ListModal title="OCR View" onClose={() => setOcrReg(null)}>
          <p className="mb-3 flex items-center gap-2 text-sm font-bold text-[var(--text)]">
            OCR result:
            <span
              className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
                ocrReg.ocrStatus === "failed"
                  ? "bg-red-100 text-red-600"
                  : "bg-sky-100 text-[#0b2a5b]"
              }`}
            >
              {ocrReg.ocrStatus === "failed" ? "Failed" : "Success"}
            </span>
          </p>
          <dl className="space-y-2 text-sm">
            {(
              [
                ["Name (OCR)", ocrReg.candidateName],
                ["Passport no (OCR)", ocrReg.passportNo],
                ["Nationality (OCR)", ocrReg.nationality],
                [
                  "Passport doc",
                  ocrReg.passportDocUrl ? "Attached" : "Not attached yet",
                ],
                [
                  "Picture doc",
                  ocrReg.pictureDocUrl ? "Attached" : "Not attached yet",
                ],
              ] as [string, string][]
            ).map(([label, value]) => (
              <div
                key={label}
                className="flex items-start justify-between gap-4 border-b border-slate-100 pb-2"
              >
                <dt className="font-semibold text-[var(--dim)]">{label}</dt>
                <dd className="text-right font-bold text-[var(--text)]">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {ocrReg.passportDocUrl ? (
            <div className="mt-3">
              <p className="mb-2 text-[11px] font-bold tracking-wide text-slate-500">
                PASSPORT DOCUMENT
              </p>
              <PassportImageViewer
                src={ocrReg.passportDocUrl}
                alt="Passport document"
              />
            </div>
          ) : null}
          {ocrReg.pictureDocUrl ? (
            <div className="mt-3">
              <p className="mb-2 text-[11px] font-bold tracking-wide text-slate-500">
                PICTURE DOCUMENT
              </p>
              <PassportImageViewer
                src={ocrReg.pictureDocUrl}
                alt="Picture document"
              />
            </div>
          ) : null}
          <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-[var(--dim)]">
            Fields come from the server OCR run (or Manual Entry). Use the
            magnifier above to check the scan against the extracted text,
            and correct any field from Manage.
          </p>
        </ListModal>
      ) : null}

      {docReg ? (
        <ListModal
          title={
            docReg.kind === "passport"
              ? "Passport Document"
              : "Picture Document"
          }
          onClose={() => setDocReg(null)}
        >
          <p className="mb-3 text-sm font-semibold text-[var(--dim)]">
            {docReg.row.candidateName} · {docReg.row.passportNo}
          </p>
          <PassportImageViewer
            src={
              docReg.kind === "passport"
                ? docReg.row.passportDocUrl
                : docReg.row.pictureDocUrl
            }
            alt={
              docReg.kind === "passport"
                ? "Passport document"
                : "Picture document"
            }
          />
        </ListModal>
      ) : null}

      {deleteReg ? (
        <ListModal title="Delete entry?" onClose={() => setDeleteReg(null)}>
          <p className="text-sm font-semibold text-[var(--dim)]">
            Delete the failed entry for{" "}
            <span className="font-black text-[var(--text)]">
              {deleteReg.candidateName} ({deleteReg.passportNo})
            </span>
            ? This cannot be undone.
          </p>
          <FormError message={error} />
          <div className="mt-4 flex justify-end gap-2">
            <RegGhostButton onClick={() => setDeleteReg(null)}>
              Cancel
            </RegGhostButton>
            <button
              type="button"
              onClick={() => removeReg.mutate(deleteReg.id)}
              disabled={removeReg.isPending}
              className="rounded-full bg-red-600 px-4 py-2 text-sm font-extrabold text-white hover:bg-red-700 disabled:opacity-50"
            >
              Delete
            </button>
          </div>
        </ListModal>
      ) : null}

      {manageReg ? (
        <ManageRegistrationModal
          token={token}
          user={user}
          reg={manageReg}
          onClose={() => setManageReg(null)}
          onChanged={refresh}
          onDeleteRequest={(r) => {
            setManageReg(null);
            setDeleteReg(r);
          }}
        />
      ) : null}
    </div>
  );
}


// ---------- my logs ----------

function LogsView({ token }: { token: string }) {
  const logs = useQuery({
    queryKey: ["logs", token],
    queryFn: () => api.listLogs({ token }),
  });
  return (
    <div>
      <PageTitle sub="Only successful payment and slip bookings, newest first.">
        My Logs
      </PageTitle>
      {logs.isPending ? (
        <p className="font-semibold text-[var(--dim)]">Loading logs…</p>
      ) : (logs.data?.logs.length ?? 0) === 0 ? (
        <EmptyState text="No successful slip yet. Payment success hole slip log ekhane show korbe." />
      ) : (
        <ol className="space-y-2.5">
          {logs.data?.logs.map((l) => (
            <li
              key={l.id}
              className="flex gap-3 rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
            >
              <ScrollText size={18} className="mt-0.5 shrink-0 text-[var(--accent)]" />
              <div className="min-w-0">
                <p className="text-[15px] font-black text-[var(--text)]">
                  {l.action}
                  {l.detail ? (
                    <span className="font-semibold text-[var(--dim)]">
                      {" "}
                      — {l.detail}
                    </span>
                  ) : null}
                </p>
                <p className="text-[13px] font-semibold text-[var(--dim)]">
                  {fmtDate(l.createdAt)}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// ---------- choice works ----------

function WorksView({
  token,
  manage,
  onGoToPaymentRequest,
}: {
  token: string;
  manage: boolean;
  onGoToPaymentRequest?: () => void;
}) {
  const queryClient = useQueryClient();
  const serviceGate = useServiceBalanceGate(token);
  const isAdmin = manage;
  const [title, setTitle] = useState("");
  const [center, setCenter] = useState("");
  const [rate, setRate] = useState("");
  const [slots, setSlots] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const works = useQuery({
    queryKey: ["works", token],
    queryFn: () => api.listWorks({ token }),
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["works"] });
    void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
  };

  const add = useMutation({
    mutationFn: async () =>
      await api.addWork({
        token,
        title,
        center,
        rate: Number(rate),
        slots: Number(slots),
      }),
    onSuccess: () => {
      setOk("Choice work published.");
      setTitle("");
      setCenter("");
      setRate("");
      setSlots("");
      refresh();
    },
    onError: (e) => { if (!serviceGate.showError(e) && !(e instanceof Error && e.message === "Insufficient fund")) setError(e instanceof Error ? e.message : "Failed."); },
  });
  const claim = useMutation({
    mutationFn: async (workId: number) => {
      if (!(await serviceGate.checkService("choice-work"))) throw new Error("Insufficient fund");
      return await api.claimWork({ token, workId });
    },
    onSuccess: () => {
      setOk("Work claimed. Finish the job, then mark it complete to bill it.");
      refresh();
    },
    onError: (e) => { if (!serviceGate.showError(e) && !(e instanceof Error && e.message === "Insufficient fund")) setError(e instanceof Error ? e.message : "Failed."); },
  });
  const complete = useMutation({
    mutationFn: async (workId: number) => {
      if (!(await serviceGate.checkService("choice-work"))) throw new Error("Insufficient fund");
      return await api.completeWork({ token, workId });
    },
    onSuccess: (res) => {
      setOk(`Work completed. ${taka(res.billed)} billed to your account.`);
      refresh();
    },
    onError: (e) => { if (!serviceGate.showError(e) && !(e instanceof Error && e.message === "Insufficient fund")) setError(e instanceof Error ? e.message : "Failed."); },
  });
  const setStatus = useMutation({
    mutationFn: async (v: { id: number; status: "open" | "closed" }) =>
      await api.setWorkStatus({ token, id: v.id, status: v.status }),
    onSuccess: refresh,
  });
  const del = useMutation({
    mutationFn: async (id: number) => await api.deleteWork({ token, id }),
    onSuccess: refresh,
    onError: (e) => { if (!serviceGate.showError(e) && !(e instanceof Error && e.message === "Insufficient fund")) setError(e instanceof Error ? e.message : "Failed."); },
  });

  return (
    <div>
      <PageTitle
        sub={
          manage
            ? "Admin Panel — publish choice works here and agents can claim them in their dashboard."
            : "Extra jobs published by the admin. Claim a slot, complete it, and the work rate is billed."
        }
      >
        {manage ? "Manage Choice Works" : "Choice Works"}
      </PageTitle>
      {isAdmin ? (
        <form
          className="mb-5 rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
          onSubmit={(ev) => {
            ev.preventDefault();
            setError(null);
            setOk(null);
            if (title.trim().length < 2) {
              setError("Enter the work title.");
              return;
            }
            if (!/^\d+$/.test(rate.trim()) || !/^\d+$/.test(slots.trim())) {
              setError("Rate and slots must be numbers.");
              return;
            }
            add.mutate();
          }}
        >
          <h3 className="mb-3 text-base font-black">Publish a Choice Work</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Title">
              <input
                {...FIELDS.addWork.title}
                className={inputCls}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. No Choice Work — Dhaka"
              />
            </Field>
            <Field label="Center">
              <input
                {...FIELDS.addWork.center}
                className={inputCls}
                value={center}
                onChange={(e) => setCenter(e.target.value)}
                placeholder="Center"
              />
            </Field>
            <Field label="Rate (BDT)">
              <input
                {...FIELDS.addWork.rate}
                className={inputCls}
                inputMode="numeric"
                value={rate}
                onChange={(e) => setRate(e.target.value.replace(/[^\d]/g, ""))}
                placeholder="150"
              />
            </Field>
            <Field label="Slots">
              <input
                {...FIELDS.addWork.slots}
                className={inputCls}
                inputMode="numeric"
                value={slots}
                onChange={(e) => setSlots(e.target.value.replace(/[^\d]/g, ""))}
                placeholder="10"
              />
            </Field>
          </div>
          <div className="mt-3">
            <PrimaryButton disabled={add.isPending}>Publish Work</PrimaryButton>
          </div>
        </form>
      ) : null}
      <div className="mb-3 space-y-2">
        <FormError message={error} />
        <FormOk message={ok} />
      </div>

      {works.isPending ? (
        <p className="font-semibold text-[var(--dim)]">Loading works…</p>
      ) : (works.data?.works.length ?? 0) === 0 ? (
        <EmptyState
          text={
            manage
              ? "No choice works yet. Publish the first one with the form above."
              : "No choice works right now. When the admin publishes one in the Admin Panel, it appears here for claiming."
          }
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {works.data?.works.map((w) => (
            <article
              key={w.id}
              className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
            >
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-[16px] font-black">{w.title}</h3>
                <StatusPill status={w.status} />
              </div>
              <p className="mt-1 text-sm font-semibold text-[var(--dim)]">
                {w.center ? `${w.center} · ` : ""}Rate {taka(w.rate)} · Slots{" "}
                {w.taken}/{w.slots} taken
              </p>
              {w.myClaim ? (
                <p className="mt-1 text-sm font-bold text-[var(--accent)]">
                  Your claim: {w.myClaim}
                </p>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {!manage && !w.myClaim && w.status === "open" ? (
                  <PrimaryButton
                    type="button"
                    disabled={claim.isPending}
                    onClick={() => {
                      setError(null);
                      setOk(null);
                      claim.mutate(w.id);
                    }}
                  >
                    Claim Work
                  </PrimaryButton>
                ) : null}
                {!manage && w.myClaim === "claimed" ? (
                  <PrimaryButton
                    type="button"
                    disabled={complete.isPending}
                    onClick={() => {
                      setError(null);
                      setOk(null);
                      complete.mutate(w.id);
                    }}
                  >
                    Mark Complete & Bill
                  </PrimaryButton>
                ) : null}
                {isAdmin ? (
                  <>
                    <GhostButton
                      onClick={() =>
                        setStatus.mutate({
                          id: w.id,
                          status: w.status === "open" ? "closed" : "open",
                        })
                      }
                    >
                      {w.status === "open" ? "Close" : "Reopen"}
                    </GhostButton>
                    <GhostButton danger onClick={() => del.mutate(w.id)}>
                      Delete
                    </GhostButton>
                  </>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      )}
      <InsufficientFundModal fund={serviceGate.fund} onClose={() => serviceGate.setFund(null)} onPaymentRequest={onGoToPaymentRequest} />
    </div>
  );
}

// ---------- payments request ----------

function PaymentsView({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"bKash" | "Nagad" | "Bank" | "Cash">(
    "bKash",
  );
  const [txnId, setTxnId] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const requests = useQuery({
    queryKey: ["my-payments", token],
    queryFn: () => api.listPaymentRequests({ token, scope: "mine" }),
  });
  const create = useMutation({
    mutationFn: async () =>
      await api.createPaymentRequest({
        token,
        amount: Number(amount),
        method,
        txnId,
        note,
      }),
    onSuccess: () => {
      setOk("Request sent. Your balance is credited as soon as the admin approves it.");
      setAmount("");
      setTxnId("");
      setNote("");
      void queryClient.invalidateQueries({ queryKey: ["my-payments"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });

  return (
    <div>
      <PageTitle sub="Send money, submit the details, and the admin credits your balance on approval.">
        Payments Request
      </PageTitle>
      <form
        className="mb-5 rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
        onSubmit={(ev) => {
          ev.preventDefault();
          setError(null);
          setOk(null);
          if (!/^\d+$/.test(amount.trim()) || Number(amount) < 10) {
            setError("Enter an amount of at least ৳ 10.");
            return;
          }
          create.mutate();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Amount (BDT)">
            <input
              {...FIELDS.createPaymentRequest.amount}
              className={inputCls}
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="1000"
            />
          </Field>
          <Field label="Method">
            <select
              aria-label="Payment method"
              className={inputCls}
              value={method}
              onChange={(e) =>
                setMethod(e.target.value as "bKash" | "Nagad" | "Bank" | "Cash")
              }
            >
              <option value="bKash">bKash</option>
              <option value="Nagad">Nagad</option>
              <option value="Bank">Bank</option>
              <option value="Cash">Cash</option>
            </select>
          </Field>
          <Field label="Transaction ID">
            <input
              {...FIELDS.createPaymentRequest.txnId}
              className={inputCls}
              value={txnId}
              onChange={(e) => setTxnId(e.target.value)}
              placeholder="bKash TrxID"
            />
          </Field>
          <Field label="Note (optional)">
            <input
              {...FIELDS.createPaymentRequest.note}
              className={inputCls}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Note"
            />
          </Field>
        </div>
        <div className="mt-4">
          <PrimaryButton disabled={create.isPending}>
            Submit Request
          </PrimaryButton>
        </div>
        <div className="mt-2 space-y-2">
          <FormError message={cleanBookingUiMessage(error)} />
          <FormOk message={cleanBookingUiMessage(ok)} />
        </div>
      </form>

      {requests.isPending ? (
        <p className="font-semibold text-[var(--dim)]">Loading requests…</p>
      ) : (requests.data?.requests.length ?? 0) === 0 ? (
        <EmptyState text="You have not made a payment request yet." />
      ) : (
        <div className="space-y-3">
          {requests.data?.requests.map((r) => (
            <article
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
            >
              <div>
                <p className="text-[16px] font-black">
                  {taka(r.amount)}{" "}
                  <span className="text-sm font-bold text-[var(--dim)]">
                    via {r.method}
                    {r.txnId ? ` · Txn ${r.txnId}` : ""}
                  </span>
                </p>
                <p className="text-[13px] font-semibold text-[var(--dim)]">
                  {fmtDate(r.createdAt)}
                  {r.note ? ` · ${r.note}` : ""}
                </p>
                {r.status === "rejected" && r.rejectionReason ? (
                  <p className="mt-1 text-[13px] font-bold text-red-600">
                    Reason: {r.rejectionReason}
                  </p>
                ) : null}
              </div>
              <StatusPill status={r.status} />
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- transaction & bill reports ----------

function TransactionsView({
  token,
  billsOnly,
  scope = "mine",
}: {
  token: string;
  billsOnly: boolean;
  scope?: "mine" | "all";
}) {
  const isAdmin = scope === "all";
  const tx = useQuery({
    queryKey: ["transactions", token, billsOnly ? "bill" : "all", scope],
    queryFn: () =>
      api.listTransactions({
        token,
        type: billsOnly ? "bill" : "all",
        scope,
      }),
  });
  const rows = tx.data?.transactions ?? [];
  const total = rows.reduce((s, t) => s + t.amount, 0);
  const typeLabel: Record<string, string> = {
    bill: "Bill",
    payment: "Payment",
    loan: "Loan",
    adjustment: "Adjustment",
    auto_payment: "SVP Auto Payment",
  };
  return (
    <div>
      <PageTitle
        sub={
          isAdmin
            ? "Admin Panel — every agent's balance movements, newest first."
            : billsOnly
              ? "Every bill charged to the account — entry fees and completed choice works."
              : "Every balance movement on the account, newest first."
        }
      >
        {isAdmin
          ? "All Transactions"
          : billsOnly
            ? "Bill Report"
            : "Transaction Report"}
      </PageTitle>
      {tx.isPending ? (
        <p className="font-semibold text-[var(--dim)]">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState
          text={
            billsOnly
              ? "No bills yet. Entry fees and completed choice works will appear here."
              : "No transactions yet. Payments, bills and adjustments will appear here."
          }
        />
      ) : (
        <>
          <div className="overflow-hidden rounded-2xl bg-white shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]">
            <table className="w-full text-left text-[15px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-xs uppercase tracking-wider text-[var(--dim)]">
                  <th className="px-4 py-3 font-extrabold">Details</th>
                  {isAdmin ? (
                    <th className="hidden px-4 py-3 font-extrabold md:table-cell">Agent</th>
                  ) : null}
                  <th className="px-4 py-3 font-extrabold">Type</th>
                  <th className="px-4 py-3 text-right font-extrabold">Amount</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => (
                  <tr key={t.id} className="border-b border-[var(--border)] last:border-0">
                    <td className="px-4 py-3">
                      <p className="font-bold">{t.note || typeLabel[t.type] || t.type}</p>
                      <p className="text-[13px] font-semibold text-[var(--dim)]">
                        {fmtDate(t.createdAt)}
                      </p>
                    </td>
                    {isAdmin ? (
                      <td className="hidden px-4 py-3 font-semibold text-[var(--dim)] md:table-cell">
                        {t.agentName}
                      </td>
                    ) : null}
                    <td className="px-4 py-3">
                      <StatusPill status={t.type === "bill" ? "processing" : "completed"} />
                      <span className="ml-1 hidden text-[13px] font-bold text-[var(--dim)] sm:inline">
                        {typeLabel[t.type] ?? t.type}
                      </span>
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-black ${
                        t.type === "bill" ? "text-[var(--red)]" : "text-[var(--green)]"
                      }`}
                    >
                      {t.type === "bill" ? "−" : "+"}
                      {taka(t.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-right text-[15px] font-black text-[var(--text)]">
            Total shown: {taka(total)}
          </p>
        </>
      )}
    </div>
  );
}

// ---------- card management ----------

function CardsView({ token, onGoToPaymentRequest }: { token: string; onGoToPaymentRequest?: () => void }) {
  const queryClient = useQueryClient();
  const serviceGate = useServiceBalanceGate(token);
  const [label, setLabel] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const cards = useQuery({
    queryKey: ["cards", token],
    queryFn: () => api.listCards({ token }),
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["cards"] });
    void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
  };
  const add = useMutation({
    mutationFn: async () => await api.addCard({ token, label, cardNumber }),
    onSuccess: (res) => {
      setOk(`Card saved (•••• ${res.last4}). Only the label and last 4 digits are stored.`);
      setLabel("");
      setCardNumber("");
      refresh();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });
  const del = useMutation({
    mutationFn: async (id: number) => await api.deleteCard({ token, id }),
    onSuccess: refresh,
  });
  const toggle = useMutation({
    mutationFn: async (enabled: boolean) => {
      if (enabled && !(await serviceGate.checkService("svp-auto-payment"))) throw new Error("Insufficient fund");
      return await api.setAutoPayment({ token, enabled });
    },
    onSuccess: refresh,
    onError: (e) => { serviceGate.showError(e); },
  });

  const enabled = cards.data?.autoPaymentEnabled ?? false;

  return (
    <div>
      <PageTitle sub="Cards used for SVP auto payment. Only the label and last 4 digits are ever stored.">
        Card Management
      </PageTitle>

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]">
        <div>
          <p className="text-[16px] font-black">SVP Auto Payment</p>
          <p className="text-sm font-semibold text-[var(--dim)]">
            {enabled
              ? "On — SVP fees can be charged to your saved card."
              : "Off — turn it on to pay SVP fees automatically."}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Toggle SVP auto payment"
          onClick={() => toggle.mutate(!enabled)}
          className={`relative h-8 w-14 shrink-0 rounded-full transition ${
            enabled ? "bg-[var(--green)]" : "bg-slate-300"
          }`}
        >
          <span
            className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${
              enabled ? "left-7" : "left-1"
            }`}
          />
        </button>
      </div>

      <form
        className="mb-5 rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
        onSubmit={(ev) => {
          ev.preventDefault();
          setError(null);
          setOk(null);
          if (label.trim().length < 2) {
            setError("Give the card a label, e.g. My Visa Card.");
            return;
          }
          if (!/^\d{12,19}$/.test(cardNumber.replace(/\s/g, ""))) {
            setError("Enter the card number (12–19 digits).");
            return;
          }
          add.mutate();
        }}
      >
        <h3 className="mb-3 text-base font-black">Add Card</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Card label">
            <input
              {...FIELDS.addCard.label}
              className={inputCls}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. My Visa Card"
            />
          </Field>
          <Field label="Card number">
            <input
              {...FIELDS.addCard.cardNumber}
              className={inputCls}
              inputMode="numeric"
              autoComplete="cc-number"
              value={cardNumber}
              onChange={(e) =>
                setCardNumber(e.target.value.replace(/[^\d]/g, ""))
              }
              placeholder="Card number digits"
            />
          </Field>
        </div>
        <div className="mt-3">
          <PrimaryButton disabled={add.isPending}>Save Card</PrimaryButton>
        </div>
        <div className="mt-2 space-y-2">
          <FormError message={cleanBookingUiMessage(error)} />
          <FormOk message={cleanBookingUiMessage(ok)} />
        </div>
      </form>

      {cards.isPending ? (
        <p className="font-semibold text-[var(--dim)]">Loading cards…</p>
      ) : (cards.data?.cards.length ?? 0) === 0 ? (
        <EmptyState text="No saved cards yet. Add one above to use SVP auto payment." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {cards.data?.cards.map((c) => (
            <article
              key={c.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
            >
              <p className="flex items-center gap-3 text-[16px] font-black">
                <CreditCard size={20} className="text-[var(--accent)]" />
                {c.label}
                <span className="text-sm font-bold text-[var(--dim)]">
                  •••• {c.last4}
                </span>
              </p>
              <GhostButton danger onClick={() => del.mutate(c.id)}>
                Remove
              </GhostButton>
            </article>
          ))}
        </div>
      )}
      <InsufficientFundModal fund={serviceGate.fund} onClose={() => serviceGate.setFund(null)} onPaymentRequest={onGoToPaymentRequest} />
    </div>
  );
}

// ---------- payment monitor (admin) ----------

function MonitorView({
  token,
  user,
  adminPanel = false,
}: {
  token: string;
  user: SessionUser;
  adminPanel?: boolean;
}) {
  const queryClient = useQueryClient();
  const isAdmin = adminPanel && user.role === "admin";
  const [error, setError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<{
    id: number;
    amount: number;
    agentName: string;
  } | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const requests = useQuery({
    queryKey: ["monitor-payments", token, adminPanel ? "all" : "mine"],
    queryFn: () =>
      api.listPaymentRequests({ token, scope: adminPanel ? "all" : "mine" }),
  });
  const decide = useMutation({
    mutationFn: async (v: {
      id: number;
      decision: "approved" | "rejected";
      rejectionReason?: string;
    }) =>
      await api.decidePaymentRequest({
        token,
        id: v.id,
        decision: v.decision,
        rejectionReason: v.rejectionReason,
      }),
    onSuccess: () => {
      setRejecting(null);
      setRejectionReason("");
      void queryClient.invalidateQueries({ queryKey: ["monitor-payments"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });

  const rows = requests.data?.requests ?? [];
  const pending = rows.filter((r) => r.status === "pending");
  const decided = rows.filter((r) => r.status !== "pending");

  const renderRow = (r: (typeof rows)[number]) => (
    <article
      key={r.id}
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
    >
      <div>
        <p className="text-[16px] font-black">
          {taka(r.amount)}{" "}
          <span className="text-sm font-bold text-[var(--dim)]">
            {isAdmin ? `${r.agentName} · ` : ""}via {r.method}
            {r.txnId ? ` · Txn ${r.txnId}` : ""}
          </span>
        </p>
        <p className="text-[13px] font-semibold text-[var(--dim)]">
          {fmtDate(r.createdAt)}
          {r.note ? ` · ${r.note}` : ""}
        </p>
        {r.status === "rejected" && r.rejectionReason ? (
          <p className="mt-1 text-[13px] font-bold text-red-600">
            Reason: {r.rejectionReason}
          </p>
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        <StatusPill status={r.status} />
        {isAdmin && r.status === "pending" ? (
          <>
            <GhostButton
              onClick={() => decide.mutate({ id: r.id, decision: "approved" })}
            >
              Approve
            </GhostButton>
            <GhostButton
              danger
              onClick={() => {
                setError(null);
                setRejectionReason("");
                setRejecting({
                  id: r.id,
                  amount: r.amount,
                  agentName: r.agentName,
                });
              }}
            >
              Reject
            </GhostButton>
          </>
        ) : null}
      </div>
    </article>
  );

  return (
    <div>
      <PageTitle
        sub={
          isAdmin
            ? "Admin Panel — approve payment requests to credit agent balances. Approving records a payment transaction automatically."
            : "Your payment requests and their status."
        }
      >
        {isAdmin ? "Payment Approvals" : "Payment Monitor"}
      </PageTitle>
      <div className="mb-3">
        <FormError message={error} />
      </div>
      {requests.isPending ? (
        <p className="font-semibold text-[var(--dim)]">Loading…</p>
      ) : rows.length === 0 ? (
        <EmptyState text="No payment requests yet." />
      ) : (
        <div className="space-y-6">
          <section>
            <h3 className="mb-2 text-base font-black text-[var(--text)]">
              Pending ({pending.length})
            </h3>
            {pending.length === 0 ? (
              <p className="font-semibold text-[var(--dim)]">
                Nothing waiting for a decision.
              </p>
            ) : (
              <div className="space-y-3">{pending.map(renderRow)}</div>
            )}
          </section>
          {decided.length > 0 ? (
            <section>
              <h3 className="mb-2 text-base font-black text-[var(--text)]">
                Decided ({decided.length})
              </h3>
              <div className="space-y-3">{decided.map(renderRow)}</div>
            </section>
          ) : null}
        </div>
      )}
      {rejecting ? (
        <ListModal
          title="Reject payment?"
          onClose={() => {
            if (!decide.isPending) setRejecting(null);
          }}
        >
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              const reason = rejectionReason.trim();
              if (!reason) {
                setError("Reject korar reason likho.");
                return;
              }
              setError(null);
              decide.mutate({
                id: rejecting.id,
                decision: "rejected",
                rejectionReason: reason,
              });
            }}
          >
            <p className="mb-3 text-sm font-semibold text-[var(--dim)]">
              {taka(rejecting.amount)}
              {rejecting.agentName ? ` · ${rejecting.agentName}` : ""} — agent
              ei reason ta dekhte parbe.
            </p>
            <Field label="Rejection reason">
              <textarea
                {...FIELDS.decidePaymentRequest.rejectionReason}
                className={`${inputCls} min-h-24 resize-y`}
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="Reason likho — e.g. Txn ID vul / payment pawa jayni"
                autoFocus
              />
            </Field>
            <div className="mt-4 flex flex-wrap gap-2">
              <PrimaryButton
                disabled={decide.isPending || !rejectionReason.trim()}
              >
                Reject Payment
              </PrimaryButton>
              <GhostButton
                onClick={() => setRejecting(null)}
              >
                Cancel
              </GhostButton>
            </div>
          </form>
        </ListModal>
      ) : null}
    </div>
  );
}

// ---------- staff users (admin) ----------

type UserRow = SessionUser;

function StaffView({ token, me }: { token: string; me: SessionUser }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"admin" | "agent">("agent");
  const [rate, setRate] = useState("0");
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [adjusting, setAdjusting] = useState<UserRow | null>(null);
  const [adjAmount, setAdjAmount] = useState("");
  const [adjKind, setAdjKind] = useState<
    "payment" | "loan" | "adjustment" | "auto_payment"
  >("adjustment");
  const [adjNote, setAdjNote] = useState("");
  const [resetting, setResetting] = useState<UserRow | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const staffNameAutofill = useAutofillLock();
  const staffMobileAutofill = useAutofillLock();
  const staffPasswordAutofill = useAutofillLock();
  const resetPasswordAutofill = useAutofillLock();

  const users = useQuery({
    queryKey: ["users", token],
    queryFn: () => api.listUsers({ token }),
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["users"] });
    void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    void queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
  };
  const fail = (e: unknown) =>
    setError(e instanceof Error ? e.message : "Failed.");

  const create = useMutation({
    mutationFn: async () =>
      await api.createStaffUser({
        token,
        name,
        phoneNumber,
        password,
        role,
        rate: Number(rate),
      }),
    onSuccess: () => {
      setOk(`Account created for ${phoneNumber}. They can log in right away.`);
      setName("");
      setPhoneNumber("");
      setPassword("");
      setRate("0");
      staffNameAutofill.reset();
      staffMobileAutofill.reset();
      staffPasswordAutofill.reset();
      refresh();
    },
    onError: fail,
  });
  const update = useMutation({
    mutationFn: async () => {
      if (!editing) throw new Error("Nothing selected.");
      return await api.updateUser({
        token,
        userId: editing.id,
        name: editing.name,
        role: editing.role,
        status: editing.status,
        rate: editing.rate,
        loanBalance: editing.loanBalance,
      });
    },
    onSuccess: () => {
      setOk("Account updated.");
      setEditing(null);
      refresh();
    },
    onError: fail,
  });
  const adjust = useMutation({
    mutationFn: async () => {
      if (!adjusting) throw new Error("Nothing selected.");
      return await api.adjustBalance({
        token,
        userId: adjusting.id,
        amount: Number(adjAmount),
        kind: adjKind,
        note: adjNote,
      });
    },
    onSuccess: (res) => {
      setOk(`Balance adjusted. New balance: ${taka(res.balance)}.`);
      setAdjusting(null);
      setAdjAmount("");
      setAdjNote("");
      refresh();
    },
    onError: fail,
  });
  const reset = useMutation({
    mutationFn: async () => {
      if (!resetting) throw new Error("Nothing selected.");
      return await api.resetUserPassword({
        token,
        userId: resetting.id,
        newPassword,
      });
    },
    onSuccess: () => {
      setOk(`Password reset for ${resetting ? accountDisplayId(resetting) : "user"}.`);
      setResetting(null);
      setNewPassword("");
      resetPasswordAutofill.reset();
    },
    onError: fail,
  });

  return (
    <div>
      <PageTitle sub="All accounts. Create staff, set rates, suspend accounts, adjust balances.">
        Staff Users
      </PageTitle>

      <form
        autoComplete="off"
        className="mb-5 rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
        onSubmit={(ev) => {
          ev.preventDefault();
          setError(null);
          setOk(null);
          if (name.trim().length < 2) return setError("Enter the full name.");
          if (!isValidPhoneNumber(phoneNumber))
            return setError("Enter a valid mobile number, for example 01XXXXXXXXX or +8801XXXXXXXXX.");
          if (password.length < 6)
            return setError("Password must be at least 6 characters.");
          create.mutate();
        }}
      >
        <h3 className="mb-3 text-base font-black">Create Account</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Field label="Full name">
            <input
              {...FIELDS.createStaffUser.name}
              name="veo-staff-display-name"
              className={inputCls}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Full name"
              autoComplete="off"
              {...staffNameAutofill.props}
            />
          </Field>
          <Field label="Mobile number">
            <input
              {...FIELDS.createStaffUser.phoneNumber}
              name="veo-staff-mobile"
              className={`${inputCls} placeholder:translate-x-1`}
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              placeholder="01XXXXXXXXX or +8801XXXXXXXXX"
              autoComplete="off"
              inputMode="tel"
              type="tel"
              {...staffMobileAutofill.props}
            />
          </Field>
          <Field label="Password">
            <input
              {...FIELDS.createStaffUser.password}
              name="veo-staff-secret"
              className={inputCls}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              autoComplete="new-password"
              {...staffPasswordAutofill.props}
            />
          </Field>
          <Field label="Role">
            <select
              aria-label="Role for new account"
              className={inputCls}
              value={role}
              onChange={(e) => setRole(e.target.value as "admin" | "agent")}
            >
              <option value="agent">Agent</option>
              <option value="admin">Admin</option>
            </select>
          </Field>
          <Field label="Rate (BDT per entry)">
            <input
              {...FIELDS.createStaffUser.rate}
              className={inputCls}
              inputMode="numeric"
              value={rate}
              onChange={(e) => setRate(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="150"
            />
          </Field>
        </div>
        <div className="mt-3">
          <PrimaryButton disabled={create.isPending}>
            Create Account
          </PrimaryButton>
        </div>
      </form>

      <div className="mb-3 space-y-2">
        <FormError message={error} />
        <FormOk message={ok} />
      </div>

      {editing ? (
        <form
          className="mb-5 rounded-2xl border-2 border-[#0ea5e9] bg-white p-5"
          onSubmit={(ev) => {
            ev.preventDefault();
            setError(null);
            setOk(null);
            update.mutate();
          }}
        >
          <h3 className="mb-3 text-base font-black">
            Edit — {accountDisplayId(editing)}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Full name">
              <input
                {...FIELDS.updateUser.name}
                className={inputCls}
                aria-label="Full name"
                value={editing.name}
                onChange={(e) =>
                  setEditing({ ...editing, name: e.target.value })
                }
              />
            </Field>
            <Field label="Role">
              <select
                aria-label="Role"
                className={inputCls}
                value={editing.role}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    role: e.target.value as "admin" | "agent",
                  })
                }
              >
                <option value="agent">Agent</option>
                <option value="admin">Admin</option>
              </select>
            </Field>
            <Field label="Status">
              <select
                aria-label="Status"
                className={inputCls}
                value={editing.status}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    status: e.target.value as "active" | "suspended",
                  })
                }
              >
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
              </select>
            </Field>
            <Field label="Rate (BDT)">
              <input
                {...FIELDS.updateUser.rate}
                className={inputCls}
                aria-label="Rate (BDT)"
                inputMode="numeric"
                value={String(editing.rate)}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    rate: Number(e.target.value.replace(/[^\d]/g, "") || 0),
                  })
                }
              />
            </Field>
            <Field label="Loan balance (BDT)">
              <input
                {...FIELDS.updateUser.loanBalance}
                className={inputCls}
                aria-label="Loan balance (BDT)"
                inputMode="numeric"
                value={String(editing.loanBalance)}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    loanBalance: Number(
                      e.target.value.replace(/[^\d]/g, "") || 0,
                    ),
                  })
                }
              />
            </Field>
          </div>
          <div className="mt-3 flex gap-2">
            <PrimaryButton disabled={update.isPending}>Save</PrimaryButton>
            <GhostButton onClick={() => setEditing(null)}>Cancel</GhostButton>
          </div>
        </form>
      ) : null}

      {adjusting ? (
        <form
          className="mb-5 rounded-2xl border-2 border-[var(--accent)] bg-white p-5"
          onSubmit={(ev) => {
            ev.preventDefault();
            setError(null);
            setOk(null);
            if (!/^-?\d+$/.test(adjAmount.trim()) || Number(adjAmount) === 0) {
              setError("Enter a non-zero amount. Use a minus sign to deduct.");
              return;
            }
            adjust.mutate();
          }}
        >
          <h3 className="mb-3 text-base font-black">
            Adjust Balance — {adjusting.name} (now {taka(adjusting.balance)})
          </h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Amount (BDT, − to deduct)">
              <input
                {...FIELDS.adjustBalance.amount}
                className={inputCls}
                inputMode="numeric"
                value={adjAmount}
                onChange={(e) =>
                  setAdjAmount(e.target.value.replace(/[^\d-]/g, ""))
                }
                placeholder="500 or -200"
              />
            </Field>
            <Field label="Record as">
              <select
                aria-label="Adjustment kind"
                className={inputCls}
                value={adjKind}
                onChange={(e) =>
                  setAdjKind(
                    e.target.value as
                      | "payment"
                      | "loan"
                      | "adjustment"
                      | "auto_payment",
                  )
                }
              >
                <option value="adjustment">Adjustment</option>
                <option value="payment">Payment</option>
                <option value="loan">Loan</option>
                <option value="auto_payment">SVP Auto Payment</option>
              </select>
            </Field>
            <Field label="Note (optional)">
              <input
                {...FIELDS.adjustBalance.note}
                className={inputCls}
                value={adjNote}
                onChange={(e) => setAdjNote(e.target.value)}
                placeholder="Reason"
              />
            </Field>
          </div>
          <div className="mt-3 flex gap-2">
            <PrimaryButton disabled={adjust.isPending}>
              Apply Adjustment
            </PrimaryButton>
            <GhostButton onClick={() => setAdjusting(null)}>Cancel</GhostButton>
          </div>
        </form>
      ) : null}

      {resetting ? (
        <form
          autoComplete="off"
          className="mb-5 rounded-2xl border-2 border-red-300 bg-white p-5"
          onSubmit={(ev) => {
            ev.preventDefault();
            setError(null);
            setOk(null);
            if (newPassword.length < 6) {
              setError("New password must be at least 6 characters.");
              return;
            }
            reset.mutate();
          }}
        >
          <h3 className="mb-3 text-base font-black">
            Reset Password — {accountDisplayId(resetting)}
          </h3>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              {...FIELDS.resetUserPassword.newPassword}
              name="veo-staff-reset-secret"
              className={inputCls}
              type="password"
              aria-label="New password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password"
              autoComplete="new-password"
              {...resetPasswordAutofill.props}
            />
            <div className="flex gap-2">
              <PrimaryButton disabled={reset.isPending}>
                Set Password
              </PrimaryButton>
              <GhostButton
                onClick={() => {
                  setResetting(null);
                  setNewPassword("");
                  resetPasswordAutofill.reset();
                }}
              >
                Cancel
              </GhostButton>
            </div>
          </div>
        </form>
      ) : null}

      {users.isPending ? (
        <p className="font-semibold text-[var(--dim)]">Loading accounts…</p>
      ) : (
        <div className="space-y-3">
          {users.data?.users.map((u) => (
            <article
              key={u.id}
              className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
            >
              <div className="flex flex-wrap items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0b2a5b] text-lg font-black text-white">
                  {initial(u.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[16px] font-black">
                    {u.name}{" "}
                    <span className="text-sm font-bold text-[var(--dim)]">
                      {accountDisplayId(u)}
                      {u.id === me.id ? " (you)" : ""}
                    </span>
                  </p>
                  <p className="text-[13px] font-semibold text-[var(--dim)]">
                    Balance {taka(u.balance)} · Rate {taka(u.rate)} · Loan{" "}
                    {taka(u.loanBalance)} · Joined {fmtDate(u.createdAt)}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold capitalize ${
                    u.role === "admin"
                      ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {u.role === "admin" ? "Admin" : u.role === "sub_agent" ? "Sub Agent" : "Agent"}
                </span>
                <StatusPill status={u.status} />
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <GhostButton onClick={() => setEditing(u)}>Edit</GhostButton>
                <GhostButton onClick={() => setAdjusting(u)}>
                  Adjust Balance
                </GhostButton>
                <GhostButton
                  onClick={() => {
                    setNewPassword("");
                    resetPasswordAutofill.reset();
                    setResetting(u);
                  }}
                >
                  Reset Password
                </GhostButton>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- sub management (parent agent) ----------
// Screenshot pages: Sub Agents, Sub Agent Payments, Sub Agent Bill,
// Sub Agent Balance, Sub Agent Report, Share Balance, Payment
// Method, Settings. Sub agents only get Exam Booking, Reschedule
// Booking and SVP Registration (server-enforced).

type SubTab =
  | "agents"
  | "payments"
  | "bill"
  | "balance"
  | "report"
  | "share"
  | "paymentMethod"
  | "settings";

const SUB_TAB_TITLES: Record<SubTab, string> = {
  agents: "Sub Agents",
  payments: "Sub Agent Payments",
  bill: "Sub Agent Bill",
  balance: "Sub Agent Balance",
  report: "Sub Agent Report",
  share: "Share Balance",
  paymentMethod: "Payment Method",
  settings: "Settings",
};

function SubManagementView({ token, tab }: { token: string; tab: SubTab }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [password, setPassword] = useState("");
  const [rate, setRate] = useState("0");
  const [shareSubId, setShareSubId] = useState("");
  const [shareAmount, setShareAmount] = useState("");
  const [shareNote, setShareNote] = useState("");
  const [pm, setPm] = useState({
    method: "",
    accountName: "",
    accountNumber: "",
    note: "",
  });
  const [pmLoaded, setPmLoaded] = useState(false);
  const [shareEnabled, setShareEnabled] = useState(true);
  const [maxShare, setMaxShare] = useState("0");
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const subNameAutofill = useAutofillLock();
  const subMobileAutofill = useAutofillLock();
  const subPasswordAutofill = useAutofillLock();

  const q = useQuery({
    queryKey: ["sub-management", token],
    queryFn: () => api.getSubManagement({ token }),
  });
  const d = q.data;

  useEffect(() => {
    if (d && !pmLoaded) {
      setPm(d.paymentMethod);
      setPmLoaded(true);
    }
    if (d && !settingsLoaded) {
      setShareEnabled(d.settings.shareEnabled);
      setMaxShare(String(d.settings.maxShareAmount));
      setSettingsLoaded(true);
    }
  }, [d, pmLoaded, settingsLoaded]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["sub-management"] });
    void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
  };
  const fail = (e: unknown) =>
    setError(e instanceof Error ? e.message : "Failed.");
  const done = (message: string) => {
    setError(null);
    setOk(message);
    refresh();
  };

  const create = useMutation({
    mutationFn: () =>
      api.createSubAgent({
        token,
        name: name.trim(),
        phoneNumber: phoneNumber.trim(),
        password,
        rate: Number(rate) || 0,
      }),
    onSuccess: () => {
      setName("");
      setPhoneNumber("");
      setPassword("");
      setRate("0");
      subNameAutofill.reset();
      subMobileAutofill.reset();
      subPasswordAutofill.reset();
      done("Sub agent created. They can log in right away.");
    },
    onError: fail,
  });
  const toggleStatus = useMutation({
    mutationFn: (sub: NonNullable<typeof d>["subAgents"][number]) =>
      api.updateSubAgent({
        token,
        subAgentId: sub.id,
        name: sub.name,
        status: sub.status === "active" ? "suspended" : "active",
        rate: sub.rate,
      }),
    onSuccess: (_r, sub) =>
      done(
        sub.status === "active"
          ? `${sub.name} disabled and signed out.`
          : `${sub.name} enabled.`,
      ),
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: (subAgentId: number) =>
      api.deleteSubAgent({ token, subAgentId }),
    onSuccess: (r) =>
      done(
        r.removed === "deleted"
          ? "Sub agent removed."
          : "Sub agent disabled and removed from your list (work history kept).",
      ),
    onError: fail,
  });
  const share = useMutation({
    mutationFn: () =>
      api.shareBalanceToSubAgent({
        token,
        subAgentId: Number(shareSubId),
        amount: Number(shareAmount),
        note: shareNote,
      }),
    onSuccess: (r) => {
      setShareAmount("");
      setShareNote("");
      done(
        `Balance shared. Your balance ${taka(r.parentBalance)}, sub agent balance ${taka(r.subAgentBalance)}.`,
      );
    },
    onError: fail,
  });
  const savePm = useMutation({
    mutationFn: () => api.saveSubPaymentMethod({ token, ...pm }),
    onSuccess: () => done("Payment method saved."),
    onError: fail,
  });
  const saveSettings = useMutation({
    mutationFn: () =>
      api.saveSubSettings({
        token,
        shareEnabled,
        maxShareAmount: Number(maxShare) || 0,
      }),
    onSuccess: () => done("Settings saved."),
    onError: fail,
  });

  const cardCls =
    "rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]";
  const statCards = d
    ? [
        { label: "My Balance", value: taka(d.parentBalance) },
        { label: "Sub Agents", value: fmt(d.totals.subAgents) },
        { label: "Active", value: fmt(d.totals.activeSubAgents) },
        { label: "Sub Balance Total", value: taka(d.totals.subBalanceTotal) },
        { label: "Shared Total", value: taka(d.totals.sharedTotal) },
        { label: "Billed Total", value: taka(d.totals.billedTotal) },
      ]
    : [];

  return (
    <div>
      <PageTitle sub="Sub agents only get Exam Booking, Reschedule Booking and SVP Registration. Share your balance to them from here.">
        {SUB_TAB_TITLES[tab]}
      </PageTitle>
      <div className="mb-3 space-y-2">
        <FormError message={error} />
        <FormOk message={ok} />
      </div>
      {q.isPending ? (
        <p className="font-semibold text-[var(--dim)]">Loading…</p>
      ) : !d ? (
        <EmptyState
          text={
            q.error instanceof Error
              ? q.error.message
              : "Could not load Sub Management."
          }
        />
      ) : tab === "agents" ? (
        <>
          <form
            autoComplete="off"
            className={`mb-5 ${cardCls}`}
            onSubmit={(ev) => {
              ev.preventDefault();
              setOk(null);
              setError(null);
              if (name.trim().length < 2) return setError("Enter the full name.");
              if (!isValidPhoneNumber(phoneNumber))
                return setError(
                  "Enter a valid mobile number, for example 01XXXXXXXXX or +8801XXXXXXXXX.",
                );
              if (password.length < 6 || password.length > 72)
                return setError("Password must be 6 to 72 characters.");
              if (!/^\d+$/.test(rate.trim() || "0"))
                return setError("Rate must be a whole number (0 or more).");
              create.mutate();
            }}
          >
            <h3 className="mb-3 text-base font-black">Add Sub Agent</h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Full name">
                <input name="veo-sub-display-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" autoComplete="off" {...subNameAutofill.props} />
              </Field>
              <Field label="Mobile number">
                <input name="veo-sub-mobile" className={`${inputCls} placeholder:translate-x-1`} value={phoneNumber} onChange={(e) => setPhoneNumber(e.target.value)} placeholder="01XXXXXXXXX or +8801XXXXXXXXX" autoComplete="off" inputMode="tel" type="tel" {...subMobileAutofill.props} />
              </Field>
              <Field label="Password">
                <input name="veo-sub-secret" className={inputCls} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" autoComplete="new-password" {...subPasswordAutofill.props} />
              </Field>
              <Field label="Rate (BDT)">
                <input className={inputCls} inputMode="numeric" value={rate} onChange={(e) => setRate(e.target.value)} />
              </Field>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <PrimaryButton disabled={create.isPending}>
                {create.isPending ? "Adding…" : "Add Sub Agent"}
              </PrimaryButton>
            </div>
            <div className="mt-2 space-y-2">
              <FormError message={error} />
              <FormOk message={ok} />
            </div>
          </form>
          {d.subAgents.length === 0 ? (
            <EmptyState text="No sub agents yet. Add one above." />
          ) : (
            <div className="space-y-3">
              {d.subAgents.map((sub) => (
                <article key={sub.id} className={cardCls}>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[16px] font-black">
                      {sub.name}{" "}
                      <span className="text-[13px] font-bold text-[var(--dim)]">
                        {accountDisplayId(sub)}
                      </span>
                    </p>
                    <StatusPill status={sub.status} />
                    <span className="ml-auto text-[16px] font-black">
                      {taka(sub.balance)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-semibold text-[var(--dim)]">
                    Registrations {sub.registrations} · Bookings {sub.bookings} ·
                    Billed {taka(sub.billed)} · Shared {taka(sub.sharedTotal)} ·
                    Rate {taka(sub.rate)}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <GhostButton onClick={() => toggleStatus.mutate(sub)}>
                      {sub.status === "active" ? "Disable" : "Enable"}
                    </GhostButton>
                    <GhostButton
                      danger
                      onClick={() => {
                        if (window.confirm(`Remove sub agent ${sub.name}?`))
                          remove.mutate(sub.id);
                      }}
                    >
                      Remove
                    </GhostButton>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : tab === "share" ? (
        <form
          className={cardCls}
          onSubmit={(ev) => {
            ev.preventDefault();
            setOk(null);
            if (!shareSubId) return setError("Select a sub agent.");
            if (!(Number(shareAmount) > 0))
              return setError("Enter an amount above zero.");
            share.mutate();
          }}
        >
          <p className="mb-4 text-[15px] font-bold">
            My balance: <span className="font-black">{taka(d.parentBalance)}</span>
            {!d.settings.shareEnabled ? (
              <span className="ml-2 font-bold text-[var(--red)]">
                Share Balance is off in Settings.
              </span>
            ) : null}
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Sub agent">
              <select className={inputCls} value={shareSubId} onChange={(e) => setShareSubId(e.target.value)}>
                <option value="">Select sub agent</option>
                {d.subAgents
                  .filter((s) => s.status === "active")
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({accountDisplayId(s)}) — {taka(s.balance)}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Amount (BDT)">
              <input className={inputCls} inputMode="numeric" value={shareAmount} onChange={(e) => setShareAmount(e.target.value)} placeholder="500" />
            </Field>
            <Field label="Note">
              <input className={inputCls} value={shareNote} onChange={(e) => setShareNote(e.target.value)} placeholder="Optional note" />
            </Field>
          </div>
          <div className="mt-4">
            <PrimaryButton disabled={share.isPending}>Share Balance</PrimaryButton>
          </div>
          {d.transfers.length > 0 ? (
            <div className="mt-6 space-y-2">
              <h3 className="text-base font-black">Recent shares</h3>
              {d.transfers.slice(0, 10).map((t) => (
                <p key={t.id} className="text-sm font-semibold text-[var(--dim)]">
                  {fmtDate(t.createdAt)} · {t.subAgentName} ·{" "}
                  <span className="font-black text-[var(--text)]">{taka(t.amount)}</span>
                  {t.note ? ` · ${t.note}` : ""}
                </p>
              ))}
            </div>
          ) : null}
        </form>
      ) : tab === "payments" ? (
        d.transfers.length === 0 && d.payments.length === 0 ? (
          <EmptyState text="No sub agent payments yet. Share Balance transfers will show here." />
        ) : (
          <div className="space-y-3">
            {d.transfers.map((t) => (
              <article key={`t-${t.id}`} className={cardCls}>
                <p className="font-black">
                  Share Balance → {t.subAgentName}{" "}
                  <span className="float-right">{taka(t.amount)}</span>
                </p>
                <p className="mt-1 text-sm font-semibold text-[var(--dim)]">
                  {fmtDate(t.createdAt)}
                  {t.note ? ` · ${t.note}` : ""} · My balance after{" "}
                  {taka(t.parentBalanceAfter)} · Sub balance after{" "}
                  {taka(t.subAgentBalanceAfter)}
                </p>
              </article>
            ))}
            {d.payments.map((r) => (
              <article key={`p-${r.id}`} className={cardCls}>
                <p className="font-black">
                  {r.subAgentName} · {r.method}{" "}
                  <span className="float-right">{taka(r.amount)}</span>
                </p>
                <p className="mt-1 text-sm font-semibold text-[var(--dim)]">
                  {fmtDate(r.createdAt)}
                  {r.txnId ? ` · Txn ${r.txnId}` : ""} · {r.status}
                </p>
                {r.status === "rejected" && r.rejectionReason ? (
                  <p className="mt-1 text-sm font-bold text-red-600">
                    Reason: {r.rejectionReason}
                  </p>
                ) : null}
              </article>
            ))}
          </div>
        )
      ) : tab === "bill" ? (
        d.bills.length === 0 ? (
          <EmptyState text="No sub agent bills yet." />
        ) : (
          <div className="space-y-3">
            {d.bills.map((b) => (
              <article key={b.id} className={cardCls}>
                <p className="font-black">
                  {b.subAgentName} <span className="float-right">{taka(b.amount)}</span>
                </p>
                <p className="mt-1 text-sm font-semibold text-[var(--dim)]">
                  {fmtDate(b.createdAt)}
                  {b.note ? ` · ${b.note}` : ""}
                </p>
              </article>
            ))}
          </div>
        )
      ) : tab === "balance" || tab === "report" ? (
        <>
          <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-3">
            {statCards.map((s) => (
              <div key={s.label} className={cardCls}>
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--dim)]">
                  {s.label}
                </p>
                <p className="mt-1 text-[22px] font-black leading-none">{s.value}</p>
              </div>
            ))}
          </div>
          {d.subAgents.length === 0 ? (
            <EmptyState text="No sub agents yet." />
          ) : (
            <div className="overflow-x-auto rounded-2xl bg-white shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]">
              <table className="w-full min-w-[720px] text-left text-[15px]">
                <thead>
                  <tr className="border-b border-[var(--border)] text-xs uppercase tracking-wider text-[var(--dim)]">
                    <th className="px-4 py-3 font-extrabold">Sub Agent</th>
                    <th className="px-4 py-3 font-extrabold">Status</th>
                    <th className="px-4 py-3 font-extrabold">Balance</th>
                    <th className="px-4 py-3 font-extrabold">Shared</th>
                    <th className="px-4 py-3 font-extrabold">Billed</th>
                    <th className="px-4 py-3 font-extrabold">Registrations</th>
                    <th className="px-4 py-3 font-extrabold">Bookings</th>
                  </tr>
                </thead>
                <tbody>
                  {d.subAgents.map((sub) => (
                    <tr key={sub.id} className="border-b border-[var(--border)] last:border-0">
                      <td className="px-4 py-3 font-bold">
                        {sub.name}
                        <span className="block text-[13px] font-semibold text-[var(--dim)]">
                          {accountDisplayId(sub)}
                        </span>
                      </td>
                      <td className="px-4 py-3"><StatusPill status={sub.status} /></td>
                      <td className="px-4 py-3 font-black">{taka(sub.balance)}</td>
                      <td className="px-4 py-3 font-bold">{taka(sub.sharedTotal)}</td>
                      <td className="px-4 py-3 font-bold">{taka(sub.billed)}</td>
                      <td className="px-4 py-3 font-bold">{sub.registrations}</td>
                      <td className="px-4 py-3 font-bold">{sub.bookings}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : tab === "paymentMethod" ? (
        <form
          className={cardCls}
          onSubmit={(ev) => {
            ev.preventDefault();
            setOk(null);
            savePm.mutate();
          }}
        >
          <p className="mb-4 text-sm font-semibold text-[var(--dim)]">
            The payment method your sub agents pay you with.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Method (bKash / Nagad / Bank)">
              <input className={inputCls} value={pm.method} onChange={(e) => setPm({ ...pm, method: e.target.value })} placeholder="bKash" />
            </Field>
            <Field label="Account name">
              <input className={inputCls} value={pm.accountName} onChange={(e) => setPm({ ...pm, accountName: e.target.value })} />
            </Field>
            <Field label="Account number">
              <input className={inputCls} value={pm.accountNumber} onChange={(e) => setPm({ ...pm, accountNumber: e.target.value })} />
            </Field>
            <Field label="Note">
              <input className={inputCls} value={pm.note} onChange={(e) => setPm({ ...pm, note: e.target.value })} />
            </Field>
          </div>
          <div className="mt-4">
            <PrimaryButton disabled={savePm.isPending}>Save Payment Method</PrimaryButton>
          </div>
        </form>
      ) : (
        <form
          className={cardCls}
          onSubmit={(ev) => {
            ev.preventDefault();
            setOk(null);
            saveSettings.mutate();
          }}
        >
          <label className="flex cursor-pointer items-center gap-3 text-[15px] font-bold">
            <input
              type="checkbox"
              className="h-5 w-5 accent-[#0B2A5B]"
              checked={shareEnabled}
              onChange={(e) => setShareEnabled(e.target.checked)}
            />
            Share Balance enabled
          </label>
          <div className="mt-4 max-w-xs">
            <Field label="Max share per transfer (BDT, 0 = no limit)">
              <input className={inputCls} inputMode="numeric" value={maxShare} onChange={(e) => setMaxShare(e.target.value)} />
            </Field>
          </div>
          <p className="mt-4 text-sm font-semibold text-[var(--dim)]">
            Sub agents can only use Exam Booking, Reschedule Booking and SVP
            Registration. Disable or remove a sub agent from Sub Agents.
          </p>
          <div className="mt-4">
            <PrimaryButton disabled={saveSettings.isPending}>Save Settings</PrimaryButton>
          </div>
        </form>
      )}
    </div>
  );
}

// ---------- admin overview (read-only) ----------

function SubView({ token }: { token: string }) {
  const overview = useQuery({
    queryKey: ["admin-overview", token],
    queryFn: () => api.getAdminOverview({ token }),
  });
  const d = overview.data;
  return (
    <div>
      <PageTitle sub="Admin Panel overview — every agent under your management, with their workload and money position.">
        Overview &amp; Sub Agents
      </PageTitle>
      {overview.isPending ? (
        <p className="font-semibold text-[var(--dim)]">Loading…</p>
      ) : !d ? (
        <EmptyState text="Could not load the overview." />
      ) : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
            {([
              { label: "Accounts", value: fmt(d.totalUsers) },
              { label: "Agents", value: fmt(d.totalAgents) },
              { label: "Sub Agents", value: fmt(d.totalSubAgents) },
              { label: "Shared Balance", value: taka(d.sharedTotalAll) },
              { label: "Pending Payments", value: fmt(d.pendingPayments) },
              {
                label: "Approved Payments Total",
                value: taka(d.approvedPaymentsTotal),
                detail: `${fmt(d.approvedPayments)} approved`,
              },
              { label: "Takamol Entries", value: fmt(d.totalEntries) },
              { label: "SVP Registrations", value: fmt(d.totalRegistrations) },
              { label: "Billed / Paid", value: `${fmt(d.totalBilledAll)} / ${fmt(d.totalPaidAll)}` },
            ] as { label: string; value: string; detail?: string }[]).map((s) => (
              <div
                key={s.label}
                className="rounded-2xl border border-[var(--border)] bg-white p-4 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
              >
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--dim)]">
                  {s.label}
                </p>
                <p className="mt-1 text-[22px] font-black leading-none">{s.value}</p>
                {s.detail ? (
                  <p className="mt-1 text-xs font-bold text-[var(--dim)]">{s.detail}</p>
                ) : null}
              </div>
            ))}
          </div>
          {d.agents.length === 0 ? (
            <EmptyState text="No agent accounts yet. Create them in Staff Users (Admin Panel) — or agents can create their own account from the login screen." />
          ) : (
            <div className="overflow-x-auto rounded-2xl bg-white shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]">
              <table className="w-full min-w-[640px] text-left text-[15px]">
                <thead>
                  <tr className="border-b border-[var(--border)] text-xs uppercase tracking-wider text-[var(--dim)]">
                    <th className="px-4 py-3 font-extrabold">Agent</th>
                    <th className="px-4 py-3 font-extrabold">Status</th>
                    <th className="px-4 py-3 font-extrabold">Balance</th>
                    <th className="px-4 py-3 font-extrabold">Entries</th>
                    <th className="px-4 py-3 font-extrabold">Registrations</th>
                    <th className="px-4 py-3 font-extrabold">Billed</th>
                    <th className="px-4 py-3 font-extrabold">Paid</th>
                  </tr>
                </thead>
                <tbody>
                  {d.agents.map((a) => (
                    <tr key={a.id} className="border-b border-[var(--border)] last:border-0">
                      <td className="px-4 py-3 font-bold">
                        {a.name}
                        <span className="block text-[13px] font-semibold text-[var(--dim)]">
                          {accountDisplayId(a)} · Rate {taka(a.rate)}
                          {a.role === "sub_agent"
                            ? ` · Sub agent of ${a.parentAgentName || "—"}`
                            : a.subAgents > 0
                              ? ` · ${a.subAgents} sub agent${a.subAgents === 1 ? "" : "s"}`
                              : ""}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill status={a.status} />
                      </td>
                      <td className="px-4 py-3 font-black">{taka(a.balance)}</td>
                      <td className="px-4 py-3 font-bold">{a.entries}</td>
                      <td className="px-4 py-3 font-bold">{a.registrations}</td>
                      <td className="px-4 py-3 font-bold">{fmt(a.billed)}</td>
                      <td className="px-4 py-3 font-bold">{fmt(a.paid)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ---------- menu manager & roles ----------

const MENU_DEFS: { key: string; label: string; section: string }[] = [
  { key: "centers", label: "Takamol Center", section: "Main" },
  { key: "prices", label: "Price List", section: "Main" },
  { key: "tutorial", label: "Tutorial", section: "Main" },
  { key: "registration", label: "SVP Registration", section: "SVP Work" },
  { key: "examBooking", label: "Exam Booking", section: "SVP Work" },
  { key: "rescheduleBooking", label: "Reschedule Booking", section: "SVP Work" },
  { key: "logs", label: "My Logs", section: "SVP Work" },
  { key: "works", label: "Choice Works", section: "Works" },
  { key: "bills", label: "Bill Report", section: "Works" },
  { key: "payments", label: "Payments Request", section: "Balance" },
  { key: "transactions", label: "Transaction Report", section: "Balance" },
  { key: "cards", label: "Card Management", section: "Auto Payment" },
  { key: "monitor", label: "Payment Monitor", section: "Auto Payment" },
  { key: "sub", label: "Sub Management", section: "Sub Management" },
];

function MenuToggles({
  token,
  agentMenus,
  title,
  sub,
}: {
  token: string;
  agentMenus: string[];
  title: string;
  sub: string;
}) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string[]>(agentMenus);
  const [dirty, setDirty] = useState(false);
  const [ok, setOk] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!dirty) setSelected(agentMenus);
  }, [agentMenus, dirty]);

  const save = useMutation({
    mutationFn: async () => await api.setAgentMenus({ token, menus: selected }),
    onSuccess: () => {
      setOk("Saved. Agent sidebars update on their next page load.");
      setDirty(false);
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });

  return (
    <div>
      <PageTitle sub={sub}>{title}</PageTitle>
      <div className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]">
        <p className="mb-4 text-[15px] font-semibold text-[var(--dim)]">
          Dashboard is always visible. Admin menus (Staff Users, Menu Manager,
          Roles &amp; Permissions, DakBox Api) are admin-only and cannot be
          given to agents. Tick the menus agent accounts may use:
        </p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {MENU_DEFS.map((m) => {
            const on = selected.includes(m.key);
            return (
              <label
                key={m.key}
                className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 ${
                  on
                    ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                    : "border-[var(--border)]"
                }`}
              >
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-[#0B2A5B]"
                  checked={on}
                  onChange={() => {
                    setDirty(true);
                    setOk(null);
                    setSelected((prev) =>
                      on
                        ? prev.filter((k) => k !== m.key)
                        : [...prev, m.key],
                    );
                  }}
                />
                <span className="text-[15px] font-bold">
                  {m.label}
                  <span className="block text-xs font-semibold text-[var(--dim)]">
                    {m.section}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
        <div className="mt-4 flex items-center gap-3">
          <PrimaryButton
            type="button"
            disabled={save.isPending || !dirty}
            onClick={() => {
              setError(null);
              save.mutate();
            }}
          >
            Save Menu Access
          </PrimaryButton>
          {!dirty && !ok ? (
            <span className="text-sm font-semibold text-[var(--dim)]">
              No changes yet.
            </span>
          ) : null}
        </div>
        <div className="mt-2 space-y-2">
          <FormError message={cleanBookingUiMessage(error)} />
          <FormOk message={cleanBookingUiMessage(ok)} />
        </div>
      </div>
    </div>
  );
}

// ---------- dakbox api ----------

function DakboxView({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const settings = useQuery({
    queryKey: ["settings", token],
    queryFn: () => api.getSettings({ token }),
  });
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [ok, setOk] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (settings.data && !loaded) {
      setUrl(settings.data.dakboxApiUrl);
      setLoaded(true);
    }
  }, [settings.data, loaded]);

  const save = useMutation({
    mutationFn: async () =>
      await api.saveSettings({ token, dakboxApiUrl: url, dakboxApiKey: key }),
    onSuccess: () => {
      setOk("DakBox API settings saved.");
      setKey("");
      void queryClient.invalidateQueries({ queryKey: ["settings"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });

  return (
    <div>
      <PageTitle sub="Connection settings for the DakBox mail API used by SVP registrations.">
        DakBox Api
      </PageTitle>
      <form
        className="max-w-xl rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
        onSubmit={(ev) => {
          ev.preventDefault();
          setError(null);
          setOk(null);
          save.mutate();
        }}
      >
        <div className="space-y-3">
          <Field label="API base URL">
            <input
              {...FIELDS.saveSettings.dakboxApiUrl}
              className={inputCls}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://…"
            />
          </Field>
          <Field label="API key">
            <input
              {...FIELDS.saveSettings.dakboxApiKey}
              className={inputCls}
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder={
                settings.data?.hasKey
                  ? "Saved key — leave blank to keep"
                  : "Paste the API key"
              }
              autoComplete="off"
            />
          </Field>
        </div>
        <div className="mt-4">
          <PrimaryButton disabled={save.isPending}>Save Settings</PrimaryButton>
        </div>
        <div className="mt-2 space-y-2">
          <FormError message={cleanBookingUiMessage(error)} />
          <FormOk message={cleanBookingUiMessage(ok)} />
        </div>
        <p className="mt-3 text-[13px] font-semibold text-[var(--dim)]">
          The key is stored on the server and never shown in full — only the
          last 4 characters. Candidate emails in SVP Registration are generated
          as passport-number@dakbox.net.
        </p>
      </form>
    </div>
  );
}

// ---------- profile / change password ----------

function ProfileView({ token, user }: { token: string; user: SessionUser }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const change = useMutation({
    mutationFn: async () =>
      await api.changePassword({
        token,
        currentPassword: current,
        newPassword: next,
      }),
    onSuccess: () => {
      setOk("Password changed.");
      setCurrent("");
      setNext("");
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed."),
  });
  return (
    <div>
      <PageTitle sub="Your account details and password.">My Profile</PageTitle>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]">
          <div className="flex items-center gap-3">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#0b2a5b] text-[22px] font-black text-white">
              {initial(user.name)}
            </span>
            <div>
              <p className="text-lg font-black">{user.name}</p>
              <p className="text-sm font-bold text-[var(--dim)]">
                {accountDisplayId(user)} · {user.role === "admin" ? "Admin" : user.role === "sub_agent" ? "Active Sub Agent" : "Active Agent"}
              </p>
            </div>
          </div>
          <dl className="mt-4 space-y-2 text-[15px] font-semibold">
            <div className="flex justify-between">
              <dt className="text-[var(--dim)]">Balance</dt>
              <dd className="font-black">{taka(user.balance)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[var(--dim)]">Rate</dt>
              <dd className="font-black">{taka(user.rate)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[var(--dim)]">Loan balance</dt>
              <dd className="font-black">{taka(user.loanBalance)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-[var(--dim)]">Member since</dt>
              <dd className="font-black">{fmtDate(user.createdAt)}</dd>
            </div>
          </dl>
        </div>
        <form
          className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
          onSubmit={(ev) => {
            ev.preventDefault();
            setError(null);
            setOk(null);
            if (next.length < 6) {
              setError("New password must be at least 6 characters.");
              return;
            }
            change.mutate();
          }}
        >
          <h3 className="mb-3 flex items-center gap-2 text-base font-black">
            <KeyRound size={17} className="text-[var(--accent)]" /> Change
            Password
          </h3>
          <div className="space-y-3">
            <Field label="Current password">
              <input
                {...FIELDS.changePassword.currentPassword}
                className={inputCls}
                type="password"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                autoComplete="current-password"
              />
            </Field>
            <Field label="New password">
              <input
                {...FIELDS.changePassword.newPassword}
                className={inputCls}
                type="password"
                value={next}
                onChange={(e) => setNext(e.target.value)}
                autoComplete="new-password"
              />
            </Field>
          </div>
          <div className="mt-4">
            <PrimaryButton disabled={change.isPending}>
              Change Password
            </PrimaryButton>
          </div>
          <div className="mt-2 space-y-2">
            <FormError message={error} />
            <FormOk message={ok} />
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------- shell ----------

type ViewKey =
  | "dashboard"
  | "centers"
  | "prices"
  | "tutorial"
  | "registration"
  | "examBooking"
  | "rescheduleBooking"
  | "logs"
  | "works"
  | "bills"
  | "payments"
  | "transactions"
  | "cards"
  | "monitor"
  | "subAgents"
  | "subPayments"
  | "subBill"
  | "subBalance"
  | "subReport"
  | "subShare"
  | "subPaymentMethod"
  | "subSettings"
  | "profile"
  // Admin Panel → My Agent Work (the admin's own agent-side work, kept
  // inside the Admin Panel — there is no switch into the Agent Panel)
  | "myExamBooking"
  | "myRescheduleBooking"
  | "myRegistration"
  | "myPayments"
  | "myTransactions"
  // Admin Panel (separate from the Agent Dashboard)
  | "sub"
  | "adminEntries"
  | "adminRegistrations"
  | "adminPayments"
  | "adminTransactions"
  | "adminPrices"
  | "adminTutorials"
  | "adminWorks"
  | "noticesAdmin"
  | "sessionLoad"
  | "staff"
  | "menus"
  | "roles"
  | "dakbox";

type NavItem = {
  key: ViewKey;
  label: string;
  icon: ReactNode;
  menuKey?: string;
  adminOnly?: boolean;
};

// Agent Dashboard navigation — the agent's own work only. No add/manage
// controls for shared content live here; those are in the Admin Panel.
const AGENT_NAV_SECTIONS: { title: string; items: NavItem[] }[] = [
  {
    title: "Main",
    items: [
      { key: "dashboard", label: "Dashboard", icon: <Home size={19} /> },
      {
        key: "centers",
        label: "Takamol Center",
        icon: <Building2 size={19} />,
        menuKey: "centers",
      },
      {
        key: "prices",
        label: "Price List",
        icon: <Tags size={19} />,
        menuKey: "prices",
      },
      {
        key: "tutorial",
        label: "Tutorial",
        icon: <PlayCircle size={19} />,
        menuKey: "tutorial",
      },
    ],
  },
  {
    title: "SVP Work",
    items: [
      {
        key: "registration",
        label: "SVP Registration",
        icon: <FileText size={19} />,
        menuKey: "registration",
      },
      {
        key: "examBooking",
        label: "Exam Booking",
        icon: <CalendarCheck size={19} />,
        menuKey: "examBooking",
      },
      {
        key: "rescheduleBooking",
        label: "Reschedule Booking",
        icon: <Repeat size={19} />,
        menuKey: "rescheduleBooking",
      },
      {
        key: "logs",
        label: "My Logs",
        icon: <ScrollText size={19} />,
        menuKey: "logs",
      },
    ],
  },
  {
    title: "Works",
    items: [
      {
        key: "works",
        label: "Choice Works",
        icon: <Briefcase size={19} />,
        menuKey: "works",
      },
      {
        key: "bills",
        label: "Bill Report",
        icon: <ReceiptText size={19} />,
        menuKey: "bills",
      },
    ],
  },
  {
    title: "Balance",
    items: [
      {
        key: "payments",
        label: "Payments Request",
        icon: <HandCoins size={19} />,
        menuKey: "payments",
      },
      {
        key: "transactions",
        label: "Transaction Report",
        icon: <ArrowLeftRight size={19} />,
        menuKey: "transactions",
      },
    ],
  },
  {
    title: "Auto Payment",
    items: [
      {
        key: "cards",
        label: "Card Management",
        icon: <CreditCard size={19} />,
        menuKey: "cards",
      },
      {
        key: "monitor",
        label: "Payment Monitor",
        icon: <MonitorSmartphone size={19} />,
        menuKey: "monitor",
      },
    ],
  },
  {
    title: "Sub Management",
    items: [
      { key: "subAgents", label: "Sub Agents", icon: <UserPlus size={19} />, menuKey: "sub" },
      { key: "subPayments", label: "Sub Agent Payments", icon: <HandCoins size={19} />, menuKey: "sub" },
      { key: "subBill", label: "Sub Agent Bill", icon: <ReceiptText size={19} />, menuKey: "sub" },
      { key: "subBalance", label: "Sub Agent Balance", icon: <Wallet size={19} />, menuKey: "sub" },
      { key: "subReport", label: "Sub Agent Report", icon: <ScrollText size={19} />, menuKey: "sub" },
      { key: "subShare", label: "Share Balance", icon: <ArrowLeftRight size={19} />, menuKey: "sub" },
      { key: "subPaymentMethod", label: "Payment Method", icon: <CreditCard size={19} />, menuKey: "sub" },
      { key: "subSettings", label: "Settings", icon: <Settings size={19} />, menuKey: "sub" },
    ],
  },
  {
    title: "Account",
    items: [
      {
        key: "profile",
        label: "My Profile",
        icon: <KeyRound size={19} />,
      },
    ],
  },
];

// Admin Panel navigation — completely separate from the Agent Dashboard.
// Everything the admin manages for agents lives here: all agents' work,
// plus adding/managing price list, tutorials, choice works,
// notices, users and settings.
const ADMIN_NAV_SECTIONS: { title: string; items: NavItem[] }[] = [
  {
    title: "Overview",
    items: [
      {
        key: "sub",
        label: "Overview & Sub Agents",
        icon: <UserPlus size={19} />,
        adminOnly: true,
      },
      {
        key: "staff",
        label: "Staff Users",
        icon: <Users size={19} />,
        adminOnly: true,
      },
    ],
  },
  {
    title: "Agent Work",
    items: [
      {
        key: "adminEntries",
        label: "All Takamol Entries",
        icon: <ClipboardList size={19} />,
        adminOnly: true,
      },
      {
        key: "adminRegistrations",
        label: "All SVP Registrations",
        icon: <FileText size={19} />,
        adminOnly: true,
      },
      {
        key: "adminPayments",
        label: "Payment Approvals",
        icon: <MonitorSmartphone size={19} />,
        adminOnly: true,
      },
      {
        key: "adminTransactions",
        label: "All Transactions",
        icon: <ArrowLeftRight size={19} />,
        adminOnly: true,
      },
    ],
  },
  {
    title: "Manage for Agents",
    items: [
      {
        key: "adminPrices",
        label: "Manage Price List",
        icon: <Tags size={19} />,
        adminOnly: true,
      },
      {
        key: "adminTutorials",
        label: "Manage Tutorials",
        icon: <PlayCircle size={19} />,
        adminOnly: true,
      },
      {
        key: "adminWorks",
        label: "Manage Choice Works",
        icon: <Briefcase size={19} />,
        adminOnly: true,
      },
      {
        key: "sessionLoad",
        label: "Session Load",
        icon: <CalendarCheck size={19} />,
        adminOnly: true,
      },
      {
        key: "noticesAdmin",
        label: "Notice Manager",
        icon: <Megaphone size={19} />,
        adminOnly: true,
      },
    ],
  },
  {
    title: "My Agent Work",
    items: [
      {
        key: "myExamBooking",
        label: "My Exam Booking",
        icon: <CalendarCheck size={19} />,
        adminOnly: true,
      },
      {
        key: "myRescheduleBooking",
        label: "My Reschedule Booking",
        icon: <Repeat size={19} />,
        adminOnly: true,
      },
      {
        key: "myRegistration",
        label: "My SVP Registrations",
        icon: <FileText size={19} />,
        adminOnly: true,
      },
      {
        key: "myPayments",
        label: "My Payments",
        icon: <HandCoins size={19} />,
        adminOnly: true,
      },
      {
        key: "myTransactions",
        label: "My Transactions",
        icon: <ArrowLeftRight size={19} />,
        adminOnly: true,
      },
    ],
  },
  {
    title: "Settings",
    items: [
      {
        key: "menus",
        label: "Menu Manager",
        icon: <LayoutGrid size={19} />,
        adminOnly: true,
      },
      {
        key: "roles",
        label: "Roles & Permissions",
        icon: <ShieldCheck size={19} />,
        adminOnly: true,
      },
      {
        key: "dakbox",
        label: "DakBox Api",
        icon: <KeyRound size={19} />,
        adminOnly: true,
      },
    ],
  },
];

// ---------- panels ----------
//
// The Agent Panel and the Admin Panel are two fully separate workspaces:
// separate sidebars, separate navigation, separate accent colour. Which
// one a signed-in user gets is decided by their account role in App —
// there is no panel switcher anywhere. An agent-role user only ever
// renders the Agent Panel and never sees an admin surface; an admin only
// ever renders the Admin Panel, and does their own agent-side work from
// its "My Agent Work" section. The server enforces the same split:
// admin-only actions call requireAdmin, and "all" data scopes are
// honoured only for admin accounts.

function PanelShell({
  variant,
  token,
  user,
  stats,
  notices,
  sections,
  view,
  onNavigate,
  onLogout,
  children,
}: {
  variant: "agent" | "admin";
  token: string;
  user: SessionUser;
  stats: Stats;
  notices: Bootstrap["notices"];
  sections: { title: string; items: NavItem[] }[];
  view: ViewKey;
  onNavigate: (key: ViewKey) => void;
  onLogout: () => void;
  children: ReactNode;
}) {
  const adminPanel = variant === "admin";
  const [drawer, setDrawer] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  // Muse-style collapsible sidebar: expanded = icon + label, collapsed =
  // icons only with hover tooltips. Desktop only; the mobile drawer is
  // always expanded. Persisted so it survives reloads.
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem("veo_sidebar_collapsed") === "1";
    } catch {
      return false;
    }
  });
  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          "veo_sidebar_collapsed",
          next ? "1" : "0",
        );
      } catch {
        /* storage unavailable — collapse still works for this session */
      }
      return next;
    });
  };
  const sideW = collapsed ? "w-[76px]" : "w-[280px]";
  const contentPl = collapsed ? "lg:pl-[76px]" : "lg:pl-[280px]";
  const tickerLeft = collapsed ? "lg:left-[76px]" : "lg:left-[280px]";
  // Bottom NOTICE bar: active admin Notice Manager rows only (bootstrap).
  // No active notice = no bar, nothing invented.
  const showNoticeBar = hasNoticeBar(notices);
  const tickerItems = noticeTickerItems(notices);
  const shellStyle = {
    "--veo-sidebar-width": collapsed ? "76px" : "280px",
    "--veo-notice-height": showNoticeBar
      ? "calc(2.75rem + env(safe-area-inset-bottom, 0px))"
      : "0px",
  } as CSSProperties;

  const go = (key: ViewKey) => {
    onNavigate(key);
    setDrawer(false);
  };

  const sidebar = (
    <div className="flex h-full flex-col bg-[#0a1f45] text-white">
      {/* Muse-style compact header: wordmark only, flat bottom border. */}
      <div
        className={`flex items-center border-b border-white/10 ${
          collapsed ? "justify-center px-2 py-4" : "justify-between px-5 py-4"
        }`}
      >
        {collapsed ? (
          <span
            title="VEO GLOBAL"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0ea5e9] text-[#0a1f45] shadow-[0_4px_14px_rgba(0,0,0,0.35)]"
          >
            <Globe size={20} />
          </span>
        ) : (
          <p className="text-[20px] font-black leading-none tracking-tight text-white">
            VEO <span className="text-[#0ea5e9]">GLOBAL</span>
          </p>
        )}
        <button
          type="button"
          aria-label="Close menu"
          className="rounded-full p-1.5 text-[#b8c4d8] hover:bg-white/10 hover:text-white lg:hidden"
          onClick={() => setDrawer(false)}
        >
          <X size={20} />
        </button>
      </div>

      {/* Muse-style compact profile row: flat, no card, no description box. */}
      <div
        className={`flex items-center gap-2.5 border-b border-white/10 ${
          collapsed ? "justify-center px-2 py-3" : "px-5 py-3"
        }`}
        title={collapsed ? `${user.name} — ${adminPanel ? "Admin" : user.role === "sub_agent" ? "Active Sub Agent" : "Active Agent"}` : undefined}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0ea5e9] text-[15px] font-black text-[#0a1f45]">
          {initial(user.name)}
        </span>
        {collapsed ? null : (
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-black text-white">
              {user.name}
            </p>
            <p className="flex items-center gap-1.5 text-xs font-bold text-[#8fa0b8]">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--green)]" />
              {adminPanel ? "Admin" : user.role === "sub_agent" ? "Active Sub Agent" : "Active Agent"}
            </p>
          </div>
        )}
      </div>

      {/* Muse-style flat nav: plain section labels + dividers, no collapsible
          headers, no profile card, no description box. */}
      <nav
        aria-label={adminPanel ? "Admin panel menu" : "Agent panel menu"}
        className={`flex-1 overflow-y-auto ${collapsed ? "px-2 py-3" : "px-3 py-3"}`}
      >
        {sections.map((section) => {
          if (section.items.length === 0) return null;
          return (
            <div key={section.title} className="mb-4">
              {collapsed ? (
                <div className="mx-2 mb-2 border-t border-white/10" aria-hidden="true" />
              ) : (
                <p className="mb-1.5 px-3 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#6b7d99]">
                  {section.title}
                </p>
              )}
              <ul className="space-y-0.5">
                {section.items.map((item) => {
                  const active = view === item.key;
                  return (
                    <li key={item.key} className="group relative">
                      <button
                        type="button"
                        aria-current={active ? "page" : undefined}
                        title={collapsed ? item.label : undefined}
                        onClick={() => go(item.key)}
                        className={`flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-left text-sm font-bold transition ${
                          collapsed ? "justify-center px-0" : ""
                        } ${
                          active
                            ? "bg-white/10 text-white"
                            : "text-[#b8c4d8] hover:bg-white/[0.06] hover:text-white"
                        }`}
                      >
                        <span className="relative shrink-0">
                          {item.icon}
                          {collapsed && item.key === "adminPayments" ? (
                            <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-[var(--red)] ring-2 ring-[#0a1f45]" aria-hidden="true" />
                          ) : null}
                        </span>
                        {collapsed ? null : (
                          <>
                            <span className="min-w-0 flex-1 truncate">
                              {item.label}
                            </span>
                            {active ? (
                              <span className="h-2 w-2 shrink-0 rounded-full bg-[#0ea5e9]" aria-hidden="true" />
                            ) : null}
                            {item.key === "adminPayments" ? (
                              <PendingBadge token={token} />
                            ) : null}
                          </>
                        )}
                      </button>
                      {collapsed ? (
                        <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-[#0a1f45] opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                          {item.label}
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* Muse-style bottom: flat Log Out + Collapse rows above a divider. */}
      <div
        className={`border-t border-white/10 ${
          collapsed ? "px-2 py-2" : "px-3 py-2"
        }`}
      >
        <div className="group relative">
          <button
            type="button"
            onClick={onLogout}
            title={collapsed ? "Log Out" : undefined}
            className={`flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-sm font-bold text-[#f87171] transition hover:bg-white/[0.06] ${
              collapsed ? "justify-center px-0" : "text-left"
            }`}
          >
            <LogOut size={18} className="shrink-0" />
            {collapsed ? null : "Log Out"}
          </button>
          {collapsed ? (
            <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-[#0a1f45] opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
              Log Out
            </span>
          ) : null}
        </div>
        <div className="group relative hidden lg:block">
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-expanded={!collapsed}
            title={collapsed ? "Expand Sidebar" : "Collapse Sidebar"}
            className={`flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-sm font-bold text-[#b8c4d8] transition hover:bg-white/[0.06] hover:text-white ${
              collapsed ? "justify-center px-0" : "text-left"
            }`}
          >
            {collapsed ? (
              <ChevronsRight size={18} className="shrink-0" />
            ) : (
              <ChevronsLeft size={18} className="shrink-0" />
            )}
            {collapsed ? null : "Collapse Sidebar"}
          </button>
          {collapsed ? (
            <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-[#0a1f45] opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
              Expand Sidebar
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg)]" style={shellStyle}>
      {/* desktop sidebar — Muse-style dark, collapsible to an icon rail */}
      <aside
        className={`veo-sidebar fixed inset-y-0 left-0 z-30 hidden border-r border-white/10 lg:block ${sideW}`}
      >
        {sidebar}
      </aside>
      {/* mobile drawer */}
      {drawer ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-black/35"
            onClick={() => setDrawer(false)}
            aria-hidden="true"
          />
          <aside className="absolute inset-y-0 left-0 w-[280px] max-w-[85vw] shadow-2xl">
            {sidebar}
          </aside>
        </div>
      ) : null}

      <div className={`veo-content ${contentPl}`}>
        {/* top bar */}
        <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-[var(--border)] bg-white/95 px-4 py-3 shadow-[0_1px_8px_rgba(11,42,91,0.05)] backdrop-blur pt-safe">
          <button
            type="button"
            aria-label="Open menu"
            className="rounded-full p-2 text-[var(--text)] hover:bg-[var(--surface-soft)] lg:hidden"
            onClick={() => setDrawer(true)}
          >
            <MenuIcon size={22} />
          </button>
          <span className="flex items-center gap-2 rounded-full bg-[#0b2a5b] px-3 py-1.5 text-[13px] font-black text-white shadow-sm">
            <span className="h-2 w-2 rounded-full bg-[#0ea5e9]" aria-hidden="true" />
            {adminPanel ? "Admin Panel" : user.role === "sub_agent" ? "Sub Agent Panel" : "Agent Panel"}
          </span>
          <div className="flex-1" />
          <span className="flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3.5 py-1.5 text-sm font-black text-[#0b2a5b] ring-1 ring-[#0b2a5b]/10">
            <Wallet size={15} className="text-[#0ea5e9]" /> Balance: {taka(stats.balance)}
          </span>
          <div className="relative">
            <button
              type="button"
              aria-label="Notices"
              aria-expanded={bellOpen}
              onClick={() => setBellOpen((v) => !v)}
              className="relative rounded-full p-2 text-[var(--text)] hover:bg-[var(--surface-soft)]"
            >
              <Bell size={20} />
              {notices.length > 0 ? (
                <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--red)] text-[10px] font-black text-white">
                  {notices.length}
                </span>
              ) : null}
            </button>
            {bellOpen ? (
              <div className="absolute right-0 top-12 w-[300px] max-w-[85vw] rounded-2xl bg-white p-3 shadow-xl ring-1 ring-black/5">
                <p className="mb-2 px-1 text-sm font-black">Notices</p>
                {notices.length === 0 ? (
                  <p className="px-1 pb-1 text-sm font-semibold text-[var(--dim)]">
                    No notices right now.
                  </p>
                ) : (
                  <ul className="max-h-64 space-y-2 overflow-y-auto">
                    {notices.map((n) => (
                      <li
                        key={n.id}
                        className="rounded-xl bg-[var(--surface-soft)] px-3 py-2 text-sm font-semibold text-[var(--text)]"
                      >
                        {n.text}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
          </div>
          <button
            type="button"
            aria-label="My profile"
            onClick={() => go("profile")}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[#0A1F45] text-[15px] font-black text-white"
          >
            {initial(user.name)}
          </button>
        </header>

        <main
          className={`mx-auto w-full px-4 py-6 sm:px-6 ${
            view === "examBooking" || view === "myExamBooking"
              ? "max-w-[1440px] lg:px-6"
              : "max-w-6xl lg:px-8"
          } ${showNoticeBar ? "pb-24" : "pb-10"}`}
        >
          {children}
        </main>

        <p
          className={`text-center text-[13px] font-bold text-[var(--dim)] ${
            showNoticeBar ? "pb-20" : "pb-6"
          }`}
        >
          {adminPanel
            ? "VEO GLOBAL — Admin Panel"
            : "VEO GLOBAL — Agent Panel"}
        </p>
      </div>

      {/* Bottom NOTICE bar: navy label + scrolling admin notices.
          Hover/focus pauses the scroll (theme.css). */}
      {showNoticeBar ? (
        <div
          role="region"
          aria-label="Notice"
          className={`veo-notice-bar fixed inset-x-0 bottom-0 z-30 flex h-[calc(2.75rem+env(safe-area-inset-bottom,0px))] items-stretch border-t border-[#bae6fd] bg-white pb-safe shadow-[0_-2px_16px_rgba(11,42,91,0.12)] ${tickerLeft}`}
        >
          <span className="flex shrink-0 items-center gap-1.5 rounded-r-lg bg-[#0b2a5b] px-3.5 text-[13px] font-black uppercase tracking-[0.08em] text-white sm:px-5">
            <Megaphone size={15} aria-hidden="true" /> Notice
          </span>
          <div className="relative min-w-0 flex-1 overflow-hidden">
            <div
              className="ticker-track flex h-full w-max items-center gap-10 whitespace-nowrap px-5"
              style={{
                animationDuration: `${noticeTickerDurationSeconds(notices)}s`,
              }}
            >
              {tickerItems.map((n, i) => (
                <span
                  key={`${n.id}-${i}`}
                  aria-hidden={i >= tickerItems.length / 2 ? true : undefined}
                  className="flex items-center gap-10 text-sm font-bold"
                  style={{ color: normalizeNoticeColor(n.color) }}
                >
                  {n.text}
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: normalizeNoticeColor(n.color) }}
                  />
                </span>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ---------- Agent Panel ----------
// Rendered only for agent-role accounts. Shows the signed-in agent's own
// work; shared content (centers, price list, tutorials) is view-only here
// because it is managed from the Admin Panel.

// ---------- exam booking (Pacco flow) ----------
//
// Step order: Credential -> Occupation -> City -> Test Center
// (stored centre sessions, all dates) -> Date filter -> Language
// -> Session -> Review. Date-first centre dependency removed
// (2026-12-14): occupation + city shows stored admin-centre-store /
// live-learned centre sessions for every date, the operator filters
// by date and selects a session; Reserve preview live-verifies the
// centre and mismatch/unknown stops before payment/credit. The
// live date path remains as fallback when no stored row exists.
// For load-balancer countries (Bangladesh) the dated list is
// placeholders; after date + language the server resolves each
// placeholder through the shared session
// database, scanner backfill, then brief probes (create/database/
// payment-detail centre reveal, shared DB learning, confirmed cancel
// release). A payment lookup creates a checkout object only; no card
// is charged. Unconfirmed release blocks probing until cleanup.
// Reserve is the only booking step and is operator-confirmed.

type BookingOccupation = ApiResponse<
  typeof api,
  "paccoBookingOccupations"
>["occupations"][number];

type BookingCenter = ApiResponse<
  typeof api,
  "paccoBookingCenters"
>["centers"][number];

type ResolvedBookingSession = ApiResponse<
  typeof api,
  "paccoBookingResolveSessions"
>["sessions"][number] & { id: string };

type ProbeBlock = { blocked: boolean; unknown: boolean } | null;

// Probe-block cleanup, shown wherever the probe-block warning
// appears (Exam Booking + Find Exam Center). Both buttons are
// explicit operator actions — nothing here fires automatically.
// "Cancel probe reservation" POSTs Qiwa's official cancel for the
// recorded reservation and clears the block only when release is
// confirmed; "I cancelled it on Qiwa" clears on the operator's word.
function ProbeBlockBox({
  token,
  credentialId,
  probeBlock,
  onCleared,
}: {
  token: string;
  credentialId: number;
  probeBlock: NonNullable<ProbeBlock>;
  onCleared: (message: string) => void;
}) {
  const [busy, setBusy] = useState<"cancel" | "confirm" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const run = async (kind: "cancel" | "confirm") => {
    if (busy !== null) return;
    setBusy(kind);
    setMessage(null);
    try {
      const r =
        kind === "cancel"
          ? await api.paccoProbeCleanup({ token, credentialId })
          : await api.paccoProbeConfirmCleanup({ token, credentialId });
      const cleared =
        kind === "cancel"
          ? (r as { released: boolean }).released
          : (r as { cleared: boolean }).cleared;
      if (cleared && !r.probeBlocked) {
        onCleared(r.message);
      } else {
        setMessage(r.message);
      }
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "Cleanup failed — try again.",
      );
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="mt-3 rounded-xl border border-[#0ea5e9] bg-sky-50 p-3">
      <p className="text-sm font-bold text-[#0b2a5b]">
        Probing is blocked for this Qiwa account —{" "}
        {probeBlock.unknown
          ? "a probe reservation may have been created but Qiwa never answered, so it could not be identified automatically."
          : "an unpaid held reservation could not be confirmed released."}{" "}
        Clean it up to probe again; read-only results still show.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {!probeBlock.unknown ? (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void run("cancel")}
            className="rounded-full bg-[#0b2a5b] px-4 py-2 text-[14px] font-extrabold text-white shadow-sm transition hover:brightness-110 disabled:opacity-50"
          >
            {busy === "cancel"
              ? "Cancelling on Qiwa…"
              : "Cancel probe reservation"}
          </button>
        ) : null}
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void run("confirm")}
          className="rounded-full border bg-white border-[#0b2a5b] px-4 py-2 text-[14px] font-extrabold text-[#0b2a5b] transition hover:bg-white disabled:opacity-50"
        >
          {busy === "confirm"
            ? "Confirming…"
            : "I cancelled it on Qiwa"}
        </button>
      </div>
      {message ? (
        <p className="mt-2 text-sm font-bold text-[#0b2a5b]">{message}</p>
      ) : null}
    </div>
  );
}

// HyperPay COPYandPAY payment page (Pacco client/payment/widget,
// without its saved-card autofill: the operator types the card into
// HyperPay's own widget; VEO never sees or stores card details).
// After payment HyperPay redirects the browser to the form action
// (returnUrl), where ExamBookingView checks the live payment state
// and offers the exam slip when paid.
function PaymentPanel({
  bookingId,
  checkoutId,
  hyperpayUrl,
  returnUrl,
  onClose,
  onRetryFresh,
  onCheckStatus,
}: {
  bookingId: number;
  checkoutId: string;
  hyperpayUrl: string;
  returnUrl: string;
  onClose: () => void;
  onRetryFresh: () => void;
  onCheckStatus: () => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [widgetError, setWidgetError] = useState<string | null>(null);
  const [widgetReady, setWidgetReady] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    setWidgetError(null);
    setWidgetReady(false);
    host.innerHTML = "";
    const form = document.createElement("form");
    form.action = returnUrl;
    form.className = "paymentWidgets";
    form.setAttribute("data-brands", "VISA MASTER AMEX");
    host.appendChild(form);
    let ready = false;
    (window as unknown as { wpwlOptions?: unknown }).wpwlOptions = {
      onReady: () => {
        ready = true;
        setWidgetReady(true);
        setWidgetError(null);
      },
      onError: (error: { message?: string }) => {
        if (!ready) {
          setWidgetError(
            `HyperPay form error: ${error?.message ?? "checkout session invalid or expired."} Get a fresh checkout below.`,
          );
        }
      },
    };
    const script = document.createElement("script");
    script.src = `${hyperpayUrl.replace(/\/+$/, "")}/v1/paymentWidgets.js?checkoutId=${encodeURIComponent(checkoutId)}`;
    script.onerror = () =>
      setWidgetError(
        "HyperPay script could not load — check the connection or get a fresh checkout below.",
      );
    host.appendChild(script);
    const watchdog = window.setTimeout(() => {
      if (!ready) {
        setWidgetError(
          "HyperPay form did not load in 12 seconds (checkout may have expired). Get a fresh checkout below.",
        );
      }
    }, 12000);
    return () => {
      window.clearTimeout(watchdog);
      host.innerHTML = "";
    };
  }, [bookingId, checkoutId, hyperpayUrl, returnUrl]);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#0a1f45]/70 p-4">
      <div className="mt-8 w-full max-w-[480px] rounded-2xl bg-white p-5 shadow-[0_25px_50px_-12px_rgba(11,42,91,0.45)]">
        <h3 className="text-[19px] font-black text-[#0b2a5b]">
          Complete payment
        </h3>
        <p className="mt-1 text-sm font-semibold text-[var(--dim)]">
          Booking #{bookingId} — pay by card on HyperPay&apos;s secure form.
          VEO never sees or stores your card details. After payment you
          return here and Exam Booking opens the candidate Booking Info page for ticket download.
        </p>
        {!widgetReady && !widgetError ? (
          <p className="mt-4 text-sm font-bold text-[var(--dim)]">
            Loading HyperPay secure card form…
          </p>
        ) : null}
        {widgetError ? (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3">
            <p className="text-sm font-bold text-red-700">{widgetError}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <PrimaryButton type="button" onClick={onRetryFresh}>
                Get fresh checkout
              </PrimaryButton>
              <GhostButton onClick={onClose}>Back to Exam Booking</GhostButton>
            </div>
          </div>
        ) : null}
        <div ref={hostRef} className="mt-3" />
        <div className="mt-4 flex flex-wrap gap-2">
          <GhostButton onClick={onCheckStatus}>
            I paid — check status
          </GhostButton>
          <GhostButton onClick={onClose}>Pay later</GhostButton>
        </div>
        <p className="mt-3 text-xs font-semibold text-[var(--dim)]">
          Secured by HyperPay · Do not close this window during payment.
        </p>
      </div>
    </div>
  );
}


// Candidate SVP Booking Info (2026-12-15, screenshot layout): Booking
// click opens only that candidate's main-Qiwa-dashboard confirmed
// bookings (paid/confirmed + completed failed/pass + Cancelled,
// like the Qiwa dashboard), each with ticket download where Qiwa
// issued one. Draft/pending-unpaid and transaction rows never
// show. New Appointment opens booking;
// Back to Entries returns to the candidate list.
type BookingInfoData = ApiResponse<typeof api, "paccoCandidateBookingInfo">;
type NativeRescheduleTarget = { credentialId: number; reservationId: string };
function fmtBookingInfoDate(iso: string | null): string {
  if (!iso) return "—";
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}
function BookingInfoField({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <p className="text-[11px] font-bold uppercase tracking-wide text-[var(--dim)]">{label}</p>
      <p className={`mt-0.5 text-sm font-extrabold ${tone ?? "text-[var(--text)]"}`}>{value}</p>
    </div>
  );
}
function CandidateBookingInfo({ token, credentialId, data, pending, error, expectedReservationId, syncing, syncDelayed, onRetrySync, onNewAppointment, onBack, onGoToPaymentRequest, onNativeReschedule }: {
  token: string; credentialId: number | null;
  data: BookingInfoData | undefined; pending: boolean; error: string | null;
  expectedReservationId?: string | null; syncing?: boolean; syncDelayed?: boolean;
  onRetrySync?: () => void;
  onNewAppointment: () => void; onBack: () => void; onGoToPaymentRequest?: () => void;
  onNativeReschedule?: (reservationId: string) => void;
}) {
  const serviceGate = useServiceBalanceGate(token);
  const queryClient = useQueryClient();
  const candidate = data?.candidate;
  const [ticketBusy, setTicketBusy] = useState<string | null>(null);
  const [ticketError, setTicketError] = useState<string | null>(null);
  const downloadPdf = async (kind: "ticket" | "certificate", reservationId: string) => {
    if (credentialId === null) return;
    if (kind === "certificate" && !(await serviceGate.checkService("certificate"))) return;
    setTicketBusy(`${kind}:${reservationId}`);
    setTicketError(null);
    try {
      const r = kind === "certificate"
        ? await api.paccoCandidateBookingCertificate({ token, credentialId, reservationId })
        : await api.paccoCandidateBookingTicket({ token, credentialId, reservationId });
      const bytes = Uint8Array.from(atob(r.pdfBase64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: r.contentType }));
      const a = document.createElement("a");
      a.href = url;
      a.download = r.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      // Ticket download can catch up a missed balance deduction
      // server-side; refresh the displayed balance.
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    } catch (e) {
      if (!serviceGate.showError(e)) setTicketError(e instanceof Error ? e.message : "Download hoi nai.");
    } finally {
      setTicketBusy(null);
    }
  };
  return (
    <div>
      <p className="text-xs font-bold text-[var(--dim)]">Takamol Entries <span className="mx-1">›</span> Agent Svp Booking Info</p>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-xl font-black text-[#0b2a5b]">
          SVP Booking Info{candidate ? ` — ${candidate.name || "Candidate"}${candidate.passportNo ? ` : ${candidate.passportNo}` : ""}` : ""}
        </h3>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={onNewAppointment} className="rounded-full bg-[#0b2a5b] px-4 py-2 text-sm font-extrabold text-white transition hover:brightness-125">
            ⊕ New Appointment{data?.credits !== null && data?.credits !== undefined ? ` ✦ Credits: ${data.credits}` : ""}
          </button>
          <GhostButton onClick={onBack}>← Back to Entries</GhostButton>
        </div>
      </div>
      {syncing ? (
        <div className="mt-3 rounded-xl border border-[#0ea5e9] bg-[var(--accent-soft)] p-3">
          <p className="text-sm font-extrabold text-[#0b2a5b]">
            {syncDelayed
              ? "Booking confirm hoiche, kintu Qiwa dashboard e booking ekhono ashe nai — abar try koro. Fake booking dekhano hocche na."
              : `Booking confirm hoiche${expectedReservationId ? ` (reservation ${expectedReservationId})` : ""} — Qiwa dashboard theke ticket data load hocche…`}
          </p>
          {syncDelayed || error ? (
            <div className="mt-2">
              <GhostButton onClick={() => onRetrySync?.()}>Abar try koro</GhostButton>
            </div>
          ) : null}
        </div>
      ) : expectedReservationId ? (
        <p className="mt-3 text-sm font-extrabold text-[#0b2a5b]">Booking confirm — niche card theke Download Ticket koro.</p>
      ) : null}
      {data?.note ? <p className="mt-3 text-sm font-bold text-[var(--dim)]">{data.note}</p> : null}
      {ticketError ? <div className="mt-3"><FormError message={ticketError} /></div> : null}
      {(pending || syncing) && (!data || data.bookings.length === 0) ? (
        <p className="mt-4 text-sm font-semibold text-[var(--dim)]">
          {syncing ? "Qiwa dashboard data ashar opekkha — ticket ekhanei asbe." : "Booking info load hocche…"}
        </p>
      ) : error && !data ? (
        <div className="mt-4"><FormError message={error} /></div>
      ) : !data || data.bookings.length === 0 ? (
        <div className="mt-4"><EmptyState text="Ei candidate er kono booking nai ekhono — New Appointment diye booking koro." /></div>
      ) : (
        <div className="mt-4 space-y-4">
          {data.bookings.map((b, i) => (
            <section key={`${b.bookingNo ?? "booking"}-${i}`} className={`rounded-2xl border bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)] ${expectedReservationId && b.bookingNo === expectedReservationId ? "border-[#0ea5e9] ring-2 ring-[#0ea5e9]/40" : "border-[var(--border)]"}`}>
              <div className="grid gap-4 border-b border-[var(--border)] pb-4 md:grid-cols-3">
                <BookingInfoField label="Occupation" value={b.occupation ?? "—"} />
                <BookingInfoField label="Booking No." value={b.bookingNo ?? "—"} />
              </div>
              <div className="mt-4 grid gap-x-6 gap-y-4 md:grid-cols-3">
                <BookingInfoField label="Occupation Code" value={b.occupationCode ?? "—"} />
                <BookingInfoField label="Booking Status" value={b.status ? `● ${b.status}` : "—"} tone={/complete/i.test(b.status ?? "") ? "text-emerald-600" : /cancel/i.test(b.status ?? "") ? "text-red-600" : /withdraw|fail/i.test(b.status ?? "") ? "text-[var(--dim)]" : undefined} />
                <BookingInfoField label="Methodology" value={b.methodology ?? "—"} />
                <BookingInfoField label="Online" value={b.online === null ? "—" : b.online ? "Yes" : "No"} />
                <BookingInfoField label="Test Date" value={`${fmtBookingInfoDate(b.testDate)}${b.testTime ? ` | ${b.testTime}` : ""}`} />
                <BookingInfoField label="Available Seats" value={b.availableSeats === null ? "—" : String(b.availableSeats)} tone={b.availableSeats === 0 ? "text-red-600" : "text-emerald-600"} />
                <BookingInfoField label="Test Center" value={b.testCenter ?? "—"} />
                <BookingInfoField label="City" value={b.city ?? "—"} />
                <BookingInfoField label="Test Result" value={b.testResult ?? "No Result"} tone={/fail/i.test(b.testResult ?? "") ? "text-red-600" : /pass/i.test(b.testResult ?? "") ? "text-emerald-600" : undefined} />
              </div>
              {b.bookingNo && (b.ticketAvailable || b.certificateAvailable || b.nativeRescheduleEligible) ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {b.ticketAvailable ? (
                    <button type="button" disabled={ticketBusy === `ticket:${b.bookingNo}`} onClick={() => void downloadPdf("ticket", b.bookingNo as string)} className="rounded-full bg-[#0b2a5b] px-4 py-2 text-sm font-extrabold text-white transition hover:brightness-125 disabled:opacity-60">
                      {ticketBusy === `ticket:${b.bookingNo}` ? "Ticket load hocche…" : "Download Ticket"}
                    </button>
                  ) : null}
                  {b.nativeRescheduleEligible && onNativeReschedule ? (
                    <button type="button" onClick={() => onNativeReschedule(b.bookingNo as string)} className="rounded-full bg-white px-4 py-2 text-sm font-extrabold text-[#0b2a5b] ring-1 ring-[#0b2a5b] transition hover:bg-blue-50">
                      Reschedule date/language (no credit)
                    </button>
                  ) : null}
                  {b.certificateAvailable ? (
                    <button type="button" disabled={ticketBusy === `certificate:${b.bookingNo}`} onClick={() => void downloadPdf("certificate", b.bookingNo as string)} className="rounded-full bg-[#0b2a5b] px-4 py-2 text-sm font-extrabold text-white transition hover:brightness-125 disabled:opacity-60">
                      {ticketBusy === `certificate:${b.bookingNo}` ? "Certificate load hocche…" : "Download Certificate"}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </section>
          ))}
        </div>
      )}
      <InsufficientFundModal fund={serviceGate.fund} onClose={() => serviceGate.setFund(null)} onPaymentRequest={onGoToPaymentRequest} />
    </div>
  );
}

function ExamBookingView({ token, onGoToReschedule, onGoToPaymentRequest, confirmedTarget, onConfirmedTargetConsumed, nativeTarget, onNativeTargetConsumed }: { token: string; onGoToReschedule?: () => void; onGoToPaymentRequest?: () => void; confirmedTarget?: ConfirmedBookingTarget | null; onConfirmedTargetConsumed?: () => void; nativeTarget?: NativeRescheduleTarget | null; onNativeTargetConsumed?: () => void }) {
  const queryClient = useQueryClient();
  const balanceGate = useBookingBalanceGate(token);
  const [credentialId, setCredentialId] = useState<number | null>(confirmedTarget?.credentialId ?? null);
  const [occupation, setOccupation] = useState<BookingOccupation | null>(
    null,
  );
  const [city, setCity] = useState("");
  // The live site's cities carry their country_id, which the
  // available_dates call needs — kept alongside the city name.
  const [cityCountryId, setCityCountryId] = useState<number | null>(null);
  // The test center chosen for this booking, after date + language.
  // For load-balancer countries the choices are the distinct centres
  // probe resolution actually read for that date; unresolved
  // sessions never contribute a centre.
  const [testCenter, setTestCenter] = useState<BookingCenter | null>(null);
  const [language, setLanguage] = useState("");
  const [date, setDate] = useState("");
  const [sessionId, setSessionId] = useState("");
  // Admin-loaded + live Exam Booking (2026-12-17): loaded rows
  // show once with live rows; selecting a loaded row runs live
  // resolve and only exact centre+time live match can Reserve.
  // Static collected text rows never enter this flow.
  // Load-balancer resolution result for the picked date. Rows keep
  // resolved/source so the UI can label Not resolved honestly and
  // name where centre/time/seats came from.
  const [resolvedSessions, setResolvedSessions] = useState<
    ResolvedBookingSession[]
  >([]);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [creditCentreNote, setCreditCentreNote] = useState<string | null>(null);
  const [resolvePending, setResolvePending] = useState(false);
  const [probeBlock, setProbeBlock] = useState<ProbeBlock>(null);
  // Guards resolution so a re-render never probes twice for the same
  // combo. The server cache + 5-minute guard are the durable caps;
  // this ref only stops duplicate calls from this page.
  const resolveKeyRef = useRef("");
  const [resolveRetry, setResolveRetry] = useState(0);
  const [loadedVerifyKey, setLoadedVerifyKey] = useState<string | null>(null);
  const [loadedMismatch, setLoadedMismatch] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [paymentPanel, setPaymentPanel] = useState<{
    bookingId: number;
    checkoutId: string;
    hyperpayUrl: string;
  } | null>(null);
  // Reschedule inside Exam Booking (user direction 2026-12-13: no
  // separate section — a cancelled slip is booked again here).
  const [rebookMode, setRebookMode] = useState<{
    oldReservationId: string;
    occupationId: string;
    credits: number | null;
  } | null>(null);
  const [useCredit, setUseCredit] = useState(false);
  const [nativeMode, setNativeMode] = useState<{
    bookingId: number; reservationId: string; oldDate: string | null;
    oldTime: string | null; oldCentre: string | null;
  } | null>(null);
  const [nativeBusy, setNativeBusy] = useState(false);
  const [nativePendingConfirm, setNativePendingConfirm] = useState(false);
  // Explicit operator confirmation for the credit-centre-unknown
  // flow: centre is verified only after Reserve + credit.
  const [creditUnknownConfirmed, setCreditUnknownConfirmed] =
    useState(false);
  // Centre shows directly in Sessions rows (user 2026-12-14
  // 01:05 +06 removed the separate Verified Test Centers section).
  // In credit context, selecting a session opens this preview
  // first; Confirm reserves it, verifies Qiwa's booked centre
  // against the session-row centre, and only then applies credit.
  const [sessionPreview, setSessionPreview] = useState<ResolvedBookingSession | null>(null);
  const [sessionPreviewChecked, setSessionPreviewChecked] = useState(false);
  // Other-candidate centre reveal: operator picks a saved
  // candidate without credit and confirms; centres are read on
  // that account and learned for this one.
  const [revealOpen, setRevealOpen] = useState(false);
  const [revealCredentialId, setRevealCredentialId] = useState<
    number | null
  >(null);
  const [revealChecked, setRevealChecked] = useState(false);
  // No My Bookings list and no pending-payment card (user
  // 2026-12-17): paid/confirmed bookings live on candidate SVP
  // Booking Info, and payment success opens it automatically.
  // Page structure (2026-12-13): Exam Booking opens on the Qiwa login
  // + candidate list (the old Takamol Entry, moved inside). A
  // candidate's Booking button opens SVP Booking Info, then New
  // Appointment opens the stepper; Back returns to candidates. Returning from
  // the HyperPay payment page opens the booking section directly.
  const [bookingOpen, setBookingOpen] = useState<boolean>(
    () =>
      new URLSearchParams(window.location.search).get("paymentReturn") ===
      "1",
  );
  const [candidateNotice, setCandidateNotice] = useState<string | null>(
    null,
  );
  // Booking click -> SVP Booking Info first; New Appointment there
  // opens the booking process (bookingOpen).
  const [bookingInfoOpen, setBookingInfoOpen] = useState(Boolean(confirmedTarget));
  // Post-confirm sync: exact reservation expected on Booking Info;
  // dashboard data polls until that card + ticket appears.
  const [confirmedBooking, setConfirmedBooking] = useState<(ConfirmedBookingTarget & { startedAt: number }) | null>(
    confirmedTarget ? { ...confirmedTarget, startedAt: Date.now() } : null,
  );
  const [bookingInfoNow, setBookingInfoNow] = useState(() => Date.now());
  // Payment/credit confirmation watcher: a first pending read
  // (HyperPay return, panel check, credit apply) must not strand
  // the operator — poll read-only status until Qiwa proves paid,
  // then open Booking Info. Server charges balance on that same
  // paid proof, even if dashboard data is still delayed.
  const [paymentWatch, setPaymentWatch] = useState<(ConfirmedBookingTarget & { bookingId: number; startedAt: number; state: "pending" | "unknown"; kind?: "credit" | "payment" }) | null>(null);
  const paymentWatchBusyRef = useRef(false);
  useEffect(() => {
    if (!confirmedTarget) return;
    if (confirmedTarget.credentialId) setCredentialId(confirmedTarget.credentialId);
    setConfirmedBooking({ ...confirmedTarget, startedAt: Date.now() });
    setBookingInfoNow(Date.now());
    setPaymentPanel(null);
    setPaymentWatch(null);
    setBookingOpen(false);
    setBookingInfoOpen(true);
    clearPendingConfirmedWatch(confirmedTarget.bookingId ?? undefined);
    onConfirmedTargetConsumed?.();
    // Cross-page payment/credit confirm always lands here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirmedTarget]);
  const creds = useQuery({
    queryKey: ["pacco-credentials", token],
    queryFn: () => api.paccoQiwaList({ token }),
  });

  // Default to the first Active saved credential.
  useEffect(() => {
    if (credentialId !== null) return;
    const list = creds.data?.credentials ?? [];
    if (list.length === 0) return;
    const active = list.find((c) => c.status === "Active") ?? list[0];
    if (active) setCredentialId(active.id);
  }, [creds.data, credentialId]);

  const categoryId = occupation?.categoryId ?? null;
  const occupations = useQuery({
    queryKey: ["pacco-booking-occupations", token, credentialId],
    queryFn: () =>
      api.paccoBookingOccupations({
        token,
        credentialId: credentialId as number,
      }),
    enabled: credentialId !== null,
    // The server caches occupations for 24h; don't refetch on every
    // mount within a few minutes either.
    staleTime: 5 * 60 * 1000,
  });
  const cities = useQuery({
    queryKey: ["pacco-booking-cities", token, credentialId, categoryId],
    queryFn: () =>
      api.paccoBookingCities({
        token,
        credentialId: credentialId as number,
        categoryId: categoryId as number,
      }),
    enabled: credentialId !== null && categoryId !== null,
  });
  // Centers load AFTER the date is picked (user order: date first,
  // then the center). The center list for a date comes from the
  // sessions / available_dates items for that date — the old call
  // with no date asked for the unfiltered list, which for a
  // load-balancer country is placeholders with no test_center, so
  // it always returned zero centers live.
  const centers = useQuery({
    queryKey: [
      "pacco-booking-centers",
      token,
      credentialId,
      categoryId,
      city,
      date,
      cityCountryId,
    ],
    queryFn: () =>
      api.paccoBookingCenters({
        token,
        credentialId: credentialId as number,
        categoryId: categoryId as number,
        city,
        date,
        countryId: cityCountryId,
      }),
    enabled:
      credentialId !== null &&
      categoryId !== null &&
      city !== "" &&
      date !== "",
  });
  const languages = useQuery({
    queryKey: [
      "pacco-booking-languages",
      token,
      categoryId,
      occupation?.id,
      cityCountryId,
    ],
    queryFn: () =>
      api.paccoBookingLanguages({
        token,
        categoryId: categoryId as number,
        credentialId: credentialId as number,
        occupationId: occupation?.id,
        countryId: cityCountryId,
      }),
    enabled: categoryId !== null,
  });
  // Pre-select the first language so the flow keeps moving (Pacco's
  // form requires a language before the date step). Also correct a
  // prefilled value that is not one of the loaded exam codes:
  // reschedule rebook prefills language from the cancelled booking
  // row, which can hold an older/ISO value (e.g. "bn") instead of
  // the registered exam code (e.g. LOABB) — the dropdown then
  // visually shows Bengali while probes send the stale code and
  // centres never resolve (live 2026-12-13 21:29, credit given
  // but centre not showing). Map it to the Bengali option when the
  // stale value looks like Bengali, else the first option.
  useEffect(() => {
    const langs = languages.data?.languages ?? [];
    if (langs.length === 0) return;
    if (language === "") {
      const bengali = langs.find((l) => /bengali|bangla/i.test(l.name));
      setLanguage((bengali ?? langs[0])?.code ?? "");
      return;
    }
    if (!langs.some((l) => l.code === language)) {
      const bengali = langs.find((l) =>
        /bengali|bangla/i.test(l.name),
      );
      const staleLooksBengali = /^(bn|bengali|bangla)$/i.test(
        language.trim(),
      );
      setLanguage(
        (staleLooksBengali && bengali ? bengali : langs[0])?.code ?? "",
      );
    }
  }, [languages.data, language]);
  // Dates load after the city is picked — NOT blocked on a center
  // (the center comes after the date now). Dates are not filtered
  // by center: the center list itself is built from the picked
  // date's sessions.
  const dates = useQuery({
    queryKey: [
      "pacco-booking-dates",
      token,
      credentialId,
      categoryId,
      city,
      cityCountryId,
    ],
    queryFn: () =>
      api.paccoBookingDates({
        token,
        credentialId: credentialId as number,
        categoryId: categoryId as number,
        city,
        countryId: cityCountryId,
      }),
    enabled:
      credentialId !== null && categoryId !== null && city !== "",
  });
  const sessions = useQuery({
    queryKey: [
      "pacco-booking-sessions",
      token,
      credentialId,
      categoryId,
      city,
      date,
      language,
      cityCountryId,
      testCenter?.name ?? null,
    ],
    queryFn: () =>
      api.paccoBookingSessions({
        token,
        credentialId: credentialId as number,
        occupationId: occupation?.id,
        categoryId: categoryId as number,
        city,
        date,
        languageCode: language === "" ? undefined : language,
        countryId: cityCountryId,
        testCenterName: testCenter?.name,
      }),
    enabled:
      credentialId !== null &&
      categoryId !== null &&
      city !== "" &&
      date !== "",
  });
  const loadedSessions = useQuery({
    queryKey: ["loaded-exam-sessions", token, credentialId, occupation?.id, categoryId, city, date, language],
    queryFn: () => api.loadedExamSessions({
      token, credentialId: credentialId as number,
      occupationId: occupation?.id as string, categoryId: categoryId as number,
      city, date, languageCode: language,
    }),
    enabled: credentialId !== null && occupation !== null && categoryId !== null && city !== "" && date !== "" && language !== "",
    // Loaded seats are refreshed server-side by collect; poll so
    // a lower live count replaces the load-time count on screen.
    staleTime: 0,
    refetchInterval: 30_000,
  });
  const bookingInfo = useQuery({
    queryKey: ["pacco-candidate-booking-info", token, credentialId, confirmedBooking?.reservationId ?? null],
    queryFn: () => api.paccoCandidateBookingInfo({ token, credentialId: credentialId as number, expectedReservationId: confirmedBooking && credentialId === confirmedBooking.credentialId ? confirmedBooking.reservationId : null }),
    enabled: bookingInfoOpen && credentialId !== null,
    staleTime: 0,
    refetchInterval: (query) =>
      confirmedBooking &&
      bookingInfoOpen &&
      credentialId === confirmedBooking.credentialId &&
      bookingInfoSyncShouldPoll({
        bookings: query.state.data?.bookings,
        reservationId: confirmedBooking.reservationId,
        startedAt: confirmedBooking.startedAt,
        now: Date.now(),
      })
        ? BOOKING_INFO_SYNC_INTERVAL_MS
        : false,
  });
  const confirmedBookingFound = confirmedBooking
    ? bookingInfoHasConfirmedBooking(bookingInfo.data?.bookings, confirmedBooking.reservationId)
    : false;
  const bookingInfoSyncing = Boolean(
    confirmedBooking && bookingInfoOpen && credentialId === confirmedBooking.credentialId && !confirmedBookingFound,
  );
  const bookingInfoSyncIsDelayed = confirmedBooking
    ? bookingInfoSyncDelayed({
        bookings: bookingInfo.data?.bookings,
        reservationId: confirmedBooking.reservationId,
        startedAt: confirmedBooking.startedAt,
        now: bookingInfoNow,
      })
    : false;
  useEffect(() => {
    if (!bookingInfoSyncing) return;
    const t = window.setInterval(() => setBookingInfoNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [bookingInfoSyncing]);

  const refreshBookings = () => {
    void queryClient.invalidateQueries({ queryKey: ["pacco-bookings"] });
  };
  // Booking confirm holei candidate Booking Info/dashboard page e
  // niye jao ticket download er jonno; dashboard data na ashle
  // bookingInfo query exact reservation er jonno poll kore.
  const openConfirmedBookingInfo = async (target: ConfirmedBookingTarget) => {
    let { credentialId: targetCredentialId, reservationId } = target;
    if ((!targetCredentialId || !reservationId) && target.bookingId !== null) {
      try {
        const list = await queryClient.fetchQuery({
          queryKey: ["pacco-bookings", token],
          queryFn: () => api.paccoBookingList({ token }),
          staleTime: 0,
        });
        const row = list.bookings.find((b) => b.id === target.bookingId);
        targetCredentialId = targetCredentialId ?? row?.credentialId ?? null;
        reservationId = reservationId ?? row?.bookingId ?? null;
      } catch {
        // Lookup fail holeo current candidate er Booking Info khulbe;
        // sync banner honest thakbe, fake booking asbe na.
      }
    }
    const cred = targetCredentialId ?? credentialId;
    if (cred === null) return false;
    setCredentialId(cred);
    clearPendingConfirmedWatch(target.bookingId ?? undefined);
    setPaymentWatch(null);
    setConfirmedBooking({ credentialId: cred, reservationId, bookingId: target.bookingId, startedAt: Date.now() });
    setBookingInfoNow(Date.now());
    setPaymentPanel(null);
    setBookingOpen(false);
    setBookingInfoOpen(true);
    refreshBookings();
    void queryClient.invalidateQueries({ queryKey: ["pacco-candidate-booking-info"] });
    void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    window.scrollTo({ top: 0, behavior: "smooth" });
    return true;
  };
  const startPaymentWatch = (target: ConfirmedBookingTarget & { bookingId: number; kind?: "credit" | "payment" }) => {
    setPaymentWatch((prev) => {
      const next = prev && prev.bookingId === target.bookingId
        ? { ...prev, reservationId: target.reservationId ?? prev.reservationId, credentialId: target.credentialId ?? prev.credentialId, kind: target.kind ?? prev.kind }
        : { ...target, startedAt: Date.now(), state: "pending" as const };
      savePendingConfirmedWatch(next);
      return next;
    });
  };
  const resetDownstream = () => {
    setCity("");
    setCityCountryId(null);
    setTestCenter(null);
    setLanguage("");
    setDate("");
    setSessionId("");
    setResolvedSessions([]);
    setResolveError(null);
    setResolveRetry(0);
    setLoadedVerifyKey(null);
    setLoadedMismatch(false);
    resolveKeyRef.current = "";
  };

  const pickCredential = (id: number) => {
    setCredentialId(id);
    setOccupation(null);
    resetDownstream();
    setError(null);
    setOk(null);
  };
  const pickOccupation = (id: string) => {
    const o =
      occupations.data?.occupations.find((x) => x.id === id) ?? null;
    setOccupation(o);
    resetDownstream();
    setError(null);
    setOk(null);
  };

  // Date select -> centre show (collect-charai zip resolver):
  // resolved rows from the live resolver count as load-balancer
  // sessions even when the dated list call missed the flag
  // (empty/errored list), so centre/time/seats still show.
  const loadBalancer =
    (sessions.data?.loadBalancer ?? false) || resolvedSessions.length > 0;
  const rawLiveSessions: ResolvedBookingSession[] = loadBalancer
    ? resolvedSessions
    : (sessions.data?.sessions ?? []).map((s) => ({
        ...s,
        id: s.selectionRef,
        resolved: Boolean(s.testCenterName && (s.time || s.startAt)),
      }));
  // Exact selected date only; stored/collected rows filtered out
  // even if a server response ever mixed them in.
  const bookingSessions = liveExamBookingSessions(rawLiveSessions, date);
  const selectedSession =
    bookingSessions.find((s) => s.id === sessionId) ?? null;
  const visibleBookingSessions = bookingSessions; // live rows only; display merges loaded below

  // Auto-run the live zip resolver when a date is selected —
  // centre shows from Qiwa live data, no collect/store needed.
  // Skip only when the dated list already resolved every session
  // (non-load-balancer); empty/errored/placeholder lists resolve.
  const listAlreadyResolved =
    sessions.isSuccess &&
    !sessions.data.loadBalancer &&
    sessions.data.sessions.length > 0 &&
    sessions.data.sessions.every((x) => x.testCenterName && (x.time || x.startAt));
  const resolveKey =
    (sessions.isSuccess || sessions.isError) &&
    !listAlreadyResolved &&
    credentialId !== null &&
    occupation !== null &&
    categoryId !== null &&
    city !== "" &&
    date !== "" &&
    language !== ""
      ? [
          credentialId,
          categoryId,
          occupation.id,
          city,
          date,
          language,
          resolveRetry,
        ].join("|")
      : "";
  useEffect(() => {
    if (resolveKey === "" || resolveKeyRef.current === resolveKey) return;
    resolveKeyRef.current = resolveKey;
    setResolvedSessions([]);
    setResolveError(null);
    setResolvePending(true);
    void api
      .paccoBookingResolveSessions({
        token,
        credentialId: credentialId as number,
        categoryId: categoryId as number,
        occupationId: occupation?.id as string,
        city,
        date,
        languageCode: language,
        countryId: cityCountryId,
        // Retry / same-date re-select forces past the 5-minute
        // rerun guard + cached unresolved rows, so the remaining
        // centre-unknown sessions probe again instead of serving
        // the same Not resolved result.
        forceScanAll: resolveRetry > 0,
      })
      .then((r) => {
        setResolvedSessions(r.sessions.map((x) => ({ ...x, id: x.selectionRef })));
        setProbeBlock(r.probeBlocked ? { blocked: true, unknown: r.probeUnknown } : null);
        setResolveError(null);
        // Honest blocker (credit reveal candidate/lock/language):
        // previously the server note was dropped and the operator
        // only saw Centre-after-Reserve with no reason.
        setCreditCentreNote(r.sessions.some((x) => x.creditCentreUnknown) ? cleanBookingUiMessage(r.note) : null);
        // Resolution keeps probe reservations as draft bookings;
        // refresh the booking list after it creates/changes drafts.
        refreshBookings();
        void queryClient.invalidateQueries({
          queryKey: ["occupation-city-centres"],
        });
      })
      .catch((e) =>
        setResolveError(
          e instanceof Error
            ? e.message
            : "Could not resolve sessions for this date.",
        ),
      )
      .finally(() => setResolvePending(false));
    // Runs once per resolveKey by design (the guard ref above).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolveKey]);

  // Periodic live seat refresh while the session list is open:
  // every 60s re-resolve (force = server re-reads resolved rows'
  // seats live) so a seat drop shows without re-selecting the
  // date. Only when every row is resolved — unresolved rows keep
  // the manual Abar try koro path, never a probe loop. Selected
  // session is preserved by exact centre + start time.
  useEffect(() => {
    if (!resolveKey || resolvedSessions.length === 0) return;
    if (!resolvedSessions.every((x) => x.resolved)) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible" || resolvePending || loadedVerifyKey) return;
      const selected = resolvedSessions.find((x) => x.id === sessionId) ?? null;
      void api.paccoBookingResolveSessions({
        token, credentialId: credentialId as number,
        categoryId: categoryId as number, occupationId: occupation?.id as string,
        city, date, languageCode: language, countryId: cityCountryId,
        forceScanAll: true,
      }).then((r) => {
        const liveRows = r.sessions.map((x) => ({ ...x, id: x.selectionRef }));
        setResolvedSessions(liveRows);
        void queryClient.invalidateQueries({ queryKey: ["loaded-exam-sessions"] });
        if (selected) {
          const matched = matchLiveSessionAfterSeatCheck(selected, liveRows);
          if (matched) setSessionId(matched.id);
        }
      }).catch(() => {
        // Keep showing the last live rows; next tick retries.
      });
    }, 60_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolveKey, resolvedSessions, sessionId, resolvePending, loadedVerifyKey]);

  // Credit balance is read for the selected credential (zip
  // checkCredit) — it, not the in-memory rebook flags, is the
  // source of truth for credit context after a redeploy/re-login.
  const creditsQuery = useQuery({
    queryKey: ["pacco-reschedule-credits", token, credentialId, occupation?.id],
    queryFn: () =>
      api.paccoRescheduleCredits({
        token,
        credentialId: credentialId as number,
        occupationId: occupation?.id,
      }),
    enabled: credentialId !== null,
  });
  const creditsAvailable = creditsQuery.data?.credits ?? null;
  const creditContext = nativeMode ? false : creditContextFor({
    rebookMode: Boolean(rebookMode),
    useCredit,
    creditsAvailable,
    sessions: bookingSessions,
  });
  const selectedCreditUnknown = selectedSession
    ? isCreditCentreUnknown(selectedSession)
    : false;
  const displaySession =
    selectedSession &&
    liveExamSessionSelectable(selectedSession, creditContext)
      ? selectedSession
      : null;
  const displaySessions = mergeLoadedLiveSessions(
    loadedSessions.data?.sessions ?? [], bookingSessions, date, creditContext,
  );
  const selectLoadedSession = async (loadedKey: string) => {
    const loaded = (loadedSessions.data?.sessions ?? []).find((x) => x.selectionRef === loadedKey);
    if (!loaded || credentialId === null || occupation === null || categoryId === null || loadedVerifyKey || resolvePending) return;
    setLoadedVerifyKey(loadedKey);
    setLoadedMismatch(false);
    setSessionId("");
    setError(null);
    setOk(`Loaded session live verify hocche — ${loaded.centreName} · ${loaded.time}…`);
    try {
      const r = await api.paccoBookingResolveSessions({
        token, credentialId, categoryId, occupationId: occupation.id,
        city, date, languageCode: language, countryId: cityCountryId,
        forceScanAll: true, loadedRef: loaded.selectionRef,
      });
      setResolvedSessions(r.sessions.map((x) => ({ ...x, id: x.selectionRef })));
      // Live verify updated stored centre/seats server-side:
      // refetch loaded + candidate-free lists so no stale seat
      // count stays on screen.
      void queryClient.invalidateQueries({ queryKey: ["loaded-exam-sessions"] });
      void queryClient.invalidateQueries({ queryKey: ["occupation-city-centres"] });
      setProbeBlock(r.probeBlocked ? { blocked: true, unknown: r.probeUnknown } : null);
      setResolveError(null);
      refreshBookings();
      const liveRows = r.sessions.map((x) => ({ ...x, id: x.selectionRef }));
      const live = matchLoadedSessionToLive(loaded, liveRows);
      if (!live) {
        setLoadedMismatch(true);
        setOk(null);
        setError(loadedLiveMismatchNote(loaded, liveRows));
        return;
      }
      setSessionId(live.id);
      setCreditUnknownConfirmed(false);
      setTestCenter(live.testCenterName ? { name: live.testCenterName, address: live.testCenterAddress, city: live.testCenterCity } : null);
      setOk(`Live verified — ${live.testCenterName} · ${live.time ?? live.startAt}${live.availableSeats !== null ? ` · ${live.availableSeats} seats (live)` : ""}. Reserve Preview dao.`);
    } catch (e) {
      setLoadedMismatch(true);
      setOk(null);
      setError(`Not resolved — loaded session live verify hoi nai (${e instanceof Error ? e.message : "live resolver failed"}). Slip/payment/credit hobe na, Abar try koro.`);
    } finally {
      setLoadedVerifyKey(null);
    }
  };
  // Live session select with unknown seats: re-resolve live so the
  // current seat count shows in the box/Review before Reserve
  // Preview. Exact centre+time match only; seats still unknown is
  // said plainly, never filled from the stale loaded count.
  const selectLiveSession = async (live: (typeof bookingSessions)[number]) => {
    if (!liveExamSessionSelectable(live, creditContext)) return;
    setLoadedMismatch(false);
    setCreditUnknownConfirmed(false);
    if (
      !liveSessionNeedsSeatCheck(live) ||
      credentialId === null || occupation === null || categoryId === null ||
      loadedVerifyKey || resolvePending
    ) {
      setSessionId(live.id);
      setTestCenter(live.testCenterName ? { name: live.testCenterName, address: live.testCenterAddress, city: live.testCenterCity } : null);
      return;
    }
    setLoadedVerifyKey(live.id);
    setSessionId("");
    setError(null);
    setOk(`Live seat check hocche — ${live.testCenterName} · ${live.time ?? live.startAt}…`);
    try {
      const r = await api.paccoBookingResolveSessions({
        token, credentialId, categoryId, occupationId: occupation.id,
        city, date, languageCode: language, countryId: cityCountryId,
        forceScanAll: true,
      });
      const liveRows = r.sessions.map((x) => ({ ...x, id: x.selectionRef }));
      setResolvedSessions(liveRows);
      void queryClient.invalidateQueries({ queryKey: ["loaded-exam-sessions"] });
      void queryClient.invalidateQueries({ queryKey: ["occupation-city-centres"] });
      setProbeBlock(r.probeBlocked ? { blocked: true, unknown: r.probeUnknown } : null);
      setResolveError(null);
      refreshBookings();
      const matched = matchLiveSessionAfterSeatCheck(live, liveRows);
      if (!matched) {
        setLoadedMismatch(true);
        setOk(null);
        setError(`Not resolved — ${live.testCenterName} · ${live.time ?? live.startAt} live seat check e mile nai. Slip/payment/credit hobe na, Abar try koro.`);
        return;
      }
      setSessionId(matched.id);
      setTestCenter(matched.testCenterName ? { name: matched.testCenterName, address: matched.testCenterAddress, city: matched.testCenterCity } : null);
      setOk(matched.availableSeats !== null
        ? `Live verified — ${matched.testCenterName} · ${matched.time ?? matched.startAt} · ${matched.availableSeats} seats (live). Reserve Preview dao.`
        : `Live verified — ${matched.testCenterName} · ${matched.time ?? matched.startAt} · seats unknown (Qiwa live count dey nai). Reserve Preview dao.`);
    } catch (e) {
      setLoadedMismatch(true);
      setOk(null);
      setError(`Not resolved — live seat check hoi nai (${e instanceof Error ? e.message : "live resolver failed"}). Slip/payment/credit hobe na, Abar try koro.`);
    } finally {
      setLoadedVerifyKey(null);
    }
  };
  const revealCentres = useMutation({
    mutationFn: async () =>
      await api.paccoRescheduleRevealCentres({
        token,
        credentialId: credentialId as number,
        revealCredentialId: revealCredentialId as number,
        occupationId: occupation?.id as string,
        categoryId: categoryId as number,
        city,
        date,
        languageCode: language === "" ? undefined : language,
        countryId: cityCountryId,
        confirmed: true,
        currentRefs: resolvedSessions.map((x) => x.id),
      }),
    onSuccess: (r) => {
      setRevealOpen(false);
      setRevealChecked(false);
      const merged = mergeRevealedSessions(resolvedSessions, r.sessions);
      if (merged.matched > 0) {
        setResolvedSessions(merged.sessions);
        setCreditCentreNote(null);
        setOk("Centre reveal hoiche — session row e centre/time/seats show hocche, Reserve Preview er age check koro.");
      } else {
        // Reveal may have learned centres into the shared DB /
        // loaded rows even when no current row exact-matched.
        // Refresh loaded rows and force one resolver re-run so
        // exact verified merge can show them; never borrow a
        // centre onto a different session, and say so plainly.
        setCreditCentreNote(cleanBookingUiMessage(r.note) ?? "Centre reveal e current session exact match hoi nai — loaded/verified centre refresh kore abar check hocche. Credit kata hoi nai.");
        resolveKeyRef.current = "";
        setResolveRetry((n) => n + 1);
      }
      setError(null);
      refreshBookings();
      void queryClient.invalidateQueries({ queryKey: ["loaded-exam-sessions"] });
      void queryClient.invalidateQueries({
        queryKey: ["occupation-city-centres"],
      });
    },
    onError: (e) => {
      setError(
        e instanceof Error ? e.message : "Centre reveal failed.",
      );
    },
  });

  async function applyCredit(bookingId: number, occupationId: string, target?: Partial<ConfirmedBookingTarget>) {
    try {
      const r = await api.paccoRescheduleApplyCredit({
        token,
        bookingId,
        occupationId,
        balanceFlow: rebookMode ? "reschedule" : "booking",
      });
      setOk(r.note);
      setError(null);
      refreshBookings();
      void creditsQuery.refetch();
      if (r.paidVerified) {
        setRebookMode(null);
        setUseCredit(false);
        await openConfirmedBookingInfo({
          bookingId,
          reservationId: r.booking.bookingId ?? target?.reservationId ?? null,
          credentialId: r.booking.credentialId ?? target?.credentialId ?? credentialId,
        });
      } else {
        // Credit accepted but Qiwa payment proof lagging: keep
        // checking; paid proof charges balance + opens Booking Info.
        startPaymentWatch({
          bookingId,
          reservationId: r.booking.bookingId ?? target?.reservationId ?? null,
          credentialId: r.booking.credentialId ?? target?.credentialId ?? credentialId,
          kind: "credit",
        });
      }
    } catch (e) {
      if (balanceGate.showError(e)) return;
      const msg =
        e instanceof Error ? e.message : "Credit could not be applied.";
      setError(msg);
      refreshBookings();
      // Qiwa may have accepted the credit before the error/timeout:
      // keep polling read-only status so a proven confirm still
      // deducts balance and opens Booking Info.
      startPaymentWatch({
        bookingId,
        reservationId: target?.reservationId ?? null,
        credentialId: target?.credentialId ?? credentialId,
        kind: "credit",
      });
    }
  }

  const reserve = useMutation({
    mutationFn: async (preview: ResolvedBookingSession) => {
      // Bind Reserve to the exact previewed session/centre/date.
      // Mutable sessionId/displaySession state must never swap
      // the selection between Review, Reserve preview and Confirm.
      const chosen = {
        centreName: preview.testCenterName ?? null,
        date,
        creditUnknown: isCreditCentreUnknown(preview),
      };
      if (!(await balanceGate.check(nativeMode || rebookMode ? "reschedule" : "booking"))) {
        throw new Error("Insufficient fund");
      }
      if (nativeMode) {
        if (!preview.testCenterName || !(preview.time || preview.startAt))
          throw new Error("Centre/time live verified na — native reschedule hobe na.");
        if (!nativePendingConfirm) {
          await api.paccoBookingReschedule({
            token, bookingId: nativeMode.bookingId,
            newSelectionRef: preview.id, newDate: date, languageCode: language,
          });
          setNativePendingConfirm(true);
        }
        await api.paccoBookingConfirmReschedule({ token, bookingId: nativeMode.bookingId });
        return { kind: "native" as const, reservationId: nativeMode.reservationId, bookingId: nativeMode.bookingId, chosen };
      }
      const r = await api.paccoBookingReserve({
        token,
        selectionRef: preview.id,
        credentialId: credentialId as number,
        languageCode: language,
        balanceFlow: rebookMode ? "reschedule" : "booking",
      });
      return { kind: "booking" as const, r, chosen };
    },
    onSuccess: (result) => {
      if (result.kind === "native") {
        setSessionPreview(null); setSessionPreviewChecked(false);
        setNativeMode(null); setNativePendingConfirm(false);
        setSessionId(""); setTestCenter(null); setResolvedSessions([]); resolveKeyRef.current = "";
        setError(null);
        setOk(`Native reschedule confirmed — booking ${result.reservationId}. Credit/card lage nai. Booking Info theke ticket download koro.`);
        refreshBookings();
        void openConfirmedBookingInfo({ bookingId: result.bookingId, reservationId: result.reservationId, credentialId });
        return;
      }
      const { r, chosen } = result;
      setSessionPreview(null);
      setSessionPreviewChecked(false);
      setOk(
        r.alreadyBooked
          ? `This session was already booked (Qiwa reservation ${r.booking.bookingId ?? "—"}).`
          : `Booked on Qiwa — reservation ${r.booking.bookingId ?? "—"}. Opening the payment page…`,
      );
      setError(null);
      setSessionId("");
      setTestCenter(null);
      setResolvedSessions([]);
      setResolveError(null);
      setResolveRetry(0);
      resolveKeyRef.current = "";
      refreshBookings();
      // Chosen-centre verification: draft adoption lands exactly on
      // the chosen session/centre, but a fresh load-balancer POST
      // can be assigned elsewhere by Qiwa. If the booked centre or
      // date is not the chosen one (or Qiwa gave no centre name),
      // stop here — never auto-apply the reschedule credit or open
      // the payment page for a centre the operator did not pick.
      // The booking stays pending on Qiwa with its actual centre;
      // no automatic payment/credit step runs for it.
      const centreCheck = reserveCentreCheck(chosen, r.booking);
      if (centreCheck !== "match" && !chosen.creditUnknown) {
        setOk(null);
        setError(
          centreCheck === "mismatch"
            ? `Booked on Qiwa (reservation ${r.booking.bookingId ?? "—"}), but Qiwa assigned ${centreDisplayName(r.booking.testCenterName)} on ${r.booking.availableDate ?? "—"} — not the chosen ${chosen.centreName ?? "centre"} on ${chosen.date}. Payment/credit step theme geche. Search again for the exact centre.`
            : `Booked on Qiwa (reservation ${r.booking.bookingId ?? "—"}), but Qiwa did not name the centre, so VEO cannot confirm it is the chosen ${chosen.centreName ?? "centre"}. Payment/credit step theme geche.`,
        );
        return;
      }
      // Reserve -> payment page: prepare/reuse the HyperPay
      // checkout and show the widget. The operator pays there;
      // slip download unlocks after the live status read says paid.
      if (r.booking.paymentStatus === "pending" && creditContext) {
        // Reschedule rebook: apply the reservation credit instead of
        // opening the card payment page (no double payment).
        void applyCredit(
          r.booking.id,
          rebookMode?.occupationId ?? (occupation?.id as string),
          { reservationId: r.booking.bookingId ?? null, credentialId },
        );
      } else if (r.booking.paymentStatus === "pending") {
        void openPayment(r.booking.id, false, {
          reservationId: r.booking.bookingId ?? null,
          credentialId,
        });
      } else if (r.booking.paymentStatus === "paid") {
        void openConfirmedBookingInfo({
          bookingId: r.booking.id,
          reservationId: r.booking.bookingId ?? null,
          credentialId,
        });
      }
    },
    onError: (e) => {
      if (balanceGate.showError(e)) return;
      if (e instanceof Error && e.message === "Insufficient fund") return;
      setError(e instanceof Error ? e.message : "Booking failed.");
    },
  });

  const paymentReturnUrl = (bookingId: number) =>
    `${window.location.origin}/?paymentReturn=1&bookingId=${bookingId}`;

  async function openPayment(
    bookingId: number,
    forceNew = false,
    target?: Partial<ConfirmedBookingTarget>,
  ) {
    // Watcher first (2026-12-19 live bug): Only AppPayment disabled
    // / insufficient balance blocked payment-init before any watch
    // started, so a booking confirmed through another route never
    // deducted balance or opened Booking Info. The read-only
    // status poll runs regardless of the gate outcome.
    startPaymentWatch({
      bookingId,
      reservationId: target?.reservationId ?? null,
      credentialId: target?.credentialId ?? credentialId,
    });
    if (!(await balanceGate.checkService("only-apppayment"))) return;
    try {
      const r = await api.paccoBookingPaymentInit({
        token,
        bookingId,
        returnUrl: paymentReturnUrl(bookingId),
        forceNew,
      });
      setPaymentPanel({
        bookingId,
        checkoutId: r.checkoutId,
        hyperpayUrl: r.hyperpayUrl,
      });
      startPaymentWatch({
        bookingId,
        reservationId: r.booking.bookingId ?? null,
        credentialId: r.booking.credentialId ?? credentialId,
      });
      setError(null);
    } catch (e) {
      if (balanceGate.showError(e)) return;
      setError(
        e instanceof Error
          ? e.message
          : "Could not open the payment page.",
      );
    }
  }

  const checkPayment = async (id: number, kind?: "credit" | "payment") => {
    try {
      const r = await api.paccoBookingPaymentStatus({ token, bookingId: id, creditAccepted: kind === "credit" });
      if (r.state === "paid") {
        setOk("Payment confirmed paid — opening Exam Booking Booking Info for ticket download.");
        setError(null);
        refreshBookings();
        await openConfirmedBookingInfo({
          bookingId: id,
          reservationId: r.booking.bookingId ?? null,
          credentialId: r.booking.credentialId ?? credentialId,
        });
      } else if (r.state === "failed") {
        clearPendingConfirmedWatch(id);
        setPaymentWatch((prev) => (prev?.bookingId === id ? null : prev));
      } else {
        startPaymentWatch({
          bookingId: id,
          reservationId: r.booking.bookingId ?? null,
          credentialId: r.booking.credentialId ?? credentialId,
        });
        setPaymentWatch((prev) =>
          prev?.bookingId === id ? { ...prev, state: r.state === "unknown" ? "unknown" as const : "pending" as const } : prev,
        );
      }
      return r.state;
    } catch (e) {
      // Transient status-read failure: watcher retries bounded.
      startPaymentWatch({ bookingId: id, reservationId: null, credentialId });
      setPaymentWatch((prev) =>
        prev?.bookingId === id ? { ...prev, state: "unknown" } : prev,
      );
      setError(e instanceof Error ? e.message : "Could not check payment.");
      return "unknown" as const;
    }
  };

  // Poll payment/credit confirmation until proven paid/failed or
  // the bounded timeout. This is the missing link after My
  // Bookings/pending-card removal: one pending read no longer
  // strands a confirmed booking outside Exam Booking.
  useEffect(() => {
    if (!paymentWatch) return;
    if (
      paymentConfirmationDelayed({
        state: paymentWatch.state,
        startedAt: paymentWatch.startedAt,
        now: Date.now(),
      })
    ) return;
    const t = window.setInterval(() => {
      if (paymentWatchBusyRef.current) return;
      if (
        !paymentConfirmationShouldPoll({
          state: paymentWatch.state,
          startedAt: paymentWatch.startedAt,
          now: Date.now(),
        })
      ) {
        window.clearInterval(t);
        return;
      }
      paymentWatchBusyRef.current = true;
      void checkPayment(paymentWatch.bookingId, paymentWatch.kind).finally(() => {
        paymentWatchBusyRef.current = false;
      });
    }, PAYMENT_CONFIRM_POLL_INTERVAL_MS);
    return () => window.clearInterval(t);
    // checkPayment identity changes per render; watch target is
    // the dependency that matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paymentWatch?.bookingId, paymentWatch?.startedAt]);

  // Resume a payment/credit watch after menu navigation/reload:
  // payment may have completed while operator was elsewhere.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("paymentReturn") === "1") return;
    let stored = null;
    try { stored = parsePendingConfirmedWatch(sessionStorage.getItem(PENDING_CONFIRMED_WATCH_KEY)); } catch {}
    if (!stored) return;
    if (stored.credentialId) setCredentialId(stored.credentialId);
    setPaymentWatch({ ...stored, startedAt: Date.now(), state: "pending", kind: stored.kind });
    void checkPayment(stored.bookingId, stored.kind);
    // Mount-only resume; watcher interval continues polling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Return from the HyperPay payment page: check the live payment
  // state; when paid, Exam Booking opens candidate SVP Booking Info
  // automatically for ticket download.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("paymentReturn") !== "1") return;
    setBookingOpen(true);
    const bookingId = Number(params.get("bookingId"));
    window.history.replaceState(null, "", window.location.pathname);
    if (!Number.isInteger(bookingId) || bookingId <= 0) return;
    void (async () => {
      try {
        const list = await queryClient.fetchQuery({
          queryKey: ["pacco-bookings", token],
          queryFn: () => api.paccoBookingList({ token }),
          staleTime: 0,
        });
        const row = list.bookings.find((b) => b.id === bookingId);
        if (row?.credentialId) setCredentialId(row.credentialId);
      } catch {
        // Payment status check below still runs; success opens
        // Booking Info automatically.
      }
      const state = await checkPayment(bookingId);
      if (state === "paid") {
        // checkPayment already opened Booking Info for ticket download.
        setError(null);
        refreshBookings();
      } else if (state === "failed") {
        setError(
          "Payment did not complete.",
        );
      } else {
        setOk(
          "Payment confirmation Qiwa theke asha porjonto check hocche — confirm holei Exam Booking Booking Info automatic khulbe.",
        );
      }
    })();
    // Runs once on mount by design (return params are cleaned above).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const savedCreds = creds.data?.credentials ?? [];
  const steps = [
    "Credential",
    "Occupation",
    "City",
    "Date",
    "Language",
    "Session",
    "Reserve Preview",
  ];
  const stepNo =
    credentialId === null
      ? 1
      : occupation === null
        ? 2
        : city === ""
          ? 3
          : date === ""
            ? 4
            : language === ""
              ? 5
              : sessionId === ""
                ? 6
                : 7;

  const selectedCredential =
    savedCreds.find((c) => c.id === credentialId) ?? null;
  const openBookingFor = async (id: number) => {
    if (!(await balanceGate.check("booking"))) return;
    if (id !== credentialId) pickCredential(id);
    setConfirmedBooking(null);
    setCandidateNotice(null);
    setBookingOpen(false);
    setBookingInfoOpen(true);
    void queryClient.invalidateQueries({ queryKey: ["pacco-candidate-booking-info"] });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const startNativeReschedule = async (target: NativeRescheduleTarget) => {
    if (nativeBusy) return;
    if (!(await balanceGate.check("reschedule"))) return;
    setNativeBusy(true); setError(null); setOk(null);
    try {
      const r = await api.paccoNativeReschedulePrepare({ token, credentialId: target.credentialId, reservationId: target.reservationId });
      setCredentialId(r.credentialId);
      setOccupation({ id: r.occupation.id, name: r.occupation.name, categoryId: r.occupation.categoryId } as BookingOccupation);
      setCity(r.city); setCityCountryId(null);
      setDate(""); setLanguage(r.languageCode ?? "");
      setTestCenter(null); setSessionId(""); setResolvedSessions([]);
      setRebookMode(null); setUseCredit(false); setCreditUnknownConfirmed(false);
      setNativeMode({ bookingId: r.bookingId, reservationId: r.reservationId, oldDate: r.oldDate, oldTime: r.oldTime, oldCentre: r.oldCentre });
      setConfirmedBooking(null); setBookingInfoOpen(false); setBookingOpen(true);
      setOk("Native reschedule — sudhu date/language change hobe. Credit/card lagbe na; centre/time live verified session select koro.");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      if (!balanceGate.showError(e)) setError(cleanBookingUiMessage(e instanceof Error ? e.message : "Native reschedule load hoi nai."));
    } finally { setNativeBusy(false); }
  };
  useEffect(() => {
    if (!nativeTarget) return;
    onNativeTargetConsumed?.();
    void startNativeReschedule(nativeTarget);
    // Parent hands one target; consumed immediately.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativeTarget]);

  // Successful Qiwa login: open the stepper directly for
  // that signed-in candidate. An unsaved/manual login has no saved
  // credential to book with — say so and stay on the candidates.
  const startBookingFromLogin = (
    _credId: number | null,
    _email: string,
  ) => {
    // Login hole candidate list e add hobe — booking page direct
    // khulbe na, list theke Booking click kore booking.
    setBookingOpen(false);
    setBookingInfoOpen(false);
    setCandidateNotice(
      "Candidate list e add hoiche — Booking button theke booking koro.",
    );
  };

  return (
    <div>
      <InsufficientFundModal fund={balanceGate.fund} onClose={() => balanceGate.setFund(null)} onPaymentRequest={onGoToPaymentRequest} />
      <PageTitle>Exam Booking</PageTitle>
      {onGoToReschedule ? (
        <div className="mb-5">
          <GhostButton onClick={onGoToReschedule}>
            Cancelled booking with credit? Open Reschedule Booking →
          </GhostButton>
        </div>
      ) : null}
      {paymentWatch && !bookingInfoOpen ? (
        <div className="mb-5 rounded-xl border border-[#0ea5e9] bg-[var(--accent-soft)] p-3">
          <p className="text-sm font-extrabold text-[#0b2a5b]">
            {paymentConfirmationDelayed({ state: paymentWatch.state, startedAt: paymentWatch.startedAt, now: Date.now() })
              ? "Payment confirm hote deri hocche — Qiwa theke ekhono paid proof ashe nai. Abar try koro; fake confirm dekhano hocche na."
              : `Payment confirmation check hocche${paymentWatch.reservationId ? ` (reservation ${paymentWatch.reservationId})` : ""} — confirm holei Booking Info automatic khulbe, balance tokhoni katbe.`}
          </p>
          {paymentConfirmationDelayed({ state: paymentWatch.state, startedAt: paymentWatch.startedAt, now: Date.now() }) ? (
            <div className="mt-2">
              <GhostButton onClick={() => { setPaymentWatch({ ...paymentWatch, startedAt: Date.now() }); void checkPayment(paymentWatch.bookingId, paymentWatch.kind); }}>
                Abar try koro
              </GhostButton>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className={bookingOpen || bookingInfoOpen ? "hidden" : undefined}>
        {candidateNotice ? (
          <div className="mb-5">
            <FormError message={candidateNotice} />
          </div>
        ) : null}
        <QiwaCandidatesPanel
          token={token}
          onBooking={(c) => void openBookingFor(c.id)}
          onStartBooking={startBookingFromLogin}
          onCredentialDeleted={(id) => {
            if (id === credentialId) {
              setCredentialId(null);
              setOccupation(null);
              resetDownstream();
              setBookingOpen(false);
              setBookingInfoOpen(false);
            }
          }}
        />
      </div>

      {bookingInfoOpen && !bookingOpen ? (
        <CandidateBookingInfo onGoToPaymentRequest={onGoToPaymentRequest}
          token={token}
          credentialId={credentialId}
          data={bookingInfo.data}
          pending={bookingInfo.isPending}
          error={bookingInfo.error ? cleanBookingUiMessage(bookingInfo.error instanceof Error ? bookingInfo.error.message : "Booking info load hoi nai.") : null}
          expectedReservationId={confirmedBooking?.reservationId ?? null}
          syncing={bookingInfoSyncing}
          syncDelayed={bookingInfoSyncIsDelayed}
          onRetrySync={() => {
            setConfirmedBooking((prev) => prev ? { ...prev, startedAt: Date.now() } : prev);
            setBookingInfoNow(Date.now());
            void bookingInfo.refetch();
          }}
          onNewAppointment={() => { void (async () => { if (!(await balanceGate.check(rebookMode ? "reschedule" : "booking"))) return; setNativeMode(null); setConfirmedBooking(null); setBookingInfoOpen(false); setBookingOpen(true); window.scrollTo({ top: 0, behavior: "smooth" }); })(); }}
          onNativeReschedule={(reservationId) => { if (credentialId !== null) void startNativeReschedule({ credentialId, reservationId }); }}
          onBack={() => { setConfirmedBooking(null); setBookingInfoOpen(false); }}
        />
      ) : null}

      <div className={bookingOpen ? undefined : "hidden"}>
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <GhostButton onClick={() => setBookingOpen(false)}>
            ← Back to candidates
          </GhostButton>
          {selectedCredential ? (
            <span className="text-sm font-extrabold text-[var(--text)]">
              Booking for {selectedCredential.name || selectedCredential.email}
              <span className="font-bold text-[var(--dim)]">
                {" "}
                · {selectedCredential.email} ({selectedCredential.status})
              </span>
            </span>
          ) : null}
        </div>

      {nativeMode ? (
        <div className="mb-5 rounded-2xl border border-[#0ea5e9] bg-[var(--accent-soft)] p-4">
          <p className="text-[15px] font-black text-[#0b2a5b]">Native reschedule (no credit) — booking {nativeMode.reservationId}</p>
          <p className="mt-1 text-sm font-semibold text-[var(--text)]">
            Occupation/city locked. Sudhu new date + language select koro; centre/time live verified holei confirm hobe. Credit/card lagbe na, cancel o hobe na.
            {nativeMode.oldDate ? ` Old: ${nativeMode.oldDate}${nativeMode.oldCentre ? ` · ${nativeMode.oldCentre}` : ""}.` : ""}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {nativePendingConfirm ? <GhostButton onClick={() => { if (displaySession) reserve.mutate(displaySession); }}>Confirm native reschedule abar try koro</GhostButton> : null}
            <GhostButton onClick={() => { setNativeMode(null); setNativePendingConfirm(false); setBookingOpen(false); setBookingInfoOpen(true); }}>Cancel native reschedule</GhostButton>
          </div>
        </div>
      ) : null}
      {rebookMode ? (
        <div className="mb-5 rounded-2xl border border-[#0ea5e9] bg-[var(--accent-soft)] p-4">
          <p className="text-[15px] font-black text-[#0b2a5b]">
            Reschedule rebook — old slip {rebookMode.oldReservationId} cancelled
          </p>
          <p className="mt-1 text-sm font-semibold text-[var(--text)]">
            Choose the new city, date, language, test center and session
            below, then Reserve. The reservation credit
            {rebookMode.credits !== null
              ? ` (${rebookMode.credits} available)`
              : ""}{" "}
            will be applied to the new booking and Exam Booking will
            open Booking Info for ticket download. If the credit does
            not apply, check payment first so you do not pay twice.
          </p>
          <div className="mt-2">
            <GhostButton
              onClick={() => {
                setRebookMode(null);
                setUseCredit(false);
              }}
            >
              Exit reschedule rebook
            </GhostButton>
          </div>
        </div>
      ) : !nativeMode && creditsAvailable !== null && creditsAvailable > 0 ? (
        <div className="mb-5 rounded-2xl border border-[#0ea5e9] bg-[var(--accent-soft)] p-4">
          <p className="text-[15px] font-black text-[#0b2a5b]">
            Reservation credit available: {creditsAvailable}
          </p>
          <label className="mt-1 flex items-center gap-2 text-sm font-bold text-[var(--text)]">
            <input
              type="checkbox"
              className="h-5 w-5 accent-[#0B2A5B]"
              checked={creditContext}
              onChange={(e) => setUseCredit(e.target.checked)}
            />
            Use credit for the next Reserve (cancelled-slip rebook — no card
            payment)
          </label>
        </div>
      ) : null}

      <div className="mb-5 rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]">
        <ol className="flex flex-wrap gap-2">
          {steps.map((s, i) => (
            <li
              key={s}
              className={`rounded-full px-3 py-1.5 text-xs font-extrabold ${
                stepNo === i + 1
                  ? "bg-[#0b2a5b] text-white"
                  : "bg-[var(--surface-soft)] text-[var(--text)] ring-1 ring-[var(--border)]"
              }`}
            >
              {i + 1}. {s}
            </li>
          ))}
        </ol>

        {savedCreds.length === 0 ? (
          <div className="mt-4">
            <EmptyState text="No Qiwa account saved yet — go back to the candidates and log in a Qiwa account first, then press Booking on the candidate." />
            <div className="mt-3">
              <PrimaryButton
                type="button"
                onClick={() => setBookingOpen(false)}
              >
                Back to candidates
              </PrimaryButton>
            </div>
          </div>
        ) : (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <BookingSelectField label="Qiwa account*" icon="account" value={credentialId ?? ""} disabled={Boolean(nativeMode)} onChange={(e) => pickCredential(Number(e.target.value))}>
                {savedCreds.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name ? `${c.name} — ` : ""}
                    {c.email} ({c.status})
                  </option>
                ))}
            </BookingSelectField>
            <OccupationSearchSelect
              label="Occupation*"
              variant="booking"
              value={occupation?.id ?? ""}
              options={occupation && !(occupations.data?.occupations ?? []).some((o) => o.id === occupation.id) ? [occupation, ...(occupations.data?.occupations ?? [])] : (occupations.data?.occupations ?? [])}
              disabled={Boolean(nativeMode)}
              loading={occupations.isPending}
              onChange={pickOccupation}
            />
            <BookingSelectField label="City*" icon="city" value={city}
                onChange={(e) => {
                  const picked =
                    cities.data?.cities.find(
                      (x) => x.city === e.target.value,
                    ) ?? null;
                  setCity(e.target.value);
                  setCityCountryId(picked?.countryId ?? null);
                  setTestCenter(null);
                  setDate("");
                  setSessionId("");
                  setLoadedMismatch(false);
                  setResolvedSessions([]);
                  setResolveError(null);
                  setResolveRetry(0);
                  resolveKeyRef.current = "";
                }}
                disabled={Boolean(nativeMode) || !occupation || cities.isPending}
              >
                <option value="">
                  {!occupation
                    ? "Select occupation first"
                    : cities.isPending
                      ? "Loading cities…"
                      : "Select city"}
                </option>
                {city && !(cities.data?.cities ?? []).some((c) => c.city === city) ? <option value={city}>{city}</option> : null}
                {cities.data?.cities.map((c) => (
                  <option key={c.city} value={c.city}>
                    {c.city}
                  </option>
                ))}
            </BookingSelectField>
            <div className="md:col-span-2">
              <span className="mb-2 block text-[13px] font-bold text-[var(--dim)]">
                Date*
              </span>
              <BookingDateBoxes
                dates={dates.data?.dates ?? []}
                selectedDate={date}
                disabled={!city || dates.isPending}
                emptyText={
                  !city
                    ? "Select city first"
                    : dates.isPending
                      ? "Loading dates…"
                      : "No available dates from Qiwa for this city."
                }
                onSelect={(nextDate) => {
                  if (nextDate === date && resolvedSessions.some((x) => !x.resolved)) {
                    resolveKeyRef.current = "";
                    setResolveRetry((n) => n + 1);
                    return;
                  }
                  setDate(nextDate);
                  // The center list depends on the date — clear it
                  // so it reloads for the new date.
                  setTestCenter(null);
                  setSessionId("");
                  setLoadedMismatch(false);
                  setResolvedSessions([]);
                  setResolveError(null);
                  setResolveRetry(0);
                  resolveKeyRef.current = "";
                }}
              />
            </div>
            <Field label="Exam language*">
              <select
                className={inputCls}
                value={language}
                onChange={(e) => {
                  setLanguage(e.target.value);
                  setTestCenter(null); setSessionId(""); setCreditUnknownConfirmed(false); setLoadedMismatch(false);
                  setResolvedSessions([]);
                  setResolveError(null);
                  resolveKeyRef.current = "";
                }}
                disabled={!occupation || languages.isPending}
              >
                <option value="">
                  {!occupation
                    ? "Select occupation first"
                    : languages.isPending
                      ? "Loading languages…"
                      : "Select language"}
                </option>
                {languages.data?.languages.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name}
                  </option>
                ))}
              </select>
            </Field>
            {date !== "" && language !== "" ? (
              <div className="md:col-span-2">
                <h3 className="text-[15px] font-black text-[#0b2a5b]">Sessions — {occupation?.name} · {city} · {date}</h3>
                {(sessions.isPending || resolvePending) && displaySessions.length === 0 ? (
                  <p className="mt-2 text-sm font-semibold text-[var(--dim)]">Qiwa live centre/time/seats load hocche…</p>
                ) : displaySessions.length > 0 ? (
                  <div className="mt-3">
                    <BookingSessionBoxes sessions={displaySessions.map((x) => ({ id: x.id, resolved: x.resolved, selectable: x.selectable && loadedVerifyKey === null && !resolvePending, creditCentreUnknown: x.creditCentreUnknown, time: x.time, startAt: x.startAt, testCenterName: x.testCenterName, testCenterAddress: x.testCenterAddress, testCenterCity: x.testCenterCity, availableSeats: x.availableSeats, badgeLabel: loadedVerifyKey === x.id ? "Live verify hocche…" : x.badge, metaLabel: x.meta, dateLabel: date }))} selectedId={sessionId} city={city} date={date} onSelect={(id) => { const x = displaySessions.find((y) => y.id === id); if (!x || !x.selectable) return; if (x.kind === "loaded") { void selectLoadedSession(x.id); return; } const live = x.live; if (!live) return; void selectLiveSession(live); }} />
                  </div>
                ) : (
                  <p className="mt-2 text-sm font-semibold text-[var(--dim)]">Not resolved</p>
                )}
              </div>
            ) : null}
            {resolveError && displaySessions.length === 0 && !resolvePending ? (
              <div className="md:col-span-2">
                <GhostButton
                  onClick={() => {
                    setResolveError(null);
                    resolveKeyRef.current = "";
                    setResolveRetry((n) => n + 1);
                  }}
                >
                  Abar try koro
                </GhostButton>
              </div>
            ) : null}
                        <p className="self-end text-xs font-semibold text-[var(--dim)]">
              {languages.data?.codesUnverified
                ? "Qiwa listed no exam languages for this occupation, so these are the usual set — they are not registered exam codes and booking may answer 'Exam engine code not found'. Try another occupation or reboot the credential."
                : null}
              {occupation && categoryId === null
                ? " This occupation has no exam category from Qiwa, so city and language cannot load — pick another occupation or go back to the candidates and reboot the credential."
                : null}
              {(() => {
                // Show Qiwa's REAL reason when a list fails — never
                // blame the token for an occupation-specific error
                // (a 422/500 for one occupation is not a token
                // problem). cities.data.error is the cities endpoint's
                // own failure, carried in the response.
                const msg =
                  (occupations.error as Error | null)?.message ??
                  (cities.error as Error | null)?.message ??
                  (dates.error as Error | null)?.message ??
                  (languages.error as Error | null)?.message ??
                  cities.data?.note ??
                  null;
                return msg ? ` ${msg}` : null;
              })()}
            </p>
          </div>
        )}

        {probeBlock && credentialId !== null ? (
          <ProbeBlockBox
            token={token}
            credentialId={credentialId}
            probeBlock={probeBlock}
            onCleared={() => {
              setProbeBlock(null);
              resolveKeyRef.current = "";
              setResolveRetry((n) => n + 1);
            }}
          />
        ) : null}

        {/* No centers for the picked date: show the REAL reason — the
            server's `detail` says how many sessions came back without
            a center. Never a blank step. NOT shown for load-balancer
            countries at all: there the center never comes in a list,
            so "no centers" is the normal state and the assigned
            center (or the assign error) is shown in the Test Center
            step instead. */}
        {date !== "" &&
        !loadBalancer &&
        !sessions.isError &&
        !centers.isPending &&
        (centers.isError ||
          (centers.isSuccess && centers.data.centers.length === 0)) ? (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3">
            <p className="text-sm font-bold text-red-700">
              {centers.isError
                ? "Qiwa did not answer the test centers for this date — pick another date or try again."
                : `Qiwa listed no test centers for ${city} on ${date} — try another date or city.`}
            </p>
          </div>
        ) : null}

        {date !== "" && (sessions.isPending || resolvePending) ? (
          <p className="mt-4 text-sm font-semibold text-[var(--dim)]">
            Loading sessions…
          </p>
        ) : null}
        {date !== "" && !resolvePending && !resolveError && (loadedMismatch || resolvedSessions.some((s) => !s.resolved)) ? (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <GhostButton
              onClick={() => {
                setResolveError(null);
                resolveKeyRef.current = "";
                setResolveRetry((n) => n + 1);
              }}
            >
              Abar try koro
            </GhostButton>
          </div>
        ) : null}
        {creditCentreNote && !resolvePending && displaySessions.some((s) => !s.resolved && !s.testCenterName) ? (
          <p className="mt-3 text-sm font-semibold text-[var(--dim)]">{creditCentreNote}</p>
        ) : null}
        {creditContext &&
        visibleBookingSessions.some((s) => !s.resolved) &&
        savedCreds.some(
          (c) => c.id !== credentialId && c.status === "Active",
        ) ? (
          <div className="mt-3">
            <GhostButton
              onClick={() => {
                const other = savedCreds.find(
                  (c) =>
                    c.id !== credentialId && c.status === "Active",
                );
                setRevealCredentialId(other?.id ?? null);
                setRevealChecked(false);
                setRevealOpen(true);
              }}
            >
              Reveal centre with another candidate
            </GhostButton>
          </div>
        ) : null}

        {displaySession && occupation ? (
          <BookingReviewBox
            rows={[
              { label: "Occupation", value: occupation.name },
              { label: "City", value: city },
              { label: "Date", value: bookingDateParts(date).full },
              {
                label: "Time",
                value:
                  displaySession.time ?? displaySession.startAt ?? "—",
              },
              {
                label: "Test centre",
                value: selectedCreditUnknown
                  ? CREDIT_CENTRE_UNKNOWN_LABEL
                  : centreDisplayName(
                      displaySession.testCenterName ?? testCenter?.name,
                    ),
              },
              {
                label: "Seats",
                value:
                  displaySession.availableSeats === null
                    ? "Seats unknown — live verify hobe"
                    : `${displaySession.availableSeats} seats (live)`,
              },
              {
                label: "Language",
                value:
                  languages.data?.languages.find(
                    (l) => l.code === language,
                  )?.name ||
                  language ||
                  "—",
              },
            ]}
          >
            {selectedCreditUnknown ? (
              <label className="mb-3 flex items-start gap-2 text-sm font-semibold text-[var(--text)]">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={creditUnknownConfirmed}
                  onChange={(e) =>
                    setCreditUnknownConfirmed(e.target.checked)
                  }
                />
                <span>
                  I understand Qiwa is not showing the test centre
                  while reservation credit is available. Reserve adopts
                  this kept draft in {city} on {date}, applies 1
                  reservation credit, and VEO then verifies the
                  official centre and city immediately. If Qiwa
                  assigned a centre outside {city}, VEO will say so at
                  once — the credit cannot be un-used after that.
                </span>
              </label>
            ) : null}
            <PrimaryButton
              type="button"
              disabled={
                reserve.isPending ||
                language === "" ||
                resolvePending ||
                !liveExamSessionSelectable(displaySession, creditContext) ||
                (selectedCreditUnknown && !creditUnknownConfirmed)
              }
              onClick={() => {
                setSessionPreview(displaySession);
                setSessionPreviewChecked(false);
              }}
            >
              {reserve.isPending
                ? nativeMode ? "Rescheduling on Qiwa…" : "Reserving on Qiwa…"
                : nativeMode ? "Reschedule preview" : "Reserve preview"}
            </PrimaryButton>
          </BookingReviewBox>
        ) : null}

        <div className="mt-3 space-y-2">
          <FormError message={cleanBookingUiMessage(error)} />
          <FormOk message={cleanBookingUiMessage(ok)} />
        </div>
      </div>

      {revealOpen ? (
        <ListModal
          title="Reveal centre with another candidate?"
          onClose={() => {
            setRevealOpen(false);
            setRevealChecked(false);
          }}
        >
          <p className="text-sm font-semibold text-[var(--text)]">
            VEO will run the booking centre resolution for {city} on{" "}
            {date} on the candidate below (database, scanner,
            session detail, bounded probe + payment-detail reveal).
            Probe reservations on that candidate are released after
            the centre is read; no credit or card is used on either
            account, and this account's credit is untouched. A
            payment checkout from the reveal may lock that category
            on the reveal candidate for about 8-10 minutes. The
            reveal candidate must have no reservation credit for
            this occupation — VEO checks first and probes nothing
            if they do.
          </p>
          <Field label="Reveal candidate*">
            <select
              className={inputCls}
              value={revealCredentialId ?? ""}
              onChange={(e) =>
                setRevealCredentialId(Number(e.target.value))
              }
            >
              {savedCreds
                .filter(
                  (c) => c.id !== credentialId && c.status === "Active",
                )
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name ? `${c.name} — ` : ""}
                    {c.email} ({c.status})
                  </option>
                ))}
            </select>
          </Field>
          <label className="mt-2 flex items-center gap-2 text-sm font-bold text-[var(--text)]">
            <input
              type="checkbox"
              className="h-5 w-5 accent-[#0B2A5B]"
              checked={revealChecked}
              onChange={(e) => setRevealChecked(e.target.checked)}
            />
            I understand — reveal the real centre on that candidate
            for {date} only
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <PrimaryButton
              type="button"
              disabled={
                !revealChecked ||
                revealCredentialId === null ||
                revealCentres.isPending
              }
              onClick={() => revealCentres.mutate()}
            >
              {revealCentres.isPending
                ? "Revealing centre from Qiwa…"
                : "Confirm reveal"}
            </PrimaryButton>
            <GhostButton
              onClick={() => {
                setRevealOpen(false);
                setRevealChecked(false);
              }}
            >
              Not now
            </GhostButton>
          </div>
        </ListModal>
      ) : null}

      {sessionPreview ? (
        <ListModal
          title={nativeMode ? "Native reschedule preview — live session" : "Reserve preview — live session"}
          onClose={() => {
            setSessionPreview(null);
            setSessionPreviewChecked(false);
          }}
        >
          <p className="text-sm font-semibold text-[var(--text)]">
            {isCreditCentreUnknown(sessionPreview)
              ? CREDIT_CENTRE_UNKNOWN_LABEL
              : centreDisplayName(sessionPreview.testCenterName)}
            {" · "}
            {date} · {sessionPreview.time ?? sessionPreview.startAt ?? "time after Reserve"}
            {sessionPreview.availableSeats !== null
              ? ` · ${sessionPreview.availableSeats} seats (live)`
              : " · seats unknown"}
            {sessionPreview.testCenterAddress
              ? ` · ${sessionPreview.testCenterAddress}`
              : ""}
            {` · ${sessionPreview.testCenterCity ?? city}`}
.
          </p>
          <p className="mt-2 text-sm font-semibold text-[var(--text)]">
            {nativeMode
              ? "Confirm existing booking ta ei exact live centre/time session e native reschedule korbe — sudhu date/language change. Credit/card/cancel hobe na. Centre/time live verify na hole confirm/charge hobe na; success hole Booking Info ticket khulbe."
              : "Confirm reserves this exact live Qiwa session and verifies Qiwa booked this centre. Credit thakle centre match holei credit apply hobe; credit na thakle payment page khulbe, card operator nije dibe. Centre mismatch hole VEO payment/credit er age theme jabe."}
          </p>
          <label className="mt-2 flex items-center gap-2 text-sm font-bold text-[var(--text)]">
            <input
              type="checkbox"
              className="h-5 w-5 accent-[#0B2A5B]"
              checked={sessionPreviewChecked}
              onChange={(e) => setSessionPreviewChecked(e.target.checked)}
            />
            {nativeMode ? "I understand — native reschedule, no credit/card" : "I understand — reserve this live session"}
          </label>
          <div className="mt-3 flex flex-wrap gap-2">
            <PrimaryButton
              type="button"
              disabled={!sessionPreviewChecked || reserve.isPending}
              onClick={() => reserve.mutate(sessionPreview)}
            >
              {reserve.isPending
                ? nativeMode ? "Rescheduling on Qiwa…" : "Reserving on Qiwa…"
                : nativeMode ? "Confirm native reschedule" : "Confirm Reserve"}
            </PrimaryButton>
            <GhostButton
              onClick={() => {
                setSessionPreview(null);
                setSessionPreviewChecked(false);
              }}
            >
              Not now
            </GhostButton>
          </div>
        </ListModal>
      ) : null}

      </div>

      {paymentPanel ? (
        <PaymentPanel
          bookingId={paymentPanel.bookingId}
          checkoutId={paymentPanel.checkoutId}
          hyperpayUrl={paymentPanel.hyperpayUrl}
          returnUrl={paymentReturnUrl(paymentPanel.bookingId)}
          onClose={() => setPaymentPanel(null)}
          onRetryFresh={() =>
            void openPayment(paymentPanel.bookingId, true)
          }
          onCheckStatus={() => {
            const id = paymentPanel.bookingId;
            void (async () => {
              const state = await checkPayment(id);
              if (state === "paid") {
                // Booking Info opened by checkPayment; ticket okhane.
                setPaymentPanel(null);
              }
            })();
          }}
        />
      ) : null}
    </div>
  );
}

// ---------- reschedule booking (separate page, zip reschedule/create) ----------
//
// User direction 2026-12-13 23:18 +06: the credit reschedule process
// gets its OWN option/page exactly like the zip (reschedule/create
// is a separate page from booking create there), because sharing one
// place kept breaking centre display. This view owns all its state
// (credential, occupation, city, date, language, sessions,
// preview) — nothing here reads or writes Exam Booking stepper
// state. Centre shows directly in Sessions rows (user 2026-12-14
// 01:05 +06 removed the separate Verified Test Centers section);
// learned verified centres merge server-side into session rows and
// auto reveal stays internal. Credit is spent only on the preview
// Confirm, never on viewing/loading sessions.

function RescheduleBookingView({ token, onConfirmedBooking, onGoToPaymentRequest, onNativeReschedule }: { token: string; onConfirmedBooking?: (target: ConfirmedBookingTarget) => void; onGoToPaymentRequest?: () => void; onNativeReschedule?: (target: NativeRescheduleTarget) => void }) {
  const queryClient = useQueryClient();
  const balanceGate = useBookingBalanceGate(token);
  useEffect(() => {
    void balanceGate.check("reschedule");
    // Popup on Reschedule start when balance is below the fee.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [credentialId, setCredentialId] = useState<number | null>(null);
  const [occupation, setOccupation] = useState<BookingOccupation | null>(null);
  const [city, setCity] = useState("");
  const [cityCountryId, setCityCountryId] = useState<number | null>(null);
  const [date, setDate] = useState("");
  const [language, setLanguage] = useState("");
  const [sessions, setSessions] = useState<ApiResponse<typeof api,"paccoRescheduleOwnSessions">["sessions"]>([]);
  const [centreOptions, setCentreOptions] = useState<ApiResponse<typeof api,"paccoRescheduleOwnSessions">["centreOptions"]>([]);
  const [preferredCentre, setPreferredCentre] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [storedDateFilter, setStoredDateFilter] = useState("");
  const [, setStoredSessionId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [mode, setMode] = useState<"credit" | "native">("credit");
  const [preview, setPreview] = useState<{
    bookingId: number;
    reservationId: string | null;
    centreName: string;
    date: string | null;
    seats: number | null;
    creditUnknown: boolean;
  } | null>(null);
  const [previewChecked, setPreviewChecked] = useState(false);
  const [creditBusy, setCreditBusy] = useState(false);
  const [creditWatch, setCreditWatch] = useState<(ConfirmedBookingTarget & { bookingId: number; startedAt: number; state: "pending" | "unknown"; kind?: "credit" | "payment" }) | null>(null);
  const creditWatchBusyRef = useRef(false);

  const creds = useQuery({
    queryKey: ["pacco-credentials", token],
    queryFn: () => api.paccoQiwaList({ token }),
  });
  const savedCreds = creds.data?.credentials ?? [];
  useEffect(() => {
    if (credentialId !== null) return;
    const active = savedCreds.find((c) => c.status === "Active") ?? savedCreds[0];
    if (active) setCredentialId(active.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creds.data, credentialId]);

  const nativeBookings = useQuery({
    queryKey: ["pacco-candidate-booking-info", token, credentialId, "native-reschedule"],
    queryFn: () => api.paccoCandidateBookingInfo({ token, credentialId: credentialId as number, expectedReservationId: null }),
    enabled: mode === "native" && credentialId !== null,
    staleTime: 0,
  });
  const categoryId = occupation?.categoryId ?? null;
  const occupations = useQuery({
    queryKey: ["pacco-booking-occupations", token, credentialId],
    queryFn: () =>
      api.paccoBookingOccupations({ token, credentialId: credentialId as number }),
    enabled: credentialId !== null,
    staleTime: 5 * 60 * 1000,
  });
  // Zip check-credit: read as soon as credential + occupation chosen.
  const creditsQuery = useQuery({
    queryKey: ["pacco-reschedule-credits", token, credentialId, occupation?.id],
    queryFn: () =>
      api.paccoRescheduleCredits({
        token,
        credentialId: credentialId as number,
        occupationId: occupation?.id,
      }),
    enabled: credentialId !== null && occupation !== null,
  });
  const credits = creditsQuery.data?.credits ?? null;
  const hasCredit = (credits ?? 0) > 0;
  const cities = useQuery({
    queryKey: ["pacco-booking-cities", token, credentialId, categoryId],
    queryFn: () =>
      api.paccoBookingCities({
        token,
        credentialId: credentialId as number,
        categoryId: categoryId as number,
      }),
    enabled: credentialId !== null && categoryId !== null,
  });
  const dates = useQuery({
    queryKey: ["pacco-booking-dates", token, credentialId, categoryId, city, cityCountryId],
    queryFn: () =>
      api.paccoBookingDates({
        token,
        credentialId: credentialId as number,
        categoryId: categoryId as number,
        city,
        countryId: cityCountryId,
      }),
    enabled: credentialId !== null && categoryId !== null && city !== "",
  });
  const languages = useQuery({
    queryKey: ["pacco-booking-languages", token, categoryId, occupation?.id, cityCountryId],
    queryFn: () =>
      api.paccoBookingLanguages({
        token,
        categoryId: categoryId as number,
        credentialId: credentialId as number,
        occupationId: occupation?.id,
        countryId: cityCountryId,
      }),
    enabled: categoryId !== null,
  });
  useEffect(() => {
    const langs = languages.data?.languages ?? [];
    if (langs.length && !langs.some((l) => l.code === language))
      setLanguage(langs[0]?.code ?? "");
  }, [languages.data, language]);

  // Occupation + city: stored/live centre sessions all dates,
  // then date filter -> session select -> Reserve preview.
  const storedCentres = useQuery({
    queryKey: ["occupation-city-centres", token, occupation?.id, categoryId, city],
    queryFn: () => api.occupationCityCentreSessions({ token, occupationId: occupation?.id as string, categoryId: categoryId as number, city, credentialId: credentialId ?? undefined, languageCode: language || undefined }),
    enabled: occupation !== null && categoryId !== null && city !== "",
    // Loaded seats refresh server-side; poll so a lower live count
    // replaces the load-time count on screen (seat freshness fix).
    staleTime: 0,
    refetchInterval: 30_000,
  });
  const storedAll = storedCentres.data?.allSessions ?? [];
  const resetDownstream = () => {
    setCity(""); setCityCountryId(null); setDate(""); setLanguage("");
    setSessions([]); setCentreOptions([]); setPreferredCentre(""); setSessionId("");
    setStoredDateFilter(""); setStoredSessionId("");
  };
  const availableDates = dates.data?.dates ?? [];
  const loadSessions = useMutation({
    mutationFn: async () => {
      if (!(await balanceGate.check("reschedule"))) throw new Error("Insufficient fund");
      return await api.paccoRescheduleOwnSessions({ token, credentialId: credentialId as number, categoryId: categoryId as number, occupationId: occupation?.id as string, city, date, languageCode: language, countryId: cityCountryId });
    },
    onSuccess: (r) => { setSessions(r.sessions); setCentreOptions(r.centreOptions); setPreferredCentre(r.centreOptions[0]?.name ?? ""); setSessionId(r.sessions[0]?.selectionRef ?? ""); setError(null); },
    onError: (e) => { if (balanceGate.showError(e)) return; if (e instanceof Error && e.message === "Insufficient fund") return; setError(e instanceof Error ? e.message : "Could not load sessions."); },
  });
  const mergedCentre = mergeCentreSessions({
    stored: storedAll,
    live: sessions.map((x) => ({
      id: x.selectionRef,
      date: x.date,
      time: x.time,
      testCenterName: x.centreName,
      testCenterAddress: x.centreAddress,
      testCenterCity: x.city,
      availableSeats: x.availableSeats,
      resolved: Boolean(x.centreName),
      creditCentreUnknown: false,
    })),
    liveDate: date,
    city,
  });
  const mergedFiltered = storedDateFilter
    ? mergedCentre.sessions.filter((x) => x.date === storedDateFilter)
    : mergedCentre.sessions;
  const selectedMerged =
    mergedCentre.sessions.find((x) => x.id === sessionId) ?? null;

  // Reserve exact session -> preview (centre verified) -> Confirm
  // applies credit once (zip stepPreview + keep-one).
  const reserveForPreview = useMutation({
    mutationFn: async (args: {
      selectionRef: string; date: string; city: string;
      centreName: string | null; centreAddress: string | null;
      seats: number | null; creditUnknown: boolean;
    }) => {
      if (!(await balanceGate.check("reschedule"))) throw new Error("Insufficient fund");
      const r = await api.paccoBookingReserve({
        token,
        selectionRef: args.selectionRef,
        credentialId: credentialId as number,
        languageCode: language,
        balanceFlow: "reschedule",
      });
      return { r, args };
    },
    onSuccess: ({ r, args }) => {
      void queryClient.invalidateQueries({ queryKey: ["pacco-bookings"] });
      if (r.booking.paymentStatus === "paid") {
        const paidCheck = reserveCentreCheck(
          { centreName: args.centreName, date: args.date }, r.booking);
        if (paidCheck !== "match" && !args.creditUnknown) {
          setError(`Centre mismatch — selected ${args.centreName ?? "centre"} on ${args.date}, but Qiwa assigned ${centreDisplayName(r.booking.testCenterName)} on ${r.booking.availableDate ?? "—"} (reservation ${r.booking.bookingId ?? "—"}). Credit/confirm step theme geche.`);
          setOk(null);
          return;
        }
        setOk(`Already booked and paid at ${centreDisplayName(r.booking.testCenterName)} (Qiwa reservation ${r.booking.bookingId ?? "—"}) — no credit was used.`);
        setError(null);
        onConfirmedBooking?.({ bookingId: r.booking.id, reservationId: r.booking.bookingId ?? null, credentialId });
        return;
      }
      const check = reserveCentreCheck(
        { centreName: args.centreName, date: args.date }, r.booking);
      if (check !== "match" && !args.creditUnknown) {
        // Same gate as Exam Booking: mismatch OR Qiwa not naming
        // the centre stops before credit — the preview must never
        // claim "centre verified" for an unnamed centre.
        setError(check === "mismatch"
          ? `Reserved on Qiwa (reservation ${r.booking.bookingId ?? "—"}), but Qiwa assigned ${centreDisplayName(r.booking.testCenterName)} on ${r.booking.availableDate ?? "—"} — not the chosen ${args.centreName ?? "centre"} on ${args.date}. No credit was used. Pick another centre.`
          : `Reserved on Qiwa (reservation ${r.booking.bookingId ?? "—"}), but Qiwa did not name the centre, so VEO cannot confirm it is the chosen ${args.centreName ?? "centre"}. No credit was used.`);
        setOk(null);
        return;
      }
      setPreviewChecked(false);
      setPreview({
        bookingId: r.booking.id,
        reservationId: r.booking.bookingId ?? null,
        centreName: centreDisplayName(r.booking.testCenterName),
        date: r.booking.availableDate ?? args.date,
        seats: r.booking.availableSeats ?? null,
        creditUnknown: args.creditUnknown,
      });
      setError(null); setOk(null);
    },
    onError: (e) => {
      if (balanceGate.showError(e)) return;
      if (e instanceof Error && e.message === "Insufficient fund") return;
      setError(`${e instanceof Error ? e.message : "Reserve failed."} This session may be full or gone — seats can change after verification. No credit was used.`);
    },
  });
  async function confirmCredit() {
    if (!preview || !occupation) return;
    if (!(await balanceGate.check("reschedule"))) return;
    setCreditBusy(true);
    try {
      const r = await api.paccoRescheduleApplyCredit({
        token, bookingId: preview.bookingId, occupationId: occupation.id, expectedCentre: preview.centreName, balanceFlow: "reschedule",
      });
      setOk(r.note); setError(null);
      setPreview(null);
      void creditsQuery.refetch();
      void queryClient.invalidateQueries({ queryKey: ["pacco-bookings"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      if (r.paidVerified) {
        setCreditWatch(null);
        onConfirmedBooking?.({ bookingId: preview.bookingId, reservationId: r.booking.bookingId ?? preview.reservationId, credentialId: r.booking.credentialId ?? credentialId });
      } else {
        // Credit accepted, paid proof lagging: poll status; paid
        // proof charges balance once + opens Exam Booking Info.
        const watch = {
          bookingId: preview.bookingId,
          reservationId: r.booking.bookingId ?? preview.reservationId,
          credentialId: r.booking.credentialId ?? credentialId,
          startedAt: Date.now(),
          state: "pending" as const,
          kind: "credit" as const,
        };
        savePendingConfirmedWatch(watch);
        setCreditWatch(watch);
      }
    } catch (e) {
      if (!balanceGate.showError(e)) setError(e instanceof Error ? e.message : "Credit could not be applied.");
      // Credit may have been accepted before the error/timeout:
      // poll status so proven confirm deducts + opens Booking Info.
      const watch = {
        bookingId: preview.bookingId,
        reservationId: preview.reservationId,
        credentialId,
        startedAt: Date.now(),
        state: "pending" as const,
        kind: "credit" as const,
      };
      savePendingConfirmedWatch(watch);
      setCreditWatch(watch);
    } finally { setCreditBusy(false); }
  }
  const checkCreditWatch = async (watch: NonNullable<typeof creditWatch>) => {
    try {
      const r = await api.paccoBookingPaymentStatus({ token, bookingId: watch.bookingId, creditAccepted: true });
      if (r.state === "paid") {
        clearPendingConfirmedWatch(watch.bookingId);
        setCreditWatch(null);
        void queryClient.invalidateQueries({ queryKey: ["pacco-bookings"] });
        void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
        onConfirmedBooking?.({
          bookingId: watch.bookingId,
          reservationId: r.booking.bookingId ?? watch.reservationId,
          credentialId: r.booking.credentialId ?? watch.credentialId,
        });
      } else if (r.state === "failed") {
        clearPendingConfirmedWatch(watch.bookingId);
        setCreditWatch(null);
        setError("Payment did not complete.");
      } else {
        setCreditWatch((prev) => prev?.bookingId === watch.bookingId ? { ...prev, state: r.state === "unknown" ? "unknown" as const : "pending" as const, reservationId: r.booking.bookingId ?? prev.reservationId, credentialId: r.booking.credentialId ?? prev.credentialId } : prev);
      }
      return r.state;
    } catch {
      setCreditWatch((prev) => prev?.bookingId === watch.bookingId ? { ...prev, state: "unknown" } : prev);
      return "unknown" as const;
    }
  };
  useEffect(() => {
    if (!creditWatch) return;
    if (paymentConfirmationDelayed({ state: creditWatch.state, startedAt: creditWatch.startedAt, now: Date.now() })) return;
    const t = window.setInterval(() => {
      if (creditWatchBusyRef.current) return;
      if (!paymentConfirmationShouldPoll({ state: creditWatch.state, startedAt: creditWatch.startedAt, now: Date.now() })) {
        window.clearInterval(t);
        return;
      }
      creditWatchBusyRef.current = true;
      void checkCreditWatch(creditWatch).finally(() => { creditWatchBusyRef.current = false; });
    }, PAYMENT_CONFIRM_POLL_INTERVAL_MS);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creditWatch?.bookingId, creditWatch?.startedAt]);
  const cancelPreview = useMutation({
    mutationFn: async (bookingId: number) =>
      await api.paccoBookingCancel({ token, bookingId, reason: "Reschedule preview cancelled by operator" }),
    onSuccess: () => {
      setPreview(null);
      setOk("Preview cancelled — draft released, no credit was used.");
      void queryClient.invalidateQueries({ queryKey: ["pacco-bookings"] });
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Could not release the preview draft."),
  });

  return (
    <div>
      <InsufficientFundModal fund={balanceGate.fund} onClose={() => balanceGate.setFund(null)} onPaymentRequest={onGoToPaymentRequest} />
      <PageTitle>Reschedule Booking</PageTitle>
      {creditWatch ? (
        <div className="mb-5 rounded-xl border border-[#0ea5e9] bg-[var(--accent-soft)] p-3">
          <p className="text-sm font-extrabold text-[#0b2a5b]">
            {paymentConfirmationDelayed({ state: creditWatch.state, startedAt: creditWatch.startedAt, now: Date.now() })
              ? "Credit booking confirm hote deri hocche — Qiwa theke ekhono paid proof ashe nai. Abar try koro; fake confirm dekhano hocche na."
              : `Credit booking confirmation check hocche${creditWatch.reservationId ? ` (reservation ${creditWatch.reservationId})` : ""} — confirm holei Exam Booking Booking Info automatic khulbe, balance tokhoni katbe.`}
          </p>
          {paymentConfirmationDelayed({ state: creditWatch.state, startedAt: creditWatch.startedAt, now: Date.now() }) ? (
            <div className="mt-2">
              <GhostButton onClick={() => { const next = { ...creditWatch, startedAt: Date.now() }; setCreditWatch(next); void checkCreditWatch(next); }}>
                Abar try koro
              </GhostButton>
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="mb-5 rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]">
        {savedCreds.length === 0 ? (
          <EmptyState text="No Qiwa account saved yet — log in a Qiwa account in Exam Booking first, then come back here for reschedule." />
        ) : (
          <>
            <div className="mb-4 flex flex-wrap gap-2">
              <PrimaryButton type="button" onClick={() => setMode("credit")}>Credit rebook</PrimaryButton>
              <GhostButton onClick={() => setMode("native")}>Existing booking — date/language (no credit)</GhostButton>
            </div>
            {mode === "native" ? (
              <div className="mb-4 rounded-2xl border border-[#0ea5e9] bg-[var(--accent-soft)] p-4">
                <p className="text-[15px] font-black text-[#0b2a5b]">Native reschedule — credit/card lagbe na</p>
                <p className="mt-1 text-sm font-semibold">Candidate select koro, eligible paid/confirmed future booking theke date/language change koro. Occupation/city locked thakbe; centre/time live verified session chara confirm hobe na.</p>
                <div className="mt-3 max-w-md">
                  <Field label="Candidate*">
                    <select className={inputCls} value={credentialId ?? ""} onChange={(e) => setCredentialId(Number(e.target.value))}>
                      {savedCreds.map((c) => <option key={c.id} value={c.id}>{c.name ? `${c.name} — ` : ""}{c.email} ({c.status})</option>)}
                    </select>
                  </Field>
                </div>
                {nativeBookings.isPending ? <p className="mt-3 text-sm font-semibold">Booking load hocche…</p> : nativeBookings.error ? <p className="mt-3 text-sm font-bold text-red-700">{cleanBookingUiMessage(nativeBookings.error instanceof Error ? nativeBookings.error.message : "Booking load hoi nai.")}</p> : (
                  <div className="mt-3 grid gap-3 md:grid-cols-2">
                    {(nativeBookings.data?.bookings ?? []).filter((b) => b.nativeRescheduleEligible).map((b) => (
                      <div key={b.bookingNo} className="rounded-2xl bg-white p-4 ring-1 ring-[var(--border)]">
                        <p className="font-black text-[#0b2a5b]">{b.occupation ?? "Booking"} · {b.bookingNo}</p>
                        <p className="mt-1 text-sm font-semibold">{b.testDate ?? "—"}{b.testTime ? ` · ${b.testTime}` : ""}{b.testCenter ? ` · ${b.testCenter}` : ""}</p>
                        <div className="mt-3"><PrimaryButton type="button" onClick={() => { if (credentialId !== null && b.bookingNo) onNativeReschedule?.({ credentialId, reservationId: b.bookingNo }); }}>Reschedule date/language</PrimaryButton></div>
                      </div>
                    ))}
                    {(nativeBookings.data?.bookings ?? []).every((b) => !b.nativeRescheduleEligible) ? <p className="text-sm font-semibold">Ei candidate er eligible paid/confirmed future booking nai.</p> : null}
                  </div>
                )}
              </div>
            ) : null}
            <div className={mode === "native" ? "hidden" : undefined}>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Candidate*">
                <select className={inputCls} value={credentialId ?? ""}
                  onChange={(e) => { setCredentialId(Number(e.target.value)); setOccupation(null); resetDownstream(); }}>
                  {savedCreds.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name ? `${c.name} — ` : ""}{c.email} ({c.status})
                    </option>
                  ))}
                </select>
              </Field>
              <OccupationSearchSelect
                label="Occupation*"
                value={occupation?.id ?? ""}
                options={occupations.data?.occupations ?? []}
                loading={occupations.isPending}
                selectClassName={inputCls}
                onChange={(id) => {
                  setOccupation(occupations.data?.occupations.find((o) => o.id === id) ?? null);
                  resetDownstream();
                }}
              />
            </div>
            {occupation ? (
              creditsQuery.isPending ? (
                <p className="mt-4 text-sm font-semibold text-[var(--dim)]">Checking reservation credit…</p>
              ) : hasCredit ? (
                <div className="mt-4 rounded-xl border border-green-300 bg-green-50 px-4 py-3">
                  <p className="flex items-center gap-2 text-[15px] font-black text-green-800">
                    <CheckCircle2 size={18} /> Credits Available
                  </p>
                  <p className="text-sm font-semibold text-green-700">
                    You have {credits} reservation credit(s) for this occupation.
                  </p>
                </div>
              ) : (
                <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
                  <p className="text-[15px] font-black text-red-700">No reservation credit</p>
                  <p className="text-sm font-semibold text-red-600">
                    This candidate has no credit for {occupation.name}. Cancelled-slip credit rebook hobe na, kintu existing paid booking thakle upore “Existing booking — date/language (no credit)” theke native reschedule hobe. You can still load sessions to see centres; no credit will be used.
                  </p>
                </div>
              )
            ) : null}
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <Field label="City*">
                <select className={inputCls} value={city}
                  onChange={(e) => {
                    const picked = cities.data?.cities.find((x) => x.city === e.target.value);
                    setCity(e.target.value);
                    setCityCountryId(picked?.countryId ?? null);
                    setDate(""); setSessions([]); setSessionId(""); setStoredDateFilter(""); setStoredSessionId("");
                  }}>
                  <option value="">{!occupation ? "Select occupation first" : cities.isPending ? "Loading cities…" : "Select city"}</option>
                  {cities.data?.cities.map((c) => (
                    <option key={c.city} value={c.city}>{c.city}</option>
                  ))}
                </select>
              </Field>
              <Field label="Available Date*">
                <select className={inputCls} value={date}
                  onChange={(e) => { setDate(e.target.value); setStoredDateFilter(e.target.value); setStoredSessionId(""); setSessions([]); setCentreOptions([]); setPreferredCentre(""); setSessionId(""); }}>
                  <option value="">{!city ? "Select city first" : dates.isPending ? "Loading dates…" : "Select date"}</option>
                  {availableDates.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </Field>
              <Field label="Exam Language*">
                <select className={inputCls} value={language} onChange={(e) => { setLanguage(e.target.value); setSessions([]); setCentreOptions([]); setPreferredCentre(""); setSessionId(""); }}>
                  <option value="">Select language</option>
                  {languages.data?.languages.map((l) => (
                    <option key={l.code} value={l.code}>{l.name}</option>
                  ))}
                </select>
              </Field>
            </div>
            {occupation && city ? (
              <div className="mt-4">
                <h3 className="text-[15px] font-black text-[#0b2a5b]">Centre sessions — {occupation.name} · {city} (sob date)</h3>
                {storedCentres.isPending ? <p className="mt-1 text-sm font-semibold text-[var(--dim)]">Loading…</p> : null}
                {mergedCentre.sessions.length > 0 ? (<>
                  <div className="mt-3 max-w-xs"><Field label="Date filter"><select className={inputCls} value={storedDateFilter} onChange={(e)=>{const next=e.target.value; setStoredDateFilter(next); setStoredSessionId(""); setSessionId(""); if(next && next!==date){setDate(next); setSessions([]); setCentreOptions([]); setPreferredCentre("");}}}><option value="">All dates ({mergedCentre.sessions.length})</option>{mergedCentre.dates.map(d=>(<option key={d.date} value={d.date}>{d.date} ({d.count})</option>))}</select></Field></div>
                  <div className="mt-3 grid gap-3 md:grid-cols-2">{mergedFiltered.map((x)=>(<button key={x.id} type="button" onClick={()=>{const collectedOnly=x.collectedOnly&&!x.liveSelectionRef; setStoredSessionId(collectedOnly?"":(x.storedSelectionRef ?? "")); setSessionId(collectedOnly?"":x.id); setStoredDateFilter(x.date); if(x.testCenterName) setPreferredCentre(x.testCenterName); if(x.date!==date){setDate(x.date); setSessions([]); setCentreOptions([]);}}} className={`veo-choice-card rounded-2xl border p-4 text-left ${sessionId===x.id?"border-[#0b2a5b] bg-blue-50":"border-[var(--border)] bg-white"}`}><b>{x.testCenterName ?? "Centre after Reserve"}</b><p className="text-sm font-semibold">{x.date} · {x.time ?? "time verify hobe"}{x.testCenterCity ? ` · ${x.testCenterCity}` : ""}{x.availableSeats!==null?` · ${x.availableSeats} seats`:" · seats stale/unknown"}</p></button>))}</div>
                  {selectedMerged ? (<div className="mt-3"><PrimaryButton type="button" disabled={!hasCredit || !language || reserveForPreview.isPending} onClick={()=>reserveForPreview.mutate({selectionRef:selectedMerged.selectionRef,date:selectedMerged.date,city,centreName:selectedMerged.testCenterName ?? (preferredCentre || null),centreAddress:selectedMerged.testCenterAddress ?? centreOptions.find(c=>c.name===preferredCentre)?.address ?? null,seats:selectedMerged.availableSeats,creditUnknown:!selectedMerged.testCenterName})}>{reserveForPreview.isPending?"Reserving…":"Reserve — preview (live centre verify)"}</PrimaryButton></div>) : null}
                </>) : null}
              </div>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-2">
              <PrimaryButton type="button"
                disabled={!occupation || !city || !date || !language || loadSessions.isPending}
                onClick={() => loadSessions.mutate()}>
                {loadSessions.isPending ? "Loading sessions…" : "Load Sessions"}
              </PrimaryButton>
                            <GhostButton onClick={resetDownstream}>Cancel</GhostButton>
            </div>
            {centreOptions.length>0?(<div className="mt-4"><Field label="Preferred Centre"><select className={inputCls} value={preferredCentre} onChange={(e)=>setPreferredCentre(e.target.value)}>{centreOptions.map(c=>(<option key={c.name} value={c.name}>{c.name}{c.address?` — ${c.address}`:""}</option>))}</select></Field></div>):null}
            </div>
          </>
        )}
        <div className="mt-3 space-y-2">
          <FormError message={cleanBookingUiMessage(error)} />
          <FormOk message={cleanBookingUiMessage(ok)} />
        </div>
      </div>

      {preview ? (
        <ListModal title="Preview — confirm credit" onClose={() => {}}>
          <p className="text-sm font-semibold">
            Reserved: <b>{preview.centreName}</b> · {preview.date ?? "—"}
            {preview.seats !== null ? ` · ${preview.seats} seats` : ""}
            {preview.reservationId ? ` · Qiwa reservation ${preview.reservationId}` : ""}.
            {preview.creditUnknown
              ? " Booking complete korlei credit katbe ar Qiwa centre verify hobe. Preferred centre mismatch hole slip cancel kore credit ferot niye abar booking korte hobe — Qiwa centre random assign kore."
              : " Centre verified against your choice."}
            {" "}Confirm applies <b>1 reservation credit</b> and opens Booking Info for ticket download. Cancel releases the draft, no credit used.
          </p>
          <label className="mt-2 flex items-center gap-2 text-sm font-bold">
            <input type="checkbox" className="h-5 w-5 accent-[#0B2A5B]"
              checked={previewChecked} onChange={(e) => setPreviewChecked(e.target.checked)} />
            Apply 1 credit for this booking
          </label>
          <div className="mt-3 flex gap-2">
            <PrimaryButton type="button" disabled={!previewChecked || creditBusy}
              onClick={() => void confirmCredit()}>
              {creditBusy ? "Applying credit…" : "Confirm — apply credit + ticket"}
            </PrimaryButton>
            <GhostButton onClick={() => cancelPreview.mutate(preview.bookingId)}>
              Cancel preview
            </GhostButton>
          </div>
        </ListModal>
      ) : null}
    </div>
  );
}

// ---------- find exam center (center finder) ----------
//
// Finder section inside the Takamol Center page (two tabs there:
// "Find Exam Center" / "Center List"): Occupation -> City -> Exam
// Date, then "Search Exam Centers" shows one result card per search
// under "Exam Availability Results" — Center Name / Exam Slot /
// Exam Time / Seats. Search reads the resolved-session cache; a
// missing/stale combo runs Fix Search: shared session database,
// scanner backfill, then brief probes (create/database/payment-detail
// centre reveal, shared DB learning, confirmed cancel release). A
// payment lookup creates a checkout object only; no card is charged.
// Unconfirmed release blocks probing until cleanup. Unresolved rows
// are labelled Not resolved; partial real data is kept and centre/
// time/seats are never invented or borrowed by city+date guessing.

type CenterFinderRow = ApiResponse<
  typeof api,
  "centerFinderSessions"
>["sessions"][number];
type CenterFinderCenter = ApiResponse<
  typeof api,
  "centerFinderSessions"
>["centers"][number];

type CenterFinderResult = {
  key: number;
  occupationName: string;
  city: string;
  date: string;
  sessions: CenterFinderRow[];
  centers: CenterFinderCenter[];
  resolvedCount: number;
  unresolvedCount: number;
  note: string | null;
  probeBlock: ProbeBlock;
  credentialId: number;
  categoryId: number;
  occupationId: string;
  countryId: number | null;
};

// "DD-MM-YYYY • weekday" for the date dropdown — parsed as a local
// date so the weekday never shifts with the viewer's timezone.
export function formatFinderDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
  const dd = String(dt.getDate()).padStart(2, "0");
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const weekday = dt.toLocaleDateString("en-GB", { weekday: "long" });
  return `${dd}-${mm}-${dt.getFullYear()} • ${weekday}`;
}

// ---------- no-Qiwa-login centre search (Takamol Center) ----------
// User 2026-12-13 23:33 +06: occupation + city + date search
// shows centre without any ID login. Shows collected/verified
// centre sessions only — user 2026-12-16 removed the unverified
// public centre list below them. Login-based search unchanged.
function NoLoginCentreSearch({ token }: { token: string }) {
  const [occupationId, setOccupationId] = useState("");
  const [city, setCity] = useState("");
  const [date, setDate] = useState("");
  const [result, setResult] = useState<ApiResponse<
    typeof api,
    "takamolCentreSearch"
  > | null>(null);
  const [searched, setSearched] = useState<{
    occupationName: string;
    city: string;
    date: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [centreList, setCentreList] = useState<ApiResponse<typeof api, "occupationCityCentreSessions"> | null>(null);
  const [centreDateFilter, setCentreDateFilter] = useState("");
  const [selectedCentreSession, setSelectedCentreSession] = useState("");
  const options = useQuery({
    queryKey: ["takamol-centre-search-options", token],
    queryFn: () => api.takamolCentreSearchOptions({ token }),
    staleTime: 5 * 60 * 1000,
  });
  const occupation =
    options.data?.occupations.find((o) => o.id === occupationId) ?? null;
  const canSearch =
    occupation !== null &&
    occupation.categoryId !== null &&
    city !== "" &&
    date !== "" &&
    !busy;

  const search = async () => {
    if (!canSearch || !occupation || occupation.categoryId === null) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.takamolCentreSearch({
        token,
        occupationId: occupation.id,
        categoryId: occupation.categoryId,
        city,
        date,
      });
      setResult(res);
      setSearched({ occupationName: occupation.name, city, date });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Search failed — try again.");
    } finally {
      setBusy(false);
    }
  };

  const showCentres = async () => {
    // Collected-only occupations have no proven category yet:
    // stored centre list still works by name; live Search below
    // stays disabled until a real category is known.
    if (!occupation || city === "") return;
    setBusy(true); setError(null);
    try {
      const res = await api.occupationCityCentreSessions({ token, occupationId: occupation.id, categoryId: occupation.categoryId, city });
      setCentreList(res); setCentreDateFilter(""); setSelectedCentreSession("");
    } catch (e) { setError(e instanceof Error ? e.message : "Centre load failed."); }
    finally { setBusy(false); }
  };
  const mergedCentre = mergeCentreSessions({
    stored: centreList?.allSessions ?? [],
    live: (result?.sessions ?? []).map((x) => ({
      id: x.selectionRef,
      date: x.date,
      time: x.time,
      testCenterName: x.centerName,
      testCenterAddress: x.centerAddress,
      testCenterCity: x.centerCity,
      availableSeats: x.availableSeats,
      resolved: true,
      creditCentreUnknown: false,
    })),
    liveDate: searched?.date ?? date,
    city,
  });
  const centreFiltered = centreDateFilter
    ? mergedCentre.sessions.filter((x) => x.date === centreDateFilter)
    : mergedCentre.sessions;
  const selectedCentre =
    mergedCentre.sessions.find((x) => x.id === selectedCentreSession) ?? null;
  return (
    <div className="mb-5 rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]">
      <h3 className="text-[17px] font-black text-[var(--text)]">
        Find Exam Center — Live Search
      </h3>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <OccupationSearchSelect
          label="Occupation*"
          value={occupationId}
          options={options.data?.occupations ?? []}
          loading={options.isPending}
          selectClassName={inputCls}
          onChange={setOccupationId}
        />
        <Field label="City*">
          <select
            className={inputCls}
            value={city}
            onChange={(e) => setCity(e.target.value)}
            disabled={options.isPending}
          >
            <option value="">Select city</option>
            {options.data?.cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Exam Date*">
          <input
            type="date"
            className={inputCls}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
      </div>
      <div className="mt-4">
        <div className="flex flex-wrap gap-2">
        <PrimaryButton type="button" onClick={() => void showCentres()} disabled={!occupation || city === "" || busy}>
          {busy ? "Wait koro…" : "Show Centres (occupation + city)"}
        </PrimaryButton>
        <PrimaryButton type="button" onClick={() => void search()} disabled={!canSearch}>
          Search Exam Centers (live)
        </PrimaryButton>
        </div>
      </div>
      {centreList || mergedCentre.sessions.length > 0 ? (
        <div className="mt-5">
          <h4 className="text-[15px] font-black text-[var(--text)]">Centre sessions — sob date</h4>
          {mergedCentre.sessions.length > 0 ? (<>
            <div className="mt-3 max-w-xs"><Field label="Date filter"><select className={inputCls} value={centreDateFilter} onChange={(e)=>{setCentreDateFilter(e.target.value); setSelectedCentreSession("");}}><option value="">All dates ({mergedCentre.sessions.length})</option>{mergedCentre.dates.map(d=>(<option key={d.date} value={d.date}>{d.date} ({d.count})</option>))}</select></Field></div>
            <div className="mt-3 grid gap-3 md:grid-cols-2">{centreFiltered.map((x)=>(<button key={x.id} type="button" onClick={()=>setSelectedCentreSession(x.id)} className={`veo-choice-card rounded-2xl border p-4 text-left ${selectedCentreSession===x.id?"border-[#0b2a5b] bg-blue-50":"border-[var(--border)] bg-white"}`}><b>{x.testCenterName ?? "Centre after Reserve"}</b><p className="text-sm font-semibold">{x.date} · {x.time ?? "time verify hobe"}{x.testCenterCity ? ` · ${x.testCenterCity}` : ""}{x.availableSeats!==null?` · ${x.availableSeats} seats`:" · seats stale/unknown"}</p></button>))}</div>
            {selectedCentre ? (<div className="mt-3 rounded-xl border border-[var(--border)] bg-blue-50 px-4 py-3 text-sm font-semibold">Booking preview: <b>{selectedCentre.testCenterName}</b> · {selectedCentre.date} · {selectedCentre.time ?? "time verify hobe"}.</div>) : null}
          </>) : null}
        </div>
      ) : null}
      {error ? (
        <div className="mt-4">
          <FormError message={cleanBookingUiMessage(error)} />
        </div>
      ) : null}
    </div>
  );
}

function CenterFinderView({
  token,
  onGoToExamBooking,
  embedded,
}: {
  token: string;
  onGoToExamBooking: () => void;
  // Inside the Takamol Center tabs the page title already says
  // "Takamol Center", so the section skips its own big title.
  embedded?: boolean;
}) {
  const [credentialId, setCredentialId] = useState<number | null>(null);
  const [occupation, setOccupation] = useState<BookingOccupation | null>(
    null,
  );
  const [city, setCity] = useState("");
  // The live site's cities carry their country_id, which the
  // available_dates and sessions calls need — kept alongside the city
  // name, exactly like Exam Booking does.
  const [cityCountryId, setCityCountryId] = useState<number | null>(null);
  const [date, setDate] = useState("");
  // One card per search, newest first — a new search ADDS a card,
  // it never replaces the earlier ones.
  const [results, setResults] = useState<CenterFinderResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [fixSearchingKey, setFixSearchingKey] = useState<number | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const resultKeyRef = useRef(0);

  const creds = useQuery({
    queryKey: ["pacco-credentials", token],
    queryFn: () => api.paccoQiwaList({ token }),
  });
  const savedCreds = creds.data?.credentials ?? [];

  // Default to the first Active saved credential.
  useEffect(() => {
    if (credentialId !== null) return;
    if (savedCreds.length === 0) return;
    const active =
      savedCreds.find((c) => c.status === "Active") ?? savedCreds[0];
    if (active) setCredentialId(active.id);
  }, [creds.data, credentialId]);

  const categoryId = occupation?.categoryId ?? null;
  const occupations = useQuery({
    queryKey: ["pacco-booking-occupations", token, credentialId],
    queryFn: () =>
      api.paccoBookingOccupations({
        token,
        credentialId: credentialId as number,
      }),
    enabled: credentialId !== null,
    staleTime: 5 * 60 * 1000,
  });
  const cities = useQuery({
    queryKey: ["pacco-booking-cities", token, credentialId, categoryId],
    queryFn: () =>
      api.paccoBookingCities({
        token,
        credentialId: credentialId as number,
        categoryId: categoryId as number,
      }),
    enabled: credentialId !== null && categoryId !== null,
  });
  // Dates load after the city is picked — the dropdown lists the
  // available dates Qiwa returns for this occupation + city.
  const dates = useQuery({
    queryKey: [
      "pacco-booking-dates",
      token,
      credentialId,
      categoryId,
      city,
      cityCountryId,
    ],
    queryFn: () =>
      api.paccoBookingDates({
        token,
        credentialId: credentialId as number,
        categoryId: categoryId as number,
        city,
        countryId: cityCountryId,
      }),
    enabled:
      credentialId !== null && categoryId !== null && city !== "",
  });

  const canSearch =
    credentialId !== null &&
    occupation !== null &&
    city !== "" &&
    date !== "" &&
    !searching;

  const pickCredential = (id: number) => {
    setCredentialId(id);
    setOccupation(null);
    setCity("");
    setCityCountryId(null);
    setDate("");
    setSearchError(null);
  };
  const pickOccupation = (id: string) => {
    const picked =
      occupations.data?.occupations.find((o) => o.id === id) ?? null;
    setOccupation(picked);
    setCity("");
    setCityCountryId(null);
    setDate("");
    setSearchError(null);
  };
  const pickCity = (name: string) => {
    const picked =
      cities.data?.cities.find((x) => x.city === name) ?? null;
    setCity(name);
    setCityCountryId(picked?.countryId ?? null);
    setDate("");
    setSearchError(null);
  };

  // Read-only lookup: one paccoBookingSessions call for the picked
  // date. No language is sent (the Prometric path defaults to "en"
  // server-side; the targeted path does not use it). The response
  // carries the loadBalancer flag and, for non-load-balancer
  // countries, each session's real center name, time and seats.
  const search = async () => {
    if (
      !canSearch ||
      credentialId === null ||
      occupation === null ||
      categoryId === null
    )
      return;
    setSearching(true);
    setSearchError(null);
    try {
      // Reads the server-side resolved-session cache; when the combo
      // was never searched or is older than 3h the server auto-runs
      // one capped probe-reservation Fix Search first.
      const res = await api.centerFinderSessions({
        token,
        credentialId,
        categoryId,
        occupationId: occupation.id,
        city,
        date,
        countryId: cityCountryId,
      });
      resultKeyRef.current += 1;
      const key = resultKeyRef.current;
      setResults((prev) => [
        {
          key,
          occupationName: occupation.name,
          city,
          date,
          sessions: res.sessions,
          centers: res.centers,
          resolvedCount: res.resolvedCount,
          unresolvedCount: res.unresolvedCount,
          note: res.note,
          probeBlock: res.probeBlocked ? { blocked: true, unknown: res.probeUnknown } : null,
          credentialId,
          categoryId,
          occupationId: occupation.id,
          countryId: cityCountryId,
        },
        ...prev,
      ]);
    } catch (e) {
      setSearchError(
        e instanceof Error
          ? e.message
          : "Qiwa did not answer — try again.",
      );
    } finally {
      setSearching(false);
    }
  };

  // Manual "Fix Search": re-runs the resolver for one card's combo
  // (at most once per 5 minutes server-side) and replaces that card
  // with the fresh cached result.
  const runFixSearch = async (card: CenterFinderResult) => {
    if (fixSearchingKey !== null) return;
    setFixSearchingKey(card.key);
    try {
      const res = await api.centerFinderFixSearch({
        token,
        credentialId: card.credentialId,
        categoryId: card.categoryId,
        occupationId: card.occupationId,
        city: card.city,
        date: card.date,
        countryId: card.countryId,
      });
      setResults((prev) =>
        prev.map((r) =>
          r.key === card.key
            ? {
                ...r,
                sessions: res.sessions,
                centers: res.centers,
                resolvedCount: res.resolvedCount,
                unresolvedCount: res.unresolvedCount,
                note: res.note,
                probeBlock: res.probeBlocked ? { blocked: true, unknown: res.probeUnknown } : null,
              }
            : r,
        ),
      );
    } catch (e) {
      setSearchError(
        e instanceof Error ? e.message : "Live Search failed — try again.",
      );
    } finally {
      setFixSearchingKey(null);
    }
  };

  const clearAll = () => {
    setOccupation(null);
    setCity("");
    setCityCountryId(null);
    setDate("");
    setResults([]);
    setSearchError(null);
  };

  return (
    <div>
      {embedded ? null : (
        <PageTitle sub="Occupation, city, date diye centre session dekho.">
          Find Exam Center
        </PageTitle>
      )}

      <NoLoginCentreSearch token={token} />

      <div className="mb-5 rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]">
        {savedCreds.length === 0 ? (
          <div>
            <EmptyState text="No Qiwa account saved yet — log in a Qiwa account in Exam Booking first, then come back here to check centers." />
            <div className="mt-3">
              <PrimaryButton type="button" onClick={onGoToExamBooking}>
                Go to Exam Booking
              </PrimaryButton>
            </div>
          </div>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Qiwa account*">
                <select
                  className={inputCls}
                  value={credentialId ?? ""}
                  onChange={(e) => pickCredential(Number(e.target.value))}
                >
                  {savedCreds.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name ? `${c.name} — ` : ""}
                      {c.email} ({c.status})
                    </option>
                  ))}
                </select>
              </Field>
              <OccupationSearchSelect
                label="Occupation*"
                value={occupation?.id ?? ""}
                options={occupations.data?.occupations ?? []}
                loading={occupations.isPending}
                selectClassName={inputCls}
                onChange={pickOccupation}
              />
              <Field label="City*">
                <select
                  className={inputCls}
                  value={city}
                  onChange={(e) => pickCity(e.target.value)}
                  disabled={!occupation || cities.isPending}
                >
                  <option value="">
                    {!occupation
                      ? "Select occupation first"
                      : cities.isPending
                        ? "Loading cities…"
                        : "Select city"}
                  </option>
                  {cities.data?.cities.map((c) => (
                    <option key={c.city} value={c.city}>
                      {c.city}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Exam Date*">
                <select
                  className={inputCls}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  disabled={city === "" || dates.isPending}
                >
                  <option value="">
                    {city === ""
                      ? "Select city first"
                      : dates.isPending
                        ? "Loading dates…"
                        : "Select exam date"}
                  </option>
                  {dates.data?.dates.map((d) => (
                    <option key={d} value={d}>
                      {formatFinderDate(d)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <PrimaryButton
                type="button"
                onClick={() => void search()}
                disabled={!canSearch}
              >
                {searching ? "Searching sessions…" : "Search Exam Centers"}
              </PrimaryButton>
              <button
                type="button"
                onClick={clearAll}
                className="rounded-full bg-red-600 px-4 py-2 text-[15px] font-extrabold text-white shadow-sm transition hover:brightness-110"
              >
                Clear
              </button>
            </div>
            {searchError ? (
              <div className="mt-4">
                <FormError message={cleanBookingUiMessage(searchError)} />
              </div>
            ) : null}
          </>
        )}
      </div>

      {results.length > 0 ? (
        <div>
          <h3 className="mb-3 text-[17px] font-black text-[var(--text)]">
            Exam Availability Results
          </h3>
          <div className="space-y-4">
            {results.map((r) => (
              <div
                key={r.key}
                className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]"
              >
                <h4 className="text-[15px] font-black text-[var(--text)]">
                  {r.city} • {r.occupationName} • {formatFinderDate(r.date)}
                </h4>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-[var(--border)] text-[13px] font-bold text-[var(--dim)]">
                        <th className="py-2 pr-3">Center Name</th>
                        <th className="py-2 pr-3">Exam Slot</th>
                        <th className="py-2 pr-3">Exam Time</th>
                        <th className="py-2">Seats</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.sessions.length === 0 ? (
                        <tr className="border-b border-[var(--border)] last:border-0">
                          <td className="py-2 pr-3 font-semibold">—</td>
                          <td className="py-2 pr-3 font-semibold">
                            Not Available
                          </td>
                          <td className="py-2 pr-3 font-semibold">—</td>
                          <td className="py-2 font-semibold">—</td>
                        </tr>
                      ) : (
                        r.sessions.map((s) => (
                          <tr
                            key={s.selectionRef}
                            className="border-b border-[var(--border)] last:border-0"
                          >
                            <td className="py-2 pr-3 font-semibold">
                              {s.centerName ??
                                (s.examTime ||
                                s.startAt ||
                                s.availableSeats !== null
                                  ? "Centre not resolved"
                                  : "—")}
                            </td>
                            <td className="py-2 pr-3 font-semibold">
                              {s.resolved
                                ? "Available"
                                : s.examTime ||
                                    s.startAt ||
                                    s.availableSeats !== null
                                  ? "Centre not resolved"
                                  : "Not resolved"}
                            </td>
                            <td className="py-2 pr-3 font-semibold">
                              {s.examTime ?? s.startAt ?? "—"}
                            </td>
                            <td className="py-2 font-semibold">
                              {s.availableSeats === null
                                ? "stale/unknown"
                                : s.availableSeats}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                {r.probeBlock ? (
                  <ProbeBlockBox
                    token={token}
                    credentialId={r.credentialId}
                    probeBlock={r.probeBlock}
                    onCleared={(message) =>
                      setResults((prev) =>
                        prev.map((x) =>
                          x.key === r.key
                            ? { ...x, probeBlock: null, note: message }
                            : x,
                        ),
                      )
                    }
                  />
                ) : null}
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void runFixSearch(r)}
                    disabled={fixSearchingKey !== null}
                    className="rounded-full bg-[#0b2a5b] px-4 py-2 text-[14px] font-extrabold text-white shadow-sm transition hover:brightness-110 disabled:opacity-50"
                  >
                    {fixSearchingKey === r.key
                      ? "Live searching…"
                      : "Live Search Again"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function AgentPanel({
  token,
  boot,
  onLogout,
}: {
  token: string;
  boot: Bootstrap;
  onLogout: () => void;
}) {
  const { user, stats, notices, agentMenus } = boot;
  const isSubAgent = user.role === "sub_agent";
  const [view, setView] = useState<ViewKey>(() =>
    new URLSearchParams(window.location.search).get("paymentReturn") ===
      "1" || isSubAgent
      ? "examBooking"
      : "dashboard",
  );
  const [confirmedTarget, setConfirmedTarget] = useState<ConfirmedBookingTarget | null>(null);
  const [nativeTarget, setNativeTarget] = useState<NativeRescheduleTarget | null>(null);

  // Sub agents only ever see Exam Booking, Reschedule Booking and
  // SVP Registration (server refuses the rest too).
  const sections = (
    isSubAgent
      ? [
          {
            title: "SVP Work",
            items: AGENT_NAV_SECTIONS.flatMap((section) =>
              section.items.filter((item) =>
                ["registration", "examBooking", "rescheduleBooking"].includes(
                  item.key,
                ),
              ),
            ),
          },
        ]
      : AGENT_NAV_SECTIONS.map((section) => ({
          title: section.title,
          items: section.items.filter(
            (item) => !item.menuKey || agentMenus.includes(item.menuKey),
          ),
        }))
  ).filter((section) => section.items.length > 0);

  return (
    <PanelShell
      variant="agent"
      token={token}
      user={user}
      stats={stats}
      notices={notices}
      sections={sections}
      view={view}
      onNavigate={setView}
      onLogout={onLogout}
    >
      {view === "dashboard" ? (
        <DashboardHome stats={stats} />
      ) : view === "centers" ? (
        <CentersView
          token={token}
          onGoToExamBooking={() => setView("examBooking")}
        />
      ) : view === "prices" ? (
        <PricesView token={token} manage={false} />
      ) : view === "tutorial" ? (
        <TutorialView token={token} />
      ) : view === "examBooking" ? (
        <ExamBookingView token={token} onGoToReschedule={() => setView("rescheduleBooking")} onGoToPaymentRequest={isSubAgent ? undefined : () => setView("payments")} confirmedTarget={confirmedTarget} onConfirmedTargetConsumed={() => setConfirmedTarget(null)} nativeTarget={nativeTarget} onNativeTargetConsumed={() => setNativeTarget(null)} />
      ) : view === "rescheduleBooking" ? (
        <RescheduleBookingView token={token} onGoToPaymentRequest={isSubAgent ? undefined : () => setView("payments")} onConfirmedBooking={(target) => { setConfirmedTarget(target); setView("examBooking"); }} onNativeReschedule={(target) => { setNativeTarget(target); setView("examBooking"); }} />
      ) : view === "registration" ? (
        <RegistrationView token={token} user={user} onGoToPaymentRequest={isSubAgent ? undefined : () => setView("payments")} />
      ) : view === "logs" ? (
        <LogsView token={token} />
      ) : view === "works" ? (
        <WorksView token={token} manage={false} onGoToPaymentRequest={isSubAgent ? undefined : () => setView("payments")} />
      ) : view === "bills" ? (
        <TransactionsView token={token} billsOnly />
      ) : view === "payments" ? (
        <PaymentsView token={token} />
      ) : view === "transactions" ? (
        <TransactionsView token={token} billsOnly={false} />
      ) : view === "cards" ? (
        <CardsView token={token} onGoToPaymentRequest={() => setView("payments")} />
      ) : view === "monitor" ? (
        <MonitorView token={token} user={user} />
      ) : view === "subAgents" ? (
        <SubManagementView token={token} tab="agents" />
      ) : view === "subPayments" ? (
        <SubManagementView token={token} tab="payments" />
      ) : view === "subBill" ? (
        <SubManagementView token={token} tab="bill" />
      ) : view === "subBalance" ? (
        <SubManagementView token={token} tab="balance" />
      ) : view === "subReport" ? (
        <SubManagementView token={token} tab="report" />
      ) : view === "subShare" ? (
        <SubManagementView token={token} tab="share" />
      ) : view === "subPaymentMethod" ? (
        <SubManagementView token={token} tab="paymentMethod" />
      ) : view === "subSettings" ? (
        <SubManagementView token={token} tab="settings" />
      ) : (
        <ProfileView token={token} user={user} />
      )}
    </PanelShell>
  );
}

// ---------- Admin Panel ----------
// Rendered only for admin-role accounts. Everything the admin manages
// for agents lives here, plus a "My Agent Work" section for the admin's
// own entries, registrations and payments — the admin never needs (and
// never gets) the Agent Panel.

function AdminRolesView({
  token,
  agentMenus,
}: {
  token: string;
  agentMenus: string[];
}) {
  return (
    <div>
      <div className="mb-5 grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]">
          <h3 className="flex items-center gap-2 text-[17px] font-black">
            <ShieldCheck size={19} className="text-[var(--accent)]" />
            Admin
          </h3>
          <p className="mt-2 text-[15px] font-semibold leading-relaxed text-[var(--dim)]">
            Works only in this Admin Panel: all agents' entries and
            registrations, payment approvals, balance adjustments, staff
            accounts, and managing everything agents see — price
            list, tutorials, choice works and notices. Centre sessions
            live in Exam Booking (occupation + city). The admin's own
            agent work is in the My Agent Work section of this panel.
            Change who is an admin in Staff Users.
          </p>
        </div>
        <div className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-[0_1px_3px_rgba(11,42,91,0.08),0_8px_24px_rgba(11,42,91,0.05)]">
          <h3 className="flex items-center gap-2 text-[17px] font-black">
            <Users size={19} className="text-[#0ea5e9]" />
            Agent
          </h3>
          <p className="mt-2 text-[15px] font-semibold leading-relaxed text-[var(--dim)]">
            Sees only the separate Agent Panel: their own balance,
            entries, registrations, bills and payments, plus the price
            list, centers and tutorials the admin publishes — and only
            the menus you allow below. Agents never see the Admin Panel
            or other agents' data.
          </p>
        </div>
      </div>
      <MenuToggles
        token={token}
        agentMenus={agentMenus}
        title="Roles & Permissions"
        sub="Agent menu permissions. Admins always keep full access."
      />
    </div>
  );
}

function AdminPanel({
  token,
  boot,
  onLogout,
}: {
  token: string;
  boot: Bootstrap;
  onLogout: () => void;
}) {
  const { user, stats, notices, agentMenus } = boot;
  const [view, setView] = useState<ViewKey>(() =>
    new URLSearchParams(window.location.search).get("paymentReturn") ===
    "1"
      ? "myExamBooking"
      : "sub",
  );
  const [confirmedTarget, setConfirmedTarget] = useState<ConfirmedBookingTarget | null>(null);
  const [nativeTarget, setNativeTarget] = useState<NativeRescheduleTarget | null>(null);

  return (
    <PanelShell
      variant="admin"
      token={token}
      user={user}
      stats={stats}
      notices={notices}
      sections={ADMIN_NAV_SECTIONS}
      view={view}
      onNavigate={setView}
      onLogout={onLogout}
    >
      {view === "sub" ? (
        <SubView token={token} />
      ) : view === "staff" ? (
        <StaffView token={token} me={user} />
      ) : view === "adminEntries" ? (
        <EntryView token={token} user={user} stats={stats} />
      ) : view === "adminRegistrations" ? (
        <RegistrationView token={token} user={user} adminPanel onGoToPaymentRequest={() => setView("myPayments")} />
      ) : view === "adminPayments" ? (
        <MonitorView token={token} user={user} adminPanel />
      ) : view === "adminTransactions" ? (
        <TransactionsView token={token} billsOnly={false} scope="all" />
      ) : view === "adminPrices" ? (
        <PricesView token={token} manage />
      ) : view === "adminTutorials" ? (
        <TutorialsAdmin token={token} />
      ) : view === "adminWorks" ? (
        <WorksView token={token} manage onGoToPaymentRequest={() => setView("myPayments")} />
      ) : view === "sessionLoad" ? (
        <SessionLoadPage token={token} />
      ) : view === "noticesAdmin" ? (
        <NoticesPage token={token} />
      ) : view === "myExamBooking" ? (
        <ExamBookingView token={token} onGoToReschedule={() => setView("myRescheduleBooking")} onGoToPaymentRequest={() => setView("myPayments")} confirmedTarget={confirmedTarget} onConfirmedTargetConsumed={() => setConfirmedTarget(null)} nativeTarget={nativeTarget} onNativeTargetConsumed={() => setNativeTarget(null)} />
      ) : view === "myRescheduleBooking" ? (
        <RescheduleBookingView token={token} onGoToPaymentRequest={() => setView("myPayments")} onConfirmedBooking={(target) => { setConfirmedTarget(target); setView("myExamBooking"); }} onNativeReschedule={(target) => { setNativeTarget(target); setView("myExamBooking"); }} />
      ) : view === "myRegistration" ? (
        <RegistrationView token={token} user={user} onGoToPaymentRequest={() => setView("myPayments")} />
      ) : view === "myPayments" ? (
        <PaymentsView token={token} />
      ) : view === "myTransactions" ? (
        <TransactionsView token={token} billsOnly={false} />
      ) : view === "menus" ? (
        <MenuToggles
          token={token}
          agentMenus={agentMenus}
          title="Menu Manager"
          sub="Choose which menus agent accounts see in their Agent Panel sidebar."
        />
      ) : view === "roles" ? (
        <AdminRolesView token={token} agentMenus={agentMenus} />
      ) : view === "dakbox" ? (
        <DakboxView token={token} />
      ) : (
        <ProfileView token={token} user={user} />
      )}
    </PanelShell>
  );
}

function PendingBadge({ token }: { token: string }) {
  const q = useQuery({
    queryKey: ["monitor-payments", token, "all"],
    queryFn: () => api.listPaymentRequests({ token, scope: "all" }),
  });
  const count = (q.data?.requests ?? []).filter(
    (r) => r.status === "pending",
  ).length;
  if (count === 0) return null;
  return (
    <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--red)] px-1 text-[11px] font-black text-white">
      {count}
    </span>
  );
}

// ---------- root ----------

export function App() {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  });

  const boot = useQuery({
    queryKey: ["bootstrap", token],
    queryFn: () => api.getBootstrap({ token: token ?? "" }),
    enabled: !!token,
    retry: false,
  });

  const logout = useMutation({
    mutationFn: async () =>
      token ? await api.logout({ token }) : { ok: true as const },
    onSettled: () => {
      try {
        window.localStorage.removeItem(TOKEN_KEY);
      } catch {
        /* ignore */
      }
      setToken(null);
      queryClient.clear();
    },
  });

  if (!token) {
    return (
      <AuthScreen
        onAuthed={(t) => {
          try {
            window.localStorage.setItem(TOKEN_KEY, t);
          } catch {
            /* ignore */
          }
          setToken(t);
        }}
      />
    );
  }

  if (boot.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-4">
        <p className="text-[16px] font-bold text-[var(--dim)]">
          Opening your dashboard…
        </p>
      </div>
    );
  }

  if (boot.isError || !boot.data) {
    const message =
      boot.error instanceof Error
        ? boot.error.message
        : "Could not open the dashboard.";
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-4">
        <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow">
          <p className="text-lg font-black text-[var(--text)]">
            Session problem
          </p>
          <p className="mt-2 text-[15px] font-semibold text-[var(--dim)]">
            {message}
          </p>
          <button
            type="button"
            className="mt-4 w-full rounded-full bg-[var(--accent)] px-4 py-3 font-black text-white"
            onClick={() => {
              try {
                window.localStorage.removeItem(TOKEN_KEY);
              } catch {
                /* ignore */
              }
              setToken(null);
            }}
          >
            Back to Login
          </button>
        </div>
      </div>
    );
  }

  // The two panels are fully separate: the account's role decides which
  // one renders. There is no way to switch between them in the UI.
  return boot.data.user.role === "admin" ? (
    <AdminPanel
      token={token}
      boot={boot.data}
      onLogout={() => logout.mutate()}
    />
  ) : (
    <AgentPanel
      token={token}
      boot={boot.data}
      onLogout={() => logout.mutate()}
    />
  );
}
