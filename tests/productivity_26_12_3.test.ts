import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { createDefaultScene, type ImageLayer, type PathLayer, type Scene } from '../src/core/types';
import { useEditorStore } from '../src/core/store';
import {
  createSceneSnapshot,
  deleteSceneSnapshot,
  renameSceneSnapshot,
  restoreSceneSnapshot,
} from '../src/core/commands/snapshots';
import { extractPaletteFromPixels } from '../src/core/imagePalette';
import { buildBatchExportZip } from '../src/export/batchExport';
import {
  buildLocusArchive,
  collectUsedAssetIds,
  parseLocusArchive,
} from '../src/export/projectFile';

function makeRect(id: string, x: number): PathLayer {
  return {
    id,
    name: id,
    type: 'path',
    visible: true,
    locked: false,
    x,
    y: 40,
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
          { x: -20, y: -20, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: 20, y: -20, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: 20, y: 20, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: -20, y: 20, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
        ],
      },
    ],
  };
}

describe('26.12.3 Phase 2: Snapshots, Batch Export, Local Palette & Live Hover', () => {
  it('creates, restores, renames, deletes snapshots and preserves snapshot-only assetIds in .locus', async () => {
    const imgLayer: ImageLayer = {
      id: 'img_snap',
      name: 'Photo',
      type: 'image',
      visible: true,
      locked: false,
      x: 100,
      y: 100,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      assetId: 'asset_in_snap',
      width: 120,
      height: 80,
    };
    const baseScene: Scene = { ...createDefaultScene(), layers: [imgLayer, makeRect('r1', 50)] };
    useEditorStore.setState({ scene: baseScene, selectedIds: ['r1'] });
    useEditorStore.temporal.getState().clear();

    const snap = createSceneSnapshot('Вариант А');
    expect(snap.name).toBe('Вариант А');
    expect(renameSceneSnapshot(snap.id, 'Вариант А финальный')).toBe(true);

    // Replace active layers so img_snap only exists inside the snapshot now
    useEditorStore.setState((st) => ({
      scene: { ...st.scene, layers: [makeRect('r2', 200)] },
    }));
    const currentScene = useEditorStore.getState().scene;
    expect(collectUsedAssetIds(currentScene).has('asset_in_snap')).toBe(true);

    const zipBytes = await buildLocusArchive(currentScene);
    const parsed = await parseLocusArchive(zipBytes);
    expect(parsed.scene.snapshots?.length).toBe(1);
    expect(parsed.scene.snapshots?.[0].name).toBe('Вариант А финальный');

    expect(restoreSceneSnapshot(snap.id)).toBe(true);
    expect(useEditorStore.getState().scene.layers.some((l) => l.id === 'img_snap')).toBe(true);

    // Undo restores previous state cleanly
    useEditorStore.temporal.getState().undo();
    expect(useEditorStore.getState().scene.layers[0].id).toBe('r2');

    expect(deleteSceneSnapshot(snap.id)).toBe(true);
    expect(useEditorStore.getState().scene.snapshots).toBeUndefined();
  });

  it('extracts distinct dominant colors via median-cut without AI', () => {
    const colors: Array<[number, number, number]> = [
      [220, 40, 40],
      [35, 160, 75],
      [30, 95, 220],
      [240, 200, 45],
    ];
    const pixels = new Uint8ClampedArray(colors.length * 16 * 4);
    let offset = 0;
    for (const [r, g, b] of colors) {
      for (let i = 0; i < 16; i += 1) {
        pixels[offset] = r;
        pixels[offset + 1] = g;
        pixels[offset + 2] = b;
        pixels[offset + 3] = 255;
        offset += 4;
      }
    }
    const palette = extractPaletteFromPixels(pixels, 4);
    expect(palette.length).toBe(4);
    expect(new Set(palette).size).toBe(4);
    expect(palette).toContain('#dc2828');
    expect(palette).toContain('#23a04b');
    expect(palette).toContain('#1e5fdc');
    expect(palette).toContain('#f0c82d');
  });

  it('builds valid ZIP archive in Batch Export for multiple artboards and vector formats', async () => {
    const scene: Scene = {
      ...createDefaultScene(),
      name: 'Poster Pack',
      artboards: [
        { id: 'ab_1', name: 'Cover', x: 0, y: 0, width: 400, height: 400, background: '#ffffff' },
        { id: 'ab_2', name: 'Back', x: 500, y: 0, width: 400, height: 400, background: '#f5f2eb' },
      ],
      layers: [makeRect('rect_1', 100), makeRect('rect_2', 600)],
    };
    const res = await buildBatchExportZip(scene, {
      artboardIds: ['ab_1', 'ab_2'],
      formats: ['svg', 'ai'],
    });
    expect(res.fileCount).toBe(4);
    const zip = await JSZip.loadAsync(res.bytes);
    const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
    expect(names.length).toBe(4);
    expect(names.some((n) => n.endsWith('.svg'))).toBe(true);
    expect(names.some((n) => n.endsWith('.ai'))).toBe(true);
  });

  it('keeps livePreview out of zundo undo history', () => {
    useEditorStore.setState({ scene: createDefaultScene(), livePreview: null });
    useEditorStore.temporal.getState().clear();
    const pastBefore = useEditorStore.temporal.getState().pastStates.length;

    useEditorStore.getState().setLivePreview({
      layerIds: ['layer_1'],
      patch: { blendMode: 'multiply' },
    });
    expect(useEditorStore.getState().livePreview?.patch.blendMode).toBe('multiply');
    expect(useEditorStore.temporal.getState().pastStates.length).toBe(pastBefore);

    useEditorStore.getState().setLivePreview(null);
    expect(useEditorStore.getState().livePreview).toBeNull();
  });
});
