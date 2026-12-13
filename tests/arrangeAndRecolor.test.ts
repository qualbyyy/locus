import { beforeEach, describe, expect, it } from 'vitest';
import {
  addArtboard,
  applyRecolorMap,
  arrangeArtboards,
  collectUniqueColors,
  createFrameLayer,
  createPaletteCardOnArtboard,
  createShapeLayer,
  createTextLayer,
  groupLayers,
  invertHexLightness,
  moveLayerTo,
  resetDocument,
  undoCommand,
  updateArtboardById,
  updateLayerEffects,
} from '../src/core/commands';
import { getSceneArtboards } from '../src/core/artboards';
import { findLayerById, getLayerWorldMatrix, getParentGroupId } from '../src/core/layerTree';
import { applyMatrixToPoint } from '../src/core/math';
import { useEditorStore } from '../src/core/store';
import {
  DOCUMENT_PRESETS,
  type GroupLayer,
  type PathLayer,
  type TextLayer,
} from '../src/core/types';
import { computeImageGridPlacements } from '../src/app/useFileHandlers';

describe('Locus 26.12.6 — presets, grid drop, arrangeArtboards, recolor, palette card, moveLayerTo', () => {
  beforeEach(() => {
    resetDocument({
      name: 'Release26126Test',
      width: 1080,
      height: 1350,
      dpi: 72,
      background: '#ffffff',
    });
  });

  it('includes 1080x1350 portrait 4:5 and 1920x1080 presentation presets', () => {
    const p45 = DOCUMENT_PRESETS.find((p) => p.id === 'portrait_4_5');
    expect(p45).toBeDefined();
    expect(p45?.width).toBe(1080);
    expect(p45?.height).toBe(1350);

    const p169 = DOCUMENT_PRESETS.find((p) => p.id === 'presentation_16_9');
    expect(p169).toBeDefined();
    expect(p169?.width).toBe(1920);
    expect(p169?.height).toBe(1080);
  });

  it('lays out multiple dropped images in a balanced grid inside the artboard', () => {
    const placements = computeImageGridPlacements(
      [
        { naturalWidth: 1600, naturalHeight: 900 },
        { naturalWidth: 900, naturalHeight: 1600 },
        { naturalWidth: 1000, naturalHeight: 1000 },
        { naturalWidth: 800, naturalHeight: 600 },
      ],
      { x: 0, y: 0, width: 1080, height: 1350 },
      { padding: 48, gap: 24 }
    );
    expect(placements).toHaveLength(4);
    // 2x2 grid: row 0 shares Y, row 1 shares Y; col 0 shares X, col 1 shares X
    expect(placements[0].y).toBeCloseTo(placements[1].y, 2);
    expect(placements[2].y).toBeCloseTo(placements[3].y, 2);
    expect(placements[0].x).toBeCloseTo(placements[2].x, 2);
    expect(placements[1].x).toBeCloseTo(placements[3].x, 2);
    expect(placements[2].y).toBeGreaterThan(placements[0].y);
    expect(placements[1].x).toBeGreaterThan(placements[0].x);
    // Each scaled image fits inside its cell (contain)
    for (const p of placements) {
      expect(p.width * p.scale).toBeLessThanOrEqual(481);
      expect(p.height * p.scale).toBeLessThanOrEqual(616);
    }
  });

  it('arranges artboards in a 2D grid together with their layers in 1 Undo step', () => {
    const ab1Shape = createShapeLayer({
      preset: 'rect',
      x: 540,
      y: 675,
      width: 200,
      height: 200,
      fill: '#da7756',
    });
    const ab2 = addArtboard({ width: 1080, height: 1350 });
    const ab3 = addArtboard({ width: 1080, height: 1350 });
    const ab4 = addArtboard({ width: 1080, height: 1350 });

    const ab3Shape = createShapeLayer({
      preset: 'rect',
      x: ab3.x + 300,
      y: ab3.y + 400,
      width: 120,
      height: 120,
      fill: '#2563eb',
    });

    const pastBefore = useEditorStore.temporal.getState().pastStates.length;
    arrangeArtboards({ columns: 2, gapX: 100, gapY: 120 });

    const artboards = getSceneArtboards(useEditorStore.getState().scene);
    expect(artboards).toHaveLength(4);
    expect({ x: artboards[0].x, y: artboards[0].y }).toEqual({ x: 0, y: 0 });
    expect({ x: artboards[1].x, y: artboards[1].y }).toEqual({ x: 1180, y: 0 });
    expect({ x: artboards[2].x, y: artboards[2].y }).toEqual({ x: 0, y: 1470 });
    expect({ x: artboards[3].x, y: artboards[3].y }).toEqual({ x: 1180, y: 1470 });
    expect(ab2.id).toBe(artboards[1].id);
    expect(ab4.id).toBe(artboards[3].id);

    const movedAb1Shape = findLayerById(useEditorStore.getState().scene.layers, ab1Shape.id)!;
    const movedAb3Shape = findLayerById(useEditorStore.getState().scene.layers, ab3Shape.id)!;
    expect(movedAb1Shape.x).toBe(540);
    expect(movedAb1Shape.y).toBe(675);
    expect(movedAb3Shape.x).toBe(300);
    expect(movedAb3Shape.y).toBe(1470 + 400);

    // 1 Undo step restores both artboard positions and layer coordinates
    expect(useEditorStore.temporal.getState().pastStates.length).toBe(pastBefore + 1);
    undoCommand();
    const revertedAb3 = getSceneArtboards(useEditorStore.getState().scene)[2];
    const revertedShape = findLayerById(useEditorStore.getState().scene.layers, ab3Shape.id)!;
    expect(revertedAb3.x).toBe(ab3.x);
    expect(revertedAb3.y).toBe(ab3.y);
    expect(revertedShape.x).toBe(ab3.x + 300);
    expect(revertedShape.y).toBe(ab3.y + 400);
  });

  it('stores and clears artboard compositionOverlay', () => {
    updateArtboardById('artboard_1', { compositionOverlay: 'golden' });
    expect(getSceneArtboards(useEditorStore.getState().scene)[0].compositionOverlay).toBe('golden');
    updateArtboardById('artboard_1', { compositionOverlay: 'none' });
    expect(getSceneArtboards(useEditorStore.getState().scene)[0].compositionOverlay).toBeUndefined();
  });

  it('collects unique colors, applies recolor map in 1 Undo step, and inverts lightness', () => {
    const shape = createShapeLayer({
      preset: 'rect',
      x: 300,
      y: 300,
      width: 200,
      height: 120,
      fill: '#da7756',
      stroke: { color: '#112233', width: 4 },
    });
    updateLayerEffects([shape.id], {
      dropShadow: { color: '#112233', opacity: 0.5, offsetX: 2, offsetY: 4, blur: 6 },
    });
    const text = createTextLayer({
      x: 300,
      y: 500,
      content: 'Привет',
      fill: '#da7756',
    });

    const scene = useEditorStore.getState().scene;
    const collected = collectUniqueColors(scene, 'artboard', [], 'artboard_1');
    const hexList = collected.map((c) => c.hex);
    expect(hexList).toContain('#da7756');
    expect(hexList).toContain('#112233');
    expect(hexList).toContain('#ffffff');

    const pastBefore = useEditorStore.temporal.getState().pastStates.length;
    const replaced = applyRecolorMap(
      { '#da7756': '#00aa88', '#ffffff': '#18181b' },
      'artboard'
    );
    expect(replaced).toBeGreaterThanOrEqual(3);
    expect(useEditorStore.temporal.getState().pastStates.length).toBe(pastBefore + 1);

    const updatedScene = useEditorStore.getState().scene;
    expect(updatedScene.background).toBe('#18181b');
    expect((findLayerById(updatedScene.layers, shape.id) as PathLayer).fill).toBe('#00aa88');
    expect((findLayerById(updatedScene.layers, text.id) as TextLayer).fill).toBe('#00aa88');

    // Lightness inversion helper
    const invertedWhite = invertHexLightness('#ffffff');
    const invertedBlack = invertHexLightness('#000000');
    expect(parseInt(invertedWhite.slice(1, 3), 16)).toBeLessThan(30);
    expect(parseInt(invertedBlack.slice(1, 3), 16)).toBeGreaterThan(220);

    // Clean single Undo
    undoCommand();
    expect(useEditorStore.getState().scene.background).toBe('#ffffff');
    expect((findLayerById(useEditorStore.getState().scene.layers, shape.id) as PathLayer).fill).toBe('#da7756');
  });

  it('creates a palette card GroupLayer with swatches and HEX labels on the active artboard', () => {
    const group = createPaletteCardOnArtboard(['#da7756', '#2563eb', '#1c1b1a', '#da7756']);
    expect(group).not.toBeNull();
    const card = group as GroupLayer;
    expect(card.type).toBe('group');
    expect(card.name).toBe('Палитра');
    // 1 background + 3 * (chip + text label) = 7 children
    expect(card.children).toHaveLength(7);
    const texts = card.children.filter((c): c is TextLayer => c.type === 'text');
    expect(texts.map((t) => t.content)).toEqual(['#DA7756', '#2563EB', '#1C1B1A']);
  });

  it('moves layers across hierarchy via moveLayerTo while preserving world coordinates and preventing cycles', () => {
    const a = createShapeLayer({ preset: 'rect', x: 100, y: 120, width: 60, height: 60, fill: '#ff0000' });
    const b = createShapeLayer({ preset: 'rect', x: 400, y: 300, width: 80, height: 80, fill: '#00ff00' });
    const c = createShapeLayer({ preset: 'rect', x: 500, y: 360, width: 80, height: 80, fill: '#0000ff' });
    const frame = createFrameLayer({ x: 300, y: 250, width: 400, height: 400 });

    const beforeWorldA = applyMatrixToPoint(
      getLayerWorldMatrix(useEditorStore.getState().scene.layers, a.id),
      { x: 0, y: 0 }
    );

    // Nest A into frame -> local coords compensated, world position unchanged
    expect(moveLayerTo(a.id, frame.id, 0)).toBe(true);
    expect(getParentGroupId(useEditorStore.getState().scene.layers, a.id)).toBe(frame.id);
    const insideWorldA = applyMatrixToPoint(
      getLayerWorldMatrix(useEditorStore.getState().scene.layers, a.id),
      { x: 0, y: 0 }
    );
    expect(insideWorldA.x).toBeCloseTo(beforeWorldA.x, 2);
    expect(insideWorldA.y).toBeCloseTo(beforeWorldA.y, 2);

    // Move A back to root at index 0 -> still at exact same world position
    expect(moveLayerTo(a.id, null, 0)).toBe(true);
    expect(getParentGroupId(useEditorStore.getState().scene.layers, a.id)).toBeNull();
    expect(useEditorStore.getState().scene.layers[0].id).toBe(a.id);
    const outWorldA = applyMatrixToPoint(
      getLayerWorldMatrix(useEditorStore.getState().scene.layers, a.id),
      { x: 0, y: 0 }
    );
    expect(outWorldA.x).toBeCloseTo(beforeWorldA.x, 2);
    expect(outWorldA.y).toBeCloseTo(beforeWorldA.y, 2);

    // Cycle protection: group cannot be moved into itself or its descendant
    const grp = groupLayers([b.id, c.id])!;
    const innerFrame = createFrameLayer({ x: 450, y: 330, width: 200, height: 200 });
    expect(moveLayerTo(innerFrame.id, grp.id, 0)).toBe(true);
    expect(moveLayerTo(grp.id, grp.id, 0)).toBe(false);
    expect(moveLayerTo(grp.id, innerFrame.id, 0)).toBe(false);
  });
});
