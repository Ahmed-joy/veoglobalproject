// Drizzle schema for the VEO GLOBAL Dashboard.
//
// Tables: user accounts (admin/agent) with salted password hashes, login
// sessions, and the operational data behind every dashboard page — centers,
// price list, Takamol entries, SVP registrations, choice works + claims,
// payment requests, transactions, cards, notices, activity logs, settings.

import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

const ts = (name: string) =>
  integer(name, { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date());

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  // Legacy login id. New phone accounts also store the normalized
  // number here so the old unique column stays populated; phoneNumber
  // is the canonical mobile-login field (null for legacy accounts).
  username: text("username").notNull().unique(),
  phoneNumber: text("phone_number").unique(),
  passwordHash: text("password_hash").notNull(),
  passwordSalt: text("password_salt").notNull(),
  role: text("role", { enum: ["admin", "agent", "sub_agent"] })
    .notNull()
    .default("agent"),
  // Sub agents only: the parent agent who created (and funds) this
  // account. Null for admin/agent accounts.
  parentAgentId: integer("parent_agent_id"),
  status: text("status", { enum: ["active", "suspended"] })
    .notNull()
    .default("active"),
  balance: integer("balance").notNull().default(0),
  rate: integer("rate").notNull().default(0),
  loanBalance: integer("loan_balance").notNull().default(0),
  autoPaymentEnabled: integer("auto_payment_enabled").notNull().default(0),
  createdAt: ts("created_at"),
});

// Share Balance ledger: every parent-agent -> sub-agent balance
// transfer, with both balances after the move. The matching
// transactions rows (sub_share_out / sub_share_in) power reports.
export const subAgentTransfers = sqliteTable("sub_agent_transfers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  parentAgentId: integer("parent_agent_id").notNull(),
  subAgentId: integer("sub_agent_id").notNull(),
  amount: integer("amount").notNull(),
  note: text("note").notNull().default(""),
  parentBalanceAfter: integer("parent_balance_after").notNull(),
  subAgentBalanceAfter: integer("sub_agent_balance_after").notNull(),
  createdAt: ts("created_at"),
});

export const sessions = sqliteTable("sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  token: text("token").notNull().unique(),
  userId: integer("user_id").notNull(),
  createdAt: ts("created_at"),
});

export const centers = sqliteTable("centers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  city: text("city").notNull().default(""),
  address: text("address").notNull().default(""),
  active: integer("active").notNull().default(1),
  createdAt: ts("created_at"),
});

export const priceItems = sqliteTable("price_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  service: text("service").notNull(),
  price: integer("price").notNull().default(0),
  note: text("note").notNull().default(""),
  enabled: integer("enabled").notNull().default(1),
  createdAt: ts("created_at"),
});

export const takamolEntries = sqliteTable("takamol_entries", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  candidateName: text("candidate_name").notNull(),
  passportNo: text("passport_no").notNull(),
  occupation: text("occupation").notNull().default(""),
  center: text("center").notNull().default(""),
  phone: text("phone").notNull().default(""),
  fee: integer("fee").notNull().default(0),
  status: text("status").notNull().default("submitted"),
  createdAt: ts("created_at"),
});

