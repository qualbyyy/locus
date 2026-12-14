import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  createFrameLayer,
  createImageLayer,
  createShapeLayer,
  createTextLayer,
  groupLayers,
  resetDocument,
  updateLayers,
} from '../src/core/commands';
import { collectImageDpiBadges, runPreflightCheck } from '../src/core/preflight';
import { useEditorStore } from '../src/core/store';
import type { PathLayer, TextLayer } from '../src/core/types';
import {
  classifyCanvasWheelEvent,
  createWheelGestureState,
  getWheelZoomFactor,
  scaleMouseWheelDelta,
  stepSmoothZoom,
} from '../src/engine/zoom';
import { Toolbar } from '../src/ui/Toolbar';
import { registerAssetFromBytes } from '../src/core/assets';
import { deflateSync } from 'node:zlib';

function makeTinyPng(width: number, height: number): Uint8Array {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Uint8Array): number => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) {
      c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
    return out;
  };
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = new Uint8Array(height * (1 + width * 4));
  const idat = new Uint8Array(deflateSync(raw));
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const parts = [sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

describe('Release 26.12.10 fixes: hand tool return, smooth wheel zoom, and preflight contrast', () => {
  beforeEach(() => {
    resetDocument({
      name: 'Test Canvas',
      width: 1000,
      height: 800,
      dpi: 72,
      background: '#edf2e6',
    });
    useEditorStore.setState({ activeTool: 'select', previousTool: 'select' });
  });

  describe('1. Hand tool returns to the previous active tool', () => {
    it('toggles from active tool to hand and returns back to the exact previous tool', () => {
      const store = useEditorStore.getState();
      store.setActiveTool('pen');
      expect(useEditorStore.getState().activeTool).toBe('pen');

      // Activate hand
      store.toggleHandTool();
      expect(useEditorStore.getState().activeTool).toBe('hand');
      expect(useEditorStore.getState().previousTool).toBe('pen');

      // Press H / click Hand again -> returns to pen
      store.toggleHandTool();
      expect(useEditorStore.getState().activeTool).toBe('pen');

      // Repeat toggle -> back to hand, then back to pen
      store.toggleHandTool();
      expect(useEditorStore.getState().activeTool).toBe('hand');
      store.toggleHandTool();
      expect(useEditorStore.getState().activeTool).toBe('pen');
    });

    it('remembers previousTool even when hand is entered via setActiveTool and never traps on hand', () => {
      const store = useEditorStore.getState();
      store.setActiveTool('blob');
      store.setActiveTool('hand');
      expect(useEditorStore.getState().activeTool).toBe('hand');
      expect(useEditorStore.getState().previousTool).toBe('blob');

      // Switching directly to text while in hand should not store hand as previousTool
      store.setActiveTool('text');
      expect(useEditorStore.getState().activeTool).toBe('text');
      expect(useEditorStore.getState().previousTool).not.toBe('hand');

      // Entering hand from text and toggling back returns to text
      store.toggleHandTool();
      expect(useEditorStore.getState().activeTool).toBe('hand');
      store.toggleHandTool();
      expect(useEditorStore.getState().activeTool).toBe('text');
    });

    it('renders active hand toggle hint on Toolbar', () => {
      const html = renderToStaticMarkup(
        createElement(Toolbar, {
          activeTool: 'hand',
          showGrid: false,
          snapEnabled: true,
          onSelectTool: vi.fn(),
          onToggleHand: vi.fn(),
          onPlaceImage: vi.fn(),
          onToggleGrid: vi.fn(),
          onToggleSnap: vi.fn(),
          onFitArtboard: vi.fn(),
        })
      );
      expect(html).toContain('aria-pressed="true"');
      expect(html).toContain('вернуться к предыдущему инструменту');
    });
  });

  describe('2. Smooth fine-step mouse wheel zoom across Linux/WebKitGTK and Chromium', () => {
    it('classifies WebKitGTK Linux mouse wheel ticks (±40px, ±53.33px) as fine mouse-wheel zoom without holding Ctrl', () => {
      const state = createWheelGestureState();

      const gtk40 = classifyCanvasWheelEvent(
        { ctrlKey: false, metaKey: false, deltaX: 0, deltaY: -40, deltaMode: 0 },
        state,
        1000
      );
      expect(gtk40.kind).toBe('zoom');
      if (gtk40.kind === 'zoom') {
        expect(gtk40.source).toBe('mouse-wheel');
        const factor = getWheelZoomFactor(gtk40.deltaY, 1);
        expect(factor).toBeGreaterThan(1.04);
        expect(factor).toBeLessThan(1.12);
      }

      const gtk53 = classifyCanvasWheelEvent(
        { ctrlKey: false, metaKey: false, deltaX: 0, deltaY: 53.3333, deltaMode: 0 },
        state,
        1050
      );
      expect(gtk53.kind).toBe('zoom');
      if (gtk53.kind === 'zoom') {
        expect(gtk53.source).toBe('mouse-wheel');
        const factor = getWheelZoomFactor(gtk53.deltaY, 1);
        expect(factor).toBeGreaterThan(0.88);
        expect(factor).toBeLessThan(0.96);
      }
    });

    it('keeps Chromium 120px wheel clicks fine (~11% per notch) and supports Alt+wheel & Ctrl+wheel', () => {
      const state = createWheelGestureState();
      const plain120 = classifyCanvasWheelEvent(
        { ctrlKey: false, metaKey: false, deltaX: 0, deltaY: -120, deltaMode: 0 },
        state,
        1000
      );
      expect(plain120.kind).toBe('zoom');
      if (plain120.kind === 'zoom') {
        expect(plain120.source).toBe('mouse-wheel');
        const factor = getWheelZoomFactor(plain120.deltaY, 1);
        expect(factor).toBeGreaterThan(1.08);
        expect(factor).toBeLessThan(1.14);
      }

      const ctrl40 = classifyCanvasWheelEvent(
        { ctrlKey: true, metaKey: false, deltaX: 0, deltaY: -40, deltaMode: 0 },
        state,
        1020
      );
      expect(ctrl40).toEqual({
        kind: 'zoom',
        deltaY: scaleMouseWheelDelta(-40),
        source: 'mouse-wheel',
      });

      const altFine = classifyCanvasWheelEvent(
        { ctrlKey: false, metaKey: false, altKey: true, deltaX: 0, deltaY: -16, deltaMode: 0 },
        state,
        1040
      );
      expect(altFine).toEqual({ kind: 'zoom', deltaY: -4, source: 'mouse-wheel' });
    });

    it('interpolates zoom smoothly in log space across frames via stepSmoothZoom', () => {
      let zoom = 1;
      const target = 1.1;
      let steps = 0;
      let done = false;
      while (!done && steps < 40) {
        const next = stepSmoothZoom(zoom, target, 16.6);
        expect(next.zoom).toBeGreaterThan(zoom);
        expect(next.zoom).toBeLessThanOrEqual(target + 1e-9);
        zoom = next.zoom;
        done = next.done;
        steps += 1;
      }
      expect(done).toBe(true);
      expect(steps).toBeGreaterThan(2);
      expect(zoom).toBeCloseTo(target, 4);
    });
  });

  describe('3. Preflight text contrast & background resolution', () => {
    it('resolves dark FrameLayer background behind #edf2e6 text on #edf2e6 artboard (no bogus 1.00:1)', () => {
      const frame = createFrameLayer({
        name: 'Тёмная карточка',
        x: 500,
        y: 400,
        width: 500,
        height: 300,
        fill: '#16201a',
      });
      const txt: TextLayer = {
        id: 'txt_on_dark_frame',
        name: 'Заголовок',
        type: 'text',
        visible: true,
        locked: false,
        x: 0,
        y: 0,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        opacity: 1,
        content: 'Светлый текст на тёмном фрейме',
        fontFamily: 'Inter',
        fontSize: 32,
        fontWeight: 700,
        align: 'center',
        lineHeight: 1.2,
        fill: '#edf2e6',
        stroke: null,
      };
      useEditorStore.setState((st) => ({
        scene: {
          ...st.scene,
          layers: st.scene.layers.map((l) =>
            l.id === frame.id ? { ...frame, children: [txt] } : l
          ),
        },
      }));

      const report = runPreflightCheck(useEditorStore.getState().scene);
      expect(report.issues.filter((i) => i.category === 'contrast')).toHaveLength(0);
    });

    it('ignores hollow #edf2e6 frame border (evenodd hole) and resolves the dark background behind it', () => {
      // Dark card at bottom
      createShapeLayer({
        preset: 'rect',
        x: 500,
        y: 400,
        width: 500,
        height: 300,
        fill: '#141e17',
        stroke: null,
      });

      // Hollow decorative border in #edf2e6 surrounding the text (compound path with cutout)
      const makeRectAnchors = (hw: number, hh: number) => [
        { x: -hw, y: -hh, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
        { x: hw, y: -hh, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
        { x: hw, y: hh, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
        { x: -hw, y: hh, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
      ];
      const hollowFrame: PathLayer = {
        id: 'hollow_border',
        name: 'Декоративная рамка',
        type: 'path',
        visible: true,
        locked: false,
        x: 500,
        y: 400,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        opacity: 1,
        fill: '#edf2e6',
        stroke: null,
        fillRule: 'evenodd',
        subpaths: [
          { closed: true, anchors: makeRectAnchors(240, 140) },
          { closed: true, anchors: makeRectAnchors(225, 125) },
        ],
      };
      useEditorStore.setState((st) => ({
        scene: { ...st.scene, layers: [...st.scene.layers, hollowFrame] },
      }));

      createTextLayer({
        content: 'Текст внутри рамки',
        x: 500,
        y: 390,
        fontSize: 28,
        align: 'center',
        fill: '#edf2e6',
      });

      const report = runPreflightCheck(useEditorStore.getState().scene);
      expect(report.issues.filter((i) => i.category === 'contrast')).toHaveLength(0);
    });

    it('composites semi-transparent #edf2e6 tint over dark background and skips clipMask paths', () => {
      createShapeLayer({
        preset: 'rect',
        x: 500,
        y: 400,
        width: 500,
        height: 300,
        fill: '#121c15',
        stroke: null,
      });

      // Subtle 10% light tint overlay in #edf2e6 (visual color is still dark!)
      const tint = createShapeLayer({
        preset: 'rect',
        x: 500,
        y: 400,
        width: 460,
        height: 260,
        fill: '#edf2e6',
        stroke: null,
      });
      updateLayers([tint.id], { opacity: 0.1 });

      // Clip mask path with #edf2e6 fill should NOT count as a painted background
      const mask = createShapeLayer({
        preset: 'rect',
        x: 500,
        y: 400,
        width: 460,
        height: 260,
        fill: '#edf2e6',
        stroke: null,
      });
      updateLayers([mask.id], { isClipMask: true });

      createTextLayer({
        content: 'Читаемый текст',
        x: 500,
        y: 390,
        fontSize: 28,
        align: 'center',
        fill: '#edf2e6',
      });

      const report = runPreflightCheck(useEditorStore.getState().scene);
      expect(report.issues.filter((i) => i.category === 'contrast')).toHaveLength(0);
    });

    it('evaluates GradientPaint background at the text coordinates instead of always picking stops[0]', () => {
      const gradBg = createShapeLayer({
        preset: 'rect',
        x: 500,
        y: 400,
        width: 800,
        height: 400,
        fill: {
          kind: 'linear',
          start: { x: 0, y: 0.5 },
          end: { x: 1, y: 0.5 },
          stops: [
            { offset: 0, color: '#edf2e6' },
            { offset: 1, color: '#101914' },
          ],
        },
        stroke: null,
      });
      expect(gradBg.id).toBeTruthy();

      // Text sits on the dark right side of the gradient
      createTextLayer({
        content: 'Справа темно',
        x: 740,
        y: 390,
        fontSize: 28,
        align: 'center',
        fill: '#edf2e6',
      });

      const report = runPreflightCheck(useEditorStore.getState().scene);
      expect(report.issues.filter((i) => i.category === 'contrast')).toHaveLength(0);
    });

    it('still flags genuinely invisible #edf2e6 text on #edf2e6 background as 1.00:1 error', () => {
      const txt = createTextLayer({
        content: 'Невидимый текст',
        x: 500,
        y: 400,
        fontSize: 28,
        align: 'center',
        fill: '#edf2e6',
      });

      const report = runPreflightCheck(useEditorStore.getState().scene);
      const contrastIssue = report.issues.find(
        (i) => i.category === 'contrast' && i.layerId === txt.id
      );
      expect(contrastIssue).toBeDefined();
      expect(contrastIssue?.severity).toBe('error');
      expect(contrastIssue?.message).toContain('1.00:1');
    });

    it('computes world coordinates for grouped image DPI badges accurately', async () => {
      const asset = await registerAssetFromBytes({
        bytes: makeTinyPng(200, 200),
        name: 'grouped.png',
      });
      const img = createImageLayer({
        assetId: asset.id,
        width: 100,
        height: 100,
        x: 200,
        y: 200,
      });
      const grp = groupLayers([img.id])!;
      updateLayers([grp.id], { x: grp.x + 150, y: grp.y + 80 });

      const badges = collectImageDpiBadges(useEditorStore.getState().scene);
      const badge = badges.find((b) => b.layerId === img.id);
      expect(badge).toBeDefined();
      // Original center (200, 200) shifted by (+150, +80) -> center (350, 280), top-left (300, 230)
      expect(badge!.x).toBeCloseTo(300, 1);
      expect(badge!.y).toBeCloseTo(230, 1);
    });
  });
});
