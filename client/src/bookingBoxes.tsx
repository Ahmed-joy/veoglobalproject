import { useId, useMemo, useRef, useState, type ReactNode, type SelectHTMLAttributes } from "react";
import {
  Briefcase,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock3,
  MapPin,
  Search,
  Users,
  X,
} from "lucide-react";
import {
  filterOccupationOptions,
  type OccupationOptionLike,
} from "./bookingList";

// Presentational boxes for the Exam Booking flow. These components
// only render data and report the operator's existing choices; all
// booking state, resolution, diagnostics, and Reserve behaviour stay
// in App.tsx exactly as before.

export type BookingCentreBoxData = {
  name: string;
  address?: string | null;
  city?: string | null;
};

export type BookingSessionBoxData = {
  id: string;
  resolved: boolean;
  // Credit rebook only: Qiwa would not name the centre while
  // reservation credit exists, but the kept draft is adoptable and
  // the centre is verified after Reserve + credit.
  selectable?: boolean;
  creditCentreUnknown?: boolean;
  time?: string | null;
  startAt?: string | null;
  testCenterName?: string | null;
  testCenterAddress?: string | null;
  testCenterCity?: string | null;
  availableSeats: number | null;
  // Stored centre sessions (occupation+city, sob date): show the
  // session date + collect age on the box itself.
  dateLabel?: string | null;
  // Admin-loaded / live-verified badge + provenance line.
  badgeLabel?: string | null;
  metaLabel?: string | null;
};

export type BookingReviewRow = {
  label: string;
  value: ReactNode;
};

const choiceBase =
  "veo-choice-card group relative w-full rounded-2xl border p-4 text-left shadow-[0_1px_3px_rgba(11,42,91,0.07),0_10px_24px_rgba(11,42,91,0.05)] transition duration-200 focus:outline-none focus-visible:ring-4 focus-visible:ring-[#0ea5e9]/30";
const choiceIdle =
  "border-[var(--border)] bg-white hover:-translate-y-0.5 hover:border-[#0ea5e9] hover:shadow-[0_4px_10px_rgba(11,42,91,0.08),0_14px_30px_rgba(11,42,91,0.08)]";
const choiceSelected =
  "border-[#0b2a5b] bg-[#0b2a5b] text-white ring-4 ring-[#0ea5e9]/25 shadow-[0_12px_28px_rgba(11,42,91,0.22)]";
const choiceDisabled =
  "cursor-not-allowed border-dashed border-[var(--border)] bg-[var(--surface-soft)] text-[var(--dim)] opacity-70 shadow-none hover:translate-y-0 hover:border-[var(--border)] hover:shadow-none";

function SelectedMark({ selected }: { selected: boolean }) {
  if (!selected) return null;
  return (
    <span
      aria-hidden="true"
      className="absolute right-3 top-3 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#0ea5e9] text-white shadow-sm"
    >
      <CheckCircle2 className="h-4 w-4" strokeWidth={2.75} />
    </span>
  );
}

function ChoiceStatus({ children }: { children: ReactNode }) {
  return (
    <div
      data-booking-box-status=""
      className="flex min-h-[76px] items-center gap-3 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface-soft)] px-4 py-3 text-sm font-bold text-[var(--dim)]"
    >
      <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#0b2a5b] ring-1 ring-[var(--border)]">
        <CalendarDays className="h-5 w-5" aria-hidden="true" />
      </span>
      <span>{children}</span>
    </div>
  );
}