export const registrations = sqliteTable("registrations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  candidateName: text("candidate_name").notNull(),
  passportNo: text("passport_no").notNull(),
  nationality: text("nationality").notNull().default("Bangladesh"),
  occupation: text("occupation").notNull().default(""),
  email: text("email").notNull().default(""),
  status: text("status").notNull().default("processing"),
  confirmationId: text("confirmation_id").notNull().default(""),
  // The OTP-step confirmation identifier Qiwa returns from the
  // contact_info validate (the contact being confirmed for the OTP
  // step — on the live site it is the contact itself, e.g. the email
  // address). It is sent back with the OTP verify and final create
  // calls, and must NEVER be shown as the registration Confirmation
  // ID. The registration Confirmation ID lives only in
  // confirmationId and is UUID-shaped (see findRegistrationConfirmationId).
  otpConfirmationId: text("otp_confirmation_id").notNull().default(""),
  // SVP Registration list columns (Takamol-style list page): how the
  // entry was made, attached docs, and the OCR result.
  entrySource: text("entry_source").notNull().default("OCR"),
  passportDocUrl: text("passport_doc_url").notNull().default(""),
  pictureDocUrl: text("picture_doc_url").notNull().default(""),
  ocrStatus: text("ocr_status").notNull().default("success"),
  // Full Qiwa registration run (Takamol model): the whole registration
  // payload, and the run state. runState is idle | ready | validating |
  // blocked | awaiting_otp | success | failed; runDetail carries the
  // plain-words reason when a run is blocked or failed; currentStep is
  // the 1-7 Takamol step the run reached. passwordEnc holds the
  // candidate's Qiwa password AES-GCM encrypted (never returned).
  firstName: text("first_name").notNull().default(""),
  lastName: text("last_name").notNull().default(""),
  dob: text("dob").notNull().default(""),
  sex: text("sex").notNull().default(""),
  passportExpiry: text("passport_expiry").notNull().default(""),
  phone: text("phone").notNull().default(""),
  education: text("education").notNull().default(""),
  residence: text("residence").notNull().default("Bangladesh"),
  passwordEnc: text("password_enc").notNull().default(""),
  runState: text("run_state").notNull().default("idle"),
  runDetail: text("run_detail").notNull().default(""),
  currentStep: integer("current_step").notNull().default(0),
  takamolEntryCreated: integer("takamol_entry_created").notNull().default(0),
  nid: text("nid").notNull().default(""),
  mobile: text("mobile").notNull().default(""),
  // Zip SVP registration method (2026-12-14): Step 2 experience /
  // institute and the operator reference note.
  experience: text("experience").notNull().default(""),
  institute: text("institute").notNull().default(""),
  reference: text("reference").notNull().default(""),
  createdAt: ts("created_at"),
});

export const registrationEvents = sqliteTable("registration_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  registrationId: integer("registration_id")
    .notNull()
    .references(() => registrations.id, { onDelete: "cascade" }),
  step: integer("step").notNull().default(0),
  event: text("event").notNull().default(""),
  detail: text("detail").notNull().default(""),
  createdAt: ts("created_at"),
});

export const works = sqliteTable("works", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  center: text("center").notNull().default(""),
  rate: integer("rate").notNull().default(0),
  slots: integer("slots").notNull().default(0),
  status: text("status", { enum: ["open", "closed"] })
    .notNull()
    .default("open"),
  createdAt: ts("created_at"),
});

export const workClaims = sqliteTable("work_claims", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  workId: integer("work_id").notNull(),
  userId: integer("user_id").notNull(),
  status: text("status").notNull().default("claimed"),
  billedAmount: integer("billed_amount").notNull().default(0),
  createdAt: ts("created_at"),
});

export const paymentRequests = sqliteTable("payment_requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  amount: integer("amount").notNull(),
  method: text("method").notNull().default("bKash"),
  txnId: text("txn_id").notNull().default(""),
  note: text("note").notNull().default(""),
  rejectionReason: text("rejection_reason").notNull().default(""),
  status: text("status", { enum: ["pending", "approved", "rejected"] })
    .notNull()
    .default("pending"),
  createdAt: ts("created_at"),
});

export const transactions = sqliteTable("transactions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  type: text("type").notNull(),
  amount: integer("amount").notNull(),
  note: text("note").notNull().default(""),
  createdAt: ts("created_at"),
});

export const cards = sqliteTable("cards", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  label: text("label").notNull(),
  last4: text("last4").notNull(),
  createdAt: ts("created_at"),
});

export const tutorials = sqliteTable("tutorials", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  link: text("link").notNull().default(""),
  createdAt: ts("created_at"),
});

export const notices = sqliteTable("notices", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  text: text("text").notNull(),
  color: text("color").notNull().default("#0a1f45"),
  active: integer("active").notNull().default(1),
  createdAt: ts("created_at"),
});

export const activityLogs = sqliteTable("activity_logs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  action: text("action").notNull(),
  detail: text("detail").notNull().default(""),
  createdAt: ts("created_at"),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull().default(""),
});

// Live SVP API session for one VEO user (Qiwa OTP login). The pending
// token (issued by POST /svp-login, i.e. the step that sends the OTP to
// the candidate's email) and the Bearer token (issued by POST /svp-otp)
// live here server-side only — the client never sees either token, and
// the candidate's Qiwa password is never stored anywhere.
export const svpSessions = sqliteTable("svp_sessions", {
  userId: integer("user_id").primaryKey(),
  pendingToken: text("pending_token"),
  token: text("token"),
  loginEmail: text("login_email"),
  updatedAt: ts("updated_at"),
});

