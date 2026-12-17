import { extractArtboardScene } from '../src/core/artboards';
import { clearAssets, getAllAssets, registerAssetFromBytes } from '../src/core/assets';
import { copySelectedLayers, hasCopiedLayers, pasteLayers } from '../src/core/clipboard';
import {
  addArtboard,
  booleanLayers,
  createTextOnPathFromShape,
  groupLayers,
  smoothLayers,
} from '../src/core/commands';
import { findLayerById } from '../src/core/layerTree';
import { clamp, decomposeMatrix } from '../src/core/math';
import type { TextLayer } from '../src/core/types';
import { computeDivideOperation } from '../src/engine/booleans';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createComponentFromSelection,
  createFrameLayer,
  createInstance,
  createShapeLayer,
  deleteAnchor,
  deleteLayers,
  duplicateLayers,
  insertAnchorOnSegment,
  mirrorDuplicateLayers,
  placeLayersInBounds,
  redoCommand,
  releaseClipMask,
  reorderLayer,
  repeatLayers,
  resetDocument,
  runCommandBatch,
  setClipMask,
  toggleAnchorSmooth,
  undoCommand,
  updateLayers,
  updatePathSubpaths,
  wrapSelectionInFrame,
} from '../src/core/commands';
import { validateSelectionAgainstScene } from '../src/core/commands/helpers';
import { computeLayerWorldBBox, localToWorld } from '../src/core/math';
import { setUndoLimit, useEditorStore } from '../src/core/store';
import type { FrameLayer, InstanceLayer, PathLayer } from '../src/core/types';