export function BookingSelectField({
  label,
  icon,
  children,
  ref,
  ...selectProps
}: {
  label: string;
  icon: "account" | "occupation" | "city";
  children: ReactNode;
  ref?: React.Ref<HTMLSelectElement>;
} & SelectHTMLAttributes<HTMLSelectElement>) {
  const Icon = icon === "account" ? Users : icon === "occupation" ? Briefcase : MapPin;
  return (
    <label className="block">
      <span className="mb-2 block text-[12px] font-black uppercase tracking-[0.14em] text-[#0b2a5b]">
        {label}
      </span>
      <span className="group relative block">
        <span className="pointer-events-none absolute left-2.5 top-1/2 z-10 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-xl bg-[#0b2a5b] text-white shadow-[0_6px_16px_rgba(11,42,91,0.22)] transition group-focus-within:bg-[#0ea5e9]">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <select
          {...selectProps}
          ref={ref}
          className="min-h-[58px] w-full cursor-pointer appearance-none rounded-2xl border border-[#bfdbfe] bg-gradient-to-r from-white via-white to-[#e0f2fe]/70 py-3 pl-16 pr-12 text-[15px] font-extrabold text-[#0a1f45] shadow-[0_1px_3px_rgba(11,42,91,0.07),0_10px_24px_rgba(11,42,91,0.05)] outline-none transition duration-200 hover:-translate-y-0.5 hover:border-[#0ea5e9] hover:shadow-[0_4px_10px_rgba(11,42,91,0.08),0_14px_30px_rgba(11,42,91,0.08)] focus:border-[#0b2a5b] focus:ring-4 focus:ring-[#0ea5e9]/25 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0"
        >
          {children}
        </select>
        <span className="pointer-events-none absolute right-3 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-[#e0f2fe] text-[#0b2a5b] transition group-focus-within:bg-[#0b2a5b] group-focus-within:text-white">
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </span>
      </span>
    </label>
  );
}

