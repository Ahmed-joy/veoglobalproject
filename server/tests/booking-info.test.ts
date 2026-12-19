import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  applyBookingInfoPaidEvidence,
  bookingInfoListItems,
  bookingInfoNeedsEvidenceCheck,
  bookingInfoNextPage,
  bookingInfoPaginationState,
  bookingInfoPaidReservationIds,
  bookingInfoDetailPaidEvidence,
  bookingInfoCardPaidProof,
  ticketIssuedForReservation,
  bookingPaymentStateFromPayments,
  candidateIdentityMatches,
  creditApplyMarker,
  creditApplyProvenConfirmed,
  normalizeReservationId,
  parseCreditApplyMarker,
  dedupeBookingInfoCards,
  filterConfirmedBookingInfoCards,
  localBookingProvenPaid,
  localProvenBookingInfoCard,
  mergeBookingInfoCard,
  parseBookingInfoItem,
  sortBookingInfoCards,
} from "../src/booking-info";
import {
  bookingInfoHasConfirmedBooking,
  normalizeReservationId as normalizeClientReservationId,
  parsePendingConfirmedWatch,
  bookingInfoSyncDelayed,
  bookingInfoSyncShouldPoll,
  paymentConfirmationDelayed,
  paymentConfirmationShouldPoll,
} from "../../client/src/bookingList";

