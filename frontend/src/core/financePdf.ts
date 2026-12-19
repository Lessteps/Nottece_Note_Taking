// Zero-dependency PDF header check and bounded selectable-text extractor for Finance receipts.
// Protects against zip bombs via per-stream (2 MB), total (6 MB), and output (16k chars) caps.

import * as zlib from "node:zlib";

const MAX_STREAM_OUT_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_OUT_BYTES = 6 * 1024 * 1024;
const MAX_EXTRACTED_CHARS = 16_000;
const MAX_STREAMS = 120;

export function detectPdfMagic(buf: Buffer): boolean {
  if (buf.length < 5) return false;
  return (
    buf[0] === 0x25 && // %
    buf[1] === 0x50 && // P
    buf[2] === 0x44 && // D
    buf[3] === 0x46 && // F
    buf[4] === 0x2d // -
  );
}

function decodePdfLiteralString(src: string, startIdx: number): { text: string; end: number } {
  let out = "";
  let depth = 1;
  let i = startIdx;
  while (i < src.length && depth > 0) {
    const ch = src[i]!;
    if (ch === "\\") {
      const next = src[i + 1];
      if (next === undefined) break;
      if (next === "n") {
        out += "\n";
        i += 2;
      } else if (next === "r") {
        out += "\r";
        i += 2;
      } else if (next === "t") {
        out += "\t";
        i += 2;
      } else if (next === "b") {
        out += "\b";
        i += 2;
      } else if (next === "f") {
        out += "\f";
        i += 2;
      } else if (next === "\r" && src[i + 2] === "\n") {
        i += 3;
      } else if (next === "\n" || next === "\r") {
        i += 2;
      } else if (next >= "0" && next <= "7") {
        let oct = next;
        let k = i + 2;
        while (k < src.length && oct.length < 3 && src[k]! >= "0" && src[k]! <= "7") {
          oct += src[k]!;
          k++;
        }
        out += String.fromCharCode(parseInt(oct, 8));
        i = k;
      } else {
        out += next;
        i += 2;
      }
      continue;
    }
    if (ch === "(") {
      depth++;
      out += ch;
      i++;
      continue;
    }
    if (ch === ")") {
      depth--;
      if (depth > 0) out += ch;
      i++;
      continue;
    }
    out += ch;
    i++;
  }
  return { text: out, end: i };
}

function decodePdfHexString(hexRaw: string): string {
  const clean = hexRaw.replace(/\s+/g, "");
  if (!clean) return "";
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  if (!/^[0-9a-fA-F]+$/.test(padded)) return "";
  const bytes = Buffer.from(padded, "hex");
  // UTF-16BE BOM: FE FF
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = "";
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i]! << 8) | bytes[i + 1]!);
    }
    return out;
  }
  return bytes.toString("latin1");
}

