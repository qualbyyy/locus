import { beforeEach, describe, expect, it } from 'vitest';
import {
  createFrameLayer,
  resetDocument,
  resizeFrameLayer,
  updateLayers,
  wrapSelectionInFrame,
} from '../src/core/commands';
import { applyConstraintsOnFrameResize } from '../src/core/constraints';
import { findLayerById } from '../src/core/layerTree';
import { useEditorStore } from '../src/core/store';
import type { FrameLayer, PathLayer } from '../src/core/types';
import { createRectSubPaths } from '../src/engine/geometry';
import { isValidScene } from '../src/export/projectFile';

function makeChildRect(id: string, x: number, y: number, w = 40, h = 20): PathLayer {
  return {
    id,
    name: id,
    type: 'path',
    visible: true,
    locked: false,
    x,
    y,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    fillRule: 'nonzero',
    fill: '#0070e7',
    stroke: null,
    subpaths: createRectSubPaths(w, h, 0),
  };
}

describe('Frames and Constraints', () => {
  beforeEach(() => {
    resetDocument({ name: 'Frame Test', width: 800, height: 600 });
  });

  it('applies left, right, left-right, center, and scale horizontal constraints on resize', () => {
    const children = [
      { ...makeChildRect('c_left', -60, 0), constraints: { horizontal: 'left' as const, vertical: 'center' as const } },
      { ...makeChildRect('c_right', 60, 0), constraints: { horizontal: 'right' as const, vertical: 'center' as const } },
      { ...makeChildRect('c_stretch', 0, 0, 100, 20), constraints: { horizontal: 'left-right' as const, vertical: 'center' as const } },
      { ...makeChildRect('c_center', 10, 0), constraints: { horizontal: 'center' as const, vertical: 'center' as const } },
      { ...makeChildRect('c_scale', 50, 0, 40, 20), constraints: { horizontal: 'scale' as const, vertical: 'center' as const } },
    ];

    const resized = applyConstraintsOnFrameResize(children, 200, 100, 300, 100);
    const byId = new Map(resized.map((c) => [c.id, c]));

    // Left edge moved from -100 to -150 (-50): left-pinned keeps 20px margin -> center -110
    expect(byId.get('c_left')!.x).toBeCloseTo(-110, 3);
    // Right edge moved from +100 to +150 (+50): right-pinned keeps 20px margin -> center +110
    expect(byId.get('c_right')!.x).toBeCloseTo(110, 3);
    // Left-right stretched from 100w to 200w (scaleX = 2)
    expect(byId.get('c_stretch')!.x).toBeCloseTo(0, 3);
    expect(byId.get('c_stretch')!.scaleX).toBeCloseTo(2, 3);
    // Center keeps offset 10
    expect(byId.get('c_center')!.x).toBeCloseTo(10, 3);
    // Scale multiplies pos and scaleX by 1.5
    expect(byId.get('c_scale')!.x).toBeCloseTo(75, 3);
    expect(byId.get('c_scale')!.scaleX).toBeCloseTo(1.5, 3);
  });

  it('creates, resizes, wraps, and validates FrameLayer in Scene', () => {
    const frame = createFrameLayer({
      x: 400,
      y: 300,
      width: 200,
      height: 120,
      cornerRadius: [12, 8, 4, 0],
      clipContent: true,
    });
    expect(frame.type).toBe('frame');
    expect(frame.clipContent).toBe(true);

    const rect = makeChildRect('child_1', -60, -30);
    updateLayers([frame.id], { children: [{ ...rect, constraints: { horizontal: 'right', vertical: 'bottom' } }] });
    resizeFrameLayer(frame.id, 300, 180);

    const updated = findLayerById(useEditorStore.getState().scene.layers, frame.id) as FrameLayer;
    expect(updated.width).toBe(300);
    expect(updated.height).toBe(180);
    expect(updated.children[0].x).toBeCloseTo(-10, 3);
    expect(updated.children[0].y).toBeCloseTo(0, 3);

    expect(isValidScene(useEditorStore.getState().scene)).toBe(true);

    const wrapped = wrapSelectionInFrame([frame.id]);
    expect(wrapped?.type).toBe('frame');
    expect(wrapped?.children).toHaveLength(1);
  });
});
