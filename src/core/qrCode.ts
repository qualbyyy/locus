import type { AnchorPoint, SubPath } from './types';

export type QrEccLevel = 'L' | 'M' | 'Q' | 'H';

export interface QrMatrix {
  version: number;
  size: number;
  modules: boolean[][];
}

interface VersionSpec {
  totalCodewords: number;
  ecPerBlock: number;
  g1Blocks: number;
  g1Data: number;
  g2Blocks: number;
  g2Data: number;
}

// ISO/IEC 18004 Table 9 — Versions 1..10 for ECC L/M/Q/H
const VERSION_SPECS: Record<QrEccLevel, VersionSpec[]> = {
  L: [
    { totalCodewords: 26, ecPerBlock: 7, g1Blocks: 1, g1Data: 19, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 44, ecPerBlock: 10, g1Blocks: 1, g1Data: 34, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 70, ecPerBlock: 15, g1Blocks: 1, g1Data: 55, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 100, ecPerBlock: 20, g1Blocks: 1, g1Data: 80, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 134, ecPerBlock: 26, g1Blocks: 1, g1Data: 108, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 172, ecPerBlock: 18, g1Blocks: 2, g1Data: 68, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 196, ecPerBlock: 20, g1Blocks: 2, g1Data: 78, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 242, ecPerBlock: 24, g1Blocks: 2, g1Data: 97, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 292, ecPerBlock: 30, g1Blocks: 2, g1Data: 116, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 346, ecPerBlock: 18, g1Blocks: 2, g1Data: 68, g2Blocks: 2, g2Data: 69 },
  ],
  M: [
    { totalCodewords: 26, ecPerBlock: 10, g1Blocks: 1, g1Data: 16, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 44, ecPerBlock: 16, g1Blocks: 1, g1Data: 28, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 70, ecPerBlock: 26, g1Blocks: 1, g1Data: 44, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 100, ecPerBlock: 18, g1Blocks: 2, g1Data: 32, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 134, ecPerBlock: 24, g1Blocks: 2, g1Data: 43, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 172, ecPerBlock: 16, g1Blocks: 4, g1Data: 27, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 196, ecPerBlock: 18, g1Blocks: 4, g1Data: 31, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 242, ecPerBlock: 22, g1Blocks: 2, g1Data: 38, g2Blocks: 2, g2Data: 39 },
    { totalCodewords: 292, ecPerBlock: 22, g1Blocks: 3, g1Data: 36, g2Blocks: 2, g2Data: 37 },
    { totalCodewords: 346, ecPerBlock: 26, g1Blocks: 4, g1Data: 43, g2Blocks: 1, g2Data: 44 },
  ],
  Q: [
    { totalCodewords: 26, ecPerBlock: 13, g1Blocks: 1, g1Data: 13, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 44, ecPerBlock: 22, g1Blocks: 1, g1Data: 22, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 70, ecPerBlock: 18, g1Blocks: 2, g1Data: 17, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 100, ecPerBlock: 26, g1Blocks: 2, g1Data: 24, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 134, ecPerBlock: 18, g1Blocks: 2, g1Data: 15, g2Blocks: 2, g2Data: 16 },
    { totalCodewords: 172, ecPerBlock: 24, g1Blocks: 4, g1Data: 19, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 196, ecPerBlock: 18, g1Blocks: 2, g1Data: 14, g2Blocks: 4, g2Data: 15 },
    { totalCodewords: 242, ecPerBlock: 22, g1Blocks: 4, g1Data: 18, g2Blocks: 2, g2Data: 19 },
    { totalCodewords: 292, ecPerBlock: 20, g1Blocks: 4, g1Data: 16, g2Blocks: 4, g2Data: 17 },
    { totalCodewords: 346, ecPerBlock: 24, g1Blocks: 6, g1Data: 19, g2Blocks: 2, g2Data: 20 },
  ],
  H: [
    { totalCodewords: 26, ecPerBlock: 17, g1Blocks: 1, g1Data: 9, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 44, ecPerBlock: 28, g1Blocks: 1, g1Data: 16, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 70, ecPerBlock: 22, g1Blocks: 2, g1Data: 13, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 100, ecPerBlock: 16, g1Blocks: 4, g1Data: 9, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 134, ecPerBlock: 22, g1Blocks: 2, g1Data: 11, g2Blocks: 2, g2Data: 12 },
    { totalCodewords: 172, ecPerBlock: 28, g1Blocks: 4, g1Data: 15, g2Blocks: 0, g2Data: 0 },
    { totalCodewords: 196, ecPerBlock: 26, g1Blocks: 4, g1Data: 13, g2Blocks: 1, g2Data: 14 },
    { totalCodewords: 242, ecPerBlock: 26, g1Blocks: 4, g1Data: 14, g2Blocks: 2, g2Data: 15 },
    { totalCodewords: 292, ecPerBlock: 24, g1Blocks: 4, g1Data: 12, g2Blocks: 4, g2Data: 13 },
    { totalCodewords: 346, ecPerBlock: 28, g1Blocks: 6, g1Data: 15, g2Blocks: 2, g2Data: 16 },
  ],
};

