import { describe, expect, it } from 'vitest';
import { createDefaultScene, type PathLayer, type Scene } from '../src/core/types';
import { useEditorStore } from '../src/core/store';
import {
  getEffectsPadding,
  hasRasterEffects,
  hasVectorEffects,
  resolveEffectivePathGeometry,
} from '../src/engine/effects';
import { sceneToSvg } from '../src/export/toSvg';
import { expandLayerAppearance } from '../src/core/commands/vectorPathOps';
import { setSmartSelectionGap, tidyUpLayers } from '../src/core/smartSelection';

function makeRectLayer(id: string, x = 50, y = 50, w = 80, h = 40): PathLayer {
  const hw = w / 2;
  const hh = h / 2;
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
    fill: '#da7756',
    stroke: null,
    subpaths: [
      {
        closed: true,
        anchors: [
          { x: -hw, y: -hh, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: hw, y: -hh, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: hw, y: hh, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: -hw, y: hh, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
        ],
      },
    ],
  };
}

describe('26.12.3 Phase 1: New Effects, Trim View & Smart Selection', () => {
  it('computes tweak, scribble, liveTransform and liveOffset vector effects', () => {
    const tweakLayer: PathLayer = {
      ...makeRectLayer('tweak_1'),
      effects: { distort: { kind: 'tweak', amountX: 10, amountY: 6, seed: 3 } },
    };
    expect(hasVectorEffects(tweakLayer.effects)).toBe(true);
    const tweakRes = resolveEffectivePathGeometry(tweakLayer);
    expect(tweakRes.subpaths[0].anchors[0].x).not.toBe(-40);

    const scribbleLayer: PathLayer = {
      ...makeRectLayer('scribble_1', 100, 100, 100, 60),
      effects: { distort: { kind: 'scribble', angle: 25, spacing: 8, variation: 20, seed: 2 } },
    };
    const scribbleRes = resolveEffectivePathGeometry(scribbleLayer);
    expect(scribbleRes.subpaths.length).toBeGreaterThan(2);
    expect(scribbleRes.subpaths.every((sp) => sp.closed)).toBe(true);

    const transformLayer: PathLayer = {
      ...makeRectLayer('lt_1'),
      effects: {
        liveTransform: { copies: 3, moveX: 20, moveY: 10, scaleX: 90, scaleY: 90, rotate: 15 },
      },
    };
    const ltRes = resolveEffectivePathGeometry(transformLayer);
    expect(ltRes.subpaths.length).toBe(4);

    const offsetLayer: PathLayer = {
      ...makeRectLayer('lo_1'),
      effects: { liveOffset: { distance: 10, join: 'round', keepOriginal: true } },
    };
    const loRes = resolveEffectivePathGeometry(offsetLayer);
    expect(loRes.subpaths.length).toBeGreaterThanOrEqual(2);
  });

  it('recognizes innerGlow, feather, grain, posterize and duotone as raster effects with SVG filter output', async () => {
    const layer: PathLayer = {
      ...makeRectLayer('fx_raster'),
      effects: {
        innerGlow: { color: '#ffffff', opacity: 0.7, blur: 10, source: 'edge' },
        feather: { radius: 6 },
        grain: { intensity: 30, size: 2, monochrome: true, seed: 1 },
        posterize: { levels: 5 },
        duotone: { shadowColor: '#111827', highlightColor: '#da7756', intensity: 1 },
      },
    };
    expect(hasRasterEffects(layer.effects)).toBe(true);
    expect(getEffectsPadding(layer.effects)).toBeGreaterThan(10);

    const scene: Scene = { ...createDefaultScene(), layers: [layer] };
    const svg = await sceneToSvg(scene);
    expect(svg).toContain('<filter id="fx-fx_raster"');
    expect(svg).toContain('feTurbulence');
    expect(svg).toContain('type="discrete"');
    expect(svg).toContain('type="table"');
  });

  it('preserves new raster effects when expandAppearanceLayers bakes vector effects', () => {
    const layer: PathLayer = {
      ...makeRectLayer('bake_1'),
      effects: {
        liveTransform: { copies: 2, moveX: 15, moveY: 0, scaleX: 100, scaleY: 100, rotate: 0 },
        grain: { intensity: 25, size: 2, monochrome: true, seed: 1 },
        feather: { radius: 4 },
      },
    };
    useEditorStore.setState({
      scene: { ...createDefaultScene(), layers: [layer] },
      selectedIds: [layer.id],
    });
    expandLayerAppearance([layer.id]);
    const baked = useEditorStore.getState().scene.layers[0] as PathLayer;
    expect(baked.subpaths.length).toBe(3);
    expect(baked.effects?.liveTransform).toBeUndefined();
    expect(baked.effects?.grain?.intensity).toBe(25);
    expect(baked.effects?.feather?.radius).toBe(4);
  });

  it('updates smart selection gap inside groups and arranges 2D grid in tidyUpLayers', () => {
    const a = makeRectLayer('g_a', 20, 20, 20, 20);
    const b = makeRectLayer('g_b', 60, 20, 20, 20);
    const c = makeRectLayer('g_c', 100, 20, 20, 20);
    const d = makeRectLayer('g_d', 30, 80, 20, 20);
    const scene: Scene = {
      ...createDefaultScene(),
      layers: [
        {
          id: 'grp_1',
          name: 'Group',
          type: 'group',
          visible: true,
          locked: false,
          x: 0,
          y: 0,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          children: [a, b, c, d],
        },
      ],
    };
    useEditorStore.setState({ scene });

    setSmartSelectionGap(['g_a', 'g_b', 'g_c'], 'horizontal', 30);
    const afterGap = useEditorStore.getState().scene.layers[0];
    expect(afterGap.type).toBe('group');
    if (afterGap.type === 'group') {
      const xs = afterGap.children.slice(0, 3).map((l) => l.x);
      expect(xs[1] - xs[0]).toBe(50);
      expect(xs[2] - xs[1]).toBe(50);
    }

    tidyUpLayers(['g_a', 'g_b', 'g_c', 'g_d'], { gapX: 10, gapY: 20, columns: 2 });
    const afterGrid = useEditorStore.getState().scene.layers[0];
    if (afterGrid.type === 'group') {
      const [c0, c1, c2, c3] = afterGrid.children;
      expect(c0.y).toBe(c1.y);
      expect(c2.y).toBe(c3.y);
      expect(c2.y - c0.y).toBe(40); // height 20 + gapY 20
      expect(c1.x - c0.x).toBe(30); // width 20 + gapX 10
    }
  });
});
