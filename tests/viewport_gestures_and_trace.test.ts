import paper from 'paper/dist/paper-core';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  computeAcceleratedArrowStep,
  createArrowHoldState,
  resetArrowHoldState,
} from '../src/core/arrowAcceleration';
import {
  addArtboard,
  arrangeArtboards,
  createFrameLayer,
  createImageLayer,
  createShapeLayer,
  groupLayers,
  redoCommand,
  resetDocument,
  setClipMask,
  undoCommand,
  updateArtboardById,
  updateImageCropLive,
  updateLayerEffects,
  updateLayers,
} from '../src/core/commands';
import { computeCombinedWorldBBox } from '../src/core/math';
import { useEditorStore } from '../src/core/store';
import { computeArtboardLabelLayout } from '../src/engine/canvas/usePaperRig';
import { traceRgbaToVectorPaths } from '../src/engine/imageTrace';
import { syncSceneToPaper } from '../src/engine/sync';
import { createSelectTool } from '../src/engine/tools/selectTool';
import type { ToolContext, ToolPointerEvent } from '../src/engine/tools/types';
import {
  classifyCanvasWheelEvent,
  createWheelGestureState,
  isTouchpadPanWheel,
  pinchScaleToZoomFactor,
} from '../src/engine/zoom';
import { parseSvgToLayers } from '../src/export/importSvg';
import { sceneToSvg } from '../src/export/toSvg';