// Alignment pattern coordinates (Table E.1) for versions 1..10
const ALIGNMENT_POSITIONS: number[][] = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

const ECC_FORMAT_BITS: Record<QrEccLevel, number> = {
  L: 1,
  M: 0,
  Q: 3,
  H: 2,
};

// Precompute GF(256) log/exp tables with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function buildRsGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const factor = new Uint8Array([1, GF_EXP[i]]);
    const next = new Uint8Array(poly.length + 1);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor[1]);
    }
    poly = next;
  }
  return poly;
}

function computeRsRemainder(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = buildRsGenerator(ecCount);
  const res = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j += 1) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return res;
}

function pushBits(buf: number[], value: number, len: number): void {
  for (let i = len - 1; i >= 0; i -= 1) {
    buf.push((value >>> i) & 1);
  }
}

function encodeDataCodewords(bytes: Uint8Array, version: number, spec: VersionSpec): number[] {
  const totalData = spec.g1Blocks * spec.g1Data + spec.g2Blocks * spec.g2Data;
  const totalDataBits = totalData * 8;
  const bits: number[] = [];

  // Byte mode indicator (0100) + character count (8 bits for v1..v9, 16 bits for v10)
  pushBits(bits, 0b0100, 4);
  pushBits(bits, bytes.length, version >= 10 ? 16 : 8);
  for (let i = 0; i < bytes.length; i += 1) {
    pushBits(bits, bytes[i], 8);
  }

  // Terminator up to 4 zero bits
  const remaining = totalDataBits - bits.length;
  for (let i = 0; i < Math.min(4, remaining); i += 1) {
    bits.push(0);
  }
  // Pad to byte boundary
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }
  // Alternating pad codewords 0xEC, 0x11
  let padByte = 0xec;
  while (bits.length < totalDataBits) {
    pushBits(bits, padByte, 8);
    padByte = padByte === 0xec ? 0x11 : 0xec;
  }

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let b = 0; b < 8; b += 1) {
      byte = (byte << 1) | bits[i + b];
    }
    codewords.push(byte);
  }
  return codewords;
}

function interleaveBlocks(dataCodewords: number[], spec: VersionSpec): number[] {
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;

  for (let i = 0; i < spec.g1Blocks; i += 1) {
    const block = Uint8Array.from(dataCodewords.slice(offset, offset + spec.g1Data));
    offset += spec.g1Data;
    dataBlocks.push(block);
    ecBlocks.push(computeRsRemainder(block, spec.ecPerBlock));
  }
  for (let i = 0; i < spec.g2Blocks; i += 1) {
    const block = Uint8Array.from(dataCodewords.slice(offset, offset + spec.g2Data));
    offset += spec.g2Data;
    dataBlocks.push(block);
    ecBlocks.push(computeRsRemainder(block, spec.ecPerBlock));
  }

  const result: number[] = [];
  const maxDataLen = Math.max(spec.g1Data, spec.g2Data);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) result.push(block[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const block of ecBlocks) {
      result.push(block[i]);
    }
  }
  return result;
}

