import type { Font, Glyph } from '@pdf-lib/fontkit';
import { buildCanvasFontString } from '../core/fonts';
import { graphemes, sliceTextIntoStyledRuns, type ResolvedTextRun } from '../core/textSpans';
import type { Layer, TextLayer, TextTransform } from '../core/types';
import { preparedTextFace, subscribeTextFaces } from './textFaces';

interface SourceCluster {
  text: string;
  start: number;
  end: number;
  style: ResolvedTextRun;
}

export interface TextLayoutWord {
  text: string;
  x: number;
  width: number;
  startOffset: number;
}

export interface TextCluster {
  text: string;
  start: number;
  end: number;
  x: number;
  advance: number;
}

export interface TextLayoutRun extends ResolvedTextRun {
  x: number;
  y: number;
  advance: number;
  ascent: number;
  descent: number;
  baselineY: number;
  clusters: TextCluster[];
  glyphs: { glyph: Glyph; x: number; y: number; advance: number; start: number; end: number }[];
}

export interface TextLayoutLine {
  text: string;
  baselineY: number;
  y: number;
  height: number;
  ascent: number;
  descent: number;
  width: number;
  x: number;
  startOffset: number;
  endOffset: number;
  isLastInParagraph: boolean;
  words: TextLayoutWord[];
  justified: boolean;
  runs: TextLayoutRun[];
  carets: { offset: number; x: number }[];
}

export interface TextLayoutResult {
  lines: TextLayoutLine[];
  width: number;
  height: number;
  boxX: number;
  overflow: boolean;
  firstClippedIndex: number | null;
}

let measureCtx: CanvasRenderingContext2D | null | undefined;
function getMeasureContext() {
  if (measureCtx === undefined) {
    measureCtx = typeof document === 'undefined' || /jsdom/i.test(navigator.userAgent)
      ? null : document.createElement('canvas').getContext('2d');
  }
  return measureCtx;
}

export function applyTextTransform(text: string, transform?: TextTransform): string {
  if (transform === 'uppercase') return text.toUpperCase();
  if (transform === 'lowercase') return text.toLowerCase();
  return text;
}

type Metrics = Pick<TextLayer, 'fontSize' | 'fontFamily' | 'fontWeight' | 'fontStyle' | 'letterSpacing'>;
export function measureTextRunWidth(run: Metrics, text: string): number {
  if (!text) return 0;
  const ctx = getMeasureContext();
  if (ctx) ctx.font = buildCanvasFontString(run);
  const count = Array.from(graphemes(text)).length;
  const width = ctx ? ctx.measureText(text).width : count * run.fontSize * 0.56;
  return Math.max(0, width + (count - 1) * (run.letterSpacing ?? 0));
}

export function createDefaultTextMeasurer(layer: Metrics) {
  return (text: string) => measureTextRunWidth(layer, text);
}

export function measureStyledRangeWidth(layer: TextLayer, text: string, contentOffset: number) {
  const runs = sliceTextIntoStyledRuns(layer, text, contentOffset);
  return runs.reduce((sum, run, i) => sum +
    measureTextRunWidth(run, applyTextTransform(run.text, run.textTransform)) +
    (i + 1 < runs.length ? run.letterSpacing : 0), 0);
}

export function underlineRect(run: TextLayoutRun) {
  return { x: run.x, y: run.baselineY + run.fontSize * 0.07,
    width: run.advance, height: Math.max(0.5, run.fontSize * 0.055) };
}

// A displayed cluster can cover multiple UTF-16 units, or expand to several glyphs.
function shapeRun(parts: SourceCluster[], font: Font | undefined, measure?: (s: string) => number) {
  const style = parts[0].style;
  const text = parts.map(p => p.text).join('');
  const tracking = style.letterSpacing;
  const k = font ? style.fontSize / font.unitsPerEm : 1;
  const shaped = font?.layout(text);
  const advances = parts.map(() => 0);
  const glyphs: TextLayoutRun['glyphs'] = [];
  let width = 0;
  if (shaped) {
    let index = 0;
    let remaining = Array.from(parts[0].text).length;
    for (const [i, glyph] of shaped.glyphs.entries()) {
      const pos = shaped.positions[i];
      const first = index;
      let count = glyph.codePoints?.length || 1;
      while (count > remaining && index + 1 < parts.length) {
        count -= remaining;
        remaining = Array.from(parts[++index].text).length;
      }
      remaining -= count;
      const advance = pos.xAdvance * k;
      glyphs.push({ glyph, x: width + pos.xOffset * k, y: -pos.yOffset * k,
        advance, start: parts[first].start, end: parts[index].end });
      // Interpolate caret positions inside a ligature, never inside a grapheme.
      for (let j = first; j <= index; j++) advances[j] += advance / (index - first + 1);
      width += advance;
      if (remaining <= 0 && index + 1 < parts.length) {
        advances[index] += tracking;
        width += tracking;
        remaining = Array.from(parts[++index].text).length;
      }
    }
  } else {
    const raw = measure ?? createDefaultTextMeasurer({ ...style, letterSpacing: 0 });
    let previous = '';
    for (const [i, part] of parts.entries()) {
      const advance = raw(previous + part.text) - (previous ? raw(previous) : 0);
      advances[i] = advance + (i + 1 < parts.length ? tracking : 0);
      previous = part.text;
      width += advances[i];
    }
    const exact = raw(text) + (parts.length - 1) * tracking;
    if (width > 0 && exact !== width) {
      for (let i = 0; i < advances.length; i++) advances[i] *= exact / width;
    }
    width = exact;
  }
  const ascent = font ? font.ascent * k : style.fontSize * 0.85;
  const descent = font ? -font.descent * k : style.fontSize * 0.15;
  let x = 0;
  const clusters = parts.map(({ text, start, end }, i) => {
    const cluster = { text, start, end, x, advance: advances[i] };
    x += advances[i];
    return cluster;
  });
  return { ...style, text, start: parts[0].start, end: parts.at(-1)!.end, clusters, glyphs,
    x: 0, y: 0, baselineY: 0, advance: Math.max(0, width), ascent, descent };
}

