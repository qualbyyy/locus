import { beforeEach, describe, expect, it } from 'vitest';
import { computeArtboardLayoutGrid, getActiveArtboard } from '../src/core/artboards';
import {
  addColorSwatch,
  alignLayers,
  createShapeLayer,
  createTextLayer,
  groupLayers,
  removeColorSwatch,
  resetDocument,
  undoCommand,
  updateArtboardById,
  updateGlobalSwatch,
} from '../src/core/commands';
import { computeLayerWorldBBox } from '../src/core/math';
import { useEditorStore } from '../src/core/store';
import type { GroupLayer, PathLayer, TextLayer } from '../src/core/types';
import { snapBoundsMove } from '../src/engine/snapping';

describe('Global swatches, artboard align, and layout grid snapping', () => {
  beforeEach(() => {
    resetDocument({ name: 'Буклет', width: 1200, height: 800, dpi: 300 });
  });

  it('prevents duplicate HEX for global swatches and updates all fills/strokes/gradients in 1 undo step', () => {
    const sw1 = addColorSwatch({ name: 'Бренд', color: '#da7756', global: true });
    expect(sw1).not.toBeNull();
    const dup = addColorSwatch({ name: 'Дубль', color: '#DA7756', global: true });
    expect(dup?.id).toBe(sw1!.id);
    expect(useEditorStore.getState().scene.swatches).toHaveLength(1);

    const rect = createShapeLayer({
      preset: 'rect',
      x: 200,
      y: 200,
      width: 100,
      height: 100,
      fill: '#da7756',
      stroke: { color: '#da7756', width: 2 },
    });
    const gradShape = createShapeLayer({
      preset: 'ellipse',
      x: 400,
      y: 200,
      width: 100,
      height: 100,
      fill: {
        kind: 'linear',
        start: { x: 0, y: 0.5 },
        end: { x: 1, y: 0.5 },
        stops: [
          { offset: 0, color: '#da7756' },
          { offset: 1, color: '#111827' },
        ],
      },
      stroke: null,
    });
    const txt = createTextLayer({
      content: 'Акцент',
      x: 600,
      y: 200,
      fontSize: 32,
      fill: '#da7756',
    });
    groupLayers([rect.id, gradShape.id]);

    const ok = updateGlobalSwatch(sw1!.id, '#2563eb', undefined, 'Новый бренд');
    expect(ok).toBe(true);

    const sceneAfter = useEditorStore.getState().scene;
    expect(sceneAfter.swatches?.[0].color).toBe('#2563eb');
    expect(sceneAfter.swatches?.[0].name).toBe('Новый бренд');

    const grp = sceneAfter.layers.find((l): l is GroupLayer => l.type === 'group')!;
    const updatedRect = grp.children.find((l): l is PathLayer => l.id === rect.id)!;
    const updatedGrad = grp.children.find((l): l is PathLayer => l.id === gradShape.id)!;
    const updatedTxt = sceneAfter.layers.find((l): l is TextLayer => l.id === txt.id)!;

    expect(updatedRect.fill).toBe('#2563eb');
    expect(updatedRect.stroke?.color).toBe('#2563eb');
    expect(typeof updatedGrad.fill === 'object' && updatedGrad.fill?.stops[0].color).toBe('#2563eb');
    expect(updatedTxt.fill).toBe('#2563eb');

    // 1 Ctrl+Z reverts both swatch and all layers atomically
    undoCommand();
    const reverted = useEditorStore.getState().scene;
    expect(reverted.swatches?.[0].color).toBe('#da7756');
    const revGrp = reverted.layers.find((l): l is GroupLayer => l.type === 'group')!;
    const revRect = revGrp.children.find((l): l is PathLayer => l.id === rect.id)!;
    expect(revRect.fill).toBe('#da7756');

    expect(removeColorSwatch(sw1!.id)).toBe(true);
    expect(useEditorStore.getState().scene.swatches).toBeUndefined();
  });

  it('aligns multiple selected layers relative to artboard when reference is artboard', () => {
    const a = createShapeLayer({
      preset: 'rect',
      x: 300,
      y: 200,
      width: 100,
      height: 100,
      fill: '#1c1b1a',
    });
    const b = createShapeLayer({
      preset: 'rect',
      x: 500,
      y: 300,
      width: 120,
      height: 100,
      fill: '#da7756',
    });

    alignLayers([a.id, b.id], 'left', 'artboard');
    let scene = useEditorStore.getState().scene;
    expect(computeLayerWorldBBox(scene.layers.find((l) => l.id === a.id)!, scene.layers).x).toBeCloseTo(0, 4);
    expect(computeLayerWorldBBox(scene.layers.find((l) => l.id === b.id)!, scene.layers).x).toBeCloseTo(0, 4);

    alignLayers([a.id, b.id], 'right', 'artboard');
    scene = useEditorStore.getState().scene;
    const boxA = computeLayerWorldBBox(scene.layers.find((l) => l.id === a.id)!, scene.layers);
    const boxB = computeLayerWorldBBox(scene.layers.find((l) => l.id === b.id)!, scene.layers);
    expect(boxA.x + boxA.width).toBeCloseTo(1200, 4);
    expect(boxB.x + boxB.width).toBeCloseTo(1200, 4);
  });

  it('computes layout grid columns and snaps moving objects to column edges and margins', () => {
    const st = useEditorStore.getState();
    const abId = getActiveArtboard(st.scene, st.activeArtboardId).id;
    updateArtboardById(abId, {
      layoutGrid: {
        enabled: true,
        columns: 3,
        gutter: 30,
        marginX: 60,
        marginY: 40,
        color: '#ef4444',
      },
    });

    const ab = getActiveArtboard(useEditorStore.getState().scene, abId);
    const computed = computeArtboardLayoutGrid(ab);
    expect(computed).not.toBeNull();
    // usableW = 1200 - 120 = 1080; 3 cols with 2*30 gutter => colW = (1080 - 60) / 3 = 340
    expect(computed!.columns).toHaveLength(3);
    expect(computed!.columns[0].x).toBe(60);
    expect(computed!.columns[0].width).toBe(340);
    expect(computed!.columns[1].x).toBe(430);

    const snap = snapBoundsMove(
      { x: 427, y: 43, width: 100, height: 80 },
      [],
      { x: ab.x, y: ab.y, width: ab.width, height: ab.height },
      {
        snapToGrid: false,
        gridSize: 16,
        snapToObjects: false,
        snapToArtboard: false,
        snapToGuides: false,
        layoutGrid: ab.layoutGrid,
        thresholdWorld: 6,
      }
    );
    expect(snap.dx).toBe(3); // snaps x=427 -> column 2 x=430
    expect(snap.dy).toBe(-3); // snaps y=43 -> marginY=40
  });
});
