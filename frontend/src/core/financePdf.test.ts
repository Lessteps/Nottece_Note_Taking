import * as zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { detectPdfMagic, extractPdfText } from "./financePdf";

function makePdf(contentStream: string, compress = false): Buffer {
  const payload = compress ? zlib.deflateSync(Buffer.from(contentStream, "latin1")) : Buffer.from(contentStream, "latin1");
  const dict = compress
    ? `<< /Length ${payload.length} /Filter /FlateDecode >>`
    : `<< /Length ${payload.length} >>`;
  return Buffer.concat([
    Buffer.from(`%PDF-1.4\n1 0 obj\n${dict}\nstream\n`, "latin1"),
    payload,
    Buffer.from("\nendstream\nendobj\n%%EOF\n", "latin1"),
  ]);
}

describe("financePdf (zero-dep header check and bounded text extractor)", () => {
  it("detects PDF magic bytes strictly", () => {
    expect(detectPdfMagic(Buffer.from("%PDF-1.7\n"))).toBe(true);
    expect(detectPdfMagic(Buffer.from("not a pdf"))).toBe(false);
    expect(detectPdfMagic(Buffer.from("%PD"))).toBe(false);
  });

  it("extracts text from uncompressed PDF streams with Tj, TJ, and escaped parens", () => {
    const pdf = makePdf(
      "BT\n/F1 12 Tf\n(Supermercado Central \\(Suc. 2\\)) Tj\nT*\n[(Total:) -200 ($45.90)] TJ\nET",
      false,
    );
    const text = extractPdfText(pdf);
    expect(text).toContain("Supermercado Central (Suc. 2)");
    expect(text).toContain("Total: $45.90");
  });

  it("extracts text from FlateDecode compressed streams and UTF-16BE hex strings", () => {
    const utf16 = Buffer.from("Factura Electronica", "utf16le");
    // Swap bytes to UTF-16BE
    const be = Buffer.alloc(utf16.length);
    for (let i = 0; i + 1 < utf16.length; i += 2) {
      be[i] = utf16[i + 1]!;
      be[i + 1] = utf16[i]!;
    }
    const hex = `FEFF${be.toString("hex").toUpperCase()}`;
    const pdf = makePdf(`BT\n<${hex}> Tj\nT*\n(Monto 125.00 USD) Tj\nET`, true);
    const text = extractPdfText(pdf);
    expect(text).toContain("Factura Electronica");
    expect(text).toContain("Monto 125.00 USD");
  });

  it("returns empty string for non-PDF buffers and image-only PDFs", () => {
    expect(extractPdfText(Buffer.from("hello world"))).toBe("");
    const emptyPdf = makePdf("q 100 0 0 100 0 0 cm /Im0 Do Q", true);
    expect(extractPdfText(emptyPdf)).toBe("");
  });
});