describe('core/commands & zundo store', () => {
  beforeEach(() => {
    resetDocument({ name: 'Test Doc', width: 1080, height: 1080 });
    useEditorStore.getState().setActiveTool('select');
    useEditorStore.getState().setSelectedIds([]);
    useEditorStore.getState().setSelectedNode(null);
    useEditorStore.getState().setZoomPercent(100);
  });

  it('excludes UI state from zundo history and preserves futureStates across selection changes', () => {
    const store = useEditorStore.getState();
    store.setActiveTool('blob');
    store.setZoomPercent(175);
    store.setSmartShapeOptions({ preset: 'rect', cornerRadius: 12 });
    store.setSelectedIds(['nonexistent']);

    expect(useEditorStore.temporal.getState().pastStates).toHaveLength(0);

    const shape = createShapeLayer({
      preset: 'rect',
      x: 200,
      y: 200,
      width: 120,
      height: 80,
    });
    expect(useEditorStore.temporal.getState().pastStates).toHaveLength(1);

    undoCommand();
    expect(useEditorStore.getState().scene.layers).toHaveLength(0);
    expect(useEditorStore.temporal.getState().futureStates).toHaveLength(1);

    useEditorStore.getState().setActiveTool('pen');
    useEditorStore.getState().setSelectedIds([shape.id]);
    expect(useEditorStore.temporal.getState().futureStates).toHaveLength(1);

    redoCommand();
    expect(useEditorStore.getState().scene.layers).toHaveLength(1);
  });

  it('normalizes rotated PathLayer edits and supports 1-step undo', () => {
    const shape = createShapeLayer({
      preset: 'rect',
      x: 300,
      y: 250,
      width: 100,
      height: 100,
      options: { cornerRadius: 0 },
    });
    updateLayers([shape.id], { rotation: 37, scaleX: 1.4, scaleY: 0.85 });

    const beforeEdit = useEditorStore
      .getState()
      .scene.layers.find((l): l is PathLayer => l.id === shape.id)!;
    const anchor1WorldBefore = localToWorld(beforeEdit, {
      x: beforeEdit.subpaths[0].anchors[1].x,
      y: beforeEdit.subpaths[0].anchors[1].y,
    });

    const editedSubpaths = beforeEdit.subpaths.map((sp) => ({
      ...sp,
      anchors: sp.anchors.map((a, idx) =>
        idx === 0 ? { ...a, x: a.x - 40, y: a.y - 30 } : a
      ),
    }));

    const pastCountBefore =
      useEditorStore.temporal.getState().pastStates.length;
    const normalized = updatePathSubpaths(shape.id, editedSubpaths);
    expect(normalized).not.toBeNull();
    expect(useEditorStore.temporal.getState().pastStates).toHaveLength(
      pastCountBefore + 1
    );

    const anchor1WorldAfter = localToWorld(normalized!, {
      x: normalized!.subpaths[0].anchors[1].x,
      y: normalized!.subpaths[0].anchors[1].y,
    });
    expect(anchor1WorldAfter.x).toBeCloseTo(anchor1WorldBefore.x, 6);
    expect(anchor1WorldAfter.y).toBeCloseTo(anchor1WorldBefore.y, 6);

    undoCommand();
    const reverted = useEditorStore
      .getState()
      .scene.layers.find((l): l is PathLayer => l.id === shape.id)!;
    expect(reverted.x).toBeCloseTo(beforeEdit.x, 6);
    expect(reverted.y).toBeCloseTo(beforeEdit.y, 6);
  });

  it('inserts, toggles smooth, and deletes anchors while guarding minimum 2 anchors', () => {
    const shape = createShapeLayer({
      preset: 'polygon',
      x: 400,
      y: 400,
      width: 100,
      height: 100,
      options: { points: 3 },
    });

    const ref = insertAnchorOnSegment(shape.id, 0, 0, 0.5);
    expect(ref).toEqual({ layerId: shape.id, subpathIndex: 0, anchorIndex: 1 });
    let layer = useEditorStore.getState().scene.layers[0] as PathLayer;
    expect(layer.subpaths[0].anchors).toHaveLength(4);

    toggleAnchorSmooth(shape.id, 0, 1);
    layer = useEditorStore.getState().scene.layers[0] as PathLayer;
    expect(layer.subpaths[0].anchors[1].smooth).toBe(true);

    toggleAnchorSmooth(shape.id, 0, 1);
    layer = useEditorStore.getState().scene.layers[0] as PathLayer;
    expect(layer.subpaths[0].anchors[1].smooth).toBe(false);

    expect(deleteAnchor(shape.id, 0, 1)).toBe(true);
    expect(deleteAnchor(shape.id, 0, 0)).toBe(true);
    expect(deleteAnchor(shape.id, 0, 0)).toBe(false);
    layer = useEditorStore.getState().scene.layers[0] as PathLayer;
    expect(layer.subpaths[0].anchors).toHaveLength(2);
  });

  it('duplicates, reorders, manages clipping masks, and cleans up deleted masks', () => {
    const mask = createShapeLayer({
      preset: 'ellipse',
      x: 200,
      y: 200,
      width: 150,
      height: 150,
      fill: null,
      stroke: null,
      name: 'MaskCircle',
    });
    const rect = createShapeLayer({
      preset: 'rect',
      x: 220,
      y: 220,
      width: 200,
      height: 200,
      name: 'TargetRect',
    });

    const dupes = duplicateLayers([rect.id], 16, 16);
    expect(dupes).toHaveLength(1);
    expect(dupes[0].x).toBe(236);
    expect(dupes[0].y).toBe(236);

    reorderLayer(mask.id, 'front');
    let layers = useEditorStore.getState().scene.layers;
    expect(layers[layers.length - 1].id).toBe(mask.id);

    setClipMask(mask.id, [mask.id, rect.id, dupes[0].id]);
    layers = useEditorStore.getState().scene.layers;
    const updatedMask = layers.find((l) => l.id === mask.id) as PathLayer;
    const updatedRect = layers.find((l) => l.id === rect.id)!;
    expect(updatedMask.isClipMask).toBe(true);
    expect(updatedMask.clipMaskId).toBeUndefined();
    expect(updatedRect.clipMaskId).toBe(mask.id);

    releaseClipMask(mask.id);
    layers = useEditorStore.getState().scene.layers;
    const releasedMask = layers.find((l) => l.id === mask.id) as PathLayer;
    const releasedRect = layers.find((l) => l.id === rect.id)!;
    expect(releasedMask.isClipMask).toBe(false);
    expect(releasedMask.stroke).not.toBeNull();
    expect(releasedRect.clipMaskId).toBeUndefined();

    setClipMask(mask.id, [rect.id]);
    deleteLayers([mask.id]);
    layers = useEditorStore.getState().scene.layers;
    expect(layers.find((l) => l.id === rect.id)?.clipMaskId).toBeUndefined();
  });

  it('batches multiple commands into a single Undo/Redo step', () => {
    expect(useEditorStore.temporal.getState().pastStates).toHaveLength(0);

    runCommandBatch(() => {
      const a = createShapeLayer({
        preset: 'rect',
        x: 100,
        y: 100,
        width: 80,
        height: 80,
      });
      const b = createShapeLayer({
        preset: 'ellipse',
        x: 220,
        y: 220,
        width: 90,
        height: 90,
      });
      updateLayers([a.id, b.id], { opacity: 0.5 });
      duplicateLayers([b.id], 20, 20);
    });

    expect(useEditorStore.getState().scene.layers).toHaveLength(3);
    expect(useEditorStore.temporal.getState().pastStates).toHaveLength(1);

    undoCommand();
    expect(useEditorStore.getState().scene.layers).toHaveLength(0);
    expect(useEditorStore.temporal.getState().futureStates).toHaveLength(1);

    redoCommand();
    expect(useEditorStore.getState().scene.layers).toHaveLength(3);
  });

  it('keeps the nearest redo steps when lowering the undo limit', () => {
    for (let i = 0; i < 25; i += 1) {
      createShapeLayer({ preset: 'rect', x: i * 4, y: 0, width: 3, height: 3 });
    }
    for (let i = 0; i < 25; i += 1) undoCommand();
    expect(useEditorStore.temporal.getState().futureStates).toHaveLength(25);

    setUndoLimit(20);
    expect(useEditorStore.temporal.getState().futureStates).toHaveLength(20);
    redoCommand();
    expect(useEditorStore.getState().scene.layers).toHaveLength(1);
    setUndoLimit(100);
  });

  it('resets stale crop state and invalid negative anchor selection in validateSelectionAgainstScene', () => {
    const shape = createShapeLayer({ preset: 'rect', x: 100, y: 100, width: 60, height: 60 });
    useEditorStore.setState({
      selectedIds: [shape.id],
      selectedNode: { layerId: shape.id, subpathIndex: 0, anchorIndex: -1 },
      croppingImageId: shape.id,
      cropAspectRatio: 1,
    });
    validateSelectionAgainstScene(useEditorStore.getState().scene);
    expect(useEditorStore.getState().selectedNode).toBeNull();
    expect(useEditorStore.getState().croppingImageId).toBeNull();
    expect(useEditorStore.getState().cropAspectRatio).toBeNull();

    useEditorStore.setState({ croppingImageId: 'missing', cropAspectRatio: 2 });
    validateSelectionAgainstScene(useEditorStore.getState().scene);
    expect(useEditorStore.getState().croppingImageId).toBeNull();
    expect(useEditorStore.getState().cropAspectRatio).toBeNull();
  });

  it('moves a shared clip mask onto wrapped frame and remaps cloned component masters', () => {
    const mask = createShapeLayer({
      preset: 'ellipse',
      x: 100,
      y: 100,
      width: 120,
      height: 120,
      fill: null,
      stroke: null,
    });
    const target = createShapeLayer({ preset: 'rect', x: 120, y: 120, width: 80, height: 80 });
    setClipMask(mask.id, [target.id]);
    const wrapped = wrapSelectionInFrame([target.id])!;
    expect(wrapped.clipMaskId).toBe(mask.id);
    expect(wrapped.children[0].clipMaskId).toBeUndefined();
    expect((findLayerById(useEditorStore.getState().scene.layers, mask.id) as PathLayer).isClipMask).toBe(true);

    const frame = createFrameLayer({ x: 200, y: 200, width: 90, height: 50 });
    const master = createComponentFromSelection([frame.id])!;
    const inst = createInstance(master.id, 400, 200)!;
    const copies = duplicateLayers([master.id, inst.id], 12, 12);
    const copiedMaster = copies.find((c) => c.type === 'frame') as FrameLayer;
    const copiedInst = copies.find((c) => c.type === 'instance') as InstanceLayer;
    expect(copiedInst.masterId).toBe(copiedMaster.id);
  });

  it('mirrors, repeats and fits layers with predictable geometry', () => {
    const square = createShapeLayer({
      preset: 'rect',
      x: 300,
      y: 300,
      width: 120,
      height: 80,
    });
    const copies = repeatLayers([square.id], {
      mode: 'grid',
      count: 5,
      columns: 2,
      gap: 10,
    });
    expect(copies).toHaveLength(4);

    placeLayersInBounds([square.id], { x: 100, y: 200, width: 160, height: 160 });
    const fitted = useEditorStore
      .getState()
      .scene.layers.find((layer) => layer.id === square.id)!;
    const box = computeLayerWorldBBox(fitted);
    expect(box.width).toBeCloseTo(160, 2);
    expect(box.height).toBeCloseTo(106.67, 1);
    expect(box.x).toBeCloseTo(100, 2);
    expect(box.y).toBeCloseTo(226.67, 1);

    const mirrored = mirrorDuplicateLayers([square.id], 'horizontal');
    expect(mirrored).toHaveLength(1);
    const copyX = mirrored[0].x;
    expect(copyX + fitted.x).toBeCloseTo(1080, 4);
  });
});

