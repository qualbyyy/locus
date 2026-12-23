import { httpFetch, isTauri } from '../platform/io';
import {
  PROJECT_FONT_MAX_BYTES,
  registerProjectFontFromBytes,
  type ProjectFontEntry,
} from './fonts';
import type { FontStyle } from './types';

export interface GoogleFontSuggestion {
  family: string;
  category: 'sans' | 'serif' | 'display' | 'handwriting' | 'mono';
}

export const POPULAR_GOOGLE_FONTS: GoogleFontSuggestion[] = [
  { family: 'Montserrat', category: 'sans' },
  { family: 'Roboto', category: 'sans' },
  { family: 'Open Sans', category: 'sans' },
  { family: 'Rubik', category: 'sans' },
  { family: 'Nunito', category: 'sans' },
  { family: 'PT Sans', category: 'sans' },
  { family: 'PT Serif', category: 'serif' },
  { family: 'Cormorant Garamond', category: 'serif' },
  { family: 'Lora', category: 'serif' },
  { family: 'Oswald', category: 'display' },
  { family: 'Raleway', category: 'sans' },
  { family: 'Comfortaa', category: 'display' },
  { family: 'Caveat', category: 'handwriting' },
  { family: 'Pacifico', category: 'handwriting' },
  { family: 'Fira Code', category: 'mono' },
];

export interface ParsedFontFace {
  family: string;
  weight: number;
  style: FontStyle;
  url: string;
  unicodeRange?: string;
}

function normalizeRemoteUrl(raw: string): URL {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Укажите ссылку на шрифт или CSS');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Некорректный URL');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Поддерживаются только ссылки http:// и https://');
  }
  return parsed;
}

function inferFileNameFromUrl(url: string, fallbackFamily?: string): string {
  try {
    const parsed = new URL(url);
    const segment = parsed.pathname.split('/').filter(Boolean).pop();
    if (segment && /\.(ttf|otf|woff2|woff)$/i.test(segment)) {
      return decodeURIComponent(segment);
    }
  } catch {
    // ignore
  }
  const base = (fallbackFamily || 'font').replace(/[^a-zA-Z0-9_-]+/g, '-');
  return `${base}.ttf`;
}

function unquoteCssValue(value: string): string {
  return value.trim().replace(/^['"]|['"]$/g, '');
}

/**
 * Extracts @font-face descriptors from a stylesheet (e.g. Google Fonts CSS2).
 */
export function parseFontFaceCss(cssText: string, baseUrl: string): ParsedFontFace[] {
  const faces: ParsedFontFace[] = [];
  const blockRegex = /@font-face\s*\{([^}]*)\}/gi;
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(cssText)) !== null) {
    const body = match[1];
    const familyMatch = body.match(/font-family\s*:\s*([^;]+)/i);
    const weightMatch = body.match(/font-weight\s*:\s*([^;]+)/i);
    const styleMatch = body.match(/font-style\s*:\s*([^;]+)/i);
    const unicodeMatch = body.match(/unicode-range\s*:\s*([^;]+)/i);
    const srcMatch = body.match(/src\s*:\s*([^;]+)/i);

    if (!srcMatch) continue;
    const urlMatches = Array.from(srcMatch[1].matchAll(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/gi));
    if (urlMatches.length === 0) continue;

    // Prefer woff2/ttf/otf over legacy formats if multiple url() are listed in src
    const preferred =
      urlMatches.find((m) => /\.(ttf|otf|woff2)(\?|$)/i.test(m[2])) ?? urlMatches[0];
    let resolvedUrl: string;
    try {
      resolvedUrl = new URL(preferred[2].trim(), baseUrl).toString();
    } catch {
      continue;
    }

    const family = familyMatch ? unquoteCssValue(familyMatch[1].split(',')[0]) : '';
    const weightNum = weightMatch ? parseInt(weightMatch[1].trim(), 10) : 400;
    const weight = Number.isFinite(weightNum)
      ? Math.max(1, Math.min(1000, Math.round(weightNum)))
      : 400;
    const style: FontStyle =
      styleMatch && /italic|oblique/i.test(styleMatch[1]) ? 'italic' : 'normal';

    faces.push({
      family,
      weight,
      style,
      url: resolvedUrl,
      unicodeRange: unicodeMatch?.[1]?.trim(),
    });
  }

  return faces;
}

