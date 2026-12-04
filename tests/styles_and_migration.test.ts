import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyTextStyle,
  createShapeLayer,
  createTextLayer,
  createTextStyle,
  detachTextStyle,
  resetDocument,
  updateLayers,
  updateTextStyle,
} from '../src/core/commands';
import { findLayerById } from '../src/core/layerTree';
import { resolveLayerFills, resolveLayerStrokes } from '../src/core/paint';
import { useEditorStore } from '../src/core/store';
import type { PathLayer, Scene, TextLayer } from '../src/core/types';
import { buildLocusArchive, migrateScene, parseLocusArchive } from '../src/export/projectFile';
import { sceneToSvg } from '../src/export/toSvg';

describe('TextStyles, Paint Stack & .locus Migration', () => {
  beforeEach(() => {
    resetDocument({ name: 'Stage 10 Test', width: 800, height: 600 });
  });

  it('creates, applies, updates (propagates), and detaches TextStyle', () => {
    const t1 = createTextLayer({
      x: 100,
      y: 100,
      content: 'Заголовок 1',
      fontSize: 32,
      fontFamily: 'Inter',
      fontWeight: 700,
    });
    const t2 = createTextLayer({
      x: 100,
      y: 200,
      content: 'Заголовок 2',
      fontSize: 16,
      fontFamily: 'Manrope',
      fontWeight: 400,
    });

    const style = createTextStyle('H1', t1.id);
    applyTextStyle([t2.id], style.id);

    let l2 = findLayerById(useEditorStore.getState().scene.layers, t2.id) as TextLayer;
    expect(l2.fontSize).toBe(32);
    expect(l2.fontFamily).toBe('Inter');

    updateTextStyle(style.id, { fontSize: 48, fontFamily: 'Playfair Display' });
    const l1 = findLayerById(useEditorStore.getState().scene.layers, t1.id) as TextLayer;
    l2 = findLayerById(useEditorStore.getState().scene.layers, t2.id) as TextLayer;
    expect(l1.fontSize).toBe(48);
    expect(l2.fontSize).toBe(48);
    expect(l2.fontFamily).toBe('Playfair Display');

    detachTextStyle([t2.id]);
    updateTextStyle(style.id, { fontSize: 64 });
    l2 = findLayerById(useEditorStore.getState().scene.layers, t2.id) as TextLayer;
    expect(l2.fontSize).toBe(48);
  });

  it('renders stacked fills/strokes to SVG and migrates legacy scenes cleanly', async () => {
    const shape = createShapeLayer({
      preset: 'rect',
      x: 200,
      y: 200,
      width: 120,
      height: 80,
      fill: '#ff0000',
      stroke: { color: '#000000', width: 2 },
    });

    const migrated = migrateScene(useEditorStore.getState().scene);
    const migPath = migrated.layers[0] as PathLayer;
    expect(resolveLayerFills(migPath)).toHaveLength(1);
    expect(resolveLayerStrokes(migPath)).toHaveLength(1);

    updateLayers([shape.id], {
      fills: [
        { id: 'f1', paint: '#ff0000', visible: true, opacity: 1 },
        { id: 'f2', paint: '#0070e7', visible: true, opacity: 0.5 },
      ],
    });

    const svg = await sceneToSvg(useEditorStore.getState().scene);
    expect(svg).toContain('fill="rgb(255,0,0)"');
    expect(svg).toContain('fill="rgb(0,112,231)"');
    expect(svg).toContain('fill-opacity="0.5"');

    // Round-trip through .locus archive
    const bytes = await buildLocusArchive(useEditorStore.getState().scene as Scene);
    const parsed = await parseLocusArchive(bytes);
    const roundPath = parsed.scene.layers[0] as PathLayer;
    expect(roundPath.fills).toHaveLength(2);
  });
});
