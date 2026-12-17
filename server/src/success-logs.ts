export const PAYMENT_SUCCESS_LOG_ACTION = "Payment success — slip ready";

export type SuccessLogRow = { action: string; detail: string };

export function isPaymentSuccessLog(row: SuccessLogRow): boolean {
  if (row.action === PAYMENT_SUCCESS_LOG_ACTION) return true;
  const detail = row.detail.toLowerCase();
  return (
    detail.includes("payment confirmed for qiwa reservation") ||
    detail.includes("payment verified paid")
  );
}

export function paymentSuccessLogDetail(input: {
  candidateName?: string | null;
  occupationName?: string | null;
  centreName?: string | null;
  centreCity?: string | null;
  date?: string | null;
  reservationId?: string | null;
}): string {
  const parts = [
    input.candidateName?.trim(),
    input.occupationName?.trim(),
    input.centreName?.trim()
      ? `${input.centreName.trim()}${input.centreCity?.trim() ? `, ${input.centreCity.trim()}` : ""}`
      : null,
    input.date?.trim(),
    input.reservationId?.trim()
      ? `Qiwa reservation ${input.reservationId.trim()}`
      : null,
  ].filter(Boolean);
  return `${parts.join(" · ")}${parts.length ? " · " : ""}Slip available in Exam Booking.`;
}