const TINY_PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
  ),
  (c) => c.charCodeAt(0)
);

describe('Phase 2 regressions: tree refs, cross-scope booleans, math, assets', () => {
  beforeEach(() => {
    clearAssets();
    resetDocument({ name: 'Phase2', width: 400, height: 300, dpi: 72 });
  });

  it('reconciles orphan clip masks and TextLayer.pathId on delete, and blocks cross-scope clip masks', () => {
    const mask = createShapeLayer({
      preset: 'rect',
      x: 100,
      y: 100,
      width: 60,
      height: 60,
      fill: null,
      stroke: null,
      name: 'Mask',
    });
    const target = createShapeLayer({
      preset: 'ellipse',
      x: 100,
      y: 100,
      width: 40,
      height: 40,
      fill: '#da7756',
      name: 'Target',
    });
    setClipMask(mask.id, [target.id]);
    expect((findLayerById(useEditorStore.getState().scene.layers, mask.id) as PathLayer).isClipMask).toBe(true);

    // Deleting masked target restores mask out of phantom state
    deleteLayers([target.id]);
    const restoredMask = findLayerById(useEditorStore.getState().scene.layers, mask.id) as PathLayer;
    expect(restoredMask.isClipMask).toBe(false);
    expect(restoredMask.stroke).not.toBeNull();

    // Text-on-path cleared when host deleted
    const host = createShapeLayer({ preset: 'ellipse', x: 200, y: 150, width: 120, height: 120 });
    const textOnPath = createTextOnPathFromShape(host.id, { content: 'Hello' })!;
    expect(textOnPath.pathId).toBe(host.id);
    deleteLayers([host.id]);
    const cleanedText = findLayerById(useEditorStore.getState().scene.layers, textOnPath.id) as TextLayer;
    expect(cleanedText.pathId).toBeUndefined();

    // Cross-scope clip mask blocked
    const inner = createShapeLayer({ preset: 'rect', x: 50, y: 50, width: 30, height: 30 });
    const grp = groupLayers([inner.id])!;
    setClipMask(restoredMask.id, [inner.id]);
    const grpInScene = findLayerById(useEditorStore.getState().scene.layers, grp.id)!;
    expect(grpInScene.type === 'group' && grpInScene.children[0].clipMaskId).toBeUndefined();
  });

  it('remaps clip masks and TextLayer.pathId when duplicating/pasting and clears clipboard on resetDocument', () => {
    const host = createShapeLayer({ preset: 'ellipse', x: 150, y: 150, width: 100, height: 100 });
    const txt = createTextOnPathFromShape(host.id, { content: 'Curved' })!;

    const copies = duplicateLayers([host.id, txt.id], 20, 20);
    expect(copies).toHaveLength(2);
    const copiedHost = copies.find((c) => c.type === 'path') as PathLayer;
    const copiedText = copies.find((c) => c.type === 'text') as TextLayer;
    expect(copiedText.pathId).toBe(copiedHost.id);

    copySelectedLayers([copiedHost.id, copiedText.id]);
    expect(hasCopiedLayers()).toBe(true);
    const pasted = pasteLayers({ inPlace: true });
    expect(pasted).toHaveLength(2);
    const pastedHost = pasted.find((c) => c.type === 'path') as PathLayer;
    const pastedText = pasted.find((c) => c.type === 'text') as TextLayer;
    expect(pastedText.pathId).toBe(pastedHost.id);

    resetDocument();
    expect(hasCopiedLayers()).toBe(false);
  });

  it('removes source layers from all groups in cross-scope boolean operations and converts coordinates to target group', () => {
    const a = createShapeLayer({ preset: 'rect', x: 100, y: 100, width: 80, height: 80, fill: '#f00' });
    const g1 = groupLayers([a.id])!;
    updateLayers([g1.id], { x: 150, y: 150 });

    const b = createShapeLayer({ preset: 'rect', x: 160, y: 160, width: 80, height: 80, fill: '#00f' });
    groupLayers([b.id]);

    const united = booleanLayers([a.id, b.id], 'unite');
    expect(united).not.toBeNull();
    const layers = useEditorStore.getState().scene.layers;
    expect(findLayerById(layers, a.id)).toBeNull();
    expect(findLayerById(layers, b.id)).toBeNull();
    expect(findLayerById(layers, united!.id)).not.toBeNull();
  });

  it('handles NaN in clamp, scaleX=0 in decomposeMatrix, small area in divide, and text-on-path bbox on 2nd artboard', () => {
    expect(clamp(Number.NaN, 5, 10)).toBe(5);
    const d = decomposeMatrix({ a: 0, b: 0, c: -1, d: 1, tx: 10, ty: 20 });
    expect(Number.isFinite(d.rotation)).toBe(true);
    expect(d.scaleY).toBeGreaterThan(0.5);

    const tiny1 = createShapeLayer({ preset: 'rect', x: 10, y: 10, width: 0.4, height: 0.4 });
    const tiny2 = createShapeLayer({ preset: 'rect', x: 10.2, y: 10.2, width: 0.4, height: 0.4 });
    expect(computeDivideOperation([tiny1, tiny2]).length).toBeGreaterThan(0);

    // Text-on-path on 2nd artboard included by extractArtboardScene
    const ab2 = addArtboard({ name: 'AB2', x: 1000, y: 0, width: 400, height: 300 });
    const host2 = createShapeLayer({ preset: 'ellipse', x: ab2.x + 200, y: 150, width: 120, height: 120 });
    const text2 = createTextOnPathFromShape(host2.id, { content: 'AB2 Text' })!;
    const scene = useEditorStore.getState().scene;
    const box = computeLayerWorldBBox(text2, scene.layers);
    expect(box.x).toBeGreaterThan(900);
    const extracted = extractArtboardScene(scene, ab2);
    expect(extracted.layers.some((l) => l.id === text2.id)).toBe(true);
  });

  it('prevents locked path deformation and avoids stale asset injection when clearAssets runs concurrently', async () => {
    const p = createShapeLayer({ preset: 'rect', x: 50, y: 50, width: 40, height: 40 });
    const beforeSubpaths = p.subpaths;
    updateLayers([p.id], { locked: true });
    smoothLayers([p.id], 2);
    expect((findLayerById(useEditorStore.getState().scene.layers, p.id) as PathLayer).subpaths).toEqual(beforeSubpaths);

    const pending = registerAssetFromBytes({ bytes: TINY_PNG, name: 'stale.png' });
    clearAssets();
    await pending;
    expect(getAllAssets()).toHaveLength(0);
  });
});
