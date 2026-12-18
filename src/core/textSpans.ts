import { resolveEffectiveFontStyle } from './fonts';
import { clamp } from './math';
import { clonePaint } from './paint';
import type {
  FontFamily,
  FontStyle,
  Paint,
  TextLayer,
  TextStyleSpan,
} from './types';

export type TextSpanStylePatch = Partial<Omit<TextStyleSpan, 'start' | 'end'>>;

export interface ResolvedTextRun {
  text: string;
  start: number;
  end: number;
  fill: Paint;
  fontSize: number;
  fontWeight: 400 | 700;
  fontStyle: FontStyle;
  fontFamily: FontFamily;
  letterSpacing: number;
  hasSpanOverride: boolean;
}

function samePaintValue(a: Paint | undefined, b: Paint | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (typeof a === 'string' && typeof b === 'string') {
    return a.toLowerCase() === b.toLowerCase();
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

function sameSpanStyle(a: TextSpanStylePatch, b: TextSpanStylePatch): boolean {
  return (
    samePaintValue(a.fill, b.fill) &&
    a.fontSize === b.fontSize &&
    a.fontWeight === b.fontWeight &&
    a.fontStyle === b.fontStyle &&
    a.fontFamily === b.fontFamily &&
    a.letterSpacing === b.letterSpacing
  );
}

function hasAnyStyleField(style: TextSpanStylePatch): boolean {
  return (
    style.fill !== undefined ||
    style.fontSize !== undefined ||
    style.fontWeight !== undefined ||
    style.fontStyle !== undefined ||
    style.fontFamily !== undefined ||
    style.letterSpacing !== undefined
  );
}

function cloneStylePatch(style: TextSpanStylePatch): TextSpanStylePatch {
  const out: TextSpanStylePatch = {};
  if (style.fill !== undefined) {
    const cloned = clonePaint(style.fill);
    if (cloned !== null) out.fill = cloned;
  }
  if (style.fontSize !== undefined && Number.isFinite(style.fontSize)) {
    out.fontSize = clamp(style.fontSize, 6, 1000);
  }
  if (style.fontWeight === 400 || style.fontWeight === 700) {
    out.fontWeight = style.fontWeight;
  }
  if (style.fontStyle === 'normal' || style.fontStyle === 'italic') {
    out.fontStyle = style.fontStyle;
  }
  if (typeof style.fontFamily === 'string' && style.fontFamily.trim().length > 0) {
    out.fontFamily = style.fontFamily;
  }
  if (style.letterSpacing !== undefined && Number.isFinite(style.letterSpacing)) {
    out.letterSpacing = clamp(style.letterSpacing, -20, 200);
  }
  return out;
}

function stripBaseRedundancies(
  style: TextSpanStylePatch,
  base: Pick<
    TextLayer,
    'fill' | 'fontSize' | 'fontWeight' | 'fontStyle' | 'fontFamily' | 'letterSpacing'
  >
): TextSpanStylePatch {
  const out = cloneStylePatch(style);
  if (out.fill !== undefined && samePaintValue(out.fill, base.fill)) {
    delete out.fill;
  }
  if (out.fontSize !== undefined && Math.abs(out.fontSize - base.fontSize) < 1e-4) {
    delete out.fontSize;
  }
  if (out.fontWeight !== undefined && out.fontWeight === base.fontWeight) {
    delete out.fontWeight;
  }
  if (
    out.fontStyle !== undefined &&
    out.fontStyle === (base.fontStyle ?? 'normal')
  ) {
    delete out.fontStyle;
  }
  if (out.fontFamily !== undefined && out.fontFamily === base.fontFamily) {
    delete out.fontFamily;
  }
  if (
    out.letterSpacing !== undefined &&
    Math.abs(out.letterSpacing - (base.letterSpacing ?? 0)) < 1e-4
  ) {
    delete out.letterSpacing;
  }
  return out;
}

export function normalizeTextSpans(
  spans: TextStyleSpan[] | undefined,
  contentLength: number,
  base?: Pick<
    TextLayer,
    'fill' | 'fontSize' | 'fontWeight' | 'fontStyle' | 'fontFamily' | 'letterSpacing'
  >
): TextStyleSpan[] {
  if (!spans || spans.length === 0 || contentLength <= 0) return [];

  const clamped: Array<{ start: number; end: number; style: TextSpanStylePatch }> = [];
  const cuts = new Set<number>();

  for (const sp of spans) {
    const start = clamp(Math.floor(sp.start), 0, contentLength);
    const end = clamp(Math.floor(sp.end), 0, contentLength);
    if (end <= start) continue;
    const style = base ? stripBaseRedundancies(sp, base) : cloneStylePatch(sp);
    if (!hasAnyStyleField(style)) continue;
    clamped.push({ start, end, style });
    cuts.add(start);
    cuts.add(end);
  }

  if (clamped.length === 0) return [];

  const sortedCuts = Array.from(cuts).sort((a, b) => a - b);
  const merged: TextStyleSpan[] = [];

  for (let i = 0; i < sortedCuts.length - 1; i += 1) {
    const segStart = sortedCuts[i];
    const segEnd = sortedCuts[i + 1];
    if (segEnd <= segStart) continue;

    let combined: TextSpanStylePatch = {};
    for (const item of clamped) {
      if (item.start <= segStart && item.end >= segEnd) {
        combined = { ...combined, ...item.style };
      }
    }
    const clean = base ? stripBaseRedundancies(combined, base) : cloneStylePatch(combined);
    if (!hasAnyStyleField(clean)) continue;

    const prev = merged[merged.length - 1];
    if (prev && prev.end === segStart && sameSpanStyle(prev, clean)) {
      prev.end = segEnd;
    } else {
      merged.push({ start: segStart, end: segEnd, ...clean });
    }
  }

  return merged;
}

export function applyTextSpanPatch(
  layer: TextLayer,
  rawStart: number,
  rawEnd: number,
  patch: TextSpanStylePatch
): TextLayer {
  const len = (layer.content || '').length;
  const start = clamp(Math.floor(Math.min(rawStart, rawEnd)), 0, len);
  const end = clamp(Math.floor(Math.max(rawStart, rawEnd)), 0, len);
  if (end <= start) return layer;

  const cleanPatch = cloneStylePatch(patch);
  if (!hasAnyStyleField(cleanPatch)) return layer;

  // Selecting the entire text updates base properties cleanly and strips overridden fields from spans.
  if (start === 0 && end >= len) {
    const nextLayer: TextLayer = {
      ...layer,
      ...(cleanPatch.fill !== undefined ? { fill: cleanPatch.fill } : {}),
      ...(cleanPatch.fontSize !== undefined ? { fontSize: cleanPatch.fontSize } : {}),
      ...(cleanPatch.fontWeight !== undefined ? { fontWeight: cleanPatch.fontWeight } : {}),
      ...(cleanPatch.fontStyle !== undefined ? { fontStyle: cleanPatch.fontStyle } : {}),
      ...(cleanPatch.fontFamily !== undefined ? { fontFamily: cleanPatch.fontFamily } : {}),
      ...(cleanPatch.letterSpacing !== undefined
        ? { letterSpacing: cleanPatch.letterSpacing }
        : {}),
    };
    if (layer.spans && layer.spans.length > 0) {
      const stripped = layer.spans.map((sp) => {
        const copy: TextStyleSpan = { ...sp };
        if (cleanPatch.fill !== undefined) delete copy.fill;
        if (cleanPatch.fontSize !== undefined) delete copy.fontSize;
        if (cleanPatch.fontWeight !== undefined) delete copy.fontWeight;
        if (cleanPatch.fontStyle !== undefined) delete copy.fontStyle;
        if (cleanPatch.fontFamily !== undefined) delete copy.fontFamily;
        if (cleanPatch.letterSpacing !== undefined) delete copy.letterSpacing;
        return copy;
      });
      const normalized = normalizeTextSpans(stripped, len, nextLayer);
      if (normalized.length > 0) {
        nextLayer.spans = normalized;
      } else {
        delete nextLayer.spans;
      }
    }
    return nextLayer;
  }

  const nextSpans = normalizeTextSpans(
    [...(layer.spans ?? []), { start, end, ...cleanPatch }],
    len,
    layer
  );
  if (nextSpans.length === 0) {
    if (!layer.spans || layer.spans.length === 0) return layer;
    const copy = { ...layer };
    delete copy.spans;
    return copy;
  }
  return {
    ...layer,
    spans: nextSpans,
  };
}

export function clearTextSpanRange(
  layer: TextLayer,
  rawStart: number,
  rawEnd: number
): TextLayer {
  if (!layer.spans || layer.spans.length === 0) return layer;
  const len = (layer.content || '').length;
  const start = clamp(Math.floor(Math.min(rawStart, rawEnd)), 0, len);
  const end = clamp(Math.floor(Math.max(rawStart, rawEnd)), 0, len);
  if (end <= start) return layer;

  const next: TextStyleSpan[] = [];
  for (const sp of layer.spans) {
    if (sp.end <= start || sp.start >= end) {
      next.push(sp);
      continue;
    }
    if (sp.start < start) {
      next.push({ ...sp, end: start });
    }
    if (sp.end > end) {
      next.push({ ...sp, start: end });
    }
  }
  const normalized = normalizeTextSpans(next, len, layer);
  if (normalized.length === 0) {
    const copy = { ...layer };
    delete copy.spans;
    return copy;
  }
  return { ...layer, spans: normalized };
}

export function adjustSpansForTextEdit(
  spans: TextStyleSpan[] | undefined,
  prevText: string,
  nextText: string
): TextStyleSpan[] | undefined {
  if (!spans || spans.length === 0) return undefined;
  if (prevText === nextText) return spans;
  if (nextText.length === 0) return undefined;

  let prefix = 0;
  const minLen = Math.min(prevText.length, nextText.length);
  while (prefix < minLen && prevText.charCodeAt(prefix) === nextText.charCodeAt(prefix)) {
    prefix += 1;
  }

  let prevSuffix = prevText.length;
  let nextSuffix = nextText.length;
  while (
    prevSuffix > prefix &&
    nextSuffix > prefix &&
    prevText.charCodeAt(prevSuffix - 1) === nextText.charCodeAt(nextSuffix - 1)
  ) {
    prevSuffix -= 1;
    nextSuffix -= 1;
  }

  const removedEnd = prevSuffix;
  const delta = nextText.length - prevText.length;
  const adjusted: TextStyleSpan[] = [];

  for (const sp of spans) {
    let s = sp.start;
    let e = sp.end;

    if (e <= prefix) {
      // Entirely before edit; if pure insertion right at e and inside span boundary, don't expand unless strictly inside
      adjusted.push({ ...sp, start: s, end: e });
      continue;
    }

    if (s >= removedEnd) {
      // Entirely after edit
      s += delta;
      e += delta;
    } else {
      // Overlaps edited region
      if (s > prefix) {
        s = prefix;
      }
      if (e < removedEnd) {
        e = prefix;
      } else {
        e += delta;
      }
    }

    if (e > s) {
      adjusted.push({ ...sp, start: s, end: e });
    }
  }

  const normalized = normalizeTextSpans(adjusted, nextText.length);
  return normalized.length > 0 ? normalized : undefined;
}

export function resolveRangeTextStyle(
  layer: TextLayer,
  rawStart: number,
  rawEnd: number
): {
  fill: Paint;
  fontSize: number;
  fontWeight: 400 | 700;
  fontStyle: FontStyle;
  fontFamily: FontFamily;
  letterSpacing: number;
  hasCustomStyle: boolean;
} {
  const len = (layer.content || '').length;
  const start = clamp(Math.floor(Math.min(rawStart, rawEnd)), 0, len);
  const end = clamp(Math.floor(Math.max(rawStart, rawEnd)), 0, len);
  const baseStyle: FontStyle = resolveEffectiveFontStyle(
    layer.fontFamily,
    layer.fontStyle
  );

  if (end <= start || !layer.spans || layer.spans.length === 0) {
    return {
      fill: layer.fill,
      fontSize: layer.fontSize,
      fontWeight: layer.fontWeight,
      fontStyle: baseStyle,
      fontFamily: layer.fontFamily,
      letterSpacing: layer.letterSpacing ?? 0,
      hasCustomStyle: false,
    };
  }

  const overlapping = layer.spans.filter((sp) => sp.end > start && sp.start < end);
  if (overlapping.length === 0) {
    return {
      fill: layer.fill,
      fontSize: layer.fontSize,
      fontWeight: layer.fontWeight,
      fontStyle: baseStyle,
      fontFamily: layer.fontFamily,
      letterSpacing: layer.letterSpacing ?? 0,
      hasCustomStyle: false,
    };
  }

  // Pick the style at the start of the selection for intuitive Inspector controls
  const lead = overlapping.find((sp) => sp.start <= start && sp.end > start) ?? overlapping[0];
  const fam = lead.fontFamily ?? layer.fontFamily;
  return {
    fill: lead.fill ?? layer.fill,
    fontSize: lead.fontSize ?? layer.fontSize,
    fontWeight: lead.fontWeight ?? layer.fontWeight,
    fontStyle: resolveEffectiveFontStyle(fam, lead.fontStyle ?? layer.fontStyle),
    fontFamily: fam,
    letterSpacing: lead.letterSpacing ?? layer.letterSpacing ?? 0,
    hasCustomStyle: true,
  };
}

export function sliceTextIntoStyledRuns(
  layer: TextLayer,
  text: string,
  contentOffset: number
): ResolvedTextRun[] {
  const baseStyle: FontStyle = resolveEffectiveFontStyle(
    layer.fontFamily,
    layer.fontStyle
  );
  const baseTracking = layer.letterSpacing ?? 0;

  if (!text) return [];
  const spans = layer.spans;
  if (!spans || spans.length === 0) {
    return [
      {
        text,
        start: contentOffset,
        end: contentOffset + text.length,
        fill: layer.fill,
        fontSize: layer.fontSize,
        fontWeight: layer.fontWeight,
        fontStyle: baseStyle,
        fontFamily: layer.fontFamily,
        letterSpacing: baseTracking,
        hasSpanOverride: false,
      },
    ];
  }

  const rangeStart = contentOffset;
  const rangeEnd = contentOffset + text.length;
  const cuts = new Set<number>([rangeStart, rangeEnd]);

  for (const sp of spans) {
    if (sp.end <= rangeStart || sp.start >= rangeEnd) continue;
    cuts.add(Math.max(rangeStart, sp.start));
    cuts.add(Math.min(rangeEnd, sp.end));
  }

  const sorted = Array.from(cuts).sort((a, b) => a - b);
  const runs: ResolvedTextRun[] = [];

  for (let i = 0; i < sorted.length - 1; i += 1) {
    const s = sorted[i];
    const e = sorted[i + 1];
    if (e <= s) continue;
    const slice = text.slice(s - rangeStart, e - rangeStart);
    if (!slice) continue;

    let style: TextSpanStylePatch = {};
    for (const sp of spans) {
      if (sp.start <= s && sp.end >= e) {
        style = { ...style, ...sp };
      }
    }
    const fam = style.fontFamily ?? layer.fontFamily;
    runs.push({
      text: slice,
      start: s,
      end: e,
      fill: style.fill ?? layer.fill,
      fontSize: style.fontSize ?? layer.fontSize,
      fontWeight: style.fontWeight ?? layer.fontWeight,
      fontStyle: resolveEffectiveFontStyle(fam, style.fontStyle ?? layer.fontStyle),
      fontFamily: fam,
      letterSpacing: style.letterSpacing ?? baseTracking,
      hasSpanOverride: hasAnyStyleField(style),
    });
  }

  return runs;
}
