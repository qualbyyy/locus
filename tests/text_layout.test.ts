import { beforeEach, describe, expect, it } from 'vitest';
import { createTextLayer, resetDocument } from '../src/core/commands';
import { computeLayerLocalBBox } from '../src/core/math';
import { useEditorStore } from '../src/core/store';
import type { TextLayer } from '../src/core/types';
import { applyTextTransform, layoutTextLayer } from '../src/engine/textLayout';
import {
  startTransformDrag,
  updateResizeSingleDrag,
  type ResizeSingleDragMode,
} from '../src/engine/tools/select/transformDrag';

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

  it('resizes free text by corner or side handle via boxWidth without stretching scaleX/scaleY, and scales fontSize on Shift', () => {
    const layer = makeLayer({
      x: 100,
      y: 100,
      content: 'Длинный заголовок для переноса на несколько строк',
      fontSize: 24,
      align: 'left',
    });
    const scene = useEditorStore.getState().scene;

    // Corner handle (se) without Shift should change boxWidth (reflow wrapping), NOT stretch scaleX/scaleY
    const cornerDrag = startTransformDrag(
      'se',
      { x: 400, y: 130 },
      scene,
      null,
      [layer],
      [layer]
    ) as ResizeSingleDragMode;
    const cornerRes = updateResizeSingleDrag(cornerDrag, {
      point: { x: 260, y: 180 },
      startPoint: { x: 400, y: 130 },
      shiftKey: false,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      detail: 1,
    });
    const cornerPatch = cornerRes.get(layer.id) as Partial<TextLayer> | undefined;
    expect(cornerPatch).toBeDefined();
    expect(cornerPatch!.boxWidth).toBe(160);
    expect(cornerPatch!.scaleX).toBeUndefined();
    expect(cornerPatch!.scaleY).toBeUndefined();

    // Corner handle (se) WITH Shift scales fontSize proportionally instead of distorting scaleX/scaleY
    const shiftRes = updateResizeSingleDrag(cornerDrag, {
      point: { x: 700, y: 200 },
      startPoint: { x: 400, y: 130 },
      shiftKey: true,
      altKey: false,
      ctrlKey: false,
      metaKey: false,
      detail: 1,
    });
    const shiftPatch = shiftRes.get(layer.id) as Partial<TextLayer> | undefined;
    expect(shiftPatch).toBeDefined();
    expect(shiftPatch!.fontSize).toBeGreaterThan(24);
    expect(shiftPatch!.scaleX).toBeUndefined();
    expect(shiftPatch!.scaleY).toBeUndefined();
  });
});
