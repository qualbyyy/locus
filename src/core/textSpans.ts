import { normalizeFontWeight, resolveEffectiveFontStyle } from './fonts';
import { clamp } from './math';
import { clonePaint } from './paint';
import type {
  FontFamily,
  FontStyle,
  FontWeight,
  Paint,
  TextLayer,
  TextStyleSpan,
  TextTransform,
} from './types';

type SpanStyle = Omit<TextStyleSpan, 'start' | 'end'>;
export type TextSpanStylePatch = Pick<SpanStyle,
  'fill' | 'fontWeight' | 'fontStyle' | 'fontSize' | 'letterSpacing' | 'underline' | 'textTransform'
>;

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
export function graphemes(text: string) {
  return segmenter.segment(text);
}

function safeRange(text: string, a: number, b: number) {
  const lo = clamp(Math.floor(Math.min(a, b)), 0, text.length);
  const hi = clamp(Math.floor(Math.max(a, b)), 0, text.length);
  if (!(hi > lo)) return { start: 0, end: 0 };
  const segments = graphemes(text);
  const last = segments.containing(hi - 1)!;
  return { start: segments.containing(lo)!.index, end: last.index + last.segment.length };
}

export interface ResolvedTextRun {
  text: string;
  start: number;
  end: number;
  fill: Paint;
  fontSize: number;
  fontWeight: FontWeight;
  fontStyle: FontStyle;
  fontFamily: FontFamily;
  letterSpacing: number;
  underline: boolean;
  textTransform: TextTransform;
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

function sameSpanStyle(a: SpanStyle, b: SpanStyle): boolean {
  return (
    samePaintValue(a.fill, b.fill) &&
    a.fontSize === b.fontSize &&
    a.fontWeight === b.fontWeight &&
    a.fontStyle === b.fontStyle &&
    a.fontFamily === b.fontFamily &&
    a.underline === b.underline &&
    a.textTransform === b.textTransform &&
    a.letterSpacing === b.letterSpacing
  );
}

function hasAnyStyleField(style: SpanStyle): boolean {
  return (
    style.fill !== undefined ||
    style.fontSize !== undefined ||
    style.fontWeight !== undefined ||
    style.fontStyle !== undefined ||
    style.fontFamily !== undefined ||
    style.underline !== undefined ||
    style.textTransform !== undefined ||
    style.letterSpacing !== undefined
  );
}

function cloneStylePatch(style: SpanStyle): SpanStyle {
  const out: SpanStyle = {};
  if (style.fill !== undefined) {
    const cloned = clonePaint(style.fill);
    if (cloned !== null) out.fill = cloned;
  }
  if (style.fontSize !== undefined && Number.isFinite(style.fontSize)) {
    out.fontSize = clamp(style.fontSize, 6, 1000);
  }
  if (style.fontWeight !== undefined && Number.isFinite(style.fontWeight)) {
    out.fontWeight = normalizeFontWeight(style.fontWeight);
  }
  if (style.fontStyle === 'normal' || style.fontStyle === 'italic') {
    out.fontStyle = style.fontStyle;
  }
  if (typeof style.fontFamily === 'string' && style.fontFamily.trim().length > 0) {
    out.fontFamily = style.fontFamily;
  }
  if (typeof style.underline === 'boolean') out.underline = style.underline;
  if (style.textTransform === 'none' || style.textTransform === 'uppercase' || style.textTransform === 'lowercase') {
    out.textTransform = style.textTransform;
  }
  if (style.letterSpacing !== undefined && Number.isFinite(style.letterSpacing)) {
    out.letterSpacing = clamp(style.letterSpacing, -20, 200);
  }
  return out;
}

function stripBaseRedundancies(
  style: SpanStyle,
  base: Pick<
    TextLayer,
    'fill' | 'fontSize' | 'fontWeight' | 'fontStyle' | 'fontFamily' | 'letterSpacing' | 'underline' | 'textTransform' | 'content'
  >
): SpanStyle {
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
  if (out.underline === (base.underline ?? false)) delete out.underline;
  if (out.textTransform === (base.textTransform ?? 'none')) delete out.textTransform;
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
  content: number | string,
  base?: Pick<
    TextLayer,
    'fill' | 'fontSize' | 'fontWeight' | 'fontStyle' | 'fontFamily' | 'letterSpacing' | 'underline' | 'textTransform' | 'content'
  >
): TextStyleSpan[] {
  const source = typeof content === 'string' ? content : base?.content;
  const contentLength = typeof content === 'number' ? content : content.length;
  if (!spans || spans.length === 0 || contentLength <= 0) return [];

  const clamped: Array<{ start: number; end: number; style: SpanStyle }> = [];
  const cuts = new Set<number>();

  for (const sp of spans) {
    if (!Number.isFinite(sp.start) || !Number.isFinite(sp.end) || sp.end <= sp.start) continue;
    const { start, end } = source ? safeRange(source, sp.start, sp.end) : {
      start: clamp(Math.floor(sp.start), 0, contentLength),
      end: clamp(Math.floor(sp.end), 0, contentLength),
    };
    if (end <= start) continue;
    const style = cloneStylePatch(sp);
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

    let combined: SpanStyle = {};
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
  const { start, end } = safeRange(layer.content, rawStart, rawEnd);
  if (end <= start) return layer;

  const cleanPatch = cloneStylePatch(patch);
  delete cleanPatch.fontFamily;
  if (!hasAnyStyleField(cleanPatch)) return layer;

  // Selecting the entire text updates base properties cleanly and strips overridden fields from spans.
  if (start === 0 && end >= len) {
    const nextLayer: TextLayer = {
      ...layer,
      ...cleanPatch,
    };
    if (layer.spans && layer.spans.length > 0) {
      const stripped = layer.spans.map((sp) => {
        const copy: TextStyleSpan = { ...sp };
        if (cleanPatch.fill !== undefined) delete copy.fill;
        if (cleanPatch.fontSize !== undefined) delete copy.fontSize;
        if (cleanPatch.fontWeight !== undefined) delete copy.fontWeight;
        if (cleanPatch.fontStyle !== undefined) delete copy.fontStyle;
        if (cleanPatch.underline !== undefined) delete copy.underline;
        if (cleanPatch.textTransform !== undefined) delete copy.textTransform;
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
    return JSON.stringify(layer) === JSON.stringify(nextLayer) ? layer : nextLayer;
  }

  const nextSpans = normalizeTextSpans(
    [...(layer.spans ?? []), { start, end, ...cleanPatch }],
    len,
    layer
  );
  if (JSON.stringify(nextSpans) === JSON.stringify(layer.spans)) return layer;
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
  const { start, end } = safeRange(layer.content, rawStart, rawEnd);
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
  if (next.every((span, i) => span === layer.spans![i]) && next.length === layer.spans.length) return layer;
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
  nextText: string,
  editEnd?: number
): TextStyleSpan[] | undefined {
  if (!spans || spans.length === 0) return undefined;
  if (prevText === nextText) return spans;
  if (nextText.length === 0) return undefined;

  let prefix = 0;
  const minLen = Math.min(prevText.length, nextText.length,
    editEnd === undefined ? Infinity : Math.max(0, editEnd - Math.max(0, nextText.length - prevText.length)));
  while (prefix < minLen && prevText.charCodeAt(prefix) === nextText.charCodeAt(prefix)) {
    prefix += 1;
  }

  // An IME may replace only part of a combining sequence or surrogate pair.
  const prevSegments = graphemes(prevText);
  const nextSegments = graphemes(nextText);
  prefix = Math.min(prevSegments.containing(prefix)?.index ?? prefix, nextSegments.containing(prefix)?.index ?? prefix);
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

  while (prevSuffix < prevText.length && (
    prevSegments.containing(prevSuffix)?.index !== prevSuffix ||
    nextSegments.containing(nextSuffix)?.index !== nextSuffix
  )) {
    prevSuffix++;
    nextSuffix++;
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

  const normalized = normalizeTextSpans(adjusted, nextText);
  return normalized.length > 0 ? normalized : undefined;
}

export function resolveRangeTextStyle(
  layer: TextLayer,
  rawStart: number,
  rawEnd: number
): {
  fill: Paint;
  fontSize: number;
  fontWeight: FontWeight;
  fontStyle: FontStyle;
  fontFamily: FontFamily;
  letterSpacing: number;
  underline: boolean;
  textTransform: TextTransform;
  hasCustomStyle: boolean;
} {
  const { start, end } = safeRange(layer.content, rawStart, rawEnd);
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
      underline: layer.underline ?? false,
      textTransform: layer.textTransform ?? 'none',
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
      underline: layer.underline ?? false,
      textTransform: layer.textTransform ?? 'none',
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
    underline: lead.underline ?? layer.underline ?? false,
    textTransform: lead.textTransform ?? layer.textTransform ?? 'none',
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
  const spans = normalizeTextSpans(layer.spans, layer.content);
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
        underline: layer.underline ?? false,
        textTransform: layer.textTransform ?? 'none',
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

    let style: SpanStyle = {};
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
      underline: style.underline ?? layer.underline ?? false,
      textTransform: style.textTransform ?? layer.textTransform ?? 'none',
      hasSpanOverride: hasAnyStyleField(style),
    });
  }

  return runs;
}

// Textarea values always expose LF. Preserve untouched source line endings on edits.
export function sourceOffset(text: string, domOffset: number): number {
  let offset = domOffset;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text[i] === '\r' && text[i + 1] === '\n') {
      offset++;
      i++;
    }
  }
  return Math.min(text.length, offset);
}

export function reconcileTextareaEdit(previous: string, value: string, caret: number): string {
  if (!previous.includes('\r')) return value;
  const before = previous.replace(/\r\n?/g, '\n');
  let left = 0;
  while (left < caret && left < before.length && before[left] === value[left]) left++;
  let a = before.length;
  let b = value.length;
  while (a > left && b > caret && before[a - 1] === value[b - 1]) { a--; b--; }
  return previous.slice(0, sourceOffset(previous, left)) + value.slice(left, b) +
    previous.slice(sourceOffset(previous, a));
}
