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