// Real Qiwa login API session for one VEO user (svp-international-api
// .pacc.sa). POST /sessions/login is the step that sends the OTP, so the
// OTP verify call (POST /sessions/otp) needs the same email + password
// again — that is why the password is kept here, in this row only, and
// only until the code is verified, the session expires (120s), or the
// operator signs out, at which point it is cleared. The Bearer token
// (access_payload.access) is stored here server-side only. Nothing in
// this row is ever returned to the client or written to the logs.
export const qiwaRealSessions = sqliteTable("qiwa_real_sessions", {
  userId: integer("user_id").primaryKey(),
  loginEmail: text("login_email"),
  loginPassword: text("login_password"),
  token: text("token"),
  role: text("role").notNull().default("labor"),
  expiresAt: integer("expires_at"),
  updatedAt: ts("updated_at"),
});

// Pacco Qiwa credentials (Pacco Flow A + B): saved Qiwa labour accounts.
// The Bearer token (from POST /sessions/otp) and the password — AES-GCM
// encrypted with the server key, never plain text — live here so an
// expired token can be rebooted with a fresh OTP without asking the
// operator for the password again. Profile fields (name / passport /
// phone) come from GET /individual_labor_space/profile after login.
// Passwords and tokens are never returned to the client.
export const qiwaCredentials = sqliteTable("qiwa_credentials", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id"),
  email: text("email").notNull(),
  passwordEnc: text("password_enc").notNull(),
  token: text("token"),
  status: text("status", { enum: ["Active", "Expired"] })
    .notNull()
    .default("Active"),
  name: text("name").notNull().default(""),
  passportNo: text("passport_no").notNull().default(""),
  phone: text("phone").notNull().default(""),
  // Image URLs from the same Qiwa profile response (passport_url /
  // personal_photo_url, as Pacco's Credential::refreshProfile reads).
  passportUrl: text("passport_url").notNull().default(""),
  photoUrl: text("photo_url").notNull().default(""),
  tokenExpiresAt: integer("token_expires_at", { mode: "timestamp_ms" }),
  lastLoginAt: integer("last_login_at", { mode: "timestamp_ms" }),
  createdAt: ts("created_at"),
});

// Pending Pacco login (one per VEO user): the encrypted password held
// between POST /sessions/login (OTP sent) and POST /sessions/otp (code
// verified). Cleared on verify, expiry (120s), or sign-out — same
// pattern as qiwa_real_sessions. Never returned to the client.
export const paccoPendingLogins = sqliteTable("pacco_pending_logins", {
  userId: integer("user_id").primaryKey(),
  email: text("email").notNull(),
  passwordEnc: text("password_enc").notNull(),
  expiresAt: integer("expires_at"),
  createdAt: ts("created_at"),
});

// ---------- Exam booking tables (translated from the Pacco MySQL
// schema, workspace/pacco-project/pacco-schema.sql, migration 0007) ----------
//
// MySQL -> SQLite: BIGINT AUTO_INCREMENT -> INTEGER AUTOINCREMENT,
// DECIMAL -> REAL, ENUM -> TEXT, DATE -> TEXT (ISO 'YYYY-MM-DD'),
// TIMESTAMP -> INTEGER epoch ms. Pacco's user_id becomes veo_user_id
// referencing VEO's users(id); credential_id references
// qiwa_credentials(id). card_id is a plain nullable integer (no FK):
// VEO has no Pacco-style card system yet. exam_sessions.test_center_id
// is likewise plain — Pacco's own schema has no FK on it either.

