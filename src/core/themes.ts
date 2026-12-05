import { getFontStacks, type FontPresetId } from './typography';

export type ThemeId = 'obsidian' | 'paper' | 'studio' | 'graphite' | 'midnight';

export interface ThemeTokens {
  shell: string;
  bg: string;
  canvas: string;
  panel: string;
  control: string;
  elevated: string;
  hover: string;
  border: string;
  borderSoft: string;
  ink: string;
  muted: string;
  danger: string;
}

export interface ThemePreset {
  id: ThemeId;
  label: string;
  isDark: boolean;
  defaultAccent: string;
  tokens: ThemeTokens;
}

export interface AccentPreset {
  color: string;
  label: string;
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'obsidian',
    label: 'Обсидиан',
    isDark: true,
    defaultAccent: '#0070e7',
    tokens: {
      shell: '#181818',
      bg: '#181818',
      canvas: '#111112',
      panel: '#1e1e20',
      control: '#272728',
      elevated: '#242426',
      hover: '#343436',
      border: '#2d2d30',
      borderSoft: '#262629',
      ink: '#ffffff',
      muted: '#838384',
      danger: '#ff6a6a',
    },
  },
  {
    id: 'paper',
    label: 'Тёплая бумага',
    isDark: false,
    defaultAccent: '#da7756',
    tokens: {
      shell: '#e3ddd1',
      bg: '#f5f2eb',
      canvas: '#dad3c5',
      panel: '#faf8f4',
      control: '#eee9df',
      elevated: '#ffffff',
      hover: '#f0ece3',
      border: '#cbc3b4',
      borderSoft: '#cfc7b7',
      ink: '#1c1b1a',
      muted: '#6b665e',
      danger: '#b83b2e',
    },
  },
  {
    id: 'studio',
    label: 'Светлая студия',
    isDark: false,
    defaultAccent: '#2563eb',
    tokens: {
      shell: '#dfe4ec',
      bg: '#f3f4f6',
      canvas: '#d3dae5',
      panel: '#ffffff',
      control: '#eef0f4',
      elevated: '#ffffff',
      hover: '#f1f5f9',
      border: '#c2cbd8',
      borderSoft: '#cbd3e0',
      ink: '#111827',
      muted: '#64748b',
      danger: '#dc2626',
    },
  },
  {
    id: 'graphite',
    label: 'Графитовая',
    isDark: true,
    defaultAccent: '#e0825f',
    tokens: {
      shell: '#18191c',
      bg: '#1c1d20',
      canvas: '#141517',
      panel: '#23252a',
      control: '#2b2e35',
      elevated: '#282b31',
      hover: '#2c2f36',
      border: '#363a43',
      borderSoft: '#2e3139',
      ink: '#f0f1f4',
      muted: '#9aa0ac',
      danger: '#e55b50',
    },
  },
  {
    id: 'midnight',
    label: 'Материал',
    isDark: true,
    defaultAccent: '#6384ff',
    tokens: {
      shell: '#0f131e',
      bg: '#121622',
      canvas: '#0b0e17',
      panel: '#181e2f',
      control: '#20283d',
      elevated: '#1d2438',
      hover: '#212940',
      border: '#2c3654',
      borderSoft: '#242d46',
      ink: '#ecf1ff',
      muted: '#8e9bc0',
      danger: '#f06262',
    },
  },
];

export const ACCENT_PRESETS: AccentPreset[] = [
  { color: '#0070e7', label: 'Кобальт' },
  { color: '#6366f1', label: 'Индиго' },
  { color: '#da7756', label: 'Терракота' },
  { color: '#1f9d74', label: 'Изумруд' },
  { color: '#d9822b', label: 'Охра' },
  { color: '#d4497a', label: 'Кармин' },
  { color: '#4b5563', label: 'Графит' },
];

export function isValidHexColor(hex: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(hex);
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  if (!isValidHexColor(hex)) return null;
  const raw = hex.slice(1);
  return {
    r: Number.parseInt(raw.slice(0, 2), 16),
    g: Number.parseInt(raw.slice(2, 4), 16),
    b: Number.parseInt(raw.slice(4, 6), 16),
  };
}

function toHexChannel(value: number): string {
  const clamped = Math.max(0, Math.min(255, Math.round(value)));
  return clamped.toString(16).padStart(2, '0');
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${toHexChannel(r)}${toHexChannel(g)}${toHexChannel(b)}`;
}

export interface HsvColor {
  /** Оттенок: 0..360° */
  h: number;
  /** Насыщенность: 0..1 */
  s: number;
  /** Яркость (Value): 0..1 */
  v: number;
}

export function rgbToHsv(r: number, g: number, b: number): HsvColor {
  const rn = Math.max(0, Math.min(1, r / 255));
  const gn = Math.max(0, Math.min(1, g / 255));
  const bn = Math.max(0, Math.min(1, b / 255));
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const v = max;
  const s = max === 0 ? 0 : d / max;
  let h = 0;
  if (d > 1e-8) {
    if (max === rn) {
      h = 60 * (((gn - bn) / d) % 6);
    } else if (max === gn) {
      h = 60 * ((bn - rn) / d + 2);
    } else {
      h = 60 * ((rn - gn) / d + 4);
    }
    if (h < 0) h += 360;
  }
  return { h, s, v };
}

export function hsvToRgb(
  h: number,
  s: number,
  v: number
): { r: number; g: number; b: number } {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(1, s));
  const vv = Math.max(0, Math.min(1, v));
  const c = vv * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = vv - c;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hh < 60) {
    r1 = c;
    g1 = x;
  } else if (hh < 120) {
    r1 = x;
    g1 = c;
  } else if (hh < 180) {
    g1 = c;
    b1 = x;
  } else if (hh < 240) {
    g1 = x;
    b1 = c;
  } else if (hh < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  return {
    r: Math.round((r1 + m) * 255),
    g: Math.round((g1 + m) * 255),
    b: Math.round((b1 + m) * 255),
  };
}

export function hexToHsv(hex: string): HsvColor | null {
  const rgb = hexToRgb(hex);
  return rgb ? rgbToHsv(rgb.r, rgb.g, rgb.b) : null;
}

export function hsvToHex(h: number, s: number, v: number): string {
  const { r, g, b } = hsvToRgb(h, s, v);
  return `#${toHexChannel(r)}${toHexChannel(g)}${toHexChannel(b)}`;
}

