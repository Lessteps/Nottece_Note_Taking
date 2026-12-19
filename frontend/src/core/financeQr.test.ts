import { describe, expect, it } from "vitest";
import { computeFormatBits, computeVersionBits, encodeQrMatrix, renderQrSvg } from "./financeQr";

function hasFinderAt(matrix: boolean[][], row: number, col: number): boolean {
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c < 7; c++) {
      const onOuter = r === 0 || r === 6 || c === 0 || c === 6;
      const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      const expected = onOuter || inCenter;
      if (matrix[row + r]?.[col + c] !== expected) return false;
    }
  }
  return true;
}

describe("financeQr (pure-TS ISO/IEC 18004 Level L)", () => {
  it("produces standard BCH format bits for mask 0 and version info bits for v7", () => {
    // ISO/IEC 18004 Annex C: ECC Level L + mask 000 = 0x77c4
    expect(computeFormatBits(0)).toBe(0x77c4);
    // ISO/IEC 18004 Annex D: Version 7 = 0x07c94
    expect(computeVersionBits(7)).toBe(0x07c94);
  });

  it("encodes short URLs with valid size, 3 finders, timing patterns, and dark module", () => {
    const m = encodeQrMatrix("http://192.168.1.10:54321/c/0123456789abcdef0123456789abcdef0123456789abcdef");
    const size = m.length;
    // 76 bytes fits in Version 4 (33x33, capacity 78 bytes at ECC-L)
    expect(size).toBe(33);
    expect(hasFinderAt(m, 0, 0)).toBe(true);
    expect(hasFinderAt(m, 0, size - 7)).toBe(true);
    expect(hasFinderAt(m, size - 7, 0)).toBe(true);
    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      expect(m[6]![i]).toBe(i % 2 === 0);
      expect(m[i]![6]).toBe(i % 2 === 0);
    }
    // Dark module for version 4: (4*4 + 9, 8) = (25, 8)
    expect(m[25]![8]).toBe(true);
  });

  it("renders a valid SVG with quiet zone and rejects payloads over 271 bytes", () => {
    const svg = renderQrSvg("http://192.168.1.5:1234/c/abc");
    expect(svg.startsWith("<svg ")).toBe(true);
    expect(svg).toContain('viewBox="0 0 33 33"'); // V2 (25) + 4*2 quiet zone
    expect(svg).toContain('fill="#000000"');
    expect(svg.endsWith("</svg>")).toBe(true);

    // Long payload (version 10 = 57x57)
    const v10 = encodeQrMatrix("a".repeat(250));
    expect(v10.length).toBe(57);
    // Verify V10 middle alignment pattern centers on row/col 6 are NOT skipped (center module is dark)
    expect(v10[6]![28]).toBe(true);
    expect(v10[28]![6]).toBe(true);
    expect(v10[28]![28]).toBe(true);
    // And ring at distance 1 around (6, 28) is light (5x5 alignment pattern overrides timing line)
    expect(v10[6]![27]).toBe(false);
    expect(v10[6]![29]).toBe(false);
    expect(v10[27]![6]).toBe(false);
    expect(v10[29]![6]).toBe(false);

    // Verify V7 alignment pattern on row/col 6: center (6, 22) and (22, 6)
    const v7 = encodeQrMatrix("b".repeat(145));
    expect(v7.length).toBe(45);
    expect(v7[6]![22]).toBe(true);
    expect(v7[6]![21]).toBe(false);
    expect(v7[22]![6]).toBe(true);
    expect(v7[21]![6]).toBe(false);

    expect(() => encodeQrMatrix("x".repeat(280))).toThrow();
  });
});
