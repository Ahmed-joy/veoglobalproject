import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  candidateTicketFilename,
  filenameFromContentDisposition,
  isGenericTicketFilename,
  qiwaTicketFilename,
  sanitizePdfFilename,
  ticketTitleFromObject,
} from "../src/ticket-filename";

describe("Qiwa ticket filename/title", () => {
  test("Content-Disposition filename wins, RFC 5987 decoded", () => {
    expect(
      filenameFromContentDisposition(
        'attachment; filename="Test Ticket 6612051.pdf"',
      ),
    ).toBe("Test Ticket 6612051.pdf");
    expect(
      filenameFromContentDisposition(
        "attachment; filename*=UTF-8''Test%20Ticket%206612051.pdf",
      ),
    ).toBe("Test Ticket 6612051.pdf");
    expect(filenameFromContentDisposition("attachment")).toBeNull();
    expect(filenameFromContentDisposition(null)).toBeNull();
  });

  test("ticket object file/title fields, .pdf appended", () => {
    expect(ticketTitleFromObject({ file_name: "qiwa-slip-9.pdf" })).toBe(
      "qiwa-slip-9.pdf",
    );
    expect(ticketTitleFromObject({ title: "Test Ticket" })).toBe(
      "Test Ticket.pdf",
    );
    expect(ticketTitleFromObject({ id: 9 })).toBeNull();
    expect(ticketTitleFromObject(null)).toBeNull();
  });

  test("priority: header > ticket object > fallback; sanitized", () => {
    expect(
      qiwaTicketFilename({
        contentDisposition: 'attachment; filename="Qiwa Title.pdf"',
        ticketObjects: [{ title: "Other" }],
        reservationId: "6612051",
      }),
    ).toBe("Qiwa Title.pdf");
    expect(
      qiwaTicketFilename({
        contentDisposition: null,
        ticketObjects: [{ id: 1 }, { name: "Test Ticket 6612051" }],
        reservationId: "6612051",
      }),
    ).toBe("Test Ticket 6612051.pdf");
    expect(qiwaTicketFilename({ reservationId: "6612051" })).toBe(
      "ticket_6612051.pdf",
    );
    // Path traversal / control chars never survive.
    expect(sanitizePdfFilename("../../etc/passwd")).toBe("passwd.pdf");
    expect(sanitizePdfFilename("a/b\\c.pdf")).toBe("c.pdf");
    expect(sanitizePdfFilename("...")).toBeNull();
    expect(sanitizePdfFilename("")).toBeNull();
  });

  test("generic ticket.pdf loses to Name_Passport.pdf", () => {
    expect(isGenericTicketFilename("ticket.pdf", "6612051")).toBe(true);
    expect(isGenericTicketFilename("ticket_6612051.pdf", "6612051")).toBe(true);
    expect(isGenericTicketFilename("MD_Test_A1234567.pdf", "6612051")).toBe(false);
    expect(candidateTicketFilename("MD Test  Candidate", "A1234567")).toBe(
      "MD_Test_Candidate_A1234567.pdf",
    );
    expect(
      qiwaTicketFilename({
        contentDisposition: 'attachment; filename="ticket.pdf"',
        ticketObjects: [{ title: "ticket" }],
        reservationId: "6612051",
        candidateName: "MD Test Candidate",
        passportNumber: "A1234567",
      }),
    ).toBe("MD_Test_Candidate_A1234567.pdf");
    expect(
      qiwaTicketFilename({
        contentDisposition: 'attachment; filename="ticket_6612051.pdf"',
        reservationId: "6612051",
        candidateName: "MD Test Candidate",
        passportNumber: "A1234567",
      }),
    ).toBe("MD_Test_Candidate_A1234567.pdf");
    // A real upstream title still wins over constructed identity.
    expect(
      qiwaTicketFilename({
        contentDisposition: 'attachment; filename="Qiwa Original.pdf"',
        reservationId: "6612051",
        candidateName: "MD Test Candidate",
        passportNumber: "A1234567",
      }),
    ).toBe("Qiwa Original.pdf");
  });

  test("wiring: binary read keeps header, ticket PDF uses Qiwa title", () => {
    const act = readFileSync(
      new URL("../src/actions.ts", import.meta.url),
      "utf8",
    );
    expect(act).toContain('res.headers.get("content-disposition")');
    expect(act).toContain("qiwaTicketFilename({");
    expect(act).toContain("contentDisposition: pdf.contentDisposition");
    expect(act).toContain("paccObj(root.labor)");
    expect(act).toContain("labor.full_name");
    expect(act).toContain("labor.passport_number");
    expect(act).toContain("fallbackCandidate?.passportNo");
    expect(act).toContain("paccoTicketPdf(cred.token as string, args.reservationId, cred)");
    expect(act).toContain("paccoTicketPdf(cred.token, remoteId, cred)");
    expect(act).not.toContain("filename: `ticket_${reservationId}.pdf`");
  });
});
