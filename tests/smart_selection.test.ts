import { beforeEach, describe, expect, it } from 'vitest';
import { createShapeLayer, resetDocument } from '../src/core/commands';
import {
  detectSmartSelection,
  setSmartSelectionGap,
  tidyUpLayers,
} from '../src/core/smartSelection';
import { useEditorStore } from '../src/core/store';
import { buildRoundedRectSubPath } from '../src/engine/geometry';
import { computeRedlineMeasurements } from '../src/engine/overlay/redlinesOverlay';

describe('Redlines, Smart Selection / Tidy Up & 4-Corner Radius', () => {
  beforeEach(() => {
    resetDocument({ name: 'Stage 8 Test', width: 800, height: 600 });
  });

  it('computes redline distances for both non-overlapping and contained boxes', () => {
    const gapSegs = computeRedlineMeasurements(
      { x: 100, y: 100, width: 50, height: 50 },
      { x: 180, y: 100, width: 50, height: 50 }
    );
    expect(gapSegs).toHaveLength(1);
    expect(gapSegs[0].distancePx).toBeCloseTo(30, 3);

    const innerSegs = computeRedlineMeasurements(
      { x: 100, y: 100, width: 100, height: 100 },
      { x: 0, y: 0, width: 800, height: 600 }
    );
    expect(innerSegs).toHaveLength(4);
    expect(innerSegs.map((s) => s.distancePx)).toEqual([100, 600, 100, 400]);
  });

  it('detects smart selection, tidies up unevenly spaced layers, and updates gap', () => {
    const l1 = createShapeLayer({
      preset: 'rect',
      x: 100,
      y: 200,
      width: 40,
      height: 40,
    });
    const l2 = createShapeLayer({
      preset: 'rect',
      x: 180,
      y: 215,
      width: 40,
      height: 40,
    });
    const l3 = createShapeLayer({
      preset: 'rect',
      x: 310,
      y: 190,
      width: 40,
      height: 40,
    });

    const ids = [l1.id, l2.id, l3.id];
    tidyUpLayers(ids);

    const layersAfterTidy = useEditorStore.getState().scene.layers;
    const info = detectSmartSelection(layersAfterTidy, layersAfterTidy);
    expect(info).not.toBeNull();
    expect(info?.axis).toBe('horizontal');
    expect(info?.handles).toHaveLength(2);

    setSmartSelectionGap(ids, 'horizontal', 24);
    const updated = useEditorStore.getState().scene.layers;
    expect(updated[1].x - updated[0].x).toBeCloseTo(64, 2);
    expect(updated[2].x - updated[1].x).toBeCloseTo(64, 2);
  });

  it('builds 4-corner rounded rect subpath cleanly', () => {
    const sp = buildRoundedRectSubPath(100, 80, [10, 0, 20, 0]);
    expect(sp.closed).toBe(true);
    expect(sp.anchors.length).toBe(6);
  });
});
