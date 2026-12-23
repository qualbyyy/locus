import { beforeEach, describe, expect, it } from 'vitest';
import {
  addReviewPin,
  applyColorStyleToLayers,
  applyTextStyle,
  createColorStyle,
  createShapeLayer,
  createTextLayer,
  createTextStyle,
  deleteColorStyle,
  deleteReviewPin,
  detachTextStyle,
  resetDocument,
  toggleReviewPinResolved,
  updateColorStyle,
  updateLayers,
  updateReviewPin,
  updateTextStyle,
} from '../src/core/commands';
import { findLayerById } from '../src/core/layerTree';
import { resolveLayerFills, resolveLayerStrokes } from '../src/core/paint';
import { useEditorStore } from '../src/core/store';
import type { PathLayer, Scene, TextLayer } from '../src/core/types';
import { parseSvgToLayers } from '../src/export/importSvg';
import { buildLocusArchive, migrateScene, parseLocusArchive } from '../src/export/projectFile';
import { sceneToSvg } from '../src/export/toSvg';
import { buildCatalogIconSvg, LUCIDE_ICON_CATALOG } from '../src/ui/iconCatalog';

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

  it('manages colorStyles (two styles with same HEX), universal reviewPins with resolved, and Lucide icon catalog', async () => {
    const r1 = createShapeLayer({ preset: 'rect', x: 50, y: 50, width: 60, height: 40, fill: '#2563eb' });
    const r2 = createShapeLayer({ preset: 'rect', x: 150, y: 50, width: 60, height: 40, fill: '#2563eb' });

    const s1 = createColorStyle('Primary Blue', '#2563eb');
    const s2 = createColorStyle('Accent Blue', '#2563eb');
    applyColorStyleToLayers([r1.id], s1.id, 'fill');
    applyColorStyleToLayers([r2.id], s2.id, 'fill');

    // Updating s1 only changes r1, NOT r2 (even though both had same HEX)
    updateColorStyle(s1.id, { paint: '#10b981' });
    const l1 = findLayerById(useEditorStore.getState().scene.layers, r1.id) as PathLayer;
    const l2 = findLayerById(useEditorStore.getState().scene.layers, r2.id) as PathLayer;
    expect(l1.fill).toBe('#10b981');
    expect(l2.fill).toBe('#2563eb');

    // Deleting s1 keeps visual color on r1
    deleteColorStyle(s1.id);
    const l1AfterDel = findLayerById(useEditorStore.getState().scene.layers, r1.id) as PathLayer;
    expect(l1AfterDel.fill).toBe('#10b981');
    expect(l1AfterDel.fills?.[0]?.colorStyleId).toBeUndefined();

    // Universal reviewPins with resolved & .locus round-trip
    const pin = addReviewPin(120, 80, 'Проверить отступ');
    expect(pin).not.toBeNull();
    updateReviewPin(pin!.id, { text: 'Отступ 16px' });
    toggleReviewPinResolved(pin!.id);
    expect(useEditorStore.getState().scene.reviewPins?.[0]?.resolved).toBe(true);

    const bytes = await buildLocusArchive(useEditorStore.getState().scene);
    const parsed = await parseLocusArchive(bytes);
    expect(parsed.scene.reviewPins).toHaveLength(1);
    expect(parsed.scene.reviewPins?.[0]?.text).toBe('Отступ 16px');
    expect(parsed.scene.reviewPins?.[0]?.resolved).toBe(true);

    deleteReviewPin(pin!.id);
    expect(useEditorStore.getState().scene.reviewPins).toEqual([]);

    // Local Lucide icon catalog parses to editable vector layers offline
    const iconSvg = buildCatalogIconSvg(LUCIDE_ICON_CATALOG[0], 48);
    const imported = await parseSvgToLayers(iconSvg);
    expect(imported.layers.length).toBeGreaterThan(0);
  });
});
