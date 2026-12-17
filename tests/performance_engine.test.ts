import { describe, expect, it, vi, afterEach } from 'vitest';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import paper from 'paper/dist/paper-core';
import {
  resolveAutoPerformanceTier,
  resolvePerformanceConfig,
} from '../src/core/performance';
import { sanitizeSettings, useSettingsStore } from '../src/core/settings';
import { createDefaultScene, type Layer, type PathLayer } from '../src/core/types';
import { useEditorStore } from '../src/core/store';
import {
  clearRasterEffectCache,
  commitActiveEffectCacheKeys,
  getOrRenderEffectRaster,
  getRasterEffectCacheStats,
  releaseEffectCacheScope,
  setRasterEffectCacheLimits,
} from '../src/engine/effects/rasterEffectCache';
import { clearSyncSceneCache, syncSceneToPaper } from '../src/engine/sync';
import { applyDraftToPaper, endDragLod } from '../src/engine/liveDraftSync';
import type { ToolContext } from '../src/engine/tools/types';
import { rasterizeComposite } from '../src/export/rasterize';
import { LayersPanel } from '../src/ui/LayersPanel';
import { Slider } from '../src/ui/controls';

function makeRectPath(
  id: string,
  name: string,
  x = 100,
  y = 100,
  effects?: PathLayer['effects']
): PathLayer {
  return {
    id,
    name,
    type: 'path',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x,
    y,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    fill: '#38bdf8',
    stroke: null,
    fillRule: 'nonzero',
    subpaths: [
      {
        closed: true,
        anchors: [
          { x: -40, y: -30, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: 40, y: -30, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: 40, y: 30, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: -40, y: 30, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
        ],
      },
    ],
    ...(effects ? { effects } : {}),
  };
}

function createHeadlessRig() {
  const scope = new paper.PaperScope();
  scope.setup(new scope.Size(800, 600));
  const sceneLayer = new scope.Layer({ name: 'sceneLayer' });
  const overlayLayer = new scope.Layer({ name: 'overlayLayer' });
  sceneLayer.activate();
  return { scope, sceneLayer, overlayLayer };
}

describe('26.12.3 Block 1: Performance profiles, cache, incremental sync & UI', () => {
  const mountedRoots: Array<{ root: Root; el: HTMLElement }> = [];
  const renderIntoDom = (node: React.ReactElement) => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    act(() => {
      root.render(node);
    });
    mountedRoots.push({ root, el });
    return el;
  };

  afterEach(() => {
    while (mountedRoots.length > 0) {
      const entry = mountedRoots.pop()!;
      act(() => {
        entry.root.unmount();
      });
      entry.el.remove();
    }
    clearRasterEffectCache();
    useSettingsStore.getState().updateSettings({
      performanceMode: 'auto',
      animationsEnabled: true,
    });
  });

  it('auto-detects performance tier from hardware hints', () => {
    expect(resolveAutoPerformanceTier({ ramGb: 4, cores: 4 })).toBe('potato');
    expect(resolveAutoPerformanceTier({ ramGb: 8, cores: 2 })).toBe('potato');
    expect(resolveAutoPerformanceTier({ ramGb: 8, cores: 4 })).toBe('balanced');
    expect(resolveAutoPerformanceTier({ cores: 4 })).toBe('balanced');
    expect(resolveAutoPerformanceTier({ ramGb: 16, cores: 8 })).toBe('quality');
    expect(resolveAutoPerformanceTier({})).toBe('quality');
  });

  it('resolves profile configs and applies DOM side effects in settings', () => {
    const potato = resolvePerformanceConfig('potato');
    expect(potato.maxDpr).toBe(1);
    expect(potato.effectMaxDim).toBe(512);
    expect(potato.effectCacheMaxBytes).toBe(16 * 1024 * 1024);
    expect(potato.disableBackdropAndMotion).toBe(true);

    expect(sanitizeSettings({ performanceMode: 'potato' }).performanceMode).toBe('potato');
    expect(sanitizeSettings({ performanceMode: 'invalid' }).performanceMode).toBe('auto');

    useSettingsStore.getState().updateSettings({
      performanceMode: 'potato',
      animationsEnabled: true,
    });
    expect(document.documentElement.dataset.perf).toBe('potato');
    expect(document.documentElement.dataset.motion).toBe('off');

    useSettingsStore.getState().updateSettings({
      performanceMode: 'quality',
      animationsEnabled: true,
    });
    expect(document.documentElement.dataset.perf).toBe('quality');
    expect(document.documentElement.dataset.motion).toBe('on');
  });

  it('caches raster effects across transform changes, protects pinned canvases, and zeroes evicted ones', () => {
    clearRasterEffectCache();
    setRasterEffectCacheLimits(2 * 1024 * 1024, 2);

    const effLayer1 = makeRectPath('p1', 'Blur1', 10, 10, { blur: 8 });
    const effLayer2 = makeRectPath('p2', 'Blur2', 20, 20, { blur: 10 });
    const effLayer3 = makeRectPath('p3', 'Blur3', 30, 30, { blur: 12 });

    const r1 = getOrRenderEffectRaster(effLayer1, 512);
    expect(r1).not.toBeNull();
    const r1Moved = getOrRenderEffectRaster(
      { ...effLayer1, x: 250, y: 180, rotation: 45, opacity: 0.5 },
      512
    );
    expect(r1Moved?.canvas).toBe(r1?.canvas);
    expect(getRasterEffectCacheStats().hits).toBe(1);

    const scopeToken = {};
    // Закрепляем r1, чтобы при добавлении r2 и r3 вытеснился незапиненный r2, а не r1.
    commitActiveEffectCacheKeys(scopeToken, new Set([r1!.key]));
    const r2 = getOrRenderEffectRaster(effLayer2, 512);
    const r3 = getOrRenderEffectRaster(effLayer3, 512);
    expect(r2).not.toBeNull();
    expect(r3).not.toBeNull();

    // r1 был запинен — его canvas остаётся живым; r2 вытеснен и занулён.
    expect(r1!.canvas.width).toBeGreaterThan(0);
    expect(r2!.canvas.width).toBe(0);
    expect(r2!.canvas.height).toBe(0);

    releaseEffectCacheScope(scopeToken);
    clearRasterEffectCache();
    expect(r1!.canvas.width).toBe(0);
    expect(r3!.canvas.width).toBe(0);
  });

  it('protects a freshly rendered raster effect from eviction when older entries are pinned', () => {
    clearRasterEffectCache();
    setRasterEffectCacheLimits(2 * 1024 * 1024, 1);

    const effLayer1 = makeRectPath('fresh_1', 'Pinned', 10, 10, { blur: 8 });
    const effLayer2 = makeRectPath('fresh_2', 'Fresh', 20, 20, { blur: 10 });

    const r1 = getOrRenderEffectRaster(effLayer1, 256);
    expect(r1).not.toBeNull();

    const scopeToken = {};
    commitActiveEffectCacheKeys(scopeToken, new Set([r1!.key]));

    const r2 = getOrRenderEffectRaster(effLayer2, 256);
    expect(r2).not.toBeNull();
    // Новый ключ защищён от вытеснения, даже если старые записи запинены.
    expect(r2!.canvas.width).toBeGreaterThan(0);
    expect(r2!.canvas.height).toBeGreaterThan(0);
    expect(r1!.canvas.width).toBeGreaterThan(0);

    releaseEffectCacheScope(scopeToken);
    expect(r1!.canvas.width).toBe(0);
    expect(r2!.canvas.width).toBeGreaterThan(0);
    clearRasterEffectCache();
  });

  it('syncSceneToPaper incrementally reuses unchanged paper.Items and patches transforms in place', () => {
    const { scope, sceneLayer } = createHeadlessRig();
    const scene = createDefaultScene();
    const l1 = makeRectPath('l1', 'First', 100, 100);
    const l2 = makeRectPath('l2', 'Second', 220, 120);
    scene.layers = [l1, l2];

    const map1 = syncSceneToPaper(scope, sceneLayer, scene);
    const item1First = map1.get('l1');
    const item2First = map1.get('l2');
    expect(item1First).toBeDefined();
    expect(item2First).toBeDefined();

    // Меняем только позицию второго слоя: первый должен остаться той же ссылкой, второй пропатчиться на месте.
    const l2Moved: PathLayer = { ...l2, x: 350, y: 260, opacity: 0.4 };
    const scene2 = { ...scene, layers: [l1, l2Moved] };
    const map2 = syncSceneToPaper(scope, sceneLayer, scene2);

    expect(map2.get('l1')).toBe(item1First);
    expect(map2.get('l2')).toBe(item2First);
    expect(item2First!.position.x).toBeCloseTo(350, 1);
    expect(item2First!.position.y).toBeCloseTo(260, 1);
    expect(item2First!.opacity).toBeCloseTo(0.4, 2);

    // Принудительная пересборка создаёт новые объекты.
    const map3 = syncSceneToPaper(scope, sceneLayer, scene2, { forceRebuild: true });
    expect(map3.get('l1')).not.toBe(item1First);

    clearSyncSceneCache(sceneLayer);
    scope.remove();
  });

  it('restores hidden items and stashed shadows when Drag LOD ends', () => {
    const { scope, sceneLayer, overlayLayer } = createHeadlessRig();
    useSettingsStore.getState().updateSettings({ performanceMode: 'potato' });

    const layers: Layer[] = Array.from({ length: 9 }, (_, i) =>
      makeRectPath(`d_${i}`, `Layer ${i}`, 50 + i * 20, 50, {
        dropShadow: { color: '#000000', opacity: 0.5, blur: 6, offsetX: 2, offsetY: 2 },
      })
    );
    const scene = { ...createDefaultScene(), layers };
    useEditorStore.setState({ scene, selectedIds: layers.map((l) => l.id) });

    const itemMap = syncSceneToPaper(scope, sceneLayer, scene, { effectMaxDim: 512 });
    const ctx: ToolContext = {
      scope,
      sceneLayer,
      overlayLayer,
      getItemMap: () => itemMap,
      redrawOverlay: () => {},
      startTextEditing: () => {},
    };

    const overrides = new Map<string, Partial<Layer>>(
      layers.map((l) => [l.id, { x: l.x + 25, y: l.y + 15 }])
    );
    applyDraftToPaper(ctx, overrides);

    // При >= 8 слоях в potato включается wireframe proxy, оригиналы скрываются.
    expect(itemMap.get('d_0')?.visible).toBe(false);

    endDragLod(ctx);
    expect(itemMap.get('d_0')?.visible).toBe(true);
    expect(itemMap.get('d_0')?.data?.draftDirty).toBe(true);

    clearSyncSceneCache(sceneLayer);
    scope.remove();
  });

  it('virtualizes LayersPanel rows when list exceeds threshold and viewport height is set', () => {
    const layers: Layer[] = Array.from({ length: 120 }, (_, i) =>
      makeRectPath(`v_${i}`, `Слой ${i}`)
    );
    const noop = () => {};

    const origClientHeight = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'clientHeight'
    );
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get() {
        return this.dataset?.tour === 'layers.list' ? 300 : 0;
      },
    });

    try {
      const container = renderIntoDom(
        createElement(LayersPanel, {
          layers,
          selectedIds: [],
          onSelectLayer: noop,
          onToggleVisible: noop,
          onToggleLocked: noop,
          onRenameLayer: noop,
          onMoveLayer: noop,
          onDeleteLayer: noop,
        })
      );

      const renderedItems = container.querySelectorAll('li[data-layer-id]');
      expect(renderedItems.length).toBeGreaterThan(0);
      expect(renderedItems.length).toBeLessThan(40);
    } finally {
      if (origClientHeight) {
        Object.defineProperty(HTMLElement.prototype, 'clientHeight', origClientHeight);
      } else {
        delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
      }
    }
  });

  it('renders pill Slider with centered 100% tick and keyboard navigation', () => {
    const onChange = vi.fn();
    const container = renderIntoDom(
      createElement(Slider, {
        value: 100,
        min: 80,
        max: 120,
        step: 5,
        ticks: [80, 90, 100, 110, 120],
        size: 'md',
        ariaLabel: 'Размер интерфейса',
        onChange,
      })
    );

    const slider = container.querySelector('[role="slider"]') as HTMLElement;
    expect(slider).not.toBeNull();
    expect(slider.getAttribute('aria-valuenow')).toBe('100');
    const dots = container.querySelectorAll('span[aria-hidden="true"]');
    expect(dots.length).toBe(5);
    expect((dots[2] as HTMLElement).style.left).toMatch(/50%|0\.5 \*/);

    act(() => {
      slider.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })
      );
    });
    expect(onChange).toHaveBeenCalledWith(105);
  });

  it('commits Slider changes on pointer release while emitting live preview during drag', () => {
    const onChange = vi.fn();
    const onPreviewChange = vi.fn();
    const container = renderIntoDom(
      createElement(Slider, {
        value: 50,
        min: 0,
        max: 100,
        step: 5,
        ariaLabel: 'Размытие',
        onChange,
        onPreviewChange,
      })
    );

    const slider = container.querySelector('[role="slider"]') as HTMLElement;
    const track = slider.firstElementChild as HTMLElement;
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 214,
      bottom: 14,
      width: 214,
      height: 14,
      x: 0,
      y: 0,
      toJSON: () => {},
    });

    act(() => {
      slider.dispatchEvent(
        new MouseEvent('pointerdown', { clientX: 107, bubbles: true })
      );
      slider.dispatchEvent(
        new MouseEvent('pointermove', { clientX: 167, bubbles: true })
      );
    });
    expect(onChange).not.toHaveBeenCalled();
    expect(onPreviewChange).toHaveBeenCalledWith(80);
    expect(slider.getAttribute('aria-valuenow')).toBe('80');

    act(() => {
      slider.dispatchEvent(
        new MouseEvent('pointerup', { clientX: 167, bubbles: true })
      );
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(80);
  });

  it('preserves 100% export resolution in potato mode', async () => {
    const scene = createDefaultScene();
    scene.width = 400;
    scene.height = 300;
    scene.layers = [makeRectPath('exp_1', 'ExportRect', 200, 150, { blur: 6 })];

    useSettingsStore.getState().updateSettings({ performanceMode: 'quality' });
    const qualityCanvas = await rasterizeComposite(scene, { scale: 2 });

    useSettingsStore.getState().updateSettings({ performanceMode: 'potato' });
    const potatoCanvas = await rasterizeComposite(scene, { scale: 2 });

    expect(potatoCanvas.width).toBe(800);
    expect(potatoCanvas.height).toBe(600);
    expect(potatoCanvas.width).toBe(qualityCanvas.width);
    expect(potatoCanvas.height).toBe(qualityCanvas.height);
  });
});
