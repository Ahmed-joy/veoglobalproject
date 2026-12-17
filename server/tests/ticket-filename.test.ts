import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  filenameFromContentDisposition,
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

  test("wiring: binary read keeps header, ticket PDF uses Qiwa title", () => {
    const act = readFileSync(
      new URL("../src/actions.ts", import.meta.url),
      "utf8",
    );
    expect(act).toContain('res.headers.get("content-disposition")');
    expect(act).toContain("qiwaTicketFilename({");
    expect(act).toContain("contentDisposition: pdf.contentDisposition");
    expect(act).not.toContain("filename: `ticket_${reservationId}.pdf`");
  });
});
