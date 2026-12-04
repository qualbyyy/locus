import { buildCanvasFontString } from '../core/fonts';
import type { TextLayer, TextTransform } from '../core/types';

export interface TextLayoutWord {
  text: string;
  x: number;
  width: number;
}

export interface TextLayoutLine {
  text: string;
  baselineY: number;
  width: number;
  x: number;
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

export function createDefaultTextMeasurer(
  layer: Pick<
    TextLayer,
    'fontSize' | 'fontFamily' | 'fontWeight' | 'fontStyle' | 'letterSpacing'
  >
): (text: string) => number {
  const ctx = getMeasureContext();
  const tracking = layer.letterSpacing ?? 0;
  return (text: string) => {
    if (!text) return 0;
    const trackingExtra = Math.max(0, text.length - 1) * tracking;
    if (ctx) {
      ctx.font = buildCanvasFontString(layer);
      return Math.max(0, ctx.measureText(text).width + trackingExtra);
    }
    return Math.max(0, text.length * layer.fontSize * 0.56 + trackingExtra);
  };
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
  const measure = measureFn ?? createDefaultTextMeasurer(layer);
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

    const paragraphs = transformed.replace(/\r\n/g, '\n').split('\n');
    const entries: Array<{ text: string; isLastInParagraph: boolean }> = [];
    for (const para of paragraphs) {
      const wrapped = wrapParagraph(para, frameW, measure);
      wrapped.forEach((lineText, idx) => {
        entries.push({
          text: lineText,
          isLastInParagraph: idx === wrapped.length - 1,
        });
      });
    }

    const spaceW = measure(' ');
    const lines: TextLayoutLine[] = entries.map((entry, lineIdx) => {
      const baselineY = layer.fontSize * 0.85 + lineIdx * lineStep;
      const rawWords = entry.text.split(' ').filter((w) => w.length > 0);
      const wordWidths = rawWords.map((w) => measure(w));
      const canJustify =
        layer.align === 'justify' &&
        !entry.isLastInParagraph &&
        rawWords.length >= 2;

      if (canJustify) {
        const sumWordsW = wordWidths.reduce((s, w) => s + w, 0);
        const gap = Math.max(0, (frameW - sumWordsW) / (rawWords.length - 1));
        let curX = boxX;
        const words: TextLayoutWord[] = rawWords.map((w, i) => {
          const item: TextLayoutWord = { text: w, x: curX, width: wordWidths[i] };
          curX += wordWidths[i] + gap;
          return item;
        });
        return {
          text: entry.text,
          baselineY,
          width: frameW,
          x: boxX,
          isLastInParagraph: entry.isLastInParagraph,
          words,
          justified: true,
        };
      }

      const lineWidth = measure(entry.text);
      const lineX =
        layer.align === 'center'
          ? boxX + (frameW - lineWidth) / 2
          : layer.align === 'right'
            ? boxX + frameW - lineWidth
            : boxX;
      let curX = lineX;
      const words: TextLayoutWord[] = rawWords.map((w, i) => {
        const item: TextLayoutWord = { text: w, x: curX, width: wordWidths[i] };
        curX += wordWidths[i] + spaceW;
        return item;
      });
      return {
        text: entry.text,
        baselineY,
        width: lineWidth,
        x: lineX,
        isLastInParagraph: entry.isLastInParagraph,
        words,
        justified: false,
      };
    });

    return {
      lines,
      width: frameW,
      height: Math.max(lineStep, lines.length * lineStep),
      boxX,
    };
  }

  // Point text mode
  const rawLines = transformed.replace(/\r\n/g, '\n').split('\n');
  let maxW = layer.fontSize * 0.6;
  const lineWidths = rawLines.map((line) => {
    const w = measure(line);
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
  const lines: TextLayoutLine[] = rawLines.map((lineText, idx) => {
    const baselineY = layer.fontSize * 0.85 + idx * lineStep;
    const lineWidth = lineWidths[idx];
    const lineX =
      layer.align === 'center'
        ? -lineWidth / 2
        : layer.align === 'right'
          ? -lineWidth
          : 0;
    const rawWords = lineText.split(' ').filter((w) => w.length > 0);
    let curX = lineX;
    const words: TextLayoutWord[] = rawWords.map((w) => {
      const ww = measure(w);
      const item: TextLayoutWord = { text: w, x: curX, width: ww };
      curX += ww + spaceW;
      return item;
    });
    return {
      text: lineText,
      baselineY,
      width: lineWidth,
      x: lineX,
      isLastInParagraph: true,
      words,
      justified: false,
    };
  });

  return {
    lines,
    width: maxW,
    height: Math.max(lineStep, rawLines.length * lineStep),
    boxX,
  };
}
