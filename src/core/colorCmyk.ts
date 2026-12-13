export interface CmykColor {
  c: number;
  m: number;
  y: number;
  k: number;
}

export const PURE_BLACK_CMYK: CmykColor = { c: 0, m: 0, y: 0, k: 100 };
export const PURE_BLACK_HEX = '#000000';

export function normalizeHexColor(raw: string): string | null {
  const s = raw.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{8}$/.test(s)) return s.slice(0, 7);
  if (/^#[0-9a-f]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  }
  return null;
}

export function parseHexRgb(hex: string): [number, number, number] | null {
  const norm = normalizeHexColor(hex);
  if (!norm) return null;
  const r = Number.parseInt(norm.slice(1, 3), 16);
  const g = Number.parseInt(norm.slice(3, 5), 16);
  const b = Number.parseInt(norm.slice(5, 7), 16);
  return [r, g, b];
}

function srgbToLinear(channel8: number): number {
  const c = channel8 / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const rgb = parseHexRgb(hex);
  if (!rgb) return 0;
  return (
    0.2126 * srgbToLinear(rgb[0]) +
    0.7152 * srgbToLinear(rgb[1]) +
    0.0722 * srgbToLinear(rgb[2])
  );
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function clampChannel(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

export function clampCmyk(cmyk: CmykColor): CmykColor {
  return {
    c: clampChannel(cmyk.c),
    m: clampChannel(cmyk.m),
    y: clampChannel(cmyk.y),
    k: clampChannel(cmyk.k),
  };
}

export function hexToCmyk(hex: string): CmykColor {
  const norm = normalizeHexColor(hex);
  if (!norm) return { ...PURE_BLACK_CMYK };
  if (norm === PURE_BLACK_HEX) return { ...PURE_BLACK_CMYK };
  if (norm === '#ffffff') return { c: 0, m: 0, y: 0, k: 0 };

  const rgb = parseHexRgb(norm);
  if (!rgb) return { ...PURE_BLACK_CMYK };
  const r = rgb[0] / 255;
  const g = rgb[1] / 255;
  const b = rgb[2] / 255;

  const k = 1 - Math.max(r, g, b);
  if (k >= 1 - 1e-6) {
    return { ...PURE_BLACK_CMYK };
  }
  const denom = 1 - k;
  return clampCmyk({
    c: ((1 - r - k) / denom) * 100,
    m: ((1 - g - k) / denom) * 100,
    y: ((1 - b - k) / denom) * 100,
    k: k * 100,
  });
}

export function cmykToHex(cmyk: CmykColor): string {
  const clamped = clampCmyk(cmyk);
  const c = clamped.c / 100;
  const m = clamped.m / 100;
  const y = clamped.y / 100;
  const k = clamped.k / 100;
  const r = Math.round(255 * (1 - c) * (1 - k));
  const g = Math.round(255 * (1 - m) * (1 - k));
  const b = Math.round(255 * (1 - y) * (1 - k));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

/**
 * Calibrated US Web Coated (SWOP) v2 16-primary Neugebauer CMYK -> sRGB conversion
 * (with black-point compensation so pure K=100% maps to #000000).
 * Matches Adobe Illustrator's on-screen CMYK rendering (e.g. C100 M100 Y0 K0 -> #2e3192
 * deep royal blue instead of naive electric #0000ff).
 *
 * Inputs c, m, y, k are normalized floats in [0, 1].
 */
export function cmykProfileToRgb(
  cRaw: number,
  mRaw: number,
  yRaw: number,
  kRaw: number
): [number, number, number] {
  const c = Number.isFinite(cRaw) ? Math.min(1, Math.max(0, cRaw)) : 0;
  const m = Number.isFinite(mRaw) ? Math.min(1, Math.max(0, mRaw)) : 0;
  const y = Number.isFinite(yRaw) ? Math.min(1, Math.max(0, yRaw)) : 0;
  const k = Number.isFinite(kRaw) ? Math.min(1, Math.max(0, kRaw)) : 0;

  const c0 = 1 - c;
  const m0 = 1 - m;
  const y0 = 1 - y;
  const k0 = 1 - k;

  // K = 0 plane (8 Neugebauer primaries, SWOP v2 sRGB)
  const w0000 = c0 * m0 * y0 * k0; // White    (255, 255, 255)
  const w1000 = c * m0 * y0 * k0;  // Cyan     (  0, 174, 239)
  const w0100 = c0 * m * y0 * k0;  // Magenta  (236,   0, 140)
  const w0010 = c0 * m0 * y * k0;  // Yellow   (255, 242,   0)
  const w1100 = c * m * y0 * k0;   // C+M Blue ( 46,  49, 146)
  const w1010 = c * m0 * y * k0;   // C+Y Grn  (  0, 166,  81)
  const w0110 = c0 * m * y * k0;   // M+Y Red  (237,  28,  36)
  const w1110 = c * m * y * k0;    // C+M+Y    ( 54,  47,  45)

  // K = 1 plane (with black-point compensation: pure K -> 0,0,0; rich overprints preserve deep hue)
  const w1001 = c * m0 * y0 * k;   // C+K      (  0,  32,  54)
  const w0101 = c0 * m * y0 * k;   // M+K      ( 45,   0,  24)
  const w0011 = c0 * m0 * y * k;   // Y+K      ( 44,  40,   0)
  const w1101 = c * m * y0 * k;    // C+M+K    ( 10,  11,  36)
  const w1011 = c * m0 * y * k;    // C+Y+K    (  0,  34,  16)
  const w0111 = c0 * m * y * k;    // M+Y+K    ( 44,   5,   7)

  const r = Math.round(
    255 * w0000 +
      236 * w0100 +
      255 * w0010 +
      46 * w1100 +
      237 * w0110 +
      54 * w1110 +
      45 * w0101 +
      44 * w0011 +
      10 * w1101 +
      44 * w0111
  );
  const g = Math.round(
    255 * w0000 +
      174 * w1000 +
      242 * w0010 +
      49 * w1100 +
      166 * w1010 +
      28 * w0110 +
      47 * w1110 +
      32 * w1001 +
      40 * w0011 +
      11 * w1101 +
      34 * w1011 +
      5 * w0111
  );
  const b = Math.round(
    255 * w0000 +
      239 * w1000 +
      140 * w0100 +
      146 * w1100 +
      81 * w1010 +
      36 * w0110 +
      45 * w1110 +
      54 * w1001 +
      24 * w0101 +
      36 * w1101 +
      16 * w1011 +
      7 * w0111
  );

  return [
    Math.min(255, Math.max(0, r)),
    Math.min(255, Math.max(0, g)),
    Math.min(255, Math.max(0, b)),
  ];
}

export function cmykProfileToHex(c: number, m: number, y: number, k: number): string {
  const [r, g, b] = cmykProfileToRgb(c, m, y, k);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function totalInkCoverage(cmyk: CmykColor): number {
  const c = clampCmyk(cmyk);
  return c.c + c.m + c.y + c.k;
}

export function isRichBlack(cmyk: CmykColor): boolean {
  const c = clampCmyk(cmyk);
  return c.k >= 50 && c.c + c.m + c.y >= 15;
}

export function isExcessiveInk(cmyk: CmykColor, limit = 280): boolean {
  return totalInkCoverage(cmyk) > limit;
}

export function formatCmyk(cmyk: CmykColor): string {
  const c = clampCmyk(cmyk);
  return `C${c.c} M${c.m} Y${c.y} K${c.k}`;
}
