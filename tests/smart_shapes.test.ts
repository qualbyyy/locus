import { describe, expect, it } from 'vitest';
import { DEFAULT_SMART_SHAPE_OPTIONS, useEditorStore } from '../src/core/store';
import {
  createRectSubPaths,
  createStarSubPaths,
} from '../src/engine/geometry';

describe('smart shape defaults', () => {
  it('uses sharp corners by default for rectangles', () => {
    expect(DEFAULT_SMART_SHAPE_OPTIONS.cornerRadius).toBe(0);
    const subpaths = createRectSubPaths(120, 80, DEFAULT_SMART_SHAPE_OPTIONS.cornerRadius);
    expect(subpaths).toHaveLength(1);
    expect(subpaths[0].closed).toBe(true);
    expect(subpaths[0].anchors).toHaveLength(4);
  });

  it('switches to a classic 5-pointed star with 0.38 inner ratio by default', () => {
    useEditorStore.getState().setSmartShapeOptions({ ...DEFAULT_SMART_SHAPE_OPTIONS });
    useEditorStore.getState().setSmartShapeOptions({ preset: 'star' });
    const opts = useEditorStore.getState().smartShapeOptions;

    expect(opts.points).toBe(5);
    expect(opts.innerRadiusRatio).toBeCloseTo(0.38, 2);

    const subpaths = createStarSubPaths(100, 100, opts.points, opts.innerRadiusRatio);
    expect(subpaths).toHaveLength(1);
    expect(subpaths[0].closed).toBe(true);
    expect(subpaths[0].anchors).toHaveLength(10);
  });

  it('restores 6 points when switching from default star back to polygon', () => {
    useEditorStore.getState().setSmartShapeOptions({ ...DEFAULT_SMART_SHAPE_OPTIONS });
    useEditorStore.getState().setSmartShapeOptions({ preset: 'star' });
    useEditorStore.getState().setSmartShapeOptions({ preset: 'polygon' });
    expect(useEditorStore.getState().smartShapeOptions.points).toBe(6);
  });
});
