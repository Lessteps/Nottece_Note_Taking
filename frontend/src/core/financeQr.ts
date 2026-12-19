// Zero-dependency ISO/IEC 18004 QR Code encoder (Byte mode, ECC Level L, Versions 1-10)
// emitting a compact monochrome SVG for local LAN receipt capture pairing.

interface VersionSpec {
  version: number;
  eccPerBlock: number;
  g1Blocks: number;
  g1Data: number;
  g2Blocks: number;
  g2Data: number;
  alignments: readonly number[];
}

const VERSION_SPECS: readonly VersionSpec[] = [
  { version: 1, eccPerBlock: 7, g1Blocks: 1, g1Data: 19, g2Blocks: 0, g2Data: 0, alignments: [] },
  { version: 2, eccPerBlock: 10, g1Blocks: 1, g1Data: 34, g2Blocks: 0, g2Data: 0, alignments: [6, 18] },
  { version: 3, eccPerBlock: 15, g1Blocks: 1, g1Data: 55, g2Blocks: 0, g2Data: 0, alignments: [6, 22] },
  { version: 4, eccPerBlock: 20, g1Blocks: 1, g1Data: 80, g2Blocks: 0, g2Data: 0, alignments: [6, 26] },
  { version: 5, eccPerBlock: 26, g1Blocks: 1, g1Data: 108, g2Blocks: 0, g2Data: 0, alignments: [6, 30] },
  { version: 6, eccPerBlock: 18, g1Blocks: 2, g1Data: 68, g2Blocks: 0, g2Data: 0, alignments: [6, 34] },
  { version: 7, eccPerBlock: 20, g1Blocks: 2, g1Data: 78, g2Blocks: 0, g2Data: 0, alignments: [6, 22, 38] },
  { version: 8, eccPerBlock: 24, g1Blocks: 2, g1Data: 97, g2Blocks: 0, g2Data: 0, alignments: [6, 24, 42] },
  { version: 9, eccPerBlock: 30, g1Blocks: 2, g1Data: 116, g2Blocks: 0, g2Data: 0, alignments: [6, 26, 46] },
  { version: 10, eccPerBlock: 18, g1Blocks: 2, g1Data: 68, g2Blocks: 2, g2Data: 69, alignments: [6, 28, 50] },
];

// GF(256) lookup tables using QR primitive polynomial 0x11d.
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255]!;
  }
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j++) {
      next[j] = (next[j] ?? 0) ^ poly[j]!;
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(poly[j]!, root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data: Uint8Array, eccLen: number): Uint8Array {
  const gen = rsGeneratorPoly(eccLen);
  const rem = new Uint8Array(eccLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i]! ^ rem[0]!;
    rem.copyWithin(0, 1);
    rem[eccLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < eccLen; j++) {
        rem[j] = (rem[j] ?? 0) ^ gfMul(gen[j + 1]!, factor);
      }
    }
  }
  return rem;
}

export function computeFormatBits(mask = 0): number {
  // ECC Level L = 0b01
  const data = (0b01 << 3) | (mask & 0x07);
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

export function computeVersionBits(version: number): number {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) {
      rem ^= 0x1f25 << (i - 12);
    }
  }
  return (version << 12) | rem;
}

function pickVersion(byteLen: number): VersionSpec {
  for (const spec of VERSION_SPECS) {
    const countBits = spec.version <= 9 ? 8 : 16;
    const totalDataBytes = spec.g1Blocks * spec.g1Data + spec.g2Blocks * spec.g2Data;
    const requiredBits = 4 + countBits + byteLen * 8;
    if (requiredBits <= totalDataBytes * 8) return spec;
  }
  throw new Error(`El contenido (${byteLen} bytes) excede la capacidad máxima de QR (271 bytes).`);
}

function encodeDataCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const totalDataBytes = spec.g1Blocks * spec.g1Data + spec.g2Blocks * spec.g2Data;
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Byte mode indicator: 0100
  pushBits(0b0100, 4);
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i]!, 8);
  }

  const maxBits = totalDataBytes * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const out = new Uint8Array(totalDataBytes);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i + b]!;
    out[byteIdx++] = v;
  }

  const padBytes = [0xec, 0x11];
  let p = 0;
  while (byteIdx < totalDataBytes) {
    out[byteIdx++] = padBytes[p & 1]!;
    p++;
  }
  return out;
}

function interleaveCodewords(data: Uint8Array, spec: VersionSpec): Uint8Array {
  const dataBlocks: Uint8Array[] = [];
  const eccBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let i = 0; i < spec.g1Blocks; i++) {
    const blk = data.subarray(offset, offset + spec.g1Data);
    dataBlocks.push(blk);
    eccBlocks.push(rsComputeEcc(blk, spec.eccPerBlock));
    offset += spec.g1Data;
  }
  for (let i = 0; i < spec.g2Blocks; i++) {
    const blk = data.subarray(offset, offset + spec.g2Data);
    dataBlocks.push(blk);
    eccBlocks.push(rsComputeEcc(blk, spec.eccPerBlock));
    offset += spec.g2Data;
  }

  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  const totalLen = data.length + (spec.g1Blocks + spec.g2Blocks) * spec.eccPerBlock;
  const out = new Uint8Array(totalLen);
  let idx = 0;
  for (let col = 0; col < maxDataLen; col++) {
    for (const blk of dataBlocks) {
      if (col < blk.length) out[idx++] = blk[col]!;
    }
  }
  for (let col = 0; col < spec.eccPerBlock; col++) {
    for (const blk of eccBlocks) {
      out[idx++] = blk[col]!;
    }
  }
  return out;
}