function extractTextFromContent(content: string, lines: string[]): void {
  let pos = 0;
  while (pos < content.length) {
    const bt = content.indexOf("BT", pos);
    if (bt === -1) break;
    const prev = bt > 0 ? content[bt - 1]! : " ";
    const next = bt + 2 < content.length ? content[bt + 2]! : " ";
    if (!/[\s/\[\](<]/.test(prev) || !/[\s/\[\](<]/.test(next)) {
      pos = bt + 2;
      continue;
    }
    const et = content.indexOf("ET", bt + 2);
    if (et === -1) break;
    const block = content.slice(bt + 2, et);
    pos = et + 2;

    let current = "";
    let i = 0;
    while (i < block.length) {
      const ch = block[i]!;
      if (ch === "(") {
        const res = decodePdfLiteralString(block, i + 1);
        current += res.text;
        i = res.end;
        continue;
      }
      if (ch === "<" && block[i + 1] !== "<") {
        const close = block.indexOf(">", i + 1);
        if (close === -1) break;
        current += decodePdfHexString(block.slice(i + 1, close));
        i = close + 1;
        continue;
      }
      if (ch === "[") {
        const close = block.indexOf("]", i + 1);
        if (close === -1) break;
        const arr = block.slice(i + 1, close);
        let j = 0;
        let arrText = "";
        while (j < arr.length) {
          const ach = arr[j]!;
          if (ach === "(") {
            const res = decodePdfLiteralString(arr, j + 1);
            arrText += res.text;
            j = res.end;
          } else if (ach === "<") {
            const hexEnd = arr.indexOf(">", j + 1);
            if (hexEnd === -1) break;
            arrText += decodePdfHexString(arr.slice(j + 1, hexEnd));
            j = hexEnd + 1;
          } else if (ach === "-" || (ach >= "0" && ach <= "9")) {
            let numStr = "";
            while (j < arr.length && /[\d.-]/.test(arr[j]!)) {
              numStr += arr[j]!;
              j++;
            }
            const kerning = Number(numStr);
            if (Number.isFinite(kerning) && kerning < -150) {
              arrText += " ";
            }
          } else {
            j++;
          }
        }
        current += arrText;
        i = close + 1;
        continue;
      }
      if ((ch === "T" && (block[i + 1] === "*" || block[i + 1] === "d" || block[i + 1] === "D" || block[i + 1] === "j" || block[i + 1] === "J")) || ch === "'" || ch === "\"") {
        const op = ch === "T" ? block.slice(i, i + 2) : ch;
        if (op === "T*" || op === "Td" || op === "TD" || op === "'" || op === "\"") {
          if (current.trim()) {
            lines.push(current.trim());
            current = "";
          }
        } else if (op === "Tj" || op === "TJ") {
          if (current.trim()) {
            current += " ";
          }
        }
        i += op.length;
        continue;
      }
      i++;
    }
    if (current.trim()) {
      lines.push(current.trim());
    }
  }
}

export function extractPdfText(buf: Buffer): string {
  if (!detectPdfMagic(buf)) return "";

  const lines: string[] = [];
  const raw = buf.toString("latin1");
  let totalDecoded = 0;
  let streamCount = 0;
  let searchPos = 0;

  while (streamCount < MAX_STREAMS && totalDecoded < MAX_TOTAL_OUT_BYTES) {
    const startMarker = raw.indexOf("stream", searchPos);
    if (startMarker === -1) break;
    // Ensure "stream" is a standalone keyword, not part of "endstream"
    const before = startMarker > 0 ? raw[startMarker - 1]! : " ";
    if (/[A-Za-z]/.test(before)) {
      searchPos = startMarker + 6;
      continue;
    }

    let dataStart = startMarker + 6;
    if (buf[dataStart] === 0x0d && buf[dataStart + 1] === 0x0a) dataStart += 2;
    else if (buf[dataStart] === 0x0a || buf[dataStart] === 0x0d) dataStart += 1;
    else {
      searchPos = dataStart;
      continue;
    }

    const endMarker = raw.indexOf("endstream", dataStart);
    if (endMarker === -1) break;
    streamCount++;
    searchPos = endMarker + 9;

    let dataEnd = endMarker;
    while (dataEnd > dataStart && (buf[dataEnd - 1] === 0x0a || buf[dataEnd - 1] === 0x0d)) {
      dataEnd--;
    }

    const chunk = buf.subarray(dataStart, dataEnd);
    const dictSlice = raw.slice(Math.max(0, startMarker - 300), startMarker);
    const isFlate = /\/FlateDecode\b/.test(dictSlice);

    let decoded: string | null = null;
    if (isFlate) {
      const remaining = MAX_TOTAL_OUT_BYTES - totalDecoded;
      const limit = Math.min(MAX_STREAM_OUT_BYTES, remaining);
      if (limit <= 0) break;
      try {
        const out = zlib.inflateSync(chunk, { maxOutputLength: limit });
        totalDecoded += out.length;
        decoded = out.toString("latin1");
      } catch {
        try {
          const out = zlib.inflateRawSync(chunk, { maxOutputLength: limit });
          totalDecoded += out.length;
          decoded = out.toString("latin1");
        } catch {
          decoded = null;
        }
      }
    } else if (chunk.length <= MAX_TOTAL_OUT_BYTES - totalDecoded) {
      totalDecoded += chunk.length;
      decoded = chunk.toString("latin1");
    }

    if (decoded && decoded.includes("BT") && decoded.includes("ET")) {
      extractTextFromContent(decoded, lines);
    }
  }

  // Fallback for very small PDFs without standard stream dicts
  if (lines.length === 0 && raw.includes("BT") && raw.includes("ET")) {
    extractTextFromContent(raw, lines);
  }

  const text = lines
    .map((line) => line.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_EXTRACTED_CHARS);

  return text;
}
