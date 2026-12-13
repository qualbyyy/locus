export type ThemeId = 'obsidian' | 'studio';

const THEME_CACHE_KEY = 'locus:theme-cache';

export type UiScale = number;
export const UI_SCALE_MIN = 80;
export const UI_SCALE_MAX = 120;
export const UI_SCALE_DEFAULT = 100;
export const UI_SCALE_STEP = 5;

export function normalizeThemeId(raw: unknown): ThemeId {
  if (raw === 'studio' || raw === 'paper' || raw === 'light') {
    return 'studio';
  }
  return 'obsidian';
}

export function getCanvasSelectionColor(themeId: ThemeId): string {
  return themeId === 'studio' ? '#0284c7' : '#38bdf8';
}

export function normalizeUiScale(raw: unknown): UiScale {
  if (raw === 'compact') return 90;
  if (raw === 'normal') return 100;
  if (raw === 'large') return 112;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, Math.round(raw)));
  }
  return UI_SCALE_DEFAULT;
}

export function uiScaleToTier(scale: UiScale): 'compact' | 'normal' | 'large' {
  if (scale <= 92) return 'compact';
  if (scale >= 108) return 'large';
  return 'normal';
}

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

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'obsidian',
    label: 'Обсидиан',
    isDark: true,
    defaultAccent: '#f4f4f6',
    tokens: {
      shell: '#0e0e10',
      bg: '#131316',
      canvas: '#09090b',
      panel: '#161619',
      control: '#1c1c20',
      elevated: '#151518',
      hover: '#25252a',
      border: 'rgba(255, 255, 255, 0.10)',
      borderSoft: 'rgba(255, 255, 255, 0.065)',
      ink: '#f4f4f6',
      muted: '#848490',
      danger: '#f43f5e',
    },
  },
  {
    id: 'studio',
    label: 'Светлая студия',
    isDark: false,
    defaultAccent: '#18181b',
    tokens: {
      shell: '#e8e8ec',
      bg: '#f3f3f6',
      canvas: '#dcdce2',
      panel: '#f7f7f9',
      control: '#ececf0',
      elevated: '#ffffff',
      hover: '#e4e4e8',
      border: 'rgba(0, 0, 0, 0.12)',
      borderSoft: 'rgba(0, 0, 0, 0.08)',
      ink: '#111114',
      muted: '#63636f',
      danger: '#e11d48',
    },
  },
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

export function resolveThemeTokens(themeId: ThemeId): ThemeTokens {
  return getThemePreset(themeId).tokens;
}

