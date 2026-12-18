import { buildCanvasFontString } from '../core/fonts';
import { sliceTextIntoStyledRuns } from '../core/textSpans';
import type { TextLayer, TextTransform } from '../core/types';

export interface TextLayoutWord {
  text: string;
  x: number;
  width: number;
  startOffset: number;
}

export interface TextLayoutLine {
  text: string;
  baselineY: number;
  width: number;
  x: number;
  startOffset: number;
  isLastInParagraph: boolean;
  words: TextLayoutWord[];
  justified: boolean;
}

export interface TextLayoutResult {
  lines: TextLayoutLine[];
  width: number;
  height: number;
  boxX: number;
}

let measureCtx: CanvasRenderingContext2D | null | undefined;

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (measureCtx !== undefined) {
    return measureCtx;
  }
  if (
    typeof document === 'undefined' ||
    (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))
  ) {
    measureCtx = null;
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    measureCtx = canvas.getContext('2d');
  } catch {
    measureCtx = null;
  }
  return measureCtx;
}

export function applyTextTransform(
  text: string,
  transform?: TextTransform
): string {
  if (!text) return '';
  if (transform === 'uppercase') return text.toUpperCase();
  if (transform === 'lowercase') return text.toLowerCase();
  return text;
}

export function measureTextRunWidth(
  run: Pick<
    TextLayer,
    'fontSize' | 'fontFamily' | 'fontWeight' | 'fontStyle' | 'letterSpacing'
  >,
  text: string
): number {
  if (!text) return 0;
  const ctx = getMeasureContext();
  const tracking = run.letterSpacing ?? 0;
  const trackingExtra = Math.max(0, text.length - 1) * tracking;
  if (ctx) {
    ctx.font = buildCanvasFontString(run);
    return Math.max(0, ctx.measureText(text).width + trackingExtra);
  }
  return Math.max(0, text.length * run.fontSize * 0.56 + trackingExtra);
}

export function measureStyledRangeWidth(
  layer: TextLayer,
  text: string,
  contentOffset: number
): number {
  if (!text) return 0;
  if (!layer.spans || layer.spans.length === 0) {
    return measureTextRunWidth(layer, text);
  }
  const runs = sliceTextIntoStyledRuns(layer, text, contentOffset);
  let total = 0;
  for (let i = 0; i < runs.length; i += 1) {
    const r = runs[i];
    total += measureTextRunWidth(r, r.text);
    if (i < runs.length - 1) {
      total += r.letterSpacing;
    }
  }
  return Math.max(0, total);
}

export function createDefaultTextMeasurer(
  layer: Pick<
    TextLayer,
    'fontSize' | 'fontFamily' | 'fontWeight' | 'fontStyle' | 'letterSpacing'
  >
): (text: string) => number {
  return (text: string) => measureTextRunWidth(layer, text);
}

interface RawWordToken {
  clean: string;
  segments: string[];
}

function tokenizeParagraph(paragraph: string): RawWordToken[] {
  const parts = paragraph.split(/\s+/).filter((p) => p.length > 0);
  return parts.map((raw) => {
    const segments = raw.split('\u00AD');
    return {
      clean: segments.join(''),
      segments,
    };
  });
}