// Searchable occupation/category selector as ONE box: click or
// focus the occupation box and type inside that same box; matching
// occupations drop down below it and selecting one fills the box.
// Filtering covers the full loaded list (name/code/id/category/
// aliases — "musned" finds Private Car Driver - Musaned). There is
// deliberately no separate search box above the occupation box.
// Selection behaviour itself is unchanged: the parent still
// receives only the chosen occupation id.
export function OccupationSearchSelect({
  label,
  value,
  options,
  onChange,
  disabled = false,
  loading = false,
  variant = "plain",
  selectClassName,
}: {
  label: string;
  value: string;
  options: OccupationOptionLike[];
  onChange: (occupationId: string) => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: "booking" | "plain";
  selectClassName?: string;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listId = useId();
  const filtered = useMemo(
    () => filterOccupationOptions(options, query),
    [options, query],
  );
  const selected = options.find((o) => o.id === value) ?? null;
  const noMatch = open && query.trim() !== "" && filtered.length === 0;
  const isDisabled = disabled || loading;

  const choose = (occupationId: string) => {
    onChange(occupationId);
    setQuery("");
    setOpen(false);
    setHighlight(0);
  };
  const close = () => {
    setOpen(false);
    setQuery("");
    setHighlight(0);
  };

  const box = (
    <div
      className="group relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) close();
      }}
    >
      {variant === "booking" ? (
        <span className="pointer-events-none absolute left-2.5 top-1/2 z-10 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-xl bg-[#0b2a5b] text-white shadow-[0_6px_16px_rgba(11,42,91,0.22)] transition group-focus-within:bg-[#0ea5e9]">
          <Briefcase className="h-5 w-5" aria-hidden="true" />
        </span>
      ) : (
        <Search
          className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-[#0b2a5b]"
          aria-hidden="true"
        />
      )}
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        value={open ? query : (selected?.name ?? "")}
        disabled={isDisabled}
        placeholder={
          loading
            ? "Loading occupations from Qiwa…"
            : selected
              ? selected.name
              : "Search occupation — car driver / musned / code"
        }
        onFocus={() => {
          setQuery("");
          setHighlight(
            Math.max(
              0,
              options.findIndex((o) => o.id === value),
            ),
          );
          setOpen(true);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setHighlight(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setHighlight((h) =>
              filtered.length ? Math.min(h + 1, filtered.length - 1) : 0,
            );
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHighlight((h) => Math.max(h - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            const pick = filtered[highlight] ?? filtered[0];
            if (pick) choose(pick.id);
          } else if (e.key === "Escape") {
            close();
            inputRef.current?.blur();
          }
        }}
        className={
          variant === "booking"
            ? "min-h-[58px] w-full rounded-2xl border border-[#bfdbfe] bg-gradient-to-r from-white via-white to-[#e0f2fe]/70 py-3 pl-16 pr-20 text-[15px] font-extrabold text-[#0a1f45] shadow-[0_1px_3px_rgba(11,42,91,0.07),0_10px_24px_rgba(11,42,91,0.05)] outline-none transition duration-200 placeholder:font-bold placeholder:text-[var(--dim)] hover:border-[#0ea5e9] focus:border-[#0b2a5b] focus:ring-4 focus:ring-[#0ea5e9]/25 disabled:cursor-not-allowed disabled:opacity-60"
            : (selectClassName ?? "")
        }
        style={
          variant === "plain"
            ? { paddingLeft: "2.25rem", paddingRight: "4rem" }
            : undefined
        }
      />
      <span className="absolute right-3 top-1/2 z-10 flex -translate-y-1/2 items-center gap-1">
        {open && query ? (
          <button
            type="button"
            aria-label="Clear occupation search"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setQuery("");
              setHighlight(0);
              inputRef.current?.focus();
            }}
            className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#e0f2fe] text-[#0b2a5b]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : (
          <Search
            className="pointer-events-none h-4 w-4 text-[#0b2a5b]"
            aria-hidden="true"
          />
        )}
        <button
          type="button"
          aria-label={open ? "Close occupation list" : "Open occupation list"}
          disabled={isDisabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (open) close();
            else inputRef.current?.focus();
          }}
          className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-60 ${
            variant === "booking"
              ? "bg-[#e0f2fe] text-[#0b2a5b] group-focus-within:bg-[#0b2a5b] group-focus-within:text-white"
              : "text-[#0b2a5b]"
          }`}
        >
          <ChevronDown
            className={`h-4 w-4 transition ${open ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </button>
      </span>
      {open ? (
        <div className="absolute left-0 right-0 top-full z-30 mt-2 overflow-hidden rounded-2xl border border-[#bfdbfe] bg-white shadow-[0_16px_40px_rgba(11,42,91,0.18)]">
          {query.trim() ? (
            <p className="border-b border-[var(--border)] px-4 py-2 text-[12px] font-bold text-[var(--dim)]">
              {noMatch
                ? "No occupation found — onno name ba code diye try koro."
                : `${filtered.length} occupation paoa geche`}
            </p>
          ) : null}
          <ul
            id={listId}
            role="listbox"
            aria-label="Occupations"
            className="max-h-64 overflow-y-auto py-1"
          >
            {filtered.map((o, i) => (
              <li key={o.id} role="option" aria-selected={o.id === value}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHighlight(i)}
                  onClick={() => choose(o.id)}
                  className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-[14px] font-bold transition ${
                    i === highlight
                      ? "bg-[#e0f2fe] text-[#0a1f45]"
                      : "bg-white text-[var(--text)]"
                  } ${o.id === value ? "text-[#0b2a5b]" : ""}`}
                >
                  <span>{o.name}</span>
                  {o.id === value ? (
                    <CheckCircle2
                      className="h-4 w-4 shrink-0 text-[#0ea5e9]"
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );

  return (
    <div data-occupation-search-select="">
      {variant === "booking" ? (
        <>
          <span className="mb-2 block text-[12px] font-black uppercase tracking-[0.14em] text-[#0b2a5b]">
            {label}
          </span>
          {box}
        </>
      ) : (
        <>
          <span className="mb-1 block text-[13px] font-bold text-[var(--dim)]">
            {label}
          </span>
          {box}
        </>
      )}
    </div>
  );
}

export function bookingDateParts(value: string): {
  weekday: string;
  day: string;
  monthYear: string;
  full: string;
} {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) {
    return {
      weekday: "Date",
      day: value,
      monthYear: "",
      full: value,
    };
  }
  const [, year, month, day] = match;
  const parsed = new Date(Number(year), Number(month) - 1, Number(day));
  if (Number.isNaN(parsed.getTime())) {
    return {
      weekday: "Date",
      day: value,
      monthYear: "",
      full: value,
    };
  }
  return {
    weekday: parsed.toLocaleDateString("en-GB", { weekday: "short" }),
    day: String(parsed.getDate()),
    monthYear: parsed.toLocaleDateString("en-GB", {
      month: "short",
      year: "numeric",
    }),
    full: parsed.toLocaleDateString("en-GB", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }),
  };
}

export function BookingDateBoxes({
  dates,
  selectedDate,
  disabled = false,
  emptyText,
  onSelect,
  counts,
}: {
  dates: string[];
  selectedDate: string;
  disabled?: boolean;
  emptyText: string;
  onSelect: (date: string) => void;
  counts?: Record<string, number>;
}) {
  if (dates.length === 0) return <ChoiceStatus>{emptyText}</ChoiceStatus>;

  return (
    <div
      data-booking-date-boxes=""
      className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10"
      role="group"
      aria-label="Available exam dates"
    >
      {dates.map((date) => {
        const parts = bookingDateParts(date);
        const selected = selectedDate === date;
        return (
          <button
            key={date}
            type="button"
            data-booking-date-box={date}
            aria-label={parts.full}
            aria-pressed={selected}
            disabled={disabled}
            onClick={() => onSelect(date)}
            className={`${choiceBase} min-h-[72px] rounded-xl px-2 py-2 text-center ${
              selected ? choiceSelected : choiceIdle
            } ${disabled ? choiceDisabled : ""}`}
          >
            <SelectedMark selected={selected} />
            <span
              className={`block text-[10px] font-black uppercase tracking-[0.14em] ${
                selected ? "text-sky-200" : "text-[#0ea5e9]"
              }`}
            >
              {parts.weekday}
            </span>
            <span className="mt-0.5 block text-[24px] font-black leading-none tracking-tight">
              {parts.day}
            </span>
            <span
              className={`mt-1 block text-[11px] font-extrabold ${
                selected ? "text-sky-100" : "text-[var(--dim)]"
              }`}
            >
              {parts.monthYear || date}
            </span>
            {counts?.[date] !== undefined ? (
              <span
                className={`mt-1 block text-[11px] font-black ${
                  selected ? "text-sky-100" : "text-[#0ea5e9]"
                }`}
              >
                {counts[date]} sessions
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function BookingCentreBoxes({
  centres,
  selectedName,
  disabled = false,
  emptyText,
  onSelect,
}: {
  centres: BookingCentreBoxData[];
  selectedName: string;
  disabled?: boolean;
  emptyText: string;
  onSelect: (centre: BookingCentreBoxData) => void;
}) {
  if (centres.length === 0) return <ChoiceStatus>{emptyText}</ChoiceStatus>;

  return (
    <div
      data-booking-centre-boxes=""
      className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
      role="group"
      aria-label="Available test centres"
    >
      {centres.map((centre) => {
        const selected = selectedName === centre.name;
        return (
          <button
            key={centre.name}
            type="button"
            data-booking-centre-box={centre.name}
            aria-pressed={selected}
            disabled={disabled}
            onClick={() => onSelect(centre)}
            className={`${choiceBase} min-h-[124px] ${
              selected ? choiceSelected : choiceIdle
            } ${disabled ? choiceDisabled : ""}`}
          >
            <SelectedMark selected={selected} />
            <span
              className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ${
                selected
                  ? "bg-white/10 text-sky-200 ring-1 ring-white/20"
                  : "bg-[#e0f2fe] text-[#0b2a5b]"
              }`}
            >
              <Building2 className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="mt-3 block pr-7 text-[16px] font-black leading-snug">
              {centre.name}
            </span>
            <span
              className={`mt-1.5 flex items-start gap-1.5 text-sm font-semibold leading-snug ${
                selected ? "text-sky-100" : "text-[var(--dim)]"
              }`}
            >
              <MapPin
                className="mt-0.5 h-4 w-4 shrink-0 text-[#0ea5e9]"
                aria-hidden="true"
              />
              <span>
                {centre.address || "Address not provided by Qiwa"}
                {centre.city ? (
                  <span className="block font-extrabold">{centre.city}</span>
                ) : null}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function BookingSessionBoxes({
  sessions,
  selectedId,
  city,
  date,
  onSelect,
}: {
  sessions: BookingSessionBoxData[];
  selectedId: string;
  city: string;
  date: string;
  onSelect: (selectionRef: string) => void;
}) {
  return (
    <div
      data-booking-session-boxes=""
      className="grid gap-3 md:grid-cols-2"
      role="group"
      aria-label="Available exam sessions"
    >
      {sessions.map((session) => {
        const selected = selectedId === session.id;
        const centreName =
          session.testCenterName &&
          session.testCenterName !== "No Name Found"
            ? session.testCenterName
            : null;
        const centreLine =
          centreName ??
          (session.creditCentreUnknown
            ? "Centre after Reserve"
            : session.time ||
                session.startAt ||
                session.availableSeats !== null
              ? "Centre not resolved"
              : "—");
        const selectable = session.resolved || session.selectable === true;
        // Only a positive whole seat count is a claim; 0 /
        // negative / fractional garbage shows unknown, never
        // "0 seats available" on a bookable session.
        const seatCount =
          session.availableSeats !== null &&
          Number.isFinite(session.availableSeats) &&
          session.availableSeats > 0
            ? Math.floor(session.availableSeats)
            : null;
        const seats =
          seatCount === null
            ? "Seats stale/unknown — live verify hobe"
            : `${seatCount} seat${seatCount === 1 ? "" : "s"} available`;

        return (
          <button
            key={session.id}
            type="button"
            data-booking-session-box={session.id}
            aria-pressed={selected}
            disabled={!selectable}
            onClick={() => onSelect(session.id)}
            className={`${choiceBase} min-h-[154px] ${
              selected ? choiceSelected : choiceIdle
            } ${!selectable ? choiceDisabled : ""}`}
          >
            <SelectedMark selected={selected} />
            <span className="flex flex-wrap items-center gap-2 pr-8">
              <span
                className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ${
                  selected
                    ? "bg-white/10 text-sky-200 ring-1 ring-white/20"
                    : "bg-[#e0f2fe] text-[#0b2a5b]"
                }`}
              >
                <Clock3 className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-[19px] font-black leading-tight tracking-tight">
                {session.time ??
                  session.startAt ??
                  (session.resolved || session.creditCentreUnknown
                    ? date
                    : "Not resolved")}
              </span>
              <span
                className={`rounded-full px-2.5 py-1 text-[11px] font-black uppercase tracking-wide ${
                  selected
                    ? "bg-[#0ea5e9] text-white"
                    : session.resolved
                      ? "bg-[#e0f2fe] text-[#0b2a5b]"
                      : "bg-white text-[var(--dim)] ring-1 ring-[var(--border)]"
                }`}
              >
                {selected
                  ? "Selected"
                  : session.badgeLabel
                    ? session.badgeLabel
                    : session.resolved
                    ? "Resolved"
                    : session.creditCentreUnknown
                      ? "Credit — centre after Reserve"
                      : "Not resolved"}
              </span>
            </span>

            <span className="mt-3 block text-[15px] font-black leading-snug">
              {centreLine}
              {centreName && session.testCenterAddress ? (
                <span
                  className={`mt-0.5 block text-sm font-semibold ${
                    selected ? "text-sky-100" : "text-[var(--dim)]"
                  }`}
                >
                  {session.testCenterAddress}
                </span>
              ) : null}
            </span>

            <span
              className={`mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t pt-3 text-xs font-extrabold ${
                selected
                  ? "border-white/15 text-sky-100"
                  : "border-[var(--border)] text-[var(--dim)]"
              }`}
            >
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-[#0ea5e9]" aria-hidden="true" />
                {centreName
                  ? (session.testCenterCity ?? "—")
                  : session.creditCentreUnknown
                    ? city
                    : "—"}
              </span>
              <span className="inline-flex items-center gap-1">
                <Users className="h-3.5 w-3.5 text-[#0ea5e9]" aria-hidden="true" />
                {seats}
              </span>
              {session.metaLabel ? (
                <span className="inline-flex items-center gap-1">
                  <CalendarDays className="h-3.5 w-3.5 text-[#0ea5e9]" aria-hidden="true" />
                  {session.metaLabel}
                </span>
              ) : null}
              {session.dateLabel ? (
                <span className="inline-flex items-center gap-1">
                  <CalendarDays className="h-3.5 w-3.5 text-[#0ea5e9]" aria-hidden="true" />
                  {session.dateLabel}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function BookingReviewBox({
  rows,
  children,
}: {
  rows: BookingReviewRow[];
  children: ReactNode;
}) {
  return (
    <section
      data-booking-review-box=""
      className="mt-5 overflow-hidden rounded-2xl border border-[#0b2a5b]/15 bg-white shadow-[0_2px_6px_rgba(11,42,91,0.07),0_16px_36px_rgba(11,42,91,0.08)]"
      aria-label="Booking review"
    >
      <div className="flex items-center gap-3 bg-[#0b2a5b] px-5 py-4 text-white">
        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-sky-200 ring-1 ring-white/20">
          <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <h4 className="text-[17px] font-black leading-tight">Review</h4>
        </div>
      </div>

      <dl className="grid gap-px bg-[var(--border)] sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((row) => (
          <div key={row.label} className="bg-white px-5 py-4">
            <dt className="text-[11px] font-black uppercase tracking-[0.14em] text-[#0ea5e9]">
              {row.label}
            </dt>
            <dd className="mt-1 text-[15px] font-black leading-snug text-[var(--text)]">
              {row.value}
            </dd>
          </div>
        ))}
      </dl>

      <div className="border-t border-[var(--border)] bg-[var(--surface-soft)] px-5 py-4">
        {children}
      </div>
    </section>
  );
}
