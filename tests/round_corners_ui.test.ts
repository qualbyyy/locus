import { describe, expect, it } from 'vitest';
import {
  applyPathCornerRadius,
  canShowPathCornerHandles,
  getPathCornerRadius,
} from '../src/core/cornerRadius';
import { DEFAULT_SMART_SHAPE_OPTIONS } from '../src/core/store';
import type { PathLayer } from '../src/core/types';
import {
  createEllipseSubPaths,
  createRectSubPaths,
} from '../src/engine/geometry';

function makePathLayer(overrides: Partial<PathLayer> = {}): PathLayer {
  return {
    id: 'rect-1',
    type: 'path',
    name: 'Прямоугольник',
    visible: true,
    locked: false,
    x: 0,
    y: 0,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    subpaths: createRectSubPaths(100, 80, DEFAULT_SMART_SHAPE_OPTIONS.cornerRadius),
    fillRule: 'nonzero',
    fill: '#ffffff',
    stroke: null,
    ...overrides,
  };
}

describe('path corner radius helpers', () => {
  it('reads and applies roundCorners while preserving other effects', () => {
    const base = makePathLayer({
      effects: {
        dropShadow: { offsetX: 0, offsetY: 4, blur: 8, color: '#000000', opacity: 0.3 },
      },
    });
    expect(getPathCornerRadius(base)).toEqual({ radius: 0 });

    const withRadius = { ...base, ...applyPathCornerRadius(base, 16) };
    expect(getPathCornerRadius(withRadius)).toEqual({ radius: 16 });
    expect(withRadius.effects?.dropShadow).toBeDefined();

    const cleared = { ...withRadius, ...applyPathCornerRadius(withRadius, 0) };
    expect(getPathCornerRadius(cleared)).toEqual({ radius: 0 });
    expect(cleared.effects?.distort).toBeUndefined();
    expect(cleared.effects?.dropShadow).toBeDefined();
  });

  it('cleans up effects object when removing the only effect', () => {
    const base = makePathLayer();
    const withRadius = { ...base, ...applyPathCornerRadius(base, 12) };
    const patch = applyPathCornerRadius(withRadius, 0);
    expect(patch).toEqual({ effects: undefined });
  });

  it('blocks and protects other distort effects', () => {
    const zigzagLayer = makePathLayer({
      effects: {
        distort: { kind: 'zigzag', size: 10, ridges: 5, smooth: false },
      },
    });
    expect(getPathCornerRadius(zigzagLayer)).toEqual({
      radius: 0,
      blockedBy: 'zigzag',
    });
    expect(applyPathCornerRadius(zigzagLayer, 12)).toEqual({});
    expect(applyPathCornerRadius(zigzagLayer, 0)).toEqual({});
    expect(canShowPathCornerHandles(zigzagLayer)).toBe(false);
  });

  it('shows corner handles only on unlocked sharp closed paths', () => {
    const rect = makePathLayer();
    expect(canShowPathCornerHandles(rect)).toBe(true);

    const locked = makePathLayer({ locked: true });
    expect(canShowPathCornerHandles(locked)).toBe(false);

    const openPath = makePathLayer({
      subpaths: rect.subpaths.map((sp) => ({ ...sp, closed: false })),
    });
    expect(canShowPathCornerHandles(openPath)).toBe(false);

    const smoothEllipse = makePathLayer({
      subpaths: createEllipseSubPaths(100, 100),
    });
    expect(canShowPathCornerHandles(smoothEllipse)).toBe(false);
  });
});
