import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  booleanLayers,
  combineCompoundPathLayers,
  convertTextLayersToOutlines,
  createShapeLayer,
  createTextLayer,
  deleteAnchor,
  duplicateLayers,
  flipLayers,
  groupLayers,
  offsetPathLayers,
  outlineStrokeLayers,
  redoCommand,
  resetDocument,
  rotateLayersBy,
  simplifyPathLayers,
  splitCompoundPathLayers,
  transformTextCase,
  undoCommand,
  ungroupLayers,
  updateLayers,
  updatePathSubpaths,
} from '../src/core/commands';
import { prepareTextFace } from '../src/engine/textFaces';
import { layoutTextLayer } from '../src/engine/textLayout';
import { primeFontBytesCache } from '../src/core/fonts';
import {
  computeLayerBBoxWithMatrix,
  computeLayerWorldBBox,
  computeSubPathsBBox,
  localToWorld,
} from '../src/core/math';
import { getLayerWorldMatrix } from '../src/core/layerTree';
import { useEditorStore } from '../src/core/store';
import type { AnchorPoint, PathLayer, TextLayer } from '../src/core/types';

async function loadDiskFont(relPath: string): Promise<Uint8Array> {
  const fsId = 'node:fs';
  const pathId = 'node:path';
  const { readFileSync } = (await import(/* @vite-ignore */ fsId)) as {
    readFileSync: (p: string) => Uint8Array;
  };
  const { resolve } = (await import(/* @vite-ignore */ pathId)) as {
    resolve: (...paths: string[]) => string;
  };
  const cwd = (
    globalThis as unknown as { process: { cwd(): string } }
  ).process.cwd();
  const buf = readFileSync(resolve(cwd, relPath));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

describe('Stage 3.5: Text-to-Outlines, Typography & Illustrator Vector Ops', () => {
  beforeAll(async () => {
    primeFontBytesCache(
      'Inter',
      700,
      await loadDiskFont('public/fonts/Inter-Bold.ttf')
    );
    primeFontBytesCache(
      'Unbounded',
      400,
      await loadDiskFont('public/fonts/Unbounded-Regular.ttf')
    );
  });

  beforeEach(() => {
    resetDocument({ name: 'Stage 3.5 Test', width: 1080, height: 1080 });
    useEditorStore.getState().setActiveTool('select');
    useEditorStore.getState().setSelectedIds([]);
    useEditorStore.getState().setSelectedNode(null);
  });

  it('converts the visible line with its underline and excludes hidden glyphs', async () => {
    const layer = createTextLayer({ x: 0, y: 0, fontFamily: 'Inter', fontWeight: 700,
      fontSize: 40, boxWidth: 180, boxHeight: 48, underline: true, content: 'Я\nZ' });
    const [path] = await convertTextLayersToOutlines([layer.id]);
    expect(path.glyphGroups?.map(g => g.char)).toEqual(['Я', 'Подчёркивание']);
    undoCommand();
    expect(useEditorStore.getState().scene.layers[0]).toMatchObject({ content: 'Я\nZ', boxHeight: 48 });
  });

  it('uses the prepared face for kerning, ligatures and the final caret', async () => {
    const text = createTextLayer({ x: 0, y: 0, fontFamily: 'Inter', fontWeight: 700,
      fontSize: 42, content: 'AV office Я' });
    const face = await prepareTextFace(text);
    const shape = face.layout(text.content);
    const line = layoutTextLayer(text).lines[0];
    const run = line.runs[0];
    const scale = text.fontSize / face.unitsPerEm;
    expect(run.glyphs).toHaveLength(shape.glyphs.length);
    let x = 0;
    for (const [i, glyph] of run.glyphs.entries()) {
      expect(Math.abs(glyph.x - x - shape.positions[i].xOffset * scale)).toBeLessThan(0.25);
      x += shape.positions[i].xAdvance * scale;
    }
    expect(line.carets.at(-1)?.x).toBeCloseTo(x, 3);
    expect(line.carets.map(c => c.offset)).toEqual(Array.from({ length: text.content.length + 1 }, (_, i) => i));
  });

  it('converts rotated Cyrillic text with letterSpacing to outlines and undoes in 1 step', async () => {
    const txt = createTextLayer({
      x: 540,
      y: 360,
      content: 'Привет',
      fontFamily: 'Inter',
      fontWeight: 700,
      fontSize: 96,
      letterSpacing: 4,
      align: 'center',
      fill: '#da7756',
    });
    updateLayers([txt.id], { rotation: 25 });

    const pastBefore = useEditorStore.temporal.getState().pastStates.length;
    const created = await convertTextLayersToOutlines([txt.id]);

    expect(created).toHaveLength(1);
    const outlined = created[0];
    expect(outlined.type).toBe('path');
    expect(outlined.fill).toBe('#da7756');
    expect(outlined.stroke).toBeNull();
    expect(outlined.fillRule).toBe('evenodd');
    expect(outlined.subpaths.length).toBeGreaterThanOrEqual(6);

    const localBox = computeSubPathsBBox(outlined.subpaths);
    expect(localBox.x + localBox.width / 2).toBeCloseTo(0, 3);
    expect(localBox.y + localBox.height / 2).toBeCloseTo(0, 3);
    expect(localBox.width).toBeGreaterThan(200);
    expect(localBox.height).toBeGreaterThan(60);

    expect(useEditorStore.getState().scene.layers).toHaveLength(1);
    expect(useEditorStore.temporal.getState().pastStates).toHaveLength(
      pastBefore + 1
    );

    undoCommand();
    const reverted = useEditorStore.getState().scene.layers[0];
    expect(reverted.type).toBe('text');
    expect((reverted as TextLayer).content).toBe('Привет');
    redoCommand();
    expect(useEditorStore.getState().scene.layers[0].type).toBe('path');
  });

  it('splits outlined Cyrillic word into 6 letter layers preserving inner holes, then splits single letter and recombines', async () => {
    const txt = createTextLayer({
      x: 400,
      y: 400,
      content: 'Привет',
      fontFamily: 'Unbounded',
      fontWeight: 400,
      fontSize: 80,
      align: 'left',
    });

    const [outlined] = await convertTextLayersToOutlines([txt.id]);
    const letters = splitCompoundPathLayers([outlined.id]);

    // "Привет" has 6 letters; letters like "р", "в", "е" keep their holes attached!
    expect(letters).toHaveLength(6);
    expect(letters.some((l) => l.subpaths.length >= 2)).toBe(true);

    // Selecting a single letter with a hole (e.g. 'р' or 'е') and splitting again releases raw subpaths
    const letterWithHole = letters.find((l) => l.subpaths.length === 2)!;
    expect(letterWithHole).toBeDefined();
    const rawParts = splitCompoundPathLayers([letterWithHole.id]);
    expect(rawParts).toHaveLength(2);
    expect(rawParts.every((p) => p.subpaths.length === 1)).toBe(true);

    // Ctrl+8 recombines them back into 1 CompoundPath in 1 Undo step
    const pastBefore = useEditorStore.temporal.getState().pastStates.length;
    const recombined = combineCompoundPathLayers(rawParts.map((p) => p.id));
    expect(recombined).not.toBeNull();
    expect(recombined!.subpaths).toHaveLength(2);
    expect(recombined!.fillRule).toBe('evenodd');
    expect(useEditorStore.temporal.getState().pastStates).toHaveLength(
      pastBefore + 1
    );
  });

  it('performs exclude and divide boolean operations accurately', () => {
    const c1 = createShapeLayer({
      preset: 'ellipse',
      x: 400,
      y: 400,
      width: 160,
      height: 160,
      fill: '#da7756',
    });
    const c2 = createShapeLayer({
      preset: 'ellipse',
      x: 480,
      y: 400,
      width: 160,
      height: 160,
      fill: '#1c1b1a',
    });

    const excluded = booleanLayers([c1.id, c2.id], 'exclude');
    expect(excluded).not.toBeNull();
    expect(excluded!.subpaths.length).toBeGreaterThanOrEqual(2);

    undoCommand();
    expect(useEditorStore.getState().scene.layers).toHaveLength(2);

    const pastBeforeDivide = useEditorStore.temporal.getState().pastStates.length;
    booleanLayers([c1.id, c2.id], 'divide');
    const pieces = useEditorStore.getState().scene.layers as PathLayer[];
    expect(pieces).toHaveLength(3);
    expect(useEditorStore.temporal.getState().pastStates).toHaveLength(
      pastBeforeDivide + 1
    );

    undoCommand();
    expect(useEditorStore.getState().scene.layers).toHaveLength(2);
  });

  it('performs offset path (copyBehind and in-place), outline stroke, simplify, flip, and text case transform', async () => {
    const rect = createShapeLayer({
      preset: 'rect',
      x: 500,
      y: 500,
      width: 120,
      height: 80,
      options: { cornerRadius: 0 },
      fill: '#da7756',
      stroke: { color: '#1c1b1a', width: 10, lineCap: 'round', lineJoin: 'round' },
    });

    // Offset copyBehind (+12px) inserts new larger contour BEFORE original
    const behind = offsetPathLayers([rect.id], 12, { copyBehind: true });
    expect(behind).toHaveLength(1);
    const layersAfterOffset = useEditorStore.getState().scene.layers;
    expect(layersAfterOffset).toHaveLength(2);
    expect(layersAfterOffset[0].id).toBe(behind[0].id);
    expect(layersAfterOffset[1].id).toBe(rect.id);
    const behindBox = computeLayerWorldBBox(behind[0]);
    expect(behindBox.width).toBeCloseTo(144, 0);
    expect(behindBox.height).toBeCloseTo(104, 0);

    // In-place negative offset shrinks rect
    offsetPathLayers([rect.id], -10, { copyBehind: false });
    const shrunkRect = useEditorStore
      .getState()
      .scene.layers.find((l) => l.id === rect.id)!;
    const shrunkBox = computeLayerWorldBBox(shrunkRect);
    expect(shrunkBox.width).toBeCloseTo(100, 0);
    expect(shrunkBox.height).toBeCloseTo(60, 0);

    // Outline stroke on rect with fill creates separate ring stroke layer above
    const outlinedStrokes = outlineStrokeLayers([rect.id]);
    expect(outlinedStrokes).toHaveLength(1);
    expect(outlinedStrokes[0].subpaths).toHaveLength(2);
    expect(outlinedStrokes[0].stroke).toBeNull();
    expect(outlinedStrokes[0].fill).toBe('#1c1b1a');
    const updatedBase = useEditorStore
      .getState()
      .scene.layers.find((l) => l.id === rect.id) as PathLayer;
    expect(updatedBase.stroke).toBeNull();

    // Outline stroke on stroke-only path converts in-place
    const strokeOnly = createShapeLayer({
      preset: 'ellipse',
      x: 200,
      y: 200,
      width: 100,
      height: 100,
      fill: null,
      stroke: { color: '#1c1b1a', width: 12 },
    });
    const inPlaceStroke = outlineStrokeLayers([strokeOnly.id]);
    expect(inPlaceStroke).toHaveLength(1);
    expect(inPlaceStroke[0].id).toBe(strokeOnly.id);
    expect(inPlaceStroke[0].fill).toBe('#1c1b1a');
    expect(inPlaceStroke[0].stroke).toBeNull();
    expect(inPlaceStroke[0].subpaths).toHaveLength(2);

    // Offset on an outlined letter with hole ('О') preserves hole
    const letterO = createTextLayer({
      x: 200,
      y: 500,
      content: 'О',
      fontFamily: 'Inter',
      fontWeight: 700,
      fontSize: 100,
    });
    const [outlinedO] = await convertTextLayersToOutlines([letterO.id]);
    const offsetO = offsetPathLayers([outlinedO.id], 6, { copyBehind: true });
    expect(offsetO).toHaveLength(1);
    expect(offsetO[0].subpaths.length).toBeGreaterThanOrEqual(2);

    // Simplify dense polygon
    const denseAnchors: AnchorPoint[] = [];
    const totalPts = 36;
    for (let i = 0; i < totalPts; i++) {
      const a = (i * Math.PI * 2) / totalPts;
      denseAnchors.push({
        x: Math.cos(a) * 60,
        y: Math.sin(a) * 60,
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
        smooth: false,
      });
    }
    const denseLayer = createShapeLayer({
      preset: 'polygon',
      x: 700,
      y: 700,
      width: 120,
      height: 120,
    });
    updatePathSubpaths(denseLayer.id, [{ closed: true, anchors: denseAnchors }]);
    simplifyPathLayers([denseLayer.id], 2.5);
    const simplified = useEditorStore
      .getState()
      .scene.layers.find((l) => l.id === denseLayer.id) as PathLayer;
    expect(simplified.subpaths[0].anchors.length).toBeLessThan(totalPts);

    // Flip rotated asymmetric triangle horizontally & verify reflected vertex
    const tri = createShapeLayer({
      preset: 'polygon',
      x: 300,
      y: 300,
      width: 100,
      height: 80,
      options: { points: 3 },
    });
    updatePathSubpaths(tri.id, [
      {
        closed: true,
        anchors: [
          { x: -40, y: -30, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: 40, y: 0, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: -20, y: 30, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
        ],
      },
    ]);
    updateLayers([tri.id], { rotation: 30, scaleX: 1.5 });
    const triBefore = useEditorStore
      .getState()
      .scene.layers.find((l) => l.id === tri.id) as PathLayer;
    const boxBefore = computeLayerWorldBBox(triBefore);
    const pivotX = boxBefore.x + boxBefore.width / 2;
    const v0Before = localToWorld(triBefore, triBefore.subpaths[0].anchors[0]);

    flipLayers([tri.id], 'horizontal');
    const triAfter = useEditorStore
      .getState()
      .scene.layers.find((l) => l.id === tri.id) as PathLayer;
    const v0After = localToWorld(triAfter, triAfter.subpaths[0].anchors[0]);
    expect(v0After.x).toBeCloseTo(2 * pivotX - v0Before.x, 4);
    expect(v0After.y).toBeCloseTo(v0Before.y, 4);

    // Text case transforms on Cyrillic
    const caseTxt = createTextLayer({
      x: 100,
      y: 100,
      content: 'привет, locus-мир!',
    });
    transformTextCase([caseTxt.id], 'upper');
    expect(
      (useEditorStore.getState().scene.layers.find((l) => l.id === caseTxt.id) as TextLayer)
        .content
    ).toBe('ПРИВЕТ, LOCUS-МИР!');

    transformTextCase([caseTxt.id], 'lower');
    expect(
      (useEditorStore.getState().scene.layers.find((l) => l.id === caseTxt.id) as TextLayer)
        .content
    ).toBe('привет, locus-мир!');

    transformTextCase([caseTxt.id], 'title');
    expect(
      (useEditorStore.getState().scene.layers.find((l) => l.id === caseTxt.id) as TextLayer)
        .content
    ).toBe('Привет, Locus-Мир!');
  });

  it('optimizes outlined Cyrillic C anchors while preserving bounding box dimensions', async () => {
    for (const font of [
      { fontFamily: 'Inter' as const, fontWeight: 700 as const },
      { fontFamily: 'Unbounded' as const, fontWeight: 400 as const },
    ]) {
      resetDocument({ name: 'Outline anchor test', width: 1080, height: 1080 });
      const text = createTextLayer({
        x: 300,
        y: 300,
        content: 'С',
        fontFamily: font.fontFamily,
        fontWeight: font.fontWeight,
        fontSize: 200,
        align: 'left',
      });
      const [outlined] = await convertTextLayersToOutlines([text.id]);
      expect(outlined).toBeDefined();
      expect(outlined.subpaths.length).toBeGreaterThanOrEqual(1);
      expect(outlined.subpaths[0].anchors.length).toBeGreaterThanOrEqual(4);
      expect(outlined.subpaths[0].anchors.length).toBeLessThanOrEqual(18);

      const box = computeSubPathsBBox(outlined.subpaths);
      expect(box.x + box.width / 2).toBeCloseTo(0, 1);
      expect(box.y + box.height / 2).toBeCloseTo(0, 1);
      expect(box.width).toBeGreaterThan(100);
      expect(box.width).toBeLessThan(220);
      expect(box.height).toBeGreaterThan(110);
      expect(box.height).toBeLessThan(200);
      expect(box.height).toBeGreaterThan(box.width * 0.75);
    }
  });

  it('ungroups outlined text per letter keeping multi-contour glyphs intact', async () => {
    const word = createTextLayer({
      x: 300,
      y: 300,
      content: 'Привет',
      fontFamily: 'Unbounded',
      fontWeight: 400,
      fontSize: 80,
      align: 'left',
    });
    const [outlinedWord] = await convertTextLayersToOutlines([word.id]);
    const letters = ungroupLayers([outlinedWord.id]);
    expect(letters).toHaveLength(6);
    expect(letters.map((l) => l.name)).toEqual(['П', 'р', 'и', 'в', 'е', 'т']);

    resetDocument({ name: 'Outline ungroup test', width: 1080, height: 1080 });
    const punct = createTextLayer({
      x: 300,
      y: 300,
      content: 'й!',
      fontFamily: 'Inter',
      fontWeight: 700,
      fontSize: 100,
      align: 'left',
    });
    const [outlinedPunct] = await convertTextLayersToOutlines([punct.id]);
    const parts = ungroupLayers([outlinedPunct.id]);
    expect(parts).toHaveLength(2);
    expect(parts.map((l) => l.name)).toEqual(['й', '!']);
    expect(parts.every((l) => l.type === 'path' && l.subpaths.length >= 2)).toBe(true);
  });

  it('preserves stroke paintOrder when converting stroked text to outlines', async () => {
    const txt = createTextLayer({
      x: 300,
      y: 300,
      content: 'А',
      fontFamily: 'Inter',
      fontWeight: 700,
      fontSize: 100,
      stroke: { color: '#1c1b1a', width: 4 },
    });
    const [outlined] = await convertTextLayersToOutlines([txt.id]);
    expect(outlined.stroke).not.toBeNull();
    expect(outlined.paintOrder).toBe('stroke');
  });

  it('deletes an anchor on a curved path preserving smooth handles on neighbors', () => {
    const ellipse = createShapeLayer({
      preset: 'ellipse',
      x: 300,
      y: 300,
      width: 180,
      height: 120,
      fill: '#da7756',
    });
    const before = ellipse.subpaths[0].anchors.length;
    const boxBefore = computeSubPathsBBox(ellipse.subpaths);
    expect(deleteAnchor(ellipse.id, 0, 2, { preserveCurve: true })).toBe(true);

    const updated = useEditorStore
      .getState()
      .scene.layers.find((l) => l.id === ellipse.id) as PathLayer;
    const anchors = updated.subpaths[0].anchors;
    expect(anchors).toHaveLength(before - 1);
    const prev = anchors[1];
    const next = anchors[2];
    expect(Math.hypot(prev.handleOut.x, prev.handleOut.y)).toBeGreaterThan(0.5);
    expect(Math.hypot(next.handleIn.x, next.handleIn.y)).toBeGreaterThan(0.5);
    const boxAfter = computeSubPathsBBox(updated.subpaths);
    expect(Math.abs(boxAfter.width - boxBefore.width)).toBeLessThan(2);
    expect(Math.abs(boxAfter.height - boxBefore.height)).toBeLessThan(2);
  });

  it('rotates two side-by-side shapes around their combined center', () => {
    const a = createShapeLayer({
      preset: 'rect',
      x: 100,
      y: 200,
      width: 40,
      height: 40,
      options: { cornerRadius: 0 },
    });
    const b = createShapeLayer({
      preset: 'rect',
      x: 300,
      y: 200,
      width: 40,
      height: 40,
      options: { cornerRadius: 0 },
    });
    rotateLayersBy([a.id, b.id], 90);
    const layers = useEditorStore.getState().scene.layers;
    const aAfter = layers.find((l) => l.id === a.id)!;
    const bAfter = layers.find((l) => l.id === b.id)!;
    // Pivot is (200, 200): +90° maps (100, 200) -> (200, 100) and (300, 200) -> (200, 300)
    expect(aAfter.x).toBeCloseTo(200, 3);
    expect(aAfter.y).toBeCloseTo(100, 3);
    expect(bAfter.x).toBeCloseTo(200, 3);
    expect(bAfter.y).toBeCloseTo(300, 3);
    expect(aAfter.rotation).toBeCloseTo(90, 4);
    expect(bAfter.rotation).toBeCloseTo(90, 4);
  });

  it('duplicates a child inside a 90-degree rotated group by world-space offset', () => {
    const a = createShapeLayer({
      preset: 'rect',
      x: 100,
      y: 100,
      width: 40,
      height: 40,
      options: { cornerRadius: 0 },
    });
    const b = createShapeLayer({
      preset: 'rect',
      x: 220,
      y: 100,
      width: 40,
      height: 40,
      options: { cornerRadius: 0 },
    });
    const group = groupLayers([a.id, b.id])!;
    expect(group).not.toBeNull();
    updateLayers([group.id], { rotation: 90 });
    const child = group.children[0];
    const sceneLayers = useEditorStore.getState().scene.layers;
    const groupWorldM = getLayerWorldMatrix(sceneLayers, group.id);
    const boxBefore = computeLayerBBoxWithMatrix(child, groupWorldM, sceneLayers);
    const [clone] = duplicateLayers([child.id], 16, 16);
    expect(clone).toBeDefined();
    const boxAfter = computeLayerBBoxWithMatrix(
      clone,
      getLayerWorldMatrix(useEditorStore.getState().scene.layers, group.id),
      useEditorStore.getState().scene.layers
    );
    const beforeCenter = {
      x: boxBefore.x + boxBefore.width / 2,
      y: boxBefore.y + boxBefore.height / 2,
    };
    const afterCenter = {
      x: boxAfter.x + boxAfter.width / 2,
      y: boxAfter.y + boxAfter.height / 2,
    };
    expect(afterCenter.x - beforeCenter.x).toBeCloseTo(16, 2);
    expect(afterCenter.y - beforeCenter.y).toBeCloseTo(16, 2);
  });
});