describe('Release 26.12.6 fixes', () => {
  beforeEach(() => {
    resetDocument({ name: 'Fixes26126', width: 1080, height: 1350, dpi: 72 });
  });

  describe('1. Arrow key acceleration', () => {
    it('keeps base step on initial press and smoothly accelerates on continuous hold, resetting cleanly', () => {
      const state = createArrowHoldState();

      // First press = exact 1px
      expect(
        computeAcceleratedArrowStep(state, {
          key: 'ArrowRight',
          shiftKey: false,
          repeat: false,
          baseStep: 1,
          now: 1000,
        })
      ).toBe(1);

      // Early repeat (<220ms) stays 1px to avoid accidental overshoot
      expect(
        computeAcceleratedArrowStep(state, {
          key: 'ArrowRight',
          shiftKey: false,
          repeat: true,
          baseStep: 1,
          now: 1150,
        })
      ).toBe(1);

      // Mid hold (~1000ms elapsed) accelerates noticeably
      const midStep = computeAcceleratedArrowStep(state, {
        key: 'ArrowRight',
        shiftKey: false,
        repeat: true,
        baseStep: 1,
        now: 1450,
      });
      const midStep2 = computeAcceleratedArrowStep(state, {
        key: 'ArrowRight',
        shiftKey: false,
        repeat: true,
        baseStep: 1,
        now: 1850,
      });
      const midStep3 = computeAcceleratedArrowStep(state, {
        key: 'ArrowRight',
        shiftKey: false,
        repeat: true,
        baseStep: 1,
        now: 2250,
      });
      expect(midStep2).toBeGreaterThanOrEqual(midStep);
      expect(midStep3).toBeGreaterThan(midStep2);

      // Long hold reaches cap (12x)
      const capStep = computeAcceleratedArrowStep(state, {
        key: 'ArrowRight',
        shiftKey: false,
        repeat: true,
        baseStep: 1,
        now: 2650,
      });
      const capStep2 = computeAcceleratedArrowStep(state, {
        key: 'ArrowRight',
        shiftKey: false,
        repeat: true,
        baseStep: 1,
        now: 3050,
      });
      expect(capStep2).toBe(12);
      expect(capStep).toBeLessThanOrEqual(12);

      // Direction change immediately resets to base step
      expect(
        computeAcceleratedArrowStep(state, {
          key: 'ArrowLeft',
          shiftKey: false,
          repeat: true,
          baseStep: 1,
          now: 3100,
        })
      ).toBe(1);

      // Explicit reset (keyup / blur) resets cleanly
      resetArrowHoldState(state);
      expect(
        computeAcceleratedArrowStep(state, {
          key: 'ArrowLeft',
          shiftKey: false,
          repeat: true,
          baseStep: 10,
          now: 3150,
        })
      ).toBe(10);
    });
  });

  describe('2. Double-click crop exit toggle', () => {
    it('enters crop mode on first double-click and commits/exits on second double-click', () => {
      const img = createImageLayer({
        assetId: 'asset_dummy',
        width: 200,
        height: 200,
        x: 400,
        y: 400,
        name: 'Photo',
      });

      const scope = new paper.PaperScope();
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 800;
      scope.setup(canvas);
      const sceneLayer = new scope.Layer();
      const overlayLayer = new scope.Layer();
      const itemMap = syncSceneToPaper(scope, sceneLayer, useEditorStore.getState().scene);

      const ctx: ToolContext = {
        scope,
        sceneLayer,
        overlayLayer,
        getItemMap: () => itemMap,
        redrawOverlay: () => {},
        startTextEditing: () => {},
      };
      const ev: ToolPointerEvent = {
        point: { x: 400, y: 400 },
        startPoint: { x: 400, y: 400 },
        shiftKey: false,
        altKey: false,
        metaKey: false,
        ctrlKey: false,
        detail: 2,
      };

      const selectTool = createSelectTool();

      try {
        // First double-click enters crop mode
        selectTool.onDoubleClick?.(ev, ctx);
        expect(useEditorStore.getState().croppingImageId).toBe(img.id);

        // Adjust crop live inside session
        updateImageCropLive(img.id, { x: 0.1, y: 0.1, width: 0.8, height: 0.8 });

        // Simulate second double-click inside crop box (mousedown/mouseup x2 + dblclick)
        selectTool.onMouseDown(ev, ctx);
        selectTool.onMouseUp(ev, ctx);
        selectTool.onMouseDown(ev, ctx);
        selectTool.onMouseUp(ev, ctx);
        selectTool.onDoubleClick?.(ev, ctx);

        expect(useEditorStore.getState().croppingImageId).toBeNull();
        const committed = useEditorStore.getState().scene.layers.find((l) => l.id === img.id);
        expect(committed?.type === 'image' && committed.crop?.width).toBeCloseTo(0.8, 3);
      } finally {
        scope.project.remove();
        scope.remove();
      }
    });
  });

  describe('3. Image Trace quality & seam elimination', () => {
    it('consolidates subtle background gradients without creating a horizontal split seam', () => {
      const w = 96;
      const h = 96;
      const rgba = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const idx = (y * w + x) * 4;
          const insideOuter = x >= 8 && x < w - 8 && y >= 8 && y < h - 8;
          if (!insideOuter) {
            // Transparent outer border
            rgba[idx] = 255;
            rgba[idx + 1] = 255;
            rgba[idx + 2] = 255;
            rgba[idx + 3] = 0;
            continue;
          }
          // Bright white inner emblem
          const insideEmblem = x >= 32 && x < 64 && y >= 32 && y < 64;
          if (insideEmblem) {
            rgba[idx] = 248;
            rgba[idx + 1] = 248;
            rgba[idx + 2] = 248;
            rgba[idx + 3] = 255;
          } else {
            // Subtle vertical dark gradient (#1e1e1e -> #0f0f0f) with ±1 dither noise
            const base = Math.round(30 - (y / h) * 15 + ((x + y) % 2));
            rgba[idx] = base;
            rgba[idx + 1] = base;
            rgba[idx + 2] = base;
            rgba[idx + 3] = 255;
          }
        }
      }

      const traced = traceRgbaToVectorPaths(rgba, w, h, 400, 400, {
        mode: 'color',
        colors: 4,
        simplify: 1.8,
        ignoreWhite: true,
      });

      // Subtle dark gradient consolidates into 1 dark background + 1 white emblem (no horizontal split!)
      expect(traced.length).toBe(2);
      // Background layer (largest, bottom) should have its interior hole filled seamlessly (1 outer subpath)
      expect(traced[0].subpaths).toHaveLength(1);
      expect(traced[1].subpaths).toHaveLength(1);
    });
  });

  describe('4. SVG export/import bounds, viewBox, clipPath, and precision', () => {
    it('does not double-transform clip-path on transformed groups and places frame clipPath in <defs>', async () => {
      const mask = createShapeLayer({
        preset: 'rect',
        x: 300,
        y: 300,
        width: 240,
        height: 240,
        fill: null,
        stroke: null,
        name: 'ClipMask',
      });
      const shape = createShapeLayer({
        preset: 'ellipse',
        x: 300,
        y: 300,
        width: 200,
        height: 200,
        fill: '#da7756',
        stroke: null,
        name: 'Circle',
      });
      const grp = groupLayers([shape.id])!;
      updateLayers([grp.id], { x: 350, y: 320, rotation: 15 });
      setClipMask(mask.id, [grp.id]);

      const frame = createFrameLayer({
        x: 700,
        y: 400,
        width: 300,
        height: 200,
        fill: '#ffffff',
        name: 'CardFrame',
      });

      const svg = await sceneToSvg(useEditorStore.getState().scene, {
        embedLocusProject: false,
      });
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
      expect(doc.querySelector('parsererror')).toBeNull();

      // Transformed group must NOT have both clip-path and transform on the same <g>
      const grpEl = doc.querySelector(`[id="${grp.id}"]`)!;
      expect(grpEl).not.toBeNull();
      expect(grpEl.getAttribute('transform')).toBeTruthy();
      expect(grpEl.getAttribute('clip-path')).toBeNull();
      expect(grpEl.parentElement?.getAttribute('clip-path')).toBe(
        `url(#clip-${mask.id})`
      );

      // Frame clipPath must live inside <defs>
      const defs = doc.querySelector('defs')!;
      expect(defs.querySelector(`[id="frame-clip-${frame.id}"]`)).not.toBeNull();
    });

    it('preserves matrix coefficients and opacity when precision=0 and handles shifted single artboard', async () => {
      const abId = useEditorStore.getState().activeArtboardId;
      updateArtboardById(abId, { x: 500, y: 300 });
      const rect = createShapeLayer({
        preset: 'rect',
        x: 800,
        y: 600,
        width: 200,
        height: 120,
        fill: '#2f5d62',
        stroke: null,
        name: 'RotatedRect',
      });
      updateLayers([rect.id], { rotation: 45, scaleX: 0.5, scaleY: 0.5, opacity: 0.45 });

      const svg = await sceneToSvg(useEditorStore.getState().scene, {
        precision: 0,
        embedLocusProject: false,
      });
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
      expect(doc.querySelector('parsererror')).toBeNull();

      const svgRoot = doc.documentElement;
      expect(svgRoot.getAttribute('viewBox')).toBe('0 0 1080 1350');
      // Opacity must not be rounded to 0
      expect(svg).toContain('opacity="0.45"');
      // Matrix scale/rotation must not be rounded to integers (0.354 -> 0)
      expect(svg).toMatch(/matrix\(0\.35\d*/);

      // Re-importing back into Locus preserves layer inside artboard bounds (rebased to 300, 300)
      const parsed = await parseSvgToLayers(svg, {
        fitToArtboard: false,
        centerInArtboard: false,
      });
      const importedRect = parsed.layers.find((l) => l.name === 'RotatedRect');
      expect(importedRect).toBeDefined();
      expect(importedRect!.x).toBeCloseTo(300, 0);
      expect(importedRect!.y).toBeCloseTo(300, 0);
    });

    it('includes vector liveOffset/warp effects in selection SVG export viewBox', async () => {
      const rect = createShapeLayer({
        preset: 'rect',
        x: 500,
        y: 500,
        width: 100,
        height: 100,
        fill: '#da7756',
      });
      updateLayerEffects([rect.id], {
        liveOffset: { distance: 40, join: 'round', keepOriginal: false },
      });

      const svg = await sceneToSvg(useEditorStore.getState().scene, {
        layerIds: [rect.id],
        includeBackground: false,
      });
      const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
      const width = Number(doc.documentElement.getAttribute('width'));
      // Base width is 100 + 40px offset on each side => viewBox must be >= 178
      expect(width).toBeGreaterThanOrEqual(178);
    });

    it('shifts viewBox-less SVG with negative coordinates to origin on import', async () => {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg">
        <rect x="-120" y="-80" width="200" height="100" fill="#ff0000"/>
      </svg>`;
      const parsed = await parseSvgToLayers(svg);
      const bbox = computeCombinedWorldBBox(parsed.layers);
      expect(bbox.x).toBeGreaterThanOrEqual(-1);
      expect(bbox.y).toBeGreaterThanOrEqual(-1);
      expect(parsed.sourceWidth).toBeGreaterThanOrEqual(200);
      expect(parsed.sourceHeight).toBeGreaterThanOrEqual(100);
    });
  });

  describe('5. Camera auto-focus on Arrange Artboards and Undo/Redo', () => {
    it('requests fit-all on arrangeArtboards, focus-artboard on undo, fit-all on redo, and ignores normal layer undo', () => {
      addArtboard({ name: 'Артборд 2' });
      addArtboard({ name: 'Артборд 3' });
      const activeId = useEditorStore.getState().activeArtboardId;

      arrangeArtboards({ columns: 2, gapX: 80, gapY: 80 });
      const afterArrange = useEditorStore.getState().cameraFocusRequest;
      expect(afterArrange?.kind).toBe('fit-all');
      const seq1 = afterArrange!.seq;

      undoCommand();
      const afterUndo = useEditorStore.getState().cameraFocusRequest;
      expect(afterUndo?.kind).toBe('focus-artboard');
      expect(afterUndo?.artboardId).toBe(activeId);
      expect(afterUndo!.seq).toBeGreaterThan(seq1);
      const seq2 = afterUndo!.seq;

      redoCommand();
      const afterRedo = useEditorStore.getState().cameraFocusRequest;
      expect(afterRedo?.kind).toBe('fit-all');
      expect(afterRedo!.seq).toBeGreaterThan(seq2);
      const seq3 = afterRedo!.seq;

      // Normal shape creation & undo must NOT trigger camera jump
      createShapeLayer({ preset: 'rect', x: 200, y: 200, width: 100, height: 100 });
      undoCommand();
      expect(useEditorStore.getState().cameraFocusRequest?.seq).toBe(seq3);
    });
  });

  describe('6. Touchpad pan, pinch-to-zoom, and mouse wheel classification', () => {
    it('classifies touchpad 2-finger pan, pinch-to-zoom, mouse wheel zoom, and inertia cleanly', () => {
      const state = createWheelGestureState();

      // Pinch-to-zoom (ctrlKey + fractional deltaY)
      const pinch = classifyCanvasWheelEvent(
        { ctrlKey: true, metaKey: false, deltaX: 0, deltaY: -4.5, deltaMode: 0 },
        state,
        100
      );
      expect(pinch).toEqual({ kind: 'zoom', deltaY: -4.5, source: 'pinch' });

      // Touchpad 2-finger diagonal swipe -> pan with inverted sign
      const pan1 = classifyCanvasWheelEvent(
        { ctrlKey: false, metaKey: false, deltaX: 6.5, deltaY: -12.25, deltaMode: 0 },
        state,
        200
      );
      expect(pan1).toEqual({ kind: 'pan', dx: -6.5, dy: 12.25 });

      // Fast vertical touchpad inertia burst within 140ms stays pan
      const panInertia = classifyCanvasWheelEvent(
        { ctrlKey: false, metaKey: false, deltaX: 0, deltaY: 64, deltaMode: 0 },
        state,
        260
      );
      expect(panInertia).toEqual({ kind: 'pan', dx: -0, dy: -64 });

      // After inertia settles (>220ms), notched mouse wheel (integer deltaY=120, deltaX=0) zooms smoothly in fine steps
      const mouseWheel = classifyCanvasWheelEvent(
        { ctrlKey: false, metaKey: false, deltaX: 0, deltaY: 120, deltaMode: 0 },
        state,
        500
      );
      expect(mouseWheel.kind).toBe('zoom');
      if (mouseWheel.kind === 'zoom') {
        expect(mouseWheel.source).toBe('mouse-wheel');
        expect(mouseWheel.deltaY).toBeCloseTo(10.8, 3);
      }

      // DOM_DELTA_LINE mouse wheel always zooms even with small deltaY
      const lineWheel = classifyCanvasWheelEvent(
        { ctrlKey: false, metaKey: false, deltaX: 0, deltaY: -3, deltaMode: 1 },
        state,
        520
      );
      expect(lineWheel.kind).toBe('zoom');
      if (lineWheel.kind === 'zoom') {
        expect(lineWheel.source).toBe('mouse-wheel');
        expect(lineWheel.deltaY).toBeCloseTo(-6.72, 3);
      }
      expect(
        isTouchpadPanWheel({
          ctrlKey: false,
          metaKey: false,
          deltaX: 0,
          deltaY: -3,
          deltaMode: 1,
        })
      ).toBe(false);
    });
  });

  describe('9. Artboard label zoom-aware truncation', () => {
    it('shows full label when wide enough, drops dimensions, truncates with ellipsis, and hides at tiny zoom', () => {
      const full = computeArtboardLabelLayout('Артборд 1', 1080, 1350, 0.3, false);
      expect(full.visible).toBe(true);
      expect(full.content).toBe('Артборд 1 · 1080×1350');

      const nameOnly = computeArtboardLabelLayout('Артборд 1', 1080, 1350, 0.09, false);
      expect(nameOnly.visible).toBe(true);
      expect(nameOnly.content).toBe('Артборд 1');

      const truncated = computeArtboardLabelLayout('Очень длинный экран', 1080, 1350, 0.05, false);
      expect(truncated.visible).toBe(true);
      expect(truncated.content.endsWith('…')).toBe(true);

      const hidden = computeArtboardLabelLayout('Артборд 1', 1080, 1350, 0.02, false);
      expect(hidden.visible).toBe(false);
      expect(hidden.content).toBe('');
    });
  });

  describe('10. Pinch zoom factor, artboard double-click focus, and high-quality Image Trace', () => {
    it('computes safe incremental zoom factors from touchpad pinch scales', () => {
      expect(pinchScaleToZoomFactor(1, 1.25)).toBeCloseTo(1.25, 5);
      expect(pinchScaleToZoomFactor(1.25, 1)).toBeCloseTo(0.8, 5);
      expect(pinchScaleToZoomFactor(0, 1.5)).toBe(1);
      expect(pinchScaleToZoomFactor(1, 10)).toBe(2);
      expect(pinchScaleToZoomFactor(1, 0.1)).toBe(0.5);
    });

    it('zooms to artboard when double-clicking empty space inside an artboard', () => {
      const ab2 = addArtboard({ name: 'Экран 2', width: 800, height: 600 });
      const prevSeq = useEditorStore.getState().cameraFocusRequest?.seq ?? 0;

      const scope = new paper.PaperScope();
      scope.setup(new scope.Size(1200, 900));
      const sceneLayer = new scope.Layer();
      const overlayLayer = new scope.Layer();
      const ctx: ToolContext = {
        scope,
        sceneLayer,
        overlayLayer,
        getItemMap: () => new Map(),
        redrawOverlay: () => {},
        startTextEditing: () => {},
      };
      try {
        const tool = createSelectTool();
        const pt = { x: ab2.x + ab2.width / 2, y: ab2.y + ab2.height / 2 };
        const ev: ToolPointerEvent = {
          point: pt,
          startPoint: pt,
          shiftKey: false,
          altKey: false,
          metaKey: false,
          ctrlKey: false,
          detail: 2,
        };
        tool.onDoubleClick?.(ev, ctx);
        const st = useEditorStore.getState();
        expect(st.activeArtboardId).toBe(ab2.id);
        expect(st.cameraFocusRequest?.kind).toBe('focus-artboard');
        expect(st.cameraFocusRequest?.artboardId).toBe(ab2.id);
        expect((st.cameraFocusRequest?.seq ?? 0) > prevSeq).toBe(true);
      } finally {
        scope.project.remove();
        scope.remove();
      }
    });

    it('traces rounded squircle with high-contrast AA edge cleanly without overshoot handles in fast and high modes', () => {
      const w = 160;
      const h = 160;
      const rgba = new Uint8ClampedArray(w * h * 4);
      const r = 34;
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const off = (y * w + x) * 4;
          // Signed distance to rounded rect [12..148]
          const qx = Math.abs(x - 80) - (68 - r);
          const qy = Math.abs(y - 80) - (68 - r);
          const dist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
          if (dist > 1) {
            rgba[off] = 255;
            rgba[off + 1] = 255;
            rgba[off + 2] = 255;
            rgba[off + 3] = 255;
            continue;
          }
          // Anti-aliased inner circle emblem (white on dark charcoal)
          const cd = Math.hypot(x - 80, y - 80) - 34;
          const t = Math.max(0, Math.min(1, 0.5 - cd));
          const v = Math.round(20 + t * 224);
          rgba[off] = v;
          rgba[off + 1] = v;
          rgba[off + 2] = v;
          rgba[off + 3] = 255;
        }
      }

      for (const quality of ['fast', 'high'] as const) {
        const layers = traceRgbaToVectorPaths(rgba, w, h, 512, 512, {
          mode: 'color',
          quality,
          colors: 4,
          simplify: 1.8,
        });
        // Should cleanly separate dark squircle + bright emblem without spurious AA mid-gray layers
        expect(layers.length).toBeGreaterThanOrEqual(2);
        expect(layers.length).toBeLessThanOrEqual(3);

        for (const layer of layers) {
          for (const sp of layer.subpaths) {
            const n = sp.anchors.length;
            for (let i = 0; i < n; i += 1) {
              const a = sp.anchors[i];
              const b = sp.anchors[(i + 1) % n];
              const chord = Math.hypot(b.x - a.x, b.y - a.y);
              if (chord > 1e-3) {
                expect(Math.hypot(a.handleOut.x, a.handleOut.y)).toBeLessThanOrEqual(
                  chord * 0.66 + 1e-3
                );
                expect(Math.hypot(b.handleIn.x, b.handleIn.y)).toBeLessThanOrEqual(
                  chord * 0.66 + 1e-3
                );
              }
            }
          }
        }
      }
    });
  });
});