function splitLongTextByChars(
  text: string,
  maxWidth: number,
  measure: (s: string) => number
): string[] {
  const chars = Array.from(text);
  if (chars.length <= 1) return [text];
  const chunks: string[] = [];
  let current = '';
  for (const ch of chars) {
    const candidate = current + ch;
    if (current.length > 0 && measure(candidate) > maxWidth) {
      chunks.push(current);
      current = ch;
    } else {
      current = candidate;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function wrapParagraph(
  paragraph: string,
  frameW: number,
  measure: (s: string) => number
): string[] {
  const tokens = tokenizeParagraph(paragraph);
  if (tokens.length === 0) return [''];

  const lines: string[] = [];
  let currentLine = '';

  const pushWordOrBreak = (token: RawWordToken) => {
    const candidate = currentLine ? `${currentLine} ${token.clean}` : token.clean;
    if (measure(candidate) <= frameW) {
      currentLine = candidate;
      return;
    }

    // Try breaking at soft hyphen (\u00AD) inside the word
    if (token.segments.length > 1) {
      let bestSplitIdx = -1;
      for (let i = token.segments.length - 1; i >= 1; i -= 1) {
        const leftPart = `${token.segments.slice(0, i).join('')}-`;
        const cand = currentLine ? `${currentLine} ${leftPart}` : leftPart;
        if (measure(cand) <= frameW) {
          bestSplitIdx = i;
          break;
        }
      }
      if (bestSplitIdx >= 1) {
        const leftPart = `${token.segments.slice(0, bestSplitIdx).join('')}-`;
        lines.push(currentLine ? `${currentLine} ${leftPart}` : leftPart);
        currentLine = '';
        const remSegments = token.segments.slice(bestSplitIdx);
        pushWordOrBreak({
          clean: remSegments.join(''),
          segments: remSegments,
        });
        return;
      }
    }

    if (currentLine.length > 0) {
      lines.push(currentLine);
      currentLine = '';
      pushWordOrBreak(token);
      return;
    }

    // Single unbreakable word wider than frameW: split by characters
    const chunks = splitLongTextByChars(token.clean, frameW, measure);
    for (let i = 0; i < chunks.length - 1; i += 1) {
      lines.push(chunks[i]);
    }
    currentLine = chunks[chunks.length - 1] ?? '';
  };

  for (const token of tokens) {
    pushWordOrBreak(token);
  }
  if (currentLine.length > 0 || lines.length === 0) {
    lines.push(currentLine);
  }
  return lines;
}

export function layoutTextLayer(
  layer: TextLayer,
  measureFn?: (text: string) => number
): TextLayoutResult {
  const hasSpans = Boolean(layer.spans && layer.spans.length > 0);
  const measure = measureFn ?? createDefaultTextMeasurer(layer);
  const measureRange = (text: string, startOffset: number): number => {
    if (hasSpans && !measureFn) {
      return measureStyledRangeWidth(layer, text, startOffset);
    }
    return measure(text);
  };
  const lineMaxFontSize = (text: string, startOffset: number): number => {
    if (!hasSpans || !text) return layer.fontSize;
    const runs = sliceTextIntoStyledRuns(layer, text, startOffset);
    let maxFs = layer.fontSize;
    for (const r of runs) {
      if (r.fontSize > maxFs) maxFs = r.fontSize;
    }
    return maxFs;
  };
  const transformed = applyTextTransform(layer.content || '', layer.textTransform);
  const lineStep = layer.fontSize * layer.lineHeight;
  const hasBox = typeof layer.boxWidth === 'number' && Number.isFinite(layer.boxWidth) && layer.boxWidth > 0;

  if (hasBox) {
    const frameW = Math.max(20, layer.boxWidth!);
    const boxX =
      layer.align === 'center'
        ? -frameW / 2
        : layer.align === 'right'
          ? -frameW
          : 0;

    const normalizedText = transformed.replace(/\r\n/g, '\n');
    const paragraphs = normalizedText.split('\n');
    const entries: Array<{ text: string; startOffset: number; isLastInParagraph: boolean }> = [];
    let paraOffset = 0;
    for (const para of paragraphs) {
      const wrapped = wrapParagraph(para, frameW, measure);
      let searchCursor = 0;
      wrapped.forEach((lineText, idx) => {
        let localStart = searchCursor;
        if (lineText.length > 0) {
          const found = para.indexOf(lineText, searchCursor);
          if (found !== -1) {
            localStart = found;
            searchCursor = found + lineText.length;
          } else {
            const firstWord = lineText.split(' ')[0];
            const fwIdx = firstWord ? para.indexOf(firstWord, searchCursor) : -1;
            if (fwIdx !== -1) {
              localStart = fwIdx;
              searchCursor = fwIdx + lineText.length;
            }
          }
        }
        entries.push({
          text: lineText,
          startOffset: paraOffset + localStart,
          isLastInParagraph: idx === wrapped.length - 1,
        });
      });
      paraOffset += para.length + 1;
    }

    const spaceW = measure(' ');
    let cursorBaselineY = 0;
    let totalHeight = 0;
    const lines: TextLayoutLine[] = entries.map((entry, lineIdx) => {
      const maxFs = lineMaxFontSize(entry.text, entry.startOffset);
      const thisStep = maxFs * layer.lineHeight;
      if (lineIdx === 0) {
        cursorBaselineY = maxFs * 0.85;
      } else {
        cursorBaselineY += thisStep;
      }
      totalHeight += thisStep;
      const baselineY = cursorBaselineY;

      const rawWordEntries: Array<{ text: string; startOffset: number }> = [];
      let wSearch = 0;
      for (const w of entry.text.split(' ')) {
        if (!w) {
          wSearch += 1;
          continue;
        }
        const pos = entry.text.indexOf(w, wSearch);
        const rel = pos !== -1 ? pos : wSearch;
        rawWordEntries.push({ text: w, startOffset: entry.startOffset + rel });
        wSearch = rel + w.length + 1;
      }

      const wordWidths = rawWordEntries.map((w) => measureRange(w.text, w.startOffset));
      const canJustify =
        layer.align === 'justify' &&
        !entry.isLastInParagraph &&
        rawWordEntries.length >= 2;

      if (canJustify) {
        const sumWordsW = wordWidths.reduce((s, w) => s + w, 0);
        const gap = Math.max(0, (frameW - sumWordsW) / (rawWordEntries.length - 1));
        let curX = boxX;
        const words: TextLayoutWord[] = rawWordEntries.map((w, i) => {
          const item: TextLayoutWord = {
            text: w.text,
            x: curX,
            width: wordWidths[i],
            startOffset: w.startOffset,
          };
          curX += wordWidths[i] + gap;
          return item;
        });
        return {
          text: entry.text,
          baselineY,
          width: frameW,
          x: boxX,
          startOffset: entry.startOffset,
          isLastInParagraph: entry.isLastInParagraph,
          words,
          justified: true,
        };
      }

      const lineWidth = measureRange(entry.text, entry.startOffset);
      const lineX =
        layer.align === 'center'
          ? boxX + (frameW - lineWidth) / 2
          : layer.align === 'right'
            ? boxX + frameW - lineWidth
            : boxX;
      let curX = lineX;
      const words: TextLayoutWord[] = rawWordEntries.map((w, i) => {
        const item: TextLayoutWord = {
          text: w.text,
          x: curX,
          width: wordWidths[i],
          startOffset: w.startOffset,
        };
        curX += wordWidths[i] + spaceW;
        return item;
      });
      return {
        text: entry.text,
        baselineY,
        width: lineWidth,
        x: lineX,
        startOffset: entry.startOffset,
        isLastInParagraph: entry.isLastInParagraph,
        words,
        justified: false,
      };
    });

    return {
      lines,
      width: frameW,
      height: Math.max(lineStep, totalHeight),
      boxX,
    };
  }

  // Point text mode
  const normalizedText = transformed.replace(/\r\n/g, '\n');
  const rawLines = normalizedText.split('\n');
  const lineOffsets: number[] = [];
  let runningOffset = 0;
  for (const line of rawLines) {
    lineOffsets.push(runningOffset);
    runningOffset += line.length + 1;
  }

  let maxW = layer.fontSize * 0.6;
  const lineWidths = rawLines.map((line, idx) => {
    const w = measureRange(line, lineOffsets[idx]);
    if (w > maxW) maxW = w;
    return w;
  });

  const boxX =
    layer.align === 'center'
      ? -maxW / 2
      : layer.align === 'right'
        ? -maxW
        : 0;

  const spaceW = measure(' ');
  let cursorBaselineY = 0;
  let totalHeight = 0;
  const lines: TextLayoutLine[] = rawLines.map((lineText, idx) => {
    const startOffset = lineOffsets[idx];
    const maxFs = lineMaxFontSize(lineText, startOffset);
    const thisStep = maxFs * layer.lineHeight;
    if (idx === 0) {
      cursorBaselineY = maxFs * 0.85;
    } else {
      cursorBaselineY += thisStep;
    }
    totalHeight += thisStep;
    const baselineY = cursorBaselineY;

    const lineWidth = lineWidths[idx];
    const lineX =
      layer.align === 'center'
        ? -lineWidth / 2
        : layer.align === 'right'
          ? -lineWidth
          : 0;
    const rawWords = lineText.split(' ').filter((w) => w.length > 0);
    let curX = lineX;
    let wSearch = 0;
    const words: TextLayoutWord[] = rawWords.map((w) => {
      const pos = lineText.indexOf(w, wSearch);
      const rel = pos !== -1 ? pos : wSearch;
      wSearch = rel + w.length + 1;
      const ww = measureRange(w, startOffset + rel);
      const item: TextLayoutWord = {
        text: w,
        x: curX,
        width: ww,
        startOffset: startOffset + rel,
      };
      curX += ww + spaceW;
      return item;
    });
    return {
      text: lineText,
      baselineY,
      width: lineWidth,
      x: lineX,
      startOffset,
      isLastInParagraph: true,
      words,
      justified: false,
    };
  });

  return {
    lines,
    width: maxW,
    height: Math.max(lineStep, totalHeight),
    boxX,
  };
}
