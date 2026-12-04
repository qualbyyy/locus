import { beforeEach, describe, expect, it } from 'vitest';
import { createTextLayer, resetDocument } from '../src/core/commands';
import { computeLayerLocalBBox } from '../src/core/math';
import type { TextLayer } from '../src/core/types';
import { applyTextTransform, layoutTextLayer } from '../src/engine/textLayout';

function makeLayer(overrides: Partial<TextLayer> = {}): TextLayer {
  return createTextLayer({
    x: 100,
    y: 100,
    content: 'Привет мир сегодня',
    fontSize: 20,
    lineHeight: 1.2,
    align: 'left',
    ...overrides,
  });
}

describe('Text layout engine (Area Type, soft hyphen, justify, textTransform)', () => {
  beforeEach(() => {
    resetDocument();
  });

  it('wraps words within boxWidth and respects explicit paragraphs', () => {
    const fixedMeasure = (s: string) => s.length * 10;
    const layer = makeLayer({
      content: 'один два три четыре\nпять',
      boxWidth: 100,
    });

    const layout = layoutTextLayer(layer, fixedMeasure);
    expect(layout.width).toBe(100);
    expect(layout.lines.map((l) => l.text)).toEqual([
      'один два',
      'три четыре',
      'пять',
    ]);
    expect(layout.lines[0].isLastInParagraph).toBe(false);
    expect(layout.lines[1].isLastInParagraph).toBe(true);
    expect(layout.lines[2].isLastInParagraph).toBe(true);
  });

  it('breaks at soft hyphen (\\u00AD) with visible dash and strips unused soft hyphens', () => {
    const fixedMeasure = (s: string) => s.length * 10;
    const layer = makeLayer({
      content: 'типо\u00ADгра\u00ADфия и верст\u00ADка',
      boxWidth: 95,
    });

    const layout = layoutTextLayer(layer, fixedMeasure);
    expect(layout.lines[0].text).toBe('типогра-');
    expect(layout.lines.some((l) => l.text.includes('\u00AD'))).toBe(false);
    expect(layout.lines.map((l) => l.text).join(' ')).toContain('верстка');
  });

  it('justifies non-last lines across full boxWidth and keeps last paragraph line left-aligned', () => {
    const fixedMeasure = (s: string) => s.length * 10;
    const layer = makeLayer({
      content: 'мама мыла раму долго',
      align: 'justify',
      boxWidth: 120,
    });

    const layout = layoutTextLayer(layer, fixedMeasure);
    expect(layout.lines.length).toBeGreaterThanOrEqual(2);
    const first = layout.lines[0];
    expect(first.justified).toBe(true);
    const lastWord = first.words[first.words.length - 1];
    expect(lastWord.x + lastWord.width).toBeCloseTo(120, 4);

    const lastLine = layout.lines[layout.lines.length - 1];
    expect(lastLine.justified).toBe(false);
    expect(lastLine.x).toBe(0);
  });

  it('applies textTransform without mutating source content and updates local bbox for boxWidth', () => {
    expect(applyTextTransform('Привет Мир', 'uppercase')).toBe('ПРИВЕТ МИР');
    expect(applyTextTransform('Привет Мир', 'lowercase')).toBe('привет мир');

    const layer = makeLayer({
      content: 'короткий текст для блока',
      boxWidth: 160,
      align: 'center',
      textTransform: 'uppercase',
    });
    const box = computeLayerLocalBBox(layer);
    expect(box.x).toBeCloseTo(-80, 4);
    expect(box.width).toBeCloseTo(160, 4);
    expect(layer.content).toBe('короткий текст для блока');
  });
});