describe("candidate SVP Booking Info", () => {
  test("live reservation card: all screenshot fields, search city kept", () => {
    const c = parseBookingInfoItem({
      id: 7001,
      reservation_status: "canceled",
      methodology: "in_person",
      city: "Cumilla",
      occupation: { id: 2063, name: "Offices and Facilities Cleaning Worker", occupation_key: "911203" },
      exam_session: {
        start_date_in_tc_time_zone: "2026-12-22",
        start_at_in_tc_time_zone: "2026-12-22T12:30:00",
        end_at_in_tc_time_zone: "2026-12-22T14:30:00",
        available_seats: 6,
        test_center: { name: "Cumilla Technical Training Centre", city: "Cumilla" },
      },
    });
    expect(c).toMatchObject({
      bookingNo: "7001",
      occupation: "Offices and Facilities Cleaning Worker",
      occupationCode: "911203",
      status: "Canceled",
      methodology: "Direct Assessment",
      online: false,
      testDate: "2026-12-22",
      testTime: "12:30 - 14:30",
      availableSeats: 6,
      testCenter: "Cumilla Technical Training Centre",
      city: "Cumilla",
      testResult: "No Result",
    });
  });

  test("completed failed card, centre city differs from search city", () => {
    const c = parseBookingInfoItem({
      reservation: {
        id: 7002, status: "completed", methodology_type: "in_person", city: "Cumilla",
        occupation_name: "Offices and Facilities Cleaning Worker", occupation_code: 911203,
        test_result: "failed",
        exam_session: {
          exam_date: "2026-12-13", start_time: "10:00", end_time: "12:00",
          test_center: { name: "Brahmanbaria Technical Training Centre", city: "Brahmanbaria" },
        },
      },
    });
    expect(c).toMatchObject({
      status: "Completed", testResult: "Failed", city: "Cumilla",
      testCenter: "Brahmanbaria Technical Training Centre", testTime: "10:00 - 12:00",
    });
    const sorted = sortBookingInfoCards([
      parseBookingInfoItem({ id: 1, exam_session: { exam_date: "2026-12-13" } }),
      parseBookingInfoItem({ id: 2, exam_session: { exam_date: "2026-12-22" } }),
    ]);
    expect(sorted.map((x) => x.bookingNo)).toEqual(["2", "1"]);
  });

  test("filter: confirmed + completed + cancelled keep like Qiwa dashboard, draft/pending hide", () => {
    const cards = [
      { id: 1, reservation_status: "confirmed" },
      { id: 2, reservation_status: "completed", test_result: "failed" },
      { id: 3, reservation_status: "completed", test_result: "passed" },
      { id: 4, reservation_status: "reserved", paid: true },
      { id: 5, reservation_status: "draft" },
      { id: 6, reservation_status: "pending" },
      { id: 7, reservation_status: "reserved", paid: false },
      { id: 8, reservation_status: "canceled", paid: true },
      { id: 9, reservation_status: "pending", payment_status: "successful" },
    ].map(parseBookingInfoItem);
    const kept = filterConfirmedBookingInfoCards(cards);
    // 9 = pending status but payment successful: paid dashboard
    // booking whose status has not flipped yet, so it shows.
    // 8 = Canceled on the Qiwa dashboard: visible with status,
    // not confirmed, no ticket (no Qiwa ticket evidence), no cert.
    expect(kept.map((c) => c.bookingNo)).toEqual(["1", "2", "3", "4", "8", "9"]);
    expect(kept.filter((c) => !c.cancelled).every((c) => c.confirmed && c.ticketAvailable)).toBe(true);
    expect(kept[4]).toMatchObject({
      status: "Canceled", cancelled: true, visible: true,
      confirmed: false, ticketAvailable: false, certificateAvailable: false,
    });
    expect(kept[1]?.testResult).toBe("Failed");
    expect(kept[2]?.testResult).toBe("Passed");
  });

  test("dashboard shapes: reserved+paid/ticket, final_result, credit payment show", () => {
    const cards = [
      // Live dashboard booking: status stays "reserved", paid flag set.
      { id: 11, reservation_status: "reserved", paid: true,
        occupation: { english_name: "Offices and Facilities Cleaning Worker" } },
      // Credit-paid booking: paid flag false, ticket issued.
      { id: 12, reservation_status: "reserved", paid: false, ticket: { id: 900 } },
      { id: 13, reservation_status: "booked", payment_status: "reservation_credit" },
      { id: 14, reservation_status: "scheduled", paid: "true" },
      { id: 15, reservation_status: "completed", final_result: "failed" },
      { id: 16, reservation_status: "failed", final_result: "failed" },
      { id: 17, reservation_status: "pending", ticket_id: 901 },
      // Still hidden: bare reserved draft, pending-unpaid. Cancelled
      // shows like Qiwa; ticket only with Qiwa ticket evidence.
      { id: 18, reservation_status: "reserved", paid: false },
      { id: 19, reservation_status: "pending", paid: false },
      { id: 20, reservation_status: "canceled", ticket: { id: 902 } },
      { id: 21, reservation_status: "draft", paid: true },
    ].map(parseBookingInfoItem);
    const kept = filterConfirmedBookingInfoCards(cards);
    expect(kept.map((c) => c.bookingNo)).toEqual(["11", "12", "13", "14", "15", "16", "17", "20"]);
    expect(kept[0]?.occupation).toBe("Offices and Facilities Cleaning Worker");
    expect(kept[4]?.testResult).toBe("Failed");
    expect(kept.every((c) => c.ticketAvailable)).toBe(true);
    // Cancelled + Qiwa ticket object: ticket yes, certificate never.
    expect(kept[7]).toMatchObject({
      cancelled: true, confirmed: false,
      ticketAvailable: true, certificateAvailable: false,
    });
  });


  test("new booking shapes: booked/scheduled status, credit and ticket evidence show", () => {
    const cards = [
      { id: 51, reservation_status: "booked", paid: false },
      { id: 52, reservation_status: "scheduled", paid: false },
      { id: 53, reservation_status: "reserved", paid: false, credit_used: true },
      { id: 54, reservation_status: "reserved", paid: false, reservation_credit_id: 77 },
      { id: 55, reservation_status: "reserved", paid: false, ticket: { ticket_number: "T-55" } },
      { id: 56, reservation_status: "pending", paid: false, payments: [{ payment_method: "reservation_credit", status: "credit_applied" }] },
      { id: 57, reservation_status: "reserved", paid: false, ticket: {} },
      { id: 58, reservation_status: "reserved", paid: false },
      { id: 59, reservation_status: "draft", paid: true, ticket: { id: 900 } },
    ].map(parseBookingInfoItem);
    expect(filterConfirmedBookingInfoCards(cards).map((c) => c.bookingNo))
      .toEqual(["51", "52", "53", "54", "55", "56"]);
    expect(cards.filter(bookingInfoNeedsEvidenceCheck).map((c) => c.bookingNo))
      .toEqual(["57", "58"]);
  });

  test("list wrappers and pagination: capped page size still reads later pages", () => {
    expect(bookingInfoListItems({ data: [{ id: 1 }] }).map((x) => x.id)).toEqual([1]);
    expect(bookingInfoListItems({ data: { reservations: [{ id: 2 }] } }).map((x) => x.id)).toEqual([2]);
    expect(bookingInfoListItems([{ id: 3 }]).map((x) => x.id)).toEqual([3]);
    const pagination = bookingInfoPaginationState(
      { exam_reservations: [{ id: 1 }], pagination: { count: 12, pages: 2, current: 1 } },
      1,
    );
    expect(pagination).toEqual({ count: 12, pages: 2, current: 1 });
    // Qiwa capped per_page at 10: page 1 is short but not last.
    expect(bookingInfoNextPage({
      page: 1, pageItemCount: 10, newItemCount: 10, collectedCount: 10, pagination,
    })).toBe(2);
    expect(bookingInfoNextPage({
      page: 2, pageItemCount: 2, newItemCount: 2, collectedCount: 12,
      pagination: { count: 12, pages: 2, current: 2 },
    })).toBeNull();
    // No metadata: probe next page until empty/repeat proves end.
    const noMeta = { count: null, pages: null, current: 1 };
    expect(bookingInfoNextPage({
      page: 1, pageItemCount: 1, newItemCount: 1, collectedCount: 1, pagination: noMeta,
    })).toBe(2);
    expect(bookingInfoNextPage({
      page: 2, pageItemCount: 0, newItemCount: 0, collectedCount: 1,
      pagination: { ...noMeta, current: 2 },
    })).toBeNull();
    expect(bookingInfoNextPage({
      page: 2, pageItemCount: 1, newItemCount: 0, collectedCount: 1,
      pagination: { ...noMeta, current: 2 },
    })).toBeNull();
  });

  test("payment evidence un-hides matching card only; dedupe and newest first", () => {
    const paidIds = bookingInfoPaidReservationIds({
      payments: [
        { id: 1, payable_id: 61, transaction_status: "successful" },
        { id: 2, reservation: { id: 62 }, payment_method: "reservation_credit", status: "credit_applied" },
        { id: 3, reservation_id: 63, transaction_status: "pending" },
      ],
    });
    expect([...paidIds].sort()).toEqual(["61", "62"]);
    const reserved = parseBookingInfoItem({ id: 61, reservation_status: "reserved", paid: false });
    expect(reserved.confirmed).toBe(false);
    expect(applyBookingInfoPaidEvidence(reserved)).toMatchObject({
      paid: true, confirmed: true, ticketAvailable: true,
    });
    const cancelled = parseBookingInfoItem({ id: 62, reservation_status: "canceled", paid: false });
    expect(cancelled).toMatchObject({ cancelled: true, visible: true, confirmed: false });
    expect(applyBookingInfoPaidEvidence(cancelled).confirmed).toBe(false);
    expect(applyBookingInfoPaidEvidence(cancelled).visible).toBe(true);
    // Merge: cancelled copy wins over stale confirmed copy; ticket
    // only from the cancelled copy's own Qiwa ticket evidence.
    const staleConfirmed = parseBookingInfoItem({ id: 63, reservation_status: "confirmed" });
    const nowCancelled = parseBookingInfoItem({ id: 63, reservation_status: "canceled" });
    expect(mergeBookingInfoCard(staleConfirmed, nowCancelled)).toMatchObject({
      status: "Canceled", cancelled: true, confirmed: false,
      visible: true, ticketAvailable: false, certificateAvailable: false,
    });
    const cancelledWithTicket = parseBookingInfoItem({
      id: 63, reservation_status: "cancelled", final_result: "passed", ticket: { id: 963 },
    });
    expect(mergeBookingInfoCard(staleConfirmed, cancelledWithTicket)).toMatchObject({
      cancelled: true, confirmed: false,
      ticketAvailable: true, certificateAvailable: false,
    });

    const deduped = dedupeBookingInfoCards([
      parseBookingInfoItem({ id: 70, reservation_status: "reserved", paid: false }),
      parseBookingInfoItem({ id: 70, reservation_status: "reserved", paid: false, ticket: { id: 970 } }),
      parseBookingInfoItem({ id: 71, reservation_status: "completed", final_result: "failed", exam_session: { exam_date: "2026-12-06" } }),
      parseBookingInfoItem({ id: 72, reservation_status: "booked", exam_session: { exam_date: "2026-12-05" } }),
    ]);
    expect(deduped).toHaveLength(3);
    expect(sortBookingInfoCards(filterConfirmedBookingInfoCards(deduped)).map((c) => c.bookingNo))
      .toEqual(["72", "71", "70"]);
  });

  test("centre/city shapes: empty session centre never hides reservation centre", () => {
    // Screenshot shape: completed/failed, date/time/result present,
    // exam_session.test_center empty or city-only, real centre on
    // the reservation (zip reads res.test_center first).
    const a = parseBookingInfoItem({
      id: 31, reservation_status: "completed", final_result: "failed",
      occupation: { english_name: "Load and Unload Worker", occupation_key: "933301" },
      test_center: { name: "Bangladesh German TTC", city: "Dhaka" },
      exam_session: { test_date: "2026-12-06", test_time: "10:00", test_center: {} },
    });
    expect(a.testCenter).toBe("Bangladesh German TTC");
    expect(a.city).toBe("Dhaka");
    expect(a.certificateAvailable).toBe(false);
    expect(a.ticketAvailable).toBe(true);

    const b = parseBookingInfoItem({
      id: 32, reservation_status: "completed", final_result: "passed",
      exam_session: {
        test_date: "2026-12-06",
        test_center: { city: { name: "Cumilla" } },
      },
      test_centre: { english_name: "Cumilla Technical Training Centre", address: { locality: "Kotbari" } },
    });
    expect(b.testCenter).toBe("Cumilla Technical Training Centre");
    expect(b.city).toBe("Cumilla");
    expect(b.certificateAvailable).toBe(true);

    // Localized / string / flat / site shapes.
    const c = parseBookingInfoItem({
      id: 33, reservation_status: "reserved", paid: true,
      exam_session: { test_date: "2026-12-20", site_name: "Noakhali Technical Training Centre", site_city: "Cumilla" },
    });
    expect(c.testCenter).toBe("Noakhali Technical Training Centre");
    expect(c.city).toBe("Cumilla");
    const d = parseBookingInfoItem({
      id: 34, reservation_status: "completed", final_result: "failed",
      test_center: "Unknown",
      exam_session: { test_date: "2026-12-06", test_center: { name: { en: "Barishal TTC" }, city: "Barishal" } },
    });
    expect(d.testCenter).toBe("Barishal TTC");
    expect(d.city).toBe("Barishal");
    // No centre anywhere: honest null, never invented.
    const e = parseBookingInfoItem({
      id: 35, reservation_status: "completed", final_result: "failed",
      exam_session: { test_date: "2026-12-06", test_time: "10:00" },
    });
    expect(e.testCenter).toBeNull();
    expect(e.city).toBeNull();
  });

  test("merge: detail/ticket fills missing centre/city, list values win", () => {
    const base = parseBookingInfoItem({
      id: 41, reservation_status: "completed", final_result: "failed",
      exam_session: { test_date: "2026-12-06", test_time: "10:00" },
    });
    const detail = parseBookingInfoItem({
      reservation: {
        id: 41, reservation_status: "completed", final_result: "failed", city: "Dhaka",
        exam_session: { test_date: "2026-12-06", test_center: { name: "Bangladesh German TTC", city: "Dhaka" } },
      },
    });
    const merged = mergeBookingInfoCard(base, detail);
    expect(merged.testCenter).toBe("Bangladesh German TTC");
    expect(merged.city).toBe("Dhaka");
    expect(merged.testResult).toBe("Failed");
    expect(merged.certificateAvailable).toBe(false);
    expect(merged.ticketAvailable).toBe(true);
    // Passed merge turns certificate on; failed never does.
    const passed = mergeBookingInfoCard(
      parseBookingInfoItem({ id: 42, reservation_status: "completed" }),
      parseBookingInfoItem({ id: 42, reservation_status: "completed", final_result: "passed" }),
    );
    expect(passed.certificateAvailable).toBe(true);
  });

  test("wiring: Booking click info first, New Appointment booking, Back to Entries", () => {
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    expect(act).toContain("paccoCandidateBookingInfo");
    expect(act).toContain("fetchBookingInfoReservations(cred.token as string)");
    expect(act).toContain("bookingInfoPaidReservationIds(payments.data)");
    expect(act).toContain("bookingInfoNeedsEvidenceCheck");
    expect(app).toContain("SVP Booking Info");
    expect(app).toContain("New Appointment");
    expect(app).toContain("Credits:");
    expect(app).toContain("Back to Entries");
    expect(act).toContain("filterConfirmedBookingInfoCards");
    expect(act).toContain("paccoCandidateBookingTicket");
    expect(act).toContain("paccoCandidateBookingCertificate");
    expect(act).toContain("mergeBookingInfoCard(c, parseBookingInfoItem(detail))");
    expect(act).toContain("/individual_labor_space/tickets?reservation_id=");
    expect(act).toContain("/individual_labor_space/certificates/");
    expect(app).toContain("Download Certificate");
    expect(app).toContain("certificateAvailable");
    expect(act).not.toContain("VEO te save kora booking gula dekhano hocche");
    expect(app).not.toContain("Manual entry — the SVP server does not know");
    expect(app).toContain("Download Ticket");
    expect(app).toContain("ticketAvailable");
    expect(app).toContain("setBookingInfoOpen(true)");
    expect(app).toContain("onNewAppointment={() => { void (async () => { if (!(await balanceGate.check(");
    expect(app).toContain("setConfirmedBooking(null); setBookingInfoOpen(false); setBookingOpen(true);");
    for (const label of ["Occupation Code", "Booking Status", "Methodology", "Available Seats", "Test Center", "Test Result"])
      expect(app).toContain(label);
  });
});