function createEmptyGrid<T>(size: number, fill: T): T[][] {
  return Array.from({ length: size }, () => Array<T>(size).fill(fill));
}

function setFuncModule(
  modules: boolean[][],
  isFunc: boolean[][],
  r: number,
  c: number,
  dark: boolean
): void {
  const size = modules.length;
  if (r < 0 || c < 0 || r >= size || c >= size) return;
  modules[r][c] = dark;
  isFunc[r][c] = true;
}

function drawFinderPattern(modules: boolean[][], isFunc: boolean[][], top: number, left: number): void {
  for (let dr = -1; dr <= 7; dr += 1) {
    for (let dc = -1; dc <= 7; dc += 1) {
      const r = top + dr;
      const c = left + dc;
      if (r < 0 || c < 0 || r >= modules.length || c >= modules.length) continue;
      const inBox = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const onOuter = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      setFuncModule(modules, isFunc, r, c, inBox && (onOuter || inInner));
    }
  }
}

function drawAlignmentPattern(modules: boolean[][], isFunc: boolean[][], cr: number, cc: number): void {
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      setFuncModule(modules, isFunc, cr + dr, cc + dc, dist !== 1);
    }
  }
}

function setupFunctionPatterns(version: number): { modules: boolean[][]; isFunc: boolean[][] } {
  const size = version * 4 + 17;
  const modules = createEmptyGrid(size, false);
  const isFunc = createEmptyGrid(size, false);

  // 3 Finder patterns + separators
  drawFinderPattern(modules, isFunc, 0, 0);
  drawFinderPattern(modules, isFunc, 0, size - 7);
  drawFinderPattern(modules, isFunc, size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    const dark = i % 2 === 0;
    setFuncModule(modules, isFunc, 6, i, dark);
    setFuncModule(modules, isFunc, i, 6, dark);
  }

  // Alignment patterns
  const align = ALIGNMENT_POSITIONS[version - 1];
  for (const r of align) {
    for (const c of align) {
      const overlapsFinder =
        (r <= 8 && c <= 8) ||
        (r <= 8 && c >= size - 9) ||
        (r >= size - 9 && c <= 8);
      if (!overlapsFinder) {
        drawAlignmentPattern(modules, isFunc, r, c);
      }
    }
  }

  // Dark module
  setFuncModule(modules, isFunc, 4 * version + 9, 8, true);

  // Reserve format info strips
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      isFunc[8][i] = true;
      isFunc[i][8] = true;
    }
  }
  for (let i = size - 8; i < size; i += 1) {
    isFunc[8][i] = true;
    isFunc[i][8] = true;
  }

  // Reserve version info blocks for versions >= 7
  if (version >= 7) {
    for (let r = 0; r < 6; r += 1) {
      for (let c = 0; c < 3; c += 1) {
        isFunc[r][size - 11 + c] = true;
        isFunc[size - 11 + c][r] = true;
      }
    }
  }

  return { modules, isFunc };
}