/**
 * Picks at most one @font-face per (weight, style) slot, preferring full/non-subset fonts
 * or Cyrillic/Latin subsets when Google Fonts returns unicode-range blocks.
 */
function selectBestFacesPerVariant(faces: ParsedFontFace[]): ParsedFontFace[] {
  const grouped = new Map<string, ParsedFontFace[]>();
  for (const face of faces) {
    const key = `${face.weight}:${face.style}`;
    const list = grouped.get(key) ?? [];
    list.push(face);
    grouped.set(key, list);
  }

  const result: ParsedFontFace[] = [];
  for (const variants of grouped.values()) {
    const full = variants.find((v) => !v.unicodeRange);
    if (full) {
      result.push(full);
      continue;
    }
    const cyrillic = variants.find((v) => /U\+0400/i.test(v.unicodeRange ?? ''));
    const latin = variants.find((v) => /U\+0000-00FF/i.test(v.unicodeRange ?? ''));
    result.push(cyrillic ?? latin ?? variants[variants.length - 1]);
  }
  return result;
}

async function fetchBytesWithLimit(url: string): Promise<{ bytes: Uint8Array; contentType: string }> {
  const response = await httpFetch(url);
  if (!response.ok) {
    throw new Error(`Ошибка загрузки (${response.status} ${response.statusText})`);
  }
  const contentLength = Number(response.headers.get('content-length') ?? '0');
  if (contentLength > PROJECT_FONT_MAX_BYTES) {
    throw new Error('Файл шрифта превышает ограничение 10 МБ');
  }
  const contentType = response.headers.get('content-type') ?? '';
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > PROJECT_FONT_MAX_BYTES) {
    throw new Error('Файл шрифта превышает ограничение 10 МБ');
  }
  return { bytes: new Uint8Array(buffer), contentType };
}

async function importFromCssText(params: {
  cssText: string;
  baseUrl: string;
  familyOverride?: string;
}): Promise<ProjectFontEntry[]> {
  const parsed = parseFontFaceCss(params.cssText, params.baseUrl);
  if (parsed.length === 0) {
    throw new Error('В CSS не найдены правила @font-face со ссылками на шрифты');
  }
  const selected = selectBestFacesPerVariant(parsed);
  const entries: ProjectFontEntry[] = [];

  for (const face of selected) {
    const { bytes } = await fetchBytesWithLimit(face.url);
    const familyName = params.familyOverride?.trim() || face.family || undefined;
    const entry = await registerProjectFontFromBytes({
      bytes,
      fileName: inferFileNameFromUrl(face.url, familyName),
      family: familyName,
      weight: face.weight,
      style: face.style,
    });
    entries.push(entry);
  }

  return entries;
}

