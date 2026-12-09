# SVP Registration list page (Takamol-style)

Built 2026-12-09, staging only — **not pushed**. Replaces the old SVP
Registration page (Qiwa home clone + inline create form + card list)
with the list page from the user's Takamol screenshot. List first;
the rest of the process comes step by step.

## What the page looks like now (matches the screenshot)

- Mint page background, breadcrumb `SVP Registration › List`, title
  **SVP Registration** with a yellow highlighter swipe.
- Top right: amber pill button **+ New Passport Entry**, white pill
  button **Setting** (gear).
- White rounded card with a toolbar: search box, filter button with an
  active-filter count badge, compact-rows toggle.
- Table columns: **Entry** (OCR pill) | **Name** (sortable) |
  **Passport** | **Passport Doc** (amber paperclip when attached, — when
  not) | **Picture Doc** (same) | **Status** (sortable; green Success /
  red Failed pill) | actions **View Info** (amber) / **OCR View**
  (blue) / **Delete** (red, only on Failed rows).
- Footer: `Showing X to Y of Z results`, **Per page** 10/20/50,
  pagination `1 2 3 4 … 9 10 ›` with the current page amber.
- Search filters name / passport / email; filter menu filters by
  Success / Failed and clears. Sorting toggles Name and Status.
- Admin sees the same table with the agent name under the candidate
  name, and can still move a registration through
  Processing → Ready → Completed / Rejected from the View Info modal.

## Buttons / modals (all real, no placeholders)

- **+ New Passport Entry** opens the entry form (name, passport,
  nationality default Bangladesh, occupation). Saving creates the
  registration in VEO's SVP-backed `registrations` table and prepares
  the candidate email from the passport number, as before. The modal
  notes the next step: the entry will pull the candidate's data from
  SVP itself, the way t2hub does (passport upload + OCR).
- **Setting** opens a settings modal: default nationality and default
  entries per page, saved in the browser and applied to the list.
- **View Info** opens the full registration details (incl. workflow
  status, Confirmation ID, created date, agent for admins).
- **OCR View** shows the OCR-extracted fields and doc states, and says
  plainly that passport image OCR upload is the next step.
- **Delete** (Failed rows only) asks for confirmation, then deletes
  the row server-side. Deleting a Success row is refused by the server.

## Data model

- Migration `drizzle/0008_svp_registration_entry_docs.sql` adds to
  `registrations`: `entry_source` (default `'OCR'`), `passport_doc_url`
  (default `''`), `picture_doc_url` (default `''`), `ocr_status`
  (default `'success'`). Journal updated (idx 7).
- `listRegistrations` returns the four new fields; new server action
  `deleteRegistration` (owner or admin, failed rows only).
- The list reads VEO's existing SVP registration storage — no new data
  source, no fake rows.

## What was removed

- The Qiwa home clone (`QiwaHomeClone`, ~1,300 lines) is gone from
  this page — it was the old design. Qiwa sign-in still lives on
  Takamol Entry (`QiwaLoginPanel`, incl. the manual-OTP fallback), so
  no login capability was lost. Its only helper,
  `saveLaborAccountLocal`, was also removed (Takamol Entry has its own
  `saveLaborAccount`).

## Verification (local only, throwaway DB)

- `bun run typecheck` clean (client + server).
- `bun run build` clean — new client bundle `main-tr45gmdn.js`
  (contains "New Passport Entry", "OCR View", "Showing", "Per page";
  no `QiwaHomeClone` string).
- Throwaway server on a temp DB: migration applied (all 4 columns
  present); created 3 registrations; `listRegistrations` returned the
  new fields (OCR / success / failed / doc urls); `deleteRegistration`
  on the failed row returned `{ok:true}`; on a success row it returned
  `Only failed entries can be deleted from the list.`; list afterwards
  showed the failed row gone.
- No live-browser visual check was possible from this task — the parent
  should re-check the page on the live site after push.

## Suggested commit message

```
Redesign SVP Registration as Takamol-style list page
```

## Not done (next steps, per the user)

- **+ New Passport Entry** pulling candidate data from SVP the way
  t2hub does (passport upload + OCR) — the modal currently saves typed
  passport data and says so.
- The rest of the SVPI registration process automation.