function drawCodewords(
  modules: boolean[][],
  isFunc: boolean[][],
  codewords: number[]
): void {
  const size = modules.length;
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  let upward = true;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right -= 1;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc += 1) {
        const c = right - dc;
        if (isFunc[r][c]) continue;
        let dark = false;
        if (bitIndex < totalBits) {
          const byte = codewords[bitIndex >>> 3];
          dark = ((byte >>> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex += 1;
        }
        modules[r][c] = dark;
      }
    }
    upward = !upward;
  }
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function computeFormatBits(ecc: QrEccLevel, mask: number): number {
  const data = (ECC_FORMAT_BITS[ecc] << 3) | mask;
  let rem = data << 10;
  const gen = 0x537;
  for (let i = 4; i >= 0; i -= 1) {
    if ((rem >>> (i + 10)) & 1) {
      rem ^= gen << i;
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version: number): number {
  let rem = version << 12;
  const gen = 0x1f25;
  for (let i = 5; i >= 0; i -= 1) {
    if ((rem >>> (i + 12)) & 1) {
      rem ^= gen << i;
    }
  }
  return (version << 12) | rem;
}

function writeFormatAndVersionBits(
  modules: boolean[][],
  version: number,
  ecc: QrEccLevel,
  mask: number
): void {
  const size = modules.length;
  const fmt = computeFormatBits(ecc, mask);

  for (let i = 0; i <= 5; i += 1) {
    const bit = ((fmt >>> (14 - i)) & 1) === 1;
    modules[8][i] = bit;
    modules[size - 1 - i][8] = bit;
  }
  modules[8][7] = ((fmt >>> 8) & 1) === 1;
  modules[size - 7][8] = ((fmt >>> 8) & 1) === 1;
  modules[8][8] = ((fmt >>> 7) & 1) === 1;
  modules[8][size - 8] = ((fmt >>> 7) & 1) === 1;
  modules[7][8] = ((fmt >>> 6) & 1) === 1;
  modules[8][size - 7] = ((fmt >>> 6) & 1) === 1;

  for (let i = 9; i < 15; i += 1) {
    const bit = ((fmt >>> (14 - i)) & 1) === 1;
    modules[14 - i][8] = bit;
    modules[8][size - 15 + i] = bit;
  }

  if (version >= 7) {
    const vBits = computeVersionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const bit = ((vBits >>> i) & 1) === 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      modules[r][c] = bit;
      modules[c][r] = bit;
    }
  }
}

function computePenalty(modules: boolean[][]): number {
  const size = modules.length;
  let penalty = 0;

  // N1: 5+ consecutive same-color modules in row or col
  for (let r = 0; r < size; r += 1) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c += 1) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // N2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // N3: 1:1:3:1:1 finder-like patterns with 4 light modules on either side
  const isPattern = (line: boolean[], start: number): boolean =>
    line[start] &&
    !line[start + 1] &&
    line[start + 2] &&
    line[start + 3] &&
    line[start + 4] &&
    !line[start + 5] &&
    line[start + 6];
  const allLight = (line: boolean[], from: number, count: number): boolean => {
    for (let i = 0; i < count; i += 1) {
      if (line[from + i]) return false;
    }
    return true;
  };
  for (let r = 0; r < size; r += 1) {
    const row = modules[r];
    for (let c = 0; c <= size - 11; c += 1) {
      if (
        (isPattern(row, c) && allLight(row, c + 7, 4)) ||
        (allLight(row, c, 4) && isPattern(row, c + 4))
      ) {
        penalty += 40;
      }
    }
  }
  const col = new Array<boolean>(size);
  for (let c = 0; c < size; c += 1) {
    for (let r = 0; r < size; r += 1) col[r] = modules[r][c];
    for (let r = 0; r <= size - 11; r += 1) {
      if (
        (isPattern(col, r) && allLight(col, r + 7, 4)) ||
        (allLight(col, r, 4) && isPattern(col, r + 4))
      ) {
        penalty += 40;
      }
    }
  }

  // N4: dark module ratio deviation from 50%
  let darkCount = 0;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r][c]) darkCount += 1;
    }
  }
  const percent = (darkCount * 100) / (size * size);
  const k = Math.abs(Math.floor(percent / 5) * 5 - 50) / 5;
  const kNext = Math.abs(Math.ceil(percent / 5) * 5 - 50) / 5;
  penalty += Math.min(k, kNext) * 10;

  return penalty;
}