describe("post-confirm Booking Info sync", () => {
  const oldCard = { bookingNo: "111", confirmed: true, ticketAvailable: true };
  const newCard = { bookingNo: "222", confirmed: true, ticketAvailable: true };

  test("exact reservation must appear with ticket; old booking does not satisfy", () => {
    expect(bookingInfoHasConfirmedBooking([oldCard], "222")).toBe(false);
    expect(bookingInfoHasConfirmedBooking([oldCard, newCard], "222")).toBe(true);
    expect(
      bookingInfoHasConfirmedBooking(
        [{ bookingNo: "222", confirmed: true, ticketAvailable: false }],
        "222",
      ),
    ).toBe(false);
    expect(bookingInfoHasConfirmedBooking([], "222")).toBe(false);
    expect(bookingInfoHasConfirmedBooking(undefined, null)).toBe(false);
    expect(bookingInfoHasConfirmedBooking([oldCard], null)).toBe(true);
  });

  test("polls bounded, then honest delayed state; stops once found", () => {
    const startedAt = 1_000_000;
    expect(bookingInfoSyncShouldPoll({ bookings: [oldCard], reservationId: "222", startedAt, now: startedAt + 3_000 })).toBe(true);
    expect(bookingInfoSyncDelayed({ bookings: [oldCard], reservationId: "222", startedAt, now: startedAt + 3_000 })).toBe(false);
    expect(bookingInfoSyncShouldPoll({ bookings: [oldCard], reservationId: "222", startedAt, now: startedAt + 60_000 })).toBe(true);
    expect(bookingInfoSyncDelayed({ bookings: [oldCard], reservationId: "222", startedAt, now: startedAt + 60_000 })).toBe(false);
    expect(bookingInfoSyncShouldPoll({ bookings: [oldCard], reservationId: "222", startedAt, now: startedAt + 180_000 })).toBe(false);
    expect(bookingInfoSyncDelayed({ bookings: [oldCard], reservationId: "222", startedAt, now: startedAt + 180_000 })).toBe(true);
    expect(bookingInfoSyncShouldPoll({ bookings: [newCard], reservationId: "222", startedAt, now: startedAt + 3_000 })).toBe(false);
    expect(bookingInfoSyncDelayed({ bookings: [newCard], reservationId: "222", startedAt, now: startedAt + 90_000 })).toBe(false);
  });

  test("wiring: confirm paths navigate to Booking Info and poll dashboard", () => {
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain("openConfirmedBookingInfo");
    expect(app).toContain("bookingInfoHasConfirmedBooking");
    expect(app).toContain("BOOKING_INFO_SYNC_INTERVAL_MS");
    expect(app).toContain("Qiwa dashboard theke ticket data load hocche");
    expect(app).toContain("Fake booking dekhano hocche na");
    expect(app).toContain("confirmedTarget"); // confirm lands on Exam Booking Booking Info
  });
});

