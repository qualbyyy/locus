import { createDefaultScene, type LayerEffects, type Scene } from '../src/core/types';
import { hasVectorEffects, resolveEffectivePathGeometry } from '../src/engine/effects';
import { sceneToSvg } from '../src/export/toSvg';
import { setSmartSelectionGap, tidyUpLayers } from '../src/core/smartSelection';
import { beforeEach, describe, expect, it } from 'vitest';
import paper from 'paper/dist/paper-core';
import {
  createShapeLayer,
  expandLayerAppearance,
  resetDocument,
  selectSimilarLayers,
  updateLayerEffects,
} from '../src/core/commands';
import { useEditorStore } from '../src/core/store';
import type {
  FrameLayer,
  GroupLayer,
  InstanceLayer,
  PathLayer,
  SubPath,
} from '../src/core/types';
import {
  apply3DEffect,
  applyDistortToSubPaths,
  applyWarpToSubPaths,
  getEffectsPadding,
  hasRasterEffects,
} from '../src/engine/effects';
import { clearSyncSceneCache, syncSceneToPaper } from '../src/engine/sync';
import { applyBoxBlurToCanvas, rasterizeLayerLocalWithEffects } from '../src/export/rasterize';
import { resolveEffectTargetPatch } from '../src/ui/inspector/EffectControls';

