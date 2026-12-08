import { describe, expect, it } from 'vitest';
import { createDefaultScene, type PathLayer, type Scene } from '../src/core/types';
import { useEditorStore } from '../src/core/store';
import { executeTool, TOOL_LABELS } from '../src/ai/registry';
import { buildSceneContext } from '../src/ai/context';

function makeBox(id: string, x: number, y: number): PathLayer {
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
          { x: -10, y: -10, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: 10, y: -10, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: 10, y: 10, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: -10, y: 10, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
        ],
      },
    ],
  };
}

describe('26.12.3 Phase 3: New AI Tools & Scene Context', () => {
  it('supports new effects in set_effects tool', () => {
    const layer = makeBox('fx_ai', 50, 50);
    useEditorStore.setState({ scene: { ...createDefaultScene(), layers: [layer] }, selectedIds: [layer.id] });

    const res = executeTool('set_effects', {
      layerIds: [layer.id],
      distort: { kind: 'scribble', angle: 30, spacing: 6, variation: 25, seed: 2 },
      liveTransform: { copies: 3, moveX: 20, moveY: 0, scaleX: 90, scaleY: 90, rotate: 10 },
      innerGlow: { color: '#ffffff', opacity: 0.5, blur: 8, source: 'edge' },
      feather: { radius: 4 },
      grain: { intensity: 20, size: 2, monochrome: true },
      posterize: { levels: 4 },
      duotone: { shadowColor: '#111827', highlightColor: '#da7756', intensity: 0.8 },
    });
    expect(res.ok).toBe(true);
    const updated = useEditorStore.getState().scene.layers[0];
    expect(updated.effects?.distort?.kind).toBe('scribble');
    expect(updated.effects?.liveTransform?.copies).toBe(3);
    expect(updated.effects?.duotone?.highlightColor).toBe('#da7756');
    expect(updated.effects?.posterize?.levels).toBe(4);
  });

  it('registers Russian labels and executes tidy_up_layers, manage_snapshots, and set_view_mode', () => {
    expect(TOOL_LABELS.tidy_up_layers).toBeTruthy();
    expect(TOOL_LABELS.manage_snapshots).toBeTruthy();
    expect(TOOL_LABELS.set_view_mode).toBeTruthy();
    expect(TOOL_LABELS.extract_image_palette).toBeTruthy();

    const scene: Scene = {
      ...createDefaultScene(),
      layers: [makeBox('b1', 20, 20), makeBox('b2', 70, 30), makeBox('b3', 130, 10)],
    };
    useEditorStore.setState({ scene, selectedIds: ['b1', 'b2', 'b3'], trimView: false });

    const tidyRes = executeTool('tidy_up_layers', { gap: 12 });
    expect(tidyRes.ok).toBe(true);
    const lAfter = useEditorStore.getState().scene.layers;
    expect(lAfter[1].x - lAfter[0].x).toBe(32); // width 20 + gap 12

    const snapCreate = executeTool('manage_snapshots', { action: 'create', name: 'До правок' });
    expect(snapCreate.ok).toBe(true);
    const ctx = buildSceneContext(useEditorStore.getState().scene, []);
    expect(ctx.snapshots?.length).toBe(1);
    expect(ctx.snapshots?.[0].name).toBe('До правок');

    const snapList = executeTool('manage_snapshots', { action: 'list' });
    expect(snapList.ok).toBe(true);

    const viewRes = executeTool('set_view_mode', { trimView: true });
    expect(viewRes.ok).toBe(true);
    expect(useEditorStore.getState().trimView).toBe(true);
  });
});