export function applyThemeToDom(opts: {
  themeId: ThemeId | string;
  customCanvasBg?: string | null;
  uiScale?: number | 'compact' | 'normal' | 'large';
}): void {
  if (typeof document === 'undefined') return;

  const normalizedId = normalizeThemeId(opts.themeId);
  const preset = getThemePreset(normalizedId);
  const tokens = preset.tokens;
  const accent = preset.defaultAccent;
  const accentHover = preset.isDark ? '#ffffff' : '#27272a';
  const canvasBg =
    opts.customCanvasBg && isValidHexColor(opts.customCanvasBg)
      ? opts.customCanvasBg
      : tokens.canvas;

  const root = document.documentElement;
  // Legacy Tailwind tokens mapped to silver-monochrome palette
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

  // Unified semantic UI3 tokens
  root.style.setProperty('--bg-shell', tokens.shell);
  root.style.setProperty('--bg-chrome', tokens.bg);
  root.style.setProperty('--bg-panel', tokens.panel);
  root.style.setProperty('--bg-modal', tokens.elevated);
  root.style.setProperty('--bg-field', tokens.control);
  root.style.setProperty(
    '--field-shadow',
    preset.isDark
      ? 'inset 0 1px 2px rgba(0, 0, 0, 0.25)'
      : 'inset 0 1px 2px rgba(0, 0, 0, 0.06)'
  );
  root.style.setProperty('--bg-seg-track', preset.isDark ? '#101013' : '#e4e4e8');
  root.style.setProperty('--bg-canvas', canvasBg);
  root.style.setProperty('--border-subtle', tokens.borderSoft);
  root.style.setProperty(
    '--border-hover',
    preset.isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(0, 0, 0, 0.16)'
  );
  root.style.setProperty(
    '--border-active',
    preset.isDark ? 'rgba(255, 255, 255, 0.28)' : 'rgba(0, 0, 0, 0.32)'
  );
  root.style.setProperty(
    '--inner-highlight',
    preset.isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.08)'
      : 'inset 0 1px 0 rgba(255, 255, 255, 0.85)'
  );
  root.style.setProperty(
    '--surface-shadow',
    preset.isDark
      ? '0 10px 28px rgba(0, 0, 0, 0.32)'
      : '0 8px 24px rgba(0, 0, 0, 0.09), 0 1px 3px rgba(0, 0, 0, 0.06)'
  );
  root.style.setProperty(
    '--shadow-btn',
    preset.isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 1px 2px rgba(0, 0, 0, 0.30)'
      : 'inset 0 1px 0 rgba(255, 255, 255, 0.90), 0 1px 2px rgba(0, 0, 0, 0.07)'
  );
  root.style.setProperty(
    '--shadow-card',
    preset.isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.07), 0 2px 10px rgba(0, 0, 0, 0.24)'
      : 'inset 0 1px 0 rgba(255, 255, 255, 0.90), 0 1px 4px rgba(0, 0, 0, 0.06), 0 2px 8px rgba(0, 0, 0, 0.04)'
  );
  root.style.setProperty(
    '--shadow-artboard',
    preset.isDark
      ? '0 6px 16px rgba(0, 0, 0, 0.36)'
      : '0 3px 10px rgba(0, 0, 0, 0.11), 0 1px 2px rgba(0, 0, 0, 0.06)'
  );
  root.style.setProperty(
    '--spotlight-ring-glow',
    preset.isDark
      ? '0 0 0 3px rgba(56, 189, 248, 0.24), 0 0 24px rgba(56, 189, 248, 0.28)'
      : '0 0 0 3px rgba(2, 132, 199, 0.20), 0 0 18px rgba(2, 132, 199, 0.22)'
  );
  root.style.setProperty(
    '--toggle-track-off',
    preset.isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(0, 0, 0, 0.16)'
  );
  root.style.setProperty(
    '--toggle-knob-off',
    preset.isDark ? '#d4d4d8' : '#ffffff'
  );
  root.style.setProperty('--badge-ai-fg', preset.isDark ? '#fbbf24' : '#b45309');
  root.style.setProperty(
    '--badge-ai-border',
    preset.isDark ? 'rgba(251, 191, 36, 0.30)' : 'rgba(180, 83, 9, 0.28)'
  );
  root.style.setProperty('--badge-fig-fg', preset.isDark ? '#c084fc' : '#7e22ce');
  root.style.setProperty(
    '--badge-fig-border',
    preset.isDark ? 'rgba(192, 132, 252, 0.30)' : 'rgba(126, 34, 206, 0.26)'
  );
  root.style.setProperty('--badge-svg-fg', preset.isDark ? '#34d399' : '#047857');
  root.style.setProperty(
    '--badge-svg-border',
    preset.isDark ? 'rgba(52, 211, 153, 0.30)' : 'rgba(4, 120, 87, 0.26)'
  );
  root.style.setProperty('--badge-task-fg', preset.isDark ? '#38bdf8' : '#0369a1');
  root.style.setProperty(
    '--badge-task-border',
    preset.isDark ? 'rgba(56, 189, 248, 0.30)' : 'rgba(3, 105, 161, 0.26)'
  );
  root.style.setProperty('--badge-print-fg', preset.isDark ? '#fb7185' : '#be123c');
  root.style.setProperty(
    '--badge-print-border',
    preset.isDark ? 'rgba(251, 113, 133, 0.32)' : 'rgba(190, 18, 60, 0.28)'
  );
  root.style.setProperty(
    '--draft-bg',
    preset.isDark
      ? 'linear-gradient(180deg, rgba(245, 158, 11, 0.11) 0%, rgba(245, 158, 11, 0.04) 100%)'
      : 'linear-gradient(180deg, rgba(245, 158, 11, 0.13) 0%, rgba(245, 158, 11, 0.05) 100%)'
  );
  root.style.setProperty(
    '--draft-border',
    preset.isDark ? 'rgba(251, 191, 36, 0.26)' : 'rgba(180, 83, 9, 0.28)'
  );
  root.style.setProperty('--draft-icon', preset.isDark ? '#fbbf24' : '#b45309');
  root.style.setProperty('--text-primary', tokens.ink);
  root.style.setProperty('--text-secondary', preset.isDark ? '#a1a1aa' : '#52525b');
  root.style.setProperty('--text-muted', tokens.muted);
  root.style.setProperty(
    '--seg-active-bg',
    preset.isDark
      ? 'linear-gradient(180deg, #2d2d33 0%, #25252a 100%)'
      : 'linear-gradient(180deg, #ffffff 0%, #f4f4f6 100%)'
  );
  root.style.setProperty(
    '--seg-active-shadow',
    preset.isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.12), 0 1px 3px rgba(0, 0, 0, 0.45)'
      : 'inset 0 1px 0 #ffffff, 0 1px 3px rgba(0, 0, 0, 0.12)'
  );
  root.style.setProperty(
    '--card-active-bg',
    preset.isDark
      ? 'linear-gradient(180deg, #25252b 0%, #1e1e23 100%)'
      : 'linear-gradient(180deg, #ffffff 0%, #f4f4f6 100%)'
  );
  root.style.setProperty(
    '--card-active-shadow',
    preset.isDark
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.12), 0 4px 16px rgba(0, 0, 0, 0.35)'
      : 'inset 0 1px 0 #ffffff, 0 4px 12px rgba(0, 0, 0, 0.08)'
  );
  root.style.setProperty(
    '--cta-bg',
    preset.isDark
      ? 'linear-gradient(180deg, #ffffff 0%, #e4e4e7 100%)'
      : 'linear-gradient(180deg, #27272a 0%, #111114 100%)'
  );
  root.style.setProperty(
    '--cta-bg-hover',
    preset.isDark
      ? 'linear-gradient(180deg, #ffffff 0%, #f4f4f6 100%)'
      : 'linear-gradient(180deg, #323238 0%, #18181b 100%)'
  );
  root.style.setProperty('--cta-text', preset.isDark ? '#09090b' : '#ffffff');
  root.style.setProperty(
    '--cta-shadow',
    preset.isDark
      ? '0 1px 2px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.9)'
      : '0 1px 3px rgba(0, 0, 0, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.16)'
  );
  root.style.setProperty('--tool-active-bg', preset.isDark ? '#f4f4f6' : '#18181b');
  root.style.setProperty('--tool-active-fg', preset.isDark ? '#09090b' : '#ffffff');
  root.style.setProperty('--canvas-selection', getCanvasSelectionColor(preset.id));
  root.style.setProperty('--canvas-guide-bleed', preset.isDark ? '#f43f5e' : '#e11d48');
  root.style.setProperty('--canvas-guide-safe', getCanvasSelectionColor(preset.id));

  const scalePct = normalizeUiScale(opts.uiScale);
  root.style.setProperty('--ui-scale', (scalePct / 100).toFixed(3));
  root.dataset.theme = preset.id;
  root.dataset.uiScale = uiScaleToTier(scalePct);

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        THEME_CACHE_KEY,
        JSON.stringify({
          themeId: preset.id,
          customCanvasBg: opts.customCanvasBg ?? null,
          uiScale: scalePct,
        })
      );
    }
  } catch {
    // Ignore storage errors (e.g. private mode or restricted environments).
  }
}

export function applyCachedThemeEarly(): void {
  if (typeof document === 'undefined') return;
  let cached: {
    themeId?: unknown;
    customCanvasBg?: unknown;
    uiScale?: unknown;
  } = {};
  try {
    const raw =
      typeof window !== 'undefined' && window.localStorage
        ? window.localStorage.getItem(THEME_CACHE_KEY)
        : null;
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object') {
        cached = parsed as typeof cached;
      }
    }
  } catch {
    cached = {};
  }

  applyThemeToDom({
    themeId: normalizeThemeId(cached.themeId),
    customCanvasBg:
      typeof cached.customCanvasBg === 'string' ? cached.customCanvasBg : null,
    uiScale: normalizeUiScale(cached.uiScale),
  });
}