describe("payment confirmation lag (confirmed booking must return)", () => {
  test("payment state scans every attempt; paid wins over pending/failed", () => {
    const state = bookingPaymentStateFromPayments({
      payments: [
        { id: 1, payable_id: 6612051, transaction_status: "pending" },
        { id: 2, payable_id: 6612051, transaction_status: "failed" },
        { id: 3, reservation: { id: 6612051 }, transaction_status: "successful", amount: 85 },
        { id: 4, payable_id: 999, transaction_status: "successful" },
      ],
    }, "6612051");
    expect(state).toMatchObject({ state: "paid", found: true, paymentId: "3", amount: 85 });
    expect(bookingPaymentStateFromPayments({
      payments: [{ payable_id: 7, payment_method: "reservation_credit", status: "credit_applied" }],
    }, "7").state).toBe("paid");
    expect(bookingPaymentStateFromPayments({
      payments: [{ payable_id: 7, transaction_status: "pending" }],
    }, "7").state).toBe("pending");
  });

  test("detail booked/ticket evidence counts, bare reserved/cancelled does not", () => {
    // Booked/scheduled STATUS alone is not payment proof
    // (free-booking bug 2026-12-19); paid/ticket/result is.
    expect(bookingInfoDetailPaidEvidence({ id: 8, reservation_status: "booked", paid: false })).toBe(false);
    expect(bookingInfoDetailPaidEvidence({ id: 8, reservation_status: "scheduled", paid: false })).toBe(false);
    expect(bookingInfoDetailPaidEvidence({ id: 8, reservation_status: "booked", paid: true })).toBe(true);
    expect(bookingInfoDetailPaidEvidence({ id: 8, reservation_status: "reserved", paid: false, ticket: { id: 80 } })).toBe(true);
    expect(bookingInfoDetailPaidEvidence({ id: 8, reservation_status: "reserved", paid: false })).toBe(false);
    expect(bookingInfoDetailPaidEvidence({ id: 8, reservation_status: "canceled", paid: true, ticket: { id: 80 } })).toBe(false);
  });

  test("poll pending/unknown bounded, stop paid/failed, honest delayed", () => {
    const startedAt = 2_000_000;
    expect(paymentConfirmationShouldPoll({ state: "pending", startedAt, now: startedAt + 5_000 })).toBe(true);
    expect(paymentConfirmationShouldPoll({ state: "unknown", startedAt, now: startedAt + 5_000 })).toBe(true);
    expect(paymentConfirmationShouldPoll({ state: "paid", startedAt, now: startedAt + 5_000 })).toBe(false);
    expect(paymentConfirmationShouldPoll({ state: "failed", startedAt, now: startedAt + 5_000 })).toBe(false);
    expect(paymentConfirmationDelayed({ state: "pending", startedAt, now: startedAt + 180_000 })).toBe(true);
    expect(paymentConfirmationDelayed({ state: "paid", startedAt, now: startedAt + 180_000 })).toBe(false);
  });

  test("wiring: watcher + exact expected Booking Info fetch on all confirm paths", () => {
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    expect(app).toContain("startPaymentWatch");
    expect(app).toContain("paymentConfirmationShouldPoll");
    expect(app).toContain("credentialId === confirmedBooking.credentialId ? confirmedBooking.reservationId : null");
    expect(app).toContain('kind: "credit"'); // credit watch inside Exam Booking
    expect(app).toContain("Abar try koro");
    expect(act).toContain("expectedReservationId: z.string()");
    expect(act).toContain("bookingPaymentStateFromPayments(r.data, reservationId)");
    expect(act).toContain("normalizeReservationId(args.expectedReservationId)");
    expect(act).not.toContain("localCard.ticketAvailable = false");
  });
});