export async function importFontFromUrl(params: {
  url: string;
  familyOverride?: string;
}): Promise<ProjectFontEntry[]> {
  const parsedUrl = normalizeRemoteUrl(params.url);
  const urlStr = parsedUrl.toString();

  // In Tauri, request Google Fonts CSS with a non-woff2 User-Agent so Google returns
  // complete .ttf files (all glyphs in one file instead of unicode-range subsets).
  const isGoogleCss =
    parsedUrl.hostname === 'fonts.googleapis.com' &&
    parsedUrl.pathname.startsWith('/css');

  const response = await httpFetch(
    urlStr,
    isGoogleCss && isTauri() ? { headers: { 'User-Agent': 'curl/8.0' } } : undefined
  );

  if (!response.ok) {
    throw new Error(`Сервер вернул ошибку ${response.status}`);
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  const looksLikeCss =
    contentType.includes('text/css') ||
    isGoogleCss ||
    /\.css(\?|$)/i.test(parsedUrl.pathname);

  if (looksLikeCss) {
    const cssText = await response.text();
    return importFromCssText({
      cssText,
      baseUrl: urlStr,
      familyOverride: params.familyOverride,
    });
  }

  if (contentType.includes('text/html')) {
    throw new Error('Ссылка ведёт на HTML-страницу, а не на файл шрифта или CSS');
  }

  const contentLength = Number(response.headers.get('content-length') ?? '0');
  if (contentLength > PROJECT_FONT_MAX_BYTES) {
    throw new Error('Файл шрифта превышает ограничение 10 МБ');
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > PROJECT_FONT_MAX_BYTES) {
    throw new Error('Файл шрифта превышает ограничение 10 МБ');
  }

  const bytes = new Uint8Array(buffer);
  const entry = await registerProjectFontFromBytes({
    bytes,
    fileName: inferFileNameFromUrl(urlStr, params.familyOverride),
    family: params.familyOverride?.trim() || undefined,
  });
  return [entry];
}

function buildGoogleFontCssUrl(
  encodedFamily: string,
  weights: number[],
  includeItalic: boolean
): string {
  const uniqueWeights = Array.from(new Set(weights)).sort((a, b) => a - b);
  if (includeItalic) {
    const tuples: string[] = [];
    for (const w of uniqueWeights) tuples.push(`0,${w}`);
    for (const w of uniqueWeights) tuples.push(`1,${w}`);
    tuples.sort();
    return `https://fonts.googleapis.com/css2?family=${encodedFamily}:ital,wght@${tuples.join(';')}`;
  }
  return `https://fonts.googleapis.com/css2?family=${encodedFamily}:wght@${uniqueWeights.join(';')}`;
}

export async function importGoogleFont(params: {
  family: string;
  weights: number[];
  includeItalic: boolean;
}): Promise<ProjectFontEntry[]> {
  const cleanFamily = params.family.trim();
  if (!cleanFamily) {
    throw new Error('Введите название шрифта из Google Fonts');
  }
  const weights = params.weights.length > 0 ? params.weights : [400];
  const encodedFamily = encodeURIComponent(cleanFamily).replace(/%20/g, '+');

  // Google Fonts CSS2 returns HTTP 400 if any requested weight/italic variant does not exist
  // for the family (e.g. display fonts with only 400 normal). Try graceful fallbacks.
  const candidateUrls: string[] = [
    buildGoogleFontCssUrl(encodedFamily, weights, params.includeItalic),
  ];
  if (params.includeItalic) {
    candidateUrls.push(buildGoogleFontCssUrl(encodedFamily, weights, false));
  }
  if (weights.length > 1 || weights[0] !== 400) {
    candidateUrls.push(buildGoogleFontCssUrl(encodedFamily, [400], false));
  }
  candidateUrls.push(`https://fonts.googleapis.com/css2?family=${encodedFamily}`);

  const uniqueUrls = Array.from(new Set(candidateUrls));
  const fetchInit = isTauri() ? { headers: { 'User-Agent': 'curl/8.0' } } : undefined;

  let matchedUrl: string | null = null;
  let matchedCss: string | null = null;
  let lastStatus = 0;

  for (const cssUrl of uniqueUrls) {
    const response = await httpFetch(cssUrl, fetchInit);
    lastStatus = response.status;
    if (response.ok) {
      matchedUrl = cssUrl;
      matchedCss = await response.text();
      break;
    }
    if (response.status !== 400 && response.status !== 404) {
      throw new Error(`Google Fonts вернул ошибку ${response.status}`);
    }
  }

  if (!matchedUrl || !matchedCss) {
    throw new Error(
      `Шрифт «${cleanFamily}» не найден в Google Fonts (${lastStatus || 'ошибка'})`
    );
  }

  return importFromCssText({
    cssText: matchedCss,
    baseUrl: matchedUrl,
    familyOverride: cleanFamily,
  });
}