export function encodeQrMatrix(text: string, ecc: QrEccLevel = 'M'): QrMatrix {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error('Введите текст или ссылку для генерации QR-кода');
  }
  const bytes = new TextEncoder().encode(trimmed);
  const specs = VERSION_SPECS[ecc];
  let chosenVersion = -1;
  let chosenSpec: VersionSpec | null = null;

  for (let v = 1; v <= 10; v += 1) {
    const spec = specs[v - 1];
    const capacityBytes = spec.g1Blocks * spec.g1Data + spec.g2Blocks * spec.g2Data;
    const headerBits = 4 + (v >= 10 ? 16 : 8);
    const maxBytes = Math.floor((capacityBytes * 8 - headerBits) / 8);
    if (bytes.length <= maxBytes) {
      chosenVersion = v;
      chosenSpec = spec;
      break;
    }
  }

  if (!chosenSpec || chosenVersion === -1) {
    const maxV10 = specs[9];
    const cap10 = Math.floor(((maxV10.g1Blocks * maxV10.g1Data + maxV10.g2Blocks * maxV10.g2Data) * 8 - 20) / 8);
    throw new Error(
      `Текст слишком длинный для QR-кода (${bytes.length} байт, максимум для уровня ${ecc}: ${cap10} байт)`
    );
  }

  const dataCw = encodeDataCodewords(bytes, chosenVersion, chosenSpec);
  const fullCw = interleaveBlocks(dataCw, chosenSpec);
  const { modules: baseModules, isFunc } = setupFunctionPatterns(chosenVersion);
  drawCodewords(baseModules, isFunc, fullCw);

  const size = baseModules.length;
  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestModules = baseModules;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = baseModules.map((row) => [...row]);
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (!isFunc[r][c] && maskCondition(mask, r, c)) {
          candidate[r][c] = !candidate[r][c];
        }
      }
    }
    writeFormatAndVersionBits(candidate, chosenVersion, ecc, mask);
    const penalty = computePenalty(candidate);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  void bestMask;
  return {
    version: chosenVersion,
    size,
    modules: bestModules,
  };
}

function makeCornerAnchor(x: number, y: number): AnchorPoint {
  return {
    x,
    y,
    handleIn: { x: 0, y: 0 },
    handleOut: { x: 0, y: 0 },
    smooth: false,
  };
}

/**
 * Преобразует матрицу QR в векторные прямоугольники (объединённые горизонтальные серии тёмных модулей),
 * центрированные вокруг (0, 0) в диапазоне [-sizePx / 2, +sizePx / 2].
 */
export function qrMatrixToSubPaths(modules: boolean[][], sizePx: number): SubPath[] {
  const count = modules.length;
  if (count === 0 || sizePx <= 0) return [];
  const step = sizePx / count;
  const half = sizePx / 2;
  const subpaths: SubPath[] = [];

  for (let r = 0; r < count; r += 1) {
    const row = modules[r];
    let c = 0;
    while (c < count) {
      if (!row[c]) {
        c += 1;
        continue;
      }
      const startC = c;
      while (c < count && row[c]) {
        c += 1;
      }
      const x0 = -half + startC * step;
      const x1 = -half + c * step;
      const y0 = -half + r * step;
      const y1 = -half + (r + 1) * step;
      subpaths.push({
        closed: true,
        anchors: [
          makeCornerAnchor(x0, y0),
          makeCornerAnchor(x1, y0),
          makeCornerAnchor(x1, y1),
          makeCornerAnchor(x0, y1),
        ],
      });
    }
  }

  return subpaths;
}

export function qrMatrixToSvgPathD(
  modules: boolean[][],
  quietZone = 2
): { d: string; viewBoxSize: number } {
  const count = modules.length;
  const parts: string[] = [];
  for (let r = 0; r < count; r += 1) {
    const row = modules[r];
    let c = 0;
    while (c < count) {
      if (!row[c]) {
        c += 1;
        continue;
      }
      const startC = c;
      while (c < count && row[c]) c += 1;
      const w = c - startC;
      parts.push(`M${startC + quietZone} ${r + quietZone}h${w}v1h-${w}z`);
    }
  }
  return {
    d: parts.join(''),
    viewBoxSize: count + quietZone * 2,
  };
}