export function computeAccentHover(hex: string, isDark: boolean): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return isDark ? '#e89578' : '#c86443';
  const factor = 0.12;
  const r = isDark ? rgb.r + (255 - rgb.r) * factor : rgb.r * (1 - factor);
  const g = isDark ? rgb.g + (255 - rgb.g) * factor : rgb.g * (1 - factor);
  const b = isDark ? rgb.b + (255 - rgb.b) * factor : rgb.b * (1 - factor);
  return `#${toHexChannel(r)}${toHexChannel(g)}${toHexChannel(b)}`;
}

export function getThemePreset(themeId: ThemeId): ThemePreset {
  return THEME_PRESETS.find((preset) => preset.id === themeId) ?? THEME_PRESETS[0];
}

/** Generates a full Material You tonal dark palette from any accent color. */
export function buildMaterialDynamicTokens(accentHex: string): ThemeTokens {
  const hsv = hexToHsv(accentHex) ?? { h: 225, s: 0.6, v: 0.9 };
  const h = hsv.h;
  const c = hsv.s < 0.08 ? 0.04 : Math.min(0.42, Math.max(0.14, hsv.s * 0.42));
  return {
    canvas: hsvToHex(h, c * 0.88, 0.085),
    shell: hsvToHex(h, c * 0.92, 0.118),
    bg: hsvToHex(h, c * 0.92, 0.13),
    panel: hsvToHex(h, c * 0.96, 0.175),
    elevated: hsvToHex(h, c * 0.96, 0.21),
    control: hsvToHex(h, c, 0.235),
    hover: hsvToHex(h, c, 0.28),
    borderSoft: hsvToHex(h, c * 0.92, 0.265),
    border: hsvToHex(h, c * 0.92, 0.33),
    ink: hsvToHex(h, Math.min(0.14, c * 0.32), 0.97),
    muted: hsvToHex(h, Math.min(0.32, c * 0.72), 0.73),
    danger: '#f06262',
  };
}

export function resolveThemeTokens(
  themeId: ThemeId,
  accentColor?: string
): ThemeTokens {
  const preset = getThemePreset(themeId);
  if (themeId === 'midnight') {
    const accent =
      accentColor && isValidHexColor(accentColor)
        ? accentColor
        : preset.defaultAccent;
    return buildMaterialDynamicTokens(accent);
  }
  return preset.tokens;
}

export function applyThemeToDom(opts: {
  themeId: ThemeId;
  accentColor?: string;
  customCanvasBg?: string | null;
  uiScale?: 'compact' | 'normal' | 'large';
  fontPreset?: FontPresetId;
  customFontFamily?: string | null;
}): void {
  if (typeof document === 'undefined') return;

  const preset = getThemePreset(opts.themeId);
  const accent =
    opts.accentColor && isValidHexColor(opts.accentColor)
      ? opts.accentColor
      : preset.defaultAccent;
  const tokens = resolveThemeTokens(preset.id, accent);
  const accentHover = computeAccentHover(accent, preset.isDark);
  const canvasBg =
    opts.customCanvasBg && isValidHexColor(opts.customCanvasBg)
      ? opts.customCanvasBg
      : tokens.canvas;

  const root = document.documentElement;
  root.style.setProperty('--color-ui-shell', tokens.shell);
  root.style.setProperty('--color-paper-bg', tokens.bg);
  root.style.setProperty('--color-paper-canvas', canvasBg);
  root.style.setProperty('--color-paper-panel', tokens.panel);
  root.style.setProperty('--color-ui-control', tokens.control);
  root.style.setProperty('--color-ui-elevated', tokens.elevated);
  root.style.setProperty('--color-paper-hover', tokens.hover);
  root.style.setProperty('--color-paper-border', tokens.border);
  root.style.setProperty('--color-ui-border-soft', tokens.borderSoft);
  root.style.setProperty('--color-paper-accent', accent);
  root.style.setProperty('--color-paper-accent-hover', accentHover);
  root.style.setProperty('--color-paper-ink', tokens.ink);
  root.style.setProperty('--color-paper-muted', tokens.muted);
  root.style.setProperty('--color-paper-danger', tokens.danger);

  const fonts = getFontStacks(opts.fontPreset ?? 'lytkin', opts.customFontFamily);
  root.style.setProperty('--font-ui', fonts.ui);
  root.style.setProperty('--font-display', fonts.display);

  root.dataset.theme = preset.id;
  root.dataset.uiScale = opts.uiScale ?? 'normal';
  root.dataset.fontPreset = opts.fontPreset ?? 'lytkin';
}