function createGrid(size: number): boolean[][] {
  return Array.from({ length: size }, () => Array<boolean>(size).fill(false));
}

function drawFinder(modules: boolean[][], reserved: boolean[][], row: number, col: number): void {
  const size = modules.length;
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      modules[r]![c] = inOuter && (onBorder || inCenter);
      reserved[r]![c] = true;
    }
  }
}

function drawAlignment(modules: boolean[][], reserved: boolean[][], centerR: number, centerC: number): void {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const r = centerR + dr;
      const c = centerC + dc;
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      modules[r]![c] = dist === 0 || dist === 2;
      reserved[r]![c] = true;
    }
  }
}

function placeFormatBits(modules: boolean[][], formatBits: number): void {
  const size = modules.length;
  const bit = (i: number) => Boolean((formatBits >>> i) & 1);

  // Top-left copy
  for (let i = 0; i <= 5; i++) modules[8]![i] = bit(14 - i);
  modules[8]![7] = bit(8);
  modules[8]![8] = bit(7);
  modules[7]![8] = bit(6);
  for (let i = 0; i <= 5; i++) modules[5 - i]![8] = bit(5 - i);

  // Bottom-left and top-right copies
  for (let i = 0; i <= 6; i++) modules[size - 1 - i]![8] = bit(14 - i);
  for (let i = 0; i <= 7; i++) modules[8]![size - 8 + i] = bit(7 - i);
}

function placeVersionBits(modules: boolean[][], reserved: boolean[][], version: number): void {
  if (version < 7) return;
  const size = modules.length;
  const bits = computeVersionBits(version);
  for (let i = 0; i < 18; i++) {
    const dark = Boolean((bits >>> i) & 1);
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    modules[a]![b] = dark;
    reserved[a]![b] = true;
    modules[b]![a] = dark;
    reserved[b]![a] = true;
  }
}

export function encodeQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const spec = pickVersion(bytes.length);
  const size = 17 + 4 * spec.version;
  const modules = createGrid(size);
  const reserved = createGrid(size);

  // Finder + separator patterns
  drawFinder(modules, reserved, 0, 0);
  drawFinder(modules, reserved, 0, size - 7);
  drawFinder(modules, reserved, size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0;
    modules[6]![i] = dark;
    reserved[6]![i] = true;
    modules[i]![6] = dark;
    reserved[i]![6] = true;
  }

  // Alignment patterns (skip only the three corners that overlap finder patterns)
  const pos = spec.alignments;
  const last = pos.length - 1;
  for (let ri = 0; ri < pos.length; ri++) {
    for (let ci = 0; ci < pos.length; ci++) {
      if ((ri === 0 && ci === 0) || (ri === 0 && ci === last) || (ri === last && ci === 0)) {
        continue;
      }
      drawAlignment(modules, reserved, pos[ri]!, pos[ci]!);
    }
  }

  // Dark module
  modules[4 * spec.version + 9]![8] = true;
  reserved[4 * spec.version + 9]![8] = true;

  // Reserve format info modules
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      reserved[8]![i] = true;
      reserved[i]![8] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    reserved[8]![size - 1 - i] = true;
    if (i < 7) reserved[size - 1 - i]![8] = true;
  }

  placeVersionBits(modules, reserved, spec.version);

  const codewords = interleaveCodewords(encodeDataCodewords(bytes, spec), spec);
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = rightCol - dc;
        if (reserved[r]![c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          const byte = codewords[bitIdx >>> 3]!;
          dark = Boolean((byte >>> (7 - (bitIdx & 7))) & 1);
          bitIdx++;
        }
        // Apply mask pattern 0: (row + col) % 2 === 0
        if ((r + c) % 2 === 0) dark = !dark;
        modules[r]![c] = dark;
      }
    }
    upward = !upward;
  }

  placeFormatBits(modules, computeFormatBits(0));
  return modules;
}

export function renderQrSvg(text: string, quietZone = 4): string {
  const matrix = encodeQrMatrix(text);
  const size = matrix.length;
  const total = size + quietZone * 2;
  const parts: string[] = [];

  for (let r = 0; r < size; r++) {
    const row = matrix[r]!;
    for (let c = 0; c < size; c++) {
      if (row[c]) {
        parts.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" ` +
    `shape-rendering="crispEdges" role="img" aria-label="Código QR de captura">` +
    `<rect width="${total}" height="${total}" fill="#ffffff"/>` +
    `<path d="${parts.join("")}" fill="#000000"/>` +
    `</svg>`
  );
}