const rectSubPaths: SubPath[] = [
  {
    closed: true,
    anchors: [
      { x: -100, y: -50, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
      { x: 100, y: -50, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
      { x: 100, y: 50, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
      { x: -100, y: 50, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
    ],
  },
];

describe('effects engine and commands', () => {
  beforeEach(() => {
    resetDocument({ width: 1080, height: 1080, dpi: 72, background: '#ffffff' });
  });

  it('keeps geometry untouched when warp bend and distortions are 0', () => {
    const out = applyWarpToSubPaths(rectSubPaths, {
      style: 'flag',
      bend: 0,
      distortH: 0,
      distortV: 0,
    });
    expect(out).toBe(rectSubPaths);
  });

  it('subdivides and bends rect for flag, arc, bulge and twist', () => {
    for (const style of ['flag', 'arc', 'bulge', 'twist'] as const) {
      const out = applyWarpToSubPaths(rectSubPaths, {
        style,
        bend: 55,
        distortH: 0,
        distortV: 0,
      });
      expect(out).toHaveLength(1);
      expect(out[0].closed).toBe(true);
      expect(out[0].anchors.length).toBeGreaterThan(rectSubPaths[0].anchors.length);
    }
  });

  it('applies zigzag, roughen and roundCorners distortions', () => {
    const zz = applyDistortToSubPaths(rectSubPaths, {
      kind: 'zigzag',
      size: 10,
      ridges: 4,
      smooth: false,
    });
    expect(zz[0].anchors.length).toBeGreaterThan(8);

    const rg = applyDistortToSubPaths(rectSubPaths, {
      kind: 'roughen',
      size: 8,
      detail: 5,
      seed: 42,
    });
    expect(rg[0].anchors.length).toBeGreaterThan(4);

    const rc = applyDistortToSubPaths(rectSubPaths, {
      kind: 'roundCorners',
      radius: 15,
    });
    expect(rc[0].anchors.length).toBe(8);

    const bloat = applyDistortToSubPaths(rectSubPaths, {
      kind: 'puckerBloat',
      amount: 50,
    });
    expect(bloat[0].anchors).toHaveLength(4);
    expect(Math.hypot(bloat[0].anchors[0].handleOut.x, bloat[0].anchors[0].handleOut.y)).toBeGreaterThan(10);

    const pucker = applyDistortToSubPaths(rectSubPaths, {
      kind: 'puckerBloat',
      amount: -50,
    });
    expect(Math.abs(pucker[0].anchors[0].x)).toBeGreaterThan(100);
  });

  it('recognizes new raster effects and computes padding up to 150px blur', () => {
    expect(hasRasterEffects({ motionBlur: { amount: 20, angle: 45 } })).toBe(true);
    expect(hasRasterEffects({ innerShadow: { color: '#000', opacity: 0.5, offsetX: 0, offsetY: 4, blur: 6 } })).toBe(true);
    expect(hasRasterEffects({ colorAdjust: { brightness: 0, contrast: 0, saturate: 0, hue: 0 } })).toBe(false);
    expect(hasRasterEffects({ colorAdjust: { brightness: 15, contrast: 0, saturate: 0, hue: 0 } })).toBe(true);
    expect(getEffectsPadding({ blur: 150 })).toBe(458);
    expect(getEffectsPadding({ motionBlur: { amount: 40, angle: 0 } })).toBe(68);
  });

  it('projects 3D rotate and builds sorted extrude faces', () => {
    const rot = apply3DEffect(
      rectSubPaths,
      {
        kind: 'rotate',
        rotateX: 25,
        rotateY: -20,
        rotateZ: 0,
        perspective: 50,
        depth: 0,
        shade: 0.7,
      },
      '#da7756'
    );
    expect(rot.faces).toHaveLength(0);
    expect(rot.front[0].anchors).toHaveLength(4);

    const ext = apply3DEffect(
      rectSubPaths,
      {
        kind: 'extrude',
        rotateX: 20,
        rotateY: -25,
        rotateZ: 0,
        perspective: 45,
        depth: 40,
        shade: 0.8,
      },
      '#da7756'
    );
    expect(ext.faces.length).toBeGreaterThan(4);
    expect(ext.faces[0].fill).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('expands vector effects non-destructively into baked paths', () => {
    const shape = createShapeLayer({ preset: 'rect', x: 300, y: 300, width: 160, height: 120 });
    updateLayerEffects([shape.id], {
      warp: { style: 'flag', bend: 50, distortH: 0, distortV: 0 },
      blur: 6,
    });

    const expanded = expandLayerAppearance([shape.id]);
    expect(expanded).toHaveLength(1);
    const updated = useEditorStore
      .getState()
      .scene.layers.find((l) => l.id === shape.id) as PathLayer;
    expect(updated.effects?.warp).toBeUndefined();
    expect(updated.effects?.blur).toBe(6);
    expect(updated.subpaths[0].anchors.length).toBeGreaterThan(4);
  });

  it('selects similar layers by fill color', () => {
    const a = createShapeLayer({ preset: 'rect', x: 100, y: 100, width: 80, height: 80, fill: '#112233' });
    createShapeLayer({ preset: 'ellipse', x: 300, y: 100, width: 80, height: 80, fill: '#445566' });
    const c = createShapeLayer({ preset: 'star', x: 500, y: 100, width: 80, height: 80, fill: '#112233' });

    useEditorStore.setState({ selectedIds: [a.id] });
    const count = selectSimilarLayers('fill');
    expect(count).toBe(2);
    expect(useEditorStore.getState().selectedIds).toEqual([a.id, c.id]);
  });

  it('resolves initial effect patch respecting existing layer effects and warp style', () => {
    expect(resolveEffectTargetPatch({ kind: 'blur' })).toEqual({ blur: 8 });
    expect(resolveEffectTargetPatch({ kind: 'blur' }, { blur: 24 })).toEqual({ blur: 24 });
    expect(
      resolveEffectTargetPatch({ kind: 'warp', initialWarpStyle: 'wave' })
    ).toEqual({
      warp: { style: 'wave', bend: 45, distortH: 0, distortV: 0 },
    });
  });

  it('software box blur spreads opaque center pixel to neighbors without ctx.filter', () => {
    const w = 15;
    const h = 15;
    const data = new Uint8ClampedArray(w * h * 4);
    const center = (7 * w + 7) * 4;
    data[center] = 220;
    data[center + 1] = 120;
    data[center + 2] = 80;
    data[center + 3] = 255;

    const fakeCanvas = {
      width: w,
      height: h,
      getContext: () => ({
        getImageData: () => ({ width: w, height: h, data }),
        putImageData: (img: { data: Uint8ClampedArray }) => {
          if (img.data !== data) data.set(img.data);
        },
      }),
    } as unknown as HTMLCanvasElement;

    applyBoxBlurToCanvas(fakeCanvas, 3);

    const neighbor = (7 * w + 9) * 4;
    expect(data[center + 3]).toBeLessThan(255);
    expect(data[neighbor + 3]).toBeGreaterThan(0);
    expect(data[neighbor]).toBeGreaterThan(150);
  });
});

function makeEffectFrame(
  id: string,
  x: number,
  y: number,
  effects: LayerEffects,
  asInstance = false
): FrameLayer | InstanceLayer {
  const base = {
    id,
    name: id,
    visible: true,
    locked: false,
    x,
    y,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    width: 60,
    height: 40,
    fill: '#1e293b',
    stroke: null,
    cornerRadius: 0,
    clipContent: true,
    children: [makeEffectRectLayer(`${id}_child`, 0, 0, 20, 20)],
    effects,
  };
  return asInstance
    ? { ...base, type: 'instance', masterId: 'master_1' }
    : { ...base, type: 'frame' };
}

function makeEffectRectLayer(id: string, x = 50, y = 50, w = 80, h = 40): PathLayer {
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
      ...makeEffectRectLayer('tweak_1'),
      effects: { distort: { kind: 'tweak', amountX: 10, amountY: 6, seed: 3 } },
    };
    expect(hasVectorEffects(tweakLayer.effects)).toBe(true);
    const tweakRes = resolveEffectivePathGeometry(tweakLayer);
    expect(tweakRes.subpaths[0].anchors[0].x).not.toBe(-40);

    const scribbleLayer: PathLayer = {
      ...makeEffectRectLayer('scribble_1', 100, 100, 100, 60),
      effects: { distort: { kind: 'scribble', angle: 25, spacing: 8, variation: 20, seed: 2 } },
    };
    const scribbleRes = resolveEffectivePathGeometry(scribbleLayer);
    expect(scribbleRes.subpaths.length).toBeGreaterThan(2);
    expect(scribbleRes.subpaths.every((sp) => sp.closed)).toBe(true);

    const transformLayer: PathLayer = {
      ...makeEffectRectLayer('lt_1'),
      effects: {
        liveTransform: { copies: 3, moveX: 20, moveY: 10, scaleX: 90, scaleY: 90, rotate: 15 },
      },
    };
    const ltRes = resolveEffectivePathGeometry(transformLayer);
    expect(ltRes.subpaths.length).toBe(4);

    const offsetLayer: PathLayer = {
      ...makeEffectRectLayer('lo_1'),
      effects: { liveOffset: { distance: 10, join: 'round', keepOriginal: true } },
    };
    const loRes = resolveEffectivePathGeometry(offsetLayer);
    expect(loRes.subpaths.length).toBeGreaterThanOrEqual(2);
  });

  it('recognizes innerGlow, feather, grain, posterize and duotone as raster effects with SVG filter output', async () => {
    const layer: PathLayer = {
      ...makeEffectRectLayer('fx_raster'),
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
      ...makeEffectRectLayer('bake_1'),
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

  it('wraps frames with feather, grain, posterize, duotone and innerGlow raster effects in sync', () => {
    const effectCases: Array<[string, LayerEffects]> = [
      ['feather', { feather: { radius: 6 } }],
      ['grain', { grain: { intensity: 30, size: 2, monochrome: true, seed: 1 } }],
      ['posterize', { posterize: { levels: 4 } }],
      ['duotone', { duotone: { shadowColor: '#111827', highlightColor: '#da7756', intensity: 1 } }],
      ['innerGlow', { innerGlow: { color: '#ffffff', opacity: 0.6, blur: 6, source: 'edge' } }],
    ];
    const frames = effectCases.map(([name, effects], idx) =>
      makeEffectFrame(`frm_${name}`, 40 + idx * 70, 100, effects)
    );
    const scene: Scene = { ...createDefaultScene(), layers: frames };

    const scope = new paper.PaperScope();
    scope.setup(new scope.Size(600, 400));
    const sceneLayer = new scope.Layer({ name: 'sceneLayer' });
    sceneLayer.activate();

    const itemMap = syncSceneToPaper(scope, sceneLayer, scene, { effectMaxDim: 128 });
    for (const frame of frames) {
      const item = itemMap.get(frame.id);
      expect(item).toBeDefined();
      expect(item!.children.some((child) => child instanceof scope.Raster)).toBe(true);
    }

    clearSyncSceneCache(sceneLayer);
    scope.remove();
  });

  it('rasterizes frame and instance layers with effects and frames nested in effect groups', () => {
    const frame = makeEffectFrame('frm_fx', 0, 0, { feather: { radius: 4 } });
    const frameRaster = rasterizeLayerLocalWithEffects(frame, 128);
    expect(frameRaster).not.toBeNull();
    const frameCtx = frameRaster!.canvas.getContext('2d')!;
    expect(frameCtx).not.toBeNull();
    const frameCenter = frameCtx.getImageData(
      Math.floor(frameRaster!.canvas.width / 2),
      Math.floor(frameRaster!.canvas.height / 2),
      1,
      1
    ).data;
    expect(frameCenter[3]).toBeGreaterThan(0);

    const instance = makeEffectFrame('inst_fx', 0, 0, { blur: 3 }, true) as InstanceLayer;
    expect(rasterizeLayerLocalWithEffects(instance, 128)).not.toBeNull();

    const group: GroupLayer = {
      id: 'grp_fx',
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
      children: [makeEffectFrame('frm_in_group', 0, 0, { blur: 2 })],
      effects: { feather: { radius: 3 } },
    };
    const groupRaster = rasterizeLayerLocalWithEffects(group, 128);
    expect(groupRaster).not.toBeNull();
    const groupCtx = groupRaster!.canvas.getContext('2d')!;
    expect(groupCtx).not.toBeNull();
    const groupCenter = groupCtx.getImageData(
      Math.floor(groupRaster!.canvas.width / 2),
      Math.floor(groupRaster!.canvas.height / 2),
      1,
      1
    ).data;
    expect(groupCenter[3]).toBeGreaterThan(0);
  });

  it('updates smart selection gap inside groups and arranges 2D grid in tidyUpLayers', () => {
    const a = makeEffectRectLayer('g_a', 20, 20, 20, 20);
    const b = makeEffectRectLayer('g_b', 60, 20, 20, 20);
    const c = makeEffectRectLayer('g_c', 100, 20, 20, 20);
    const d = makeEffectRectLayer('g_d', 30, 80, 20, 20);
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