describe("local-row reconciliation (confirmed but no deduction/card, 2026-12-19)", () => {
  const row = {
    bookingId: "6612051",
    occupation: "2061",
    city: "Dhaka",
    availableDate: "2026-12-31",
    examTime: "2026-12-31T15:00:00",
    availableSeats: 2,
    testCenterName: "Arkan Al-Taameer Dhaka",
    testCenterAddress: "Khilkhet, Dhaka",
    testCenterCity: "Dhaka",
  };

  test("proven local row shows exact card + Download Ticket while Qiwa list lags", () => {
    const now = Date.now();
    const card = localProvenBookingInfoCard({ ...row, updatedAt: now }, now);
    expect(card).toMatchObject({
      bookingNo: "6612051",
      status: "Confirmed",
      paid: true,
      confirmed: true,
      visible: true,
      ticketAvailable: true,
      testDate: "2026-12-31",
      testCenter: "Arkan Al-Taameer Dhaka",
      city: "Dhaka",
      availableSeats: 2,
    });
    // Exact-card sync is satisfied by the reconciled card.
    expect(bookingInfoHasConfirmedBooking([card], "6612051")).toBe(true);
    // Stale seat count never poses as live (seat freshness).
    const stale = localProvenBookingInfoCard(
      { ...row, updatedAt: now - 31 * 60 * 1000 },
      now,
    );
    expect(stale.availableSeats).toBeNull();
    expect(stale.ticketAvailable).toBe(true);
  });

  test("proof rules: pending+live paid proves; bare pending/cancelled/draft never", () => {
    // Disabled AppPayment stranded the watcher; local row stayed
    // pending while Qiwa confirmed — live state proof reconciles.
    expect(localBookingProvenPaid({
      localPaymentStatus: "pending", card: null, livePaymentState: "paid",
    })).toBe(true);
    expect(localBookingProvenPaid({
      localPaymentStatus: "pending", card: null, livePaymentState: "pending",
    })).toBe(false);
    expect(localBookingProvenPaid({
      localPaymentStatus: "pending", card: null, livePaymentState: null,
    })).toBe(false);
    expect(localBookingProvenPaid({ localPaymentStatus: "paid", card: null })).toBe(true);
    expect(localBookingProvenPaid({
      localPaymentStatus: "paid",
      card: { confirmed: false, paid: true, cancelled: true },
    })).toBe(false);
    // Reveal-checkout draft paid before Reserve adoption.
    expect(localBookingProvenPaid({
      localPaymentStatus: "draft", card: null, livePaymentState: "paid",
    })).toBe(true);
    expect(localBookingProvenPaid({
      localPaymentStatus: "draft", card: null, livePaymentState: "pending",
    })).toBe(false);
    expect(localBookingProvenPaid({
      localPaymentStatus: "cancelled", card: null, livePaymentState: "paid",
    })).toBe(false);
  });

  test("wiring: Booking Info reconciles local rows, charges once, list failure keeps cards", () => {
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    const info = act.slice(
      act.indexOf("paccoCandidateBookingInfo: defineAction"),
      act.indexOf("paccoCandidateBookingTicket: defineAction"),
    );
    expect(info).toContain("Local-row reconciliation");
    expect(info).toContain('inArray(schema.examBookings.paymentStatus, ["paid", "pending", "draft"])');
    expect(info).toContain("candidateIdentityMatches(c, cred)");
    expect(info).toContain("r.credentialId === null");
    expect(info).toContain("identityExact");
    expect(info).toContain("ownerRow?.occupation");
    expect(info).toContain("localBookingProvenPaid({");
    expect(info).toContain("localProvenBookingInfoCard({");
    expect(info).toContain("await chargeBookingBalance(");
    expect(info).toContain("bookingFlowOf(row)");
    // Manual Booking Info open (no expected id) reconciles too:
    // local rows are read unconditionally, not inside expected if.
    expect(info.indexOf("const localRowsRaw")).toBeLessThan(
      info.indexOf("if (\n        expectedReservationId &&"),
    );
    // Qiwa list failure must not blank reconciled cards.
    expect(info).not.toContain("cards = [];");
    // Detail wrapper omitting id keeps the exact card.
    expect(info).toContain("if (!detailCard.bookingNo) detailCard.bookingNo = reservationId;");
  });

  test("id variants + candidate identity mismatch reconcile", () => {
    expect(normalizeReservationId("06612051")).toBe("6612051");
    expect(normalizeReservationId("6612051.0")).toBe("6612051");
    expect(normalizeClientReservationId(" 0661-2051 ")).toBe("6612051");
    expect(parseBookingInfoItem({ id: "06612051", reservation_status: "reserved", paid: true }).bookingNo)
      .toBe("6612051");
    expect(bookingPaymentStateFromPayments(
      { payments: [{ payable_id: "06612051", transaction_status: "successful" }] },
      "6612051",
    ).state).toBe("paid");
    expect([...bookingInfoPaidReservationIds(
      { payments: [{ reservation_id: "6612051.0", status: "paid" }] },
    )]).toEqual(["6612051"]);
    expect(bookingInfoHasConfirmedBooking(
      [{ bookingNo: "06612051", confirmed: true, ticketAvailable: true }],
      "6612051",
    )).toBe(true);
    // Deleted/recreated candidate: new credential id, same identity.
    expect(candidateIdentityMatches(
      { email: "Candidate@Yopmail.com", passportNo: "" },
      { email: "candidate@yopmail.com", passportNo: "A123" },
    )).toBe(true);
    expect(candidateIdentityMatches(
      { email: "old@yopmail.com", passportNo: "a-123 456" },
      { email: "new@yopmail.com", passportNo: "A123456" },
    )).toBe(true);
    expect(candidateIdentityMatches(
      { email: "a@yopmail.com", passportNo: "A1" },
      { email: "b@yopmail.com", passportNo: "B2" },
    )).toBe(false);
  });

  test("wiring: ticket detail lag falls back to payment proof + tickets list", () => {
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    const ticket = act.slice(
      act.indexOf("paccoCandidateBookingTicket: defineAction"),
      act.indexOf("paccoCandidateBookingCertificate: defineAction"),
    );
    expect(ticket).toContain("Detail lag/failure after payment");
    expect(ticket).toContain("candidateIdentityMatches(c, cred)");
    expect(ticket).not.toContain('throw new Error("Booking not found on Qiwa');
    expect(act).toContain("Detail can lag/fail right after payment");
  });

  test("pending watch survives navigation/reload and redirects on paid", () => {
    expect(parsePendingConfirmedWatch(JSON.stringify({
      bookingId: 9, credentialId: 3, reservationId: "06612051", startedAt: 123,
    }))).toEqual({ bookingId: 9, credentialId: 3, reservationId: "6612051", startedAt: 123 });
    expect(parsePendingConfirmedWatch("bad")).toBeNull();
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain("savePendingConfirmedWatch(next)");
    expect(app).toContain("Resume a payment/credit watch after menu navigation/reload");
    expect(app).toContain("void checkPayment(stored.bookingId, stored.kind)");
    expect(app).toContain("Cross-page payment/credit confirm always lands here");
  });

  test("credit used = booking done: accepted + credits 0 + centre proves, pending payment row does not block", () => {
    // Exact live scenario: Qiwa accepted credit, credits left 0,
    // centre verified, payments list still pending, Booking Info
    // empty. Proof must confirm for redirect/card/ticket/balance.
    expect(creditApplyProvenConfirmed({
      accepted: true, creditsBefore: 1, creditsAfter: 0,
      reservationId: "6618696",
      centreName: "Cumilla Technical Training Centre",
    })).toBe(true);
    expect(creditApplyProvenConfirmed({
      accepted: true, creditsBefore: null, creditsAfter: 0,
      reservationId: "6618696",
      centreName: "Cumilla Technical Training Centre",
    })).toBe(true);
    // Not consumed / no centre / not accepted / cancelled: no proof.
    expect(creditApplyProvenConfirmed({
      accepted: true, creditsBefore: 1, creditsAfter: 1,
      reservationId: "6618696", centreName: "Cumilla Technical Training Centre",
    })).toBe(false);
    expect(creditApplyProvenConfirmed({
      accepted: true, creditsBefore: 1, creditsAfter: 0,
      reservationId: "6618696", centreName: null,
    })).toBe(false);
    expect(creditApplyProvenConfirmed({
      accepted: false, creditsBefore: 1, creditsAfter: 0,
      reservationId: "6618696", centreName: "Cumilla Technical Training Centre",
    })).toBe(false);
    expect(creditApplyProvenConfirmed({
      accepted: true, creditsBefore: 1, creditsAfter: 0,
      reservationId: "6618696", centreName: "Cumilla Technical Training Centre",
      cancelled: true,
    })).toBe(false);
    // Durable marker round-trips for reload reconciliation.
    const marker = parseCreditApplyMarker(creditApplyMarker({
      state: "accepted", creditsBefore: 1, creditsAfter: 0,
      occupationId: "2063", centreName: "Cumilla Technical Training Centre", at: 123,
    }));
    expect(marker).toMatchObject({ state: "accepted", creditsBefore: 1, creditsAfter: 0 });
    expect(parseCreditApplyMarker("ordinary notes")).toBeNull();
    expect(localBookingProvenPaid({
      localPaymentStatus: "pending", livePaymentState: "pending", creditProof: true,
    })).toBe(true);
    // Wiring: credit apply, watcher, Booking Info and ticket all
    // use the same proof; client credit watch identifies itself.
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    expect(act).toContain("Credit used — booking confirmed");
    expect(act).toContain("paccoCreditProofForRow");
    expect(act).toContain("creditAccepted: z.boolean().optional()");
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain('kind: "credit"');
    expect(app).toContain("creditAccepted: kind === \"credit\"");
    expect(parsePendingConfirmedWatch(JSON.stringify({
      bookingId: 9, credentialId: 3, reservationId: "6618696", startedAt: 123, kind: "credit",
    }))?.kind).toBe("credit");
  });

  test("wiring: payment watcher starts before Only AppPayment gate", () => {
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    const openPayment = app.slice(
      app.indexOf("async function openPayment("),
      app.indexOf("const checkPayment"),
    );
    expect(openPayment.indexOf("startPaymentWatch({")).toBeGreaterThan(-1);
    expect(openPayment.indexOf("startPaymentWatch({")).toBeLessThan(
      openPayment.indexOf('checkService("only-apppayment")'),
    );
    // Credit-apply errors also keep a status watch.
    expect(app).toContain("Qiwa may have accepted the credit before the error/timeout");
  });
});