const isSpace = (part: SourceCluster) => /^[ \t]+$/.test(part.text);
const isSoft = (part: SourceCluster) => part.text === '\u00ad';

// Scene commands replace changed layers. Never retain a scene or cache custom measuring callbacks.
let layouts = new WeakMap<TextLayer, TextLayoutResult>();
let cacheActive = false;

export function layoutTextLayer(layer: TextLayer, measure?: (s: string) => number): TextLayoutResult {
  if (measure) return computeLayout(layer, measure);
  if (!cacheActive) {
    subscribeTextFaces(() => { layouts = new WeakMap(); });
    cacheActive = true;
  }
  const cached = layouts.get(layer);
  if (cached) return cached;
  const layout = computeLayout(layer);
  layouts.set(layer, layout);
  return layout;
}

function computeLayout(layer: TextLayer, measure?: (s: string) => number): TextLayoutResult {
  const width = layer.boxWidth && Number.isFinite(layer.boxWidth) && layer.boxWidth > 0
    ? layer.boxWidth : 0;
  const fixed = width && layer.boxHeight && Number.isFinite(layer.boxHeight) && layer.boxHeight > 0
    ? layer.boxHeight : 0;
  const align = layer.align === 'center' ? 0.5 : layer.align === 'right' ? 1 : 0;
  const lines: TextLayoutLine[] = [];
  let firstClippedIndex: number | null = null;
  let y = 0;
  let maxWidth = layer.fontSize * 0.6;
  const faces = new Map<ResolvedTextRun, Font | undefined>();
  const styles = sliceTextIntoStyledRuns(layer, layer.content, 0);
  for (const style of styles) {
    if (!measure) faces.set(style, preparedTextFace({ ...style, fontAxes: layer.fontAxes }));
  }

  function buildRuns(parts: SourceCluster[], justify = false) {
    const runs: TextLayoutRun[] = [];
    let advance = 0;
    for (let i = 0; i < parts.length;) {
      const style = parts[i].style;
      let end = i + 1;
      while (end < parts.length && parts[end].style === style &&
        (!justify || (!isSpace(parts[end]) && !isSpace(parts[i])))) end++;
      const run = shapeRun(parts.slice(i, end), faces.get(style), measure);
      if (end < parts.length) {
        run.advance += style.letterSpacing;
        run.clusters.at(-1)!.advance += style.letterSpacing;
      }
      advance += run.advance;
      runs.push(run);
      i = end;
    }
    return { runs, advance };
  }

  function emit(parts: SourceCluster[], start: number, end: number, last: boolean) {
    const gaps = width && layer.align === 'justify' && !last ? parts.filter(isSpace).length : 0;
    const { runs, advance } = buildRuns(parts, gaps > 0);
    const lineWidth = gaps ? width : advance;
    const extra = gaps ? Math.max(0, (width - advance) / gaps) : 0;
    const ascent = runs.reduce((v, r) => Math.max(v, r.ascent), runs.length ? 0 : layer.fontSize * 0.85);
    const descent = runs.reduce((v, r) => Math.max(v, r.descent), runs.length ? 0 : layer.fontSize * 0.15);
    const size = runs.reduce((v, r) => Math.max(v, r.fontSize), runs.length ? 0 : layer.fontSize);
    const height = size * layer.lineHeight;
    const baselineY = y + ascent;
    const x = align ? -align * lineWidth : 0;
    const words: TextLayoutWord[] = [];
    const carets = [{ offset: start, x }];
    let cursor = x;
    let word: TextLayoutWord | undefined;
    for (const run of runs) {
      run.x = cursor;
      run.baselineY = baselineY;
      run.y = baselineY - run.ascent;
      if (extra && /^[ \t]+$/.test(run.text)) {
        run.advance += extra;
        run.clusters[0].advance += extra;
      }
      for (const glyph of run.glyphs) {
        glyph.x += cursor;
        glyph.y += baselineY;
      }
      for (const cluster of run.clusters) {
        cluster.x += cursor;
        if (carets.at(-1)!.offset !== cluster.start) carets.push({ offset: cluster.start, x: cluster.x });
        carets.push({ offset: cluster.end, x: cluster.x + cluster.advance });
        if (/^[ \t]+$/.test(cluster.text)) {
          word = undefined;
        } else {
          if (!word) {
            word = { x: cluster.x, startOffset: cluster.start, width: 0, text: '' };
            words.push(word);
          }
          word.text += cluster.text;
          word.width += cluster.advance;
        }
      }
      cursor += run.advance;
    }
    if (carets.at(-1)!.offset !== end) carets.push({ offset: end, x: cursor });
    if (fixed && y + height > fixed + 1e-6) {
      firstClippedIndex ??= start;
    } else {
      if (width && lineWidth > width + 1e-6) firstClippedIndex ??= start;
      lines.push({ text: runs.map(r => r.text).join(''), x, y, width: lineWidth, height, baselineY,
        startOffset: start, endOffset: end, isLastInParagraph: last, ascent, descent, runs,
        words, carets, justified: gaps > 0 });
    }
    y += height;
    maxWidth = Math.max(maxWidth, lineWidth);
  }

  function paragraph(parts: SourceCluster[], start: number, end: number) {
    if (!width || !parts.length) {
      emit(parts.filter(p => !isSoft(p)), start, end, true);
      return;
    }
    // Search by source cluster count. A break never splits an emoji or an expanded ß.
    for (let from = 0; from < parts.length;) {
      const slice = (to: number) => parts.slice(from, to).filter(p => !isSoft(p));
      const fits = (to: number) => buildRuns(slice(to)).advance <= width + 1e-6;
      let lo = from + 1;
      let hi = lo;
      while (hi < parts.length) {
        hi = Math.min(parts.length, from + 2 * (hi - from));
        if (!fits(hi)) break;
        lo = hi;
      }
      while (lo + 1 < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (fits(mid)) lo = mid;
        else hi = mid;
      }
      let to = lo;
      let visible = slice(to);
      if (lo < parts.length) {
        for (let i = lo; i > from; i--) {
          if (isSpace(parts[i])) {
            to = i;
            visible = slice(i);
            break;
          }
          if (isSoft(parts[i])) {
            const hyphen = [...slice(i), { ...parts[i], text: '-' }];
            if (buildRuns(hyphen).advance <= width) {
              visible = hyphen;
              to = i + 1;
              break;
            }
          }
        }
      }
      const stop = parts[to - 1].end;
      let next = to;
      while (next < parts.length && isSpace(parts[next])) next++;
      emit(visible, parts[from].start, next === parts.length ? end : stop, next === parts.length);
      from = next;
      if (fixed && y > fixed) return;
    }
  }

  let start = 0;
  let parts: SourceCluster[] = [];
  for (const style of styles) {
    for (const { segment, index } of graphemes(style.text)) {
      const offset = style.start + index;
      if (/^[\r\n]+$/.test(segment)) {
        paragraph(parts, start, offset);
        start = offset + segment.length;
        parts = [];
      } else {
        parts.push({ style, text: applyTextTransform(segment, style.textTransform),
          start: offset, end: offset + segment.length });
      }
    }
  }
  paragraph(parts, start, layer.content.length);
  return { lines, width: width || maxWidth, height: fixed || y, boxX: align ? -align * (width || maxWidth) : 0,
    overflow: firstClippedIndex !== null, firstClippedIndex };
}

export function needsFlattenedText(layer: TextLayer) {
  return !layer.pathId && Boolean(layer.spans?.length || layer.underline || layer.boxHeight || layer.fontAxes);
}

export function textExportNotice(layers: Layer[], format: string, selection?: string[]) {
  let overflow = false;
  let flattened = false;
  function visit(items: Layer[], ids?: string[]) {
    for (const layer of items) {
      if (!layer.visible) continue;
      const selected = !ids || ids.includes(layer.id);
      if ('children' in layer) visit(layer.children, selected ? undefined : ids);
      if (!selected || layer.type !== 'text' || layer.pathId) continue;
      if (layer.boxWidth && layoutTextLayer(layer).overflow) overflow = true;
      if ((format === 'fig' || format === 'psd') && needsFlattenedText(layer)) flattened = true;
    }
  }
  if (format !== 'locus') visit(layers, selection);
  return [
    overflow && 'Текст не помещается в рамку. Скрытые строки не попадут в экспорт.',
    flattened && 'В этом формате текст с оформлением фрагментов или фиксированной высотой станет изображением.',
  ].filter(Boolean).join(' ');
}