// Occupations cached from the PACC API. pacc_id holds the PACC
// occupation id (the source of truth for lookups); category_id groups
// occupations for cities / languages.
export const occupations = sqliteTable("occupations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  paccId: text("pacc_id"),
  name: text("name").notNull(),
  categoryId: integer("category_id"),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

export const occupationCities = sqliteTable("occupation_cities", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  occupationId: integer("occupation_id")
    .notNull()
    .references(() => occupations.id),
  city: text("city").notNull(),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

export const occupationLanguages = sqliteTable("occupation_languages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  categoryId: integer("category_id").notNull(),
  prometricCode: text("prometric_code"),
  languageName: text("language_name"),
  languageCode: text("language_code"),
  isActive: integer("is_active").notNull().default(1),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

// Test centers cached from the PACC API. Distinct from VEO's own
// `centers` table (Takamol centers managed by the admin).
export const testCenters = sqliteTable("test_centers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  centerId: text("center_id"),
  name: text("name").notNull(),
  address: text("address"),
  city: text("city"),
  countryCode: text("country_code").notNull().default("BD"),
  phone: text("phone"),
  email: text("email"),
  latitude: real("latitude"),
  longitude: real("longitude"),
  isActive: integer("is_active").notNull().default(1),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

// Shared Pacco-style session database. `session` is the numeric Qiwa
// session id when known (otherwise the placeholder token); `token` is
// the encrypted placeholder/bookable token for that numeric session.
// `date` is ISO 'YYYY-MM-DD'. Rows are learned from scanner backfill,
// live named sessions, probe/payment reveal and real bookings, then
// reused by every operator.
export const examSessions = sqliteTable("exam_sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  session: text("session").notNull(),
  token: text("token"),
  testCenterId: integer("test_center_id"),
  testCenterName: text("test_center_name"),
  occupationId: text("occupation_id"),
  categoryId: integer("category_id"),
  city: text("city"),
  // Qiwa SEARCH city that proved this session (e.g. Cumilla);
  // the centre itself may sit in Brahmanbaria/Noakhali — centre
  // city lives in test_centers and must never filter the row out.
  searchCity: text("search_city"),
  date: text("date"),
  time: text("time"),
  language: text("language"),
  availableSeats: integer("available_seats"),
  // Epoch ms when available_seats was last read from Qiwa live.
  // Separate from updated_at so a centre/mapping re-learn cannot
  // refresh an old seat count; display hides seats after 30 min.
  seatsUpdatedAt: integer("seats_updated_at"),
  // How this row was learned: verified_import for operator-seeded /
  // pasted verified-centers rows (2026-12-13), null for scanner /
  // probe / booking learning.
  source: text("source"),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

// Persistent all-session collect queue. One row per occupation +
// search city + available date; expected/saved/missing counters
// make incomplete combos visible and retryable.
export const sessionCollectQueue = sqliteTable("session_collect_queue", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  occupationId: text("occupation_id").notNull(),
  occupationName: text("occupation_name").notNull(),
  categoryId: integer("category_id").notNull(),
  city: text("city").notNull(),
  examDate: text("exam_date").notNull(),
  phase: integer("phase").notNull().default(2),
  priority: integer("priority").notNull().default(0),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  expectedCount: integer("expected_count").notNull().default(0),
  savedCount: integer("saved_count").notNull().default(0),
  missingCount: integer("missing_count").notNull().default(0),
  lastError: text("last_error").notNull().default(""),
  nextRunAt: integer("next_run_at"),
  collectedAt: integer("collected_at"),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

// Per-combo result/run cache for Find Exam Center and Exam Booking.
// This is not the source of truth: shared learned sessions live in
// exam_sessions/test_centers above. `resolved` is 1 only when centre
// + time were actually proved; partial real data may still be shown.
// `source` names the exact path: live_list, database,
// database_coordinates, single_city_center, verified_database,
// probe_create, probe_database, probe_coordinates, probe_payment,
// probe_reservation, or unresolved. `resolved_at` is last check time.
export const centerFinderSessions = sqliteTable("center_finder_sessions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  veoUserId: integer("veo_user_id").notNull(),
  credentialId: integer("credential_id").notNull(),
  categoryId: integer("category_id").notNull(),
  occupationId: text("occupation_id"),
  city: text("city").notNull(),
  examDate: text("exam_date").notNull(),
  sessionId: text("session_id").notNull(),
  centerId: text("center_id"),
  centerName: text("center_name"),
  centerAddress: text("center_address"),
  centerCity: text("center_city"),
  examTime: text("exam_time"),
  startAt: text("start_at"),
  availableSeats: integer("available_seats"),
  resolved: integer("resolved").notNull().default(0),
  source: text("source").notNull().default("unresolved"),
  reservationId: text("reservation_id"),
  resolvedAt: integer("resolved_at"),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

// Persistent per-credential probe block (migration 0012). When a
// probe reservation cannot be confirmed released (POST /cancel 2xx,
// or a reservations-list check showing it gone/cancelled), the block
// is recorded here and no further probes run for that credential
// until the operator cleans it up or a list check auto-clears it.
// reservation_id "unknown" means Qiwa never answered the probe POST;
// that block only the operator can clear. cleared_at NULL = active.
export const probeReservationBlocks = sqliteTable(
  "probe_reservation_blocks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    veoUserId: integer("veo_user_id").notNull(),
    credentialId: integer("credential_id").notNull(),
    reservationId: text("reservation_id").notNull(),
    createdAt: integer("created_at").notNull(),
    clearedAt: integer("cleared_at"),
    clearReason: text("clear_reason"),
  },
);

// Exam bookings. booking_id is the reservation id on the PACC side.
// payment_status: pending | paid | failed | cancelled.
export const examBookings = sqliteTable("exam_bookings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  veoUserId: integer("veo_user_id")
    .notNull()
    .references(() => users.id),
  credentialId: integer("credential_id").references(
    () => qiwaCredentials.id,
    { onDelete: "set null" },
  ),
  bookingId: text("booking_id"),
  checkoutId: text("checkout_id"),
  // When the HyperPay checkout was created (epoch ms). Pacco reuses a
  // checkout only while fresh (<15 min); the pending checkout also
  // locks the category ~8-10 min, so Reserve diagnostics use this to
  // estimate the remaining lock. NULL for rows from before 0014.
  checkoutCreatedAt: integer("checkout_created_at"),
  occupation: text("occupation"),
  city: text("city"),
  availableDate: text("available_date"),
  examLanguage: text("exam_language"),
  examSession: text("exam_session"),
  testCenterId: text("test_center_id"),
  testCenterName: text("test_center_name"),
  testCenterAddress: text("test_center_address"),
  testCenterCity: text("test_center_city"),
  examTime: text("exam_time"),
  availableSeats: integer("available_seats"),
  verificationCode: text("verification_code"),
  // Which balance-fee flow this reservation belongs to
  // (booking | reschedule) so payment-success discovery paths
  // deduct under the same idempotency key as the confirm path.
  balanceFlow: text("balance_flow").notNull().default("booking"),
  cardId: integer("card_id"),
  paymentStatus: text("payment_status").notNull().default("pending"),
  amount: real("amount"),
  notes: text("notes"),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

// SVP Reservation balance fee ledger (2026-12-17): one row per
// user + Qiwa reservation + flow (booking | reschedule), written
// only when the booking is confirmed / payment succeeds / slip is
// ready. The unique index is the idempotency guard — check-payment
// retries, refreshes and ticket downloads can never deduct twice.
// The matching transactions row (type bill) powers reports.
export const bookingBalanceCharges = sqliteTable("booking_balance_charges", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  reservationId: text("reservation_id").notNull(),
  flow: text("flow").notNull(),
  amount: integer("amount").notNull(),
  balanceAfter: integer("balance_after"),
  transactionId: integer("transaction_id"),
  createdAt: ts("created_at"),
});

// Price List service fee ledger (2026-12-17): one row per user +
// service + charge key, written only on successful service
// completion. Unique index makes retries/refreshes deduct once.
export const serviceBalanceCharges = sqliteTable("service_balance_charges", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull(),
  serviceKey: text("service_key").notNull(),
  service: text("service").notNull(),
  chargeKey: text("charge_key").notNull(),
  amount: integer("amount").notNull(),
  balanceAfter: integer("balance_after"),
  transactionId: integer("transaction_id"),
  createdAt: ts("created_at"),
});

// Pending reschedule for a reserved booking. status: pending | confirmed.
export const reschedulePending = sqliteTable("reschedule_pending", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  veoUserId: integer("veo_user_id")
    .notNull()
    .references(() => users.id),
  reservationId: text("reservation_id").notNull(),
  oldSessionId: text("old_session_id"),
  newSessionId: text("new_session_id"),
  languageCode: text("language_code"),
  status: text("status").notNull().default("pending"),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});