describe("free booking automatic (2026-12-19): no proof, no confirm", () => {
  test("old/other/no-reservation ticket never proves a new unpaid booking", () => {
    // Session Load probe draft adopted -> watcher polls tickets:
    // candidate's older ticket (or unfiltered list item without a
    // reservation id) must not confirm the new booking free.
    expect(ticketIssuedForReservation([{ id: 900 }], "6618696")).toBe(false);
    expect(ticketIssuedForReservation(
      [{ id: 900, reservation_id: 6201017 }], "6618696",
    )).toBe(false);
    expect(ticketIssuedForReservation(
      [{ id: 900, reservation: { id: 6201017 } }, { id: 901 }],
      "6618696",
    )).toBe(false);
    expect(ticketIssuedForReservation(
      [{ id: 902, reservation_id: "06618696", status: "issued" }],
      "6618696",
    )).toBe(true);
    expect(ticketIssuedForReservation(
      [{ id: 902, reservation_id: 6618696, status: "pending" }],
      "6618696",
    )).toBe(false);
  });

  test("credit method/status-name/checkout row is not payment proof", () => {
    for (const payment of [
      { payable_id: 7, payment_method: "reservation_credit" },
      { payable_id: 7, payment_method: "credit", status: "" },
      { payable_id: 7, payment_status: "reservation_credit" },
      { payable_id: 7, payment_status: "credit" },
      { payable_id: 7, transaction_status: "pending", reservation: { id: 7, status: "scheduled" } },
      { payable_id: 7, transaction_status: "pending", reservation: { id: 7, status: "booked" } },
    ]) {
      expect(bookingPaymentStateFromPayments({ payments: [payment] }, "7").state)
        .not.toBe("paid");
      expect(bookingInfoPaidReservationIds({ payments: [payment] }).has("7"))
        .toBe(false);
    }
    // Real card/credit success still proves.
    expect(bookingPaymentStateFromPayments(
      { payments: [{ payable_id: 7, transaction_status: "successful" }] }, "7",
    ).state).toBe("paid");
    expect(bookingPaymentStateFromPayments(
      { payments: [{ payable_id: 7, payment_method: "reservation_credit", status: "credit_applied" }] }, "7",
    ).state).toBe("paid");
    const card = parseBookingInfoItem({
      id: 7, reservation_status: "reserved", paid: false,
      payments: [{ payment_method: "reservation_credit" }],
    });
    expect(card.paid).toBe(false);
    expect(bookingInfoCardPaidProof(card)).toBe(false);
  });

  test("zero-credit account: started/hint credit watch cannot confirm free", () => {
    const centre = "Cumilla Technical Training Centre";
    // Known 0 -> 0 consumed nothing, even if "accepted" claimed.
    expect(creditApplyProvenConfirmed({
      accepted: true, creditsBefore: 0, creditsAfter: 0,
      reservationId: "6618696", centreName: centre,
    })).toBe(false);
    // Real drop proves; accepted call ending 0 with unreadable
    // pre-balance proves; no drop does not.
    expect(creditApplyProvenConfirmed({
      accepted: true, creditsBefore: 2, creditsAfter: 1,
      reservationId: "6618696", centreName: centre,
    })).toBe(true);
    expect(creditApplyProvenConfirmed({
      accepted: true, creditsBefore: null, creditsAfter: 0,
      reservationId: "6618696", centreName: centre,
    })).toBe(true);
    expect(creditApplyProvenConfirmed({
      accepted: true, creditsBefore: 1, creditsAfter: 1,
      reservationId: "6618696", centreName: centre,
    })).toBe(false);
    // Wiring: client hint / started marker is not acceptance.
    const act = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    expect(act).toContain('const accepted = marker?.state === "accepted";');
    expect(act).not.toContain("marker?.state === \"started\" ||\n    Boolean(opts.creditAcceptedHint)");
    expect(act).toContain("ticketIssuedForReservation(items, reservationId)");
    expect(act).toContain("return rid === wanted;");
  });

  test("booked/scheduled card alone does not mark local row paid", () => {
    const card = parseBookingInfoItem({
      id: 6618696, reservation_status: "scheduled", paid: false,
    });
    expect(card.confirmed).toBe(true); // dashboard display parity
    expect(localBookingProvenPaid({
      localPaymentStatus: "pending", card, livePaymentState: "pending",
    })).toBe(false);
    const paidCard = parseBookingInfoItem({
      id: 6618696, reservation_status: "reserved", paid: false, ticket: { id: 42 },
    });
    expect(localBookingProvenPaid({
      localPaymentStatus: "pending", card: paidCard, livePaymentState: "pending",
    })).toBe(true);
  });
});
