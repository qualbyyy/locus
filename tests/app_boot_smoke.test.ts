// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { createDefaultScene, type PathLayer, type TextLayer } from '../src/core/types';
import { useEditorStore } from '../src/core/store';
import { buildEffectCacheKey } from '../src/engine/effects/rasterEffectCache';
import { ErrorBoundary } from '../src/ui/ErrorBoundary';
import { SnapshotsModal } from '../src/ui/SnapshotsModal';
import { VectorExportModal } from '../src/ui/VectorExportModal';
import { BatchExportModal } from '../src/ui/BatchExportModal';
import { App } from '../src/App';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function ensureJsdomBootPolyfills(): void {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (typeof window.matchMedia !== 'function') {
    window.matchMedia = (query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList;
  }
  if (!HTMLCanvasElement.prototype.getContext) {
    HTMLCanvasElement.prototype.getContext = (() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  }
}

describe('26.12.3 Production Audit & App Boot Smoke', () => {
  it('mounts full <App /> cleanly without React infinite loop or uncaught errors', () => {
    ensureJsdomBootPolyfills();
    useEditorStore.setState({
      scene: createDefaultScene(),
      selectedIds: [],
      trimView: false,
      livePreview: null,
    });

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      act(() => {
        root.render(createElement(ErrorBoundary, null, createElement(App)));
      });
      expect(container.innerHTML.length).toBeGreaterThan(200);
      expect(container.textContent).not.toContain('Произошла ошибка интерфейса');
      expect(errSpy).not.toHaveBeenCalled();
    } finally {
      errSpy.mockRestore();
      act(() => root.unmount());
      container.remove();
    }
  });

  it('renders SnapshotsModal with undefined snapshots without infinite re-render', () => {
    useEditorStore.setState({ scene: createDefaultScene() });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      act(() => {
        root.render(
          createElement(SnapshotsModal, { open: false, onClose: () => {} })
        );
      });
      expect(container.innerHTML).toBe('');
      act(() => {
        root.render(
          createElement(SnapshotsModal, { open: true, onClose: () => {} })
        );
      });
      expect(container.textContent).toContain('Снимки версий');
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });

  it('preserves user format selection in VectorExportModal across scene/prop re-renders', () => {
    const scene = createDefaultScene();
    useEditorStore.setState({ scene, activeArtboardId: 'artboard_1' });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      act(() => {
        root.render(
          createElement(VectorExportModal, {
            isOpen: true,
            initialFormat: 'locus',
            scene,
            activeArtboardId: 'artboard_1',
            onClose: () => {},
            onSaved: () => {},
            onError: () => {},
          })
        );
      });

      const svgBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('.svg')
      );
      expect(svgBtn).toBeDefined();
      act(() => {
        svgBtn!.click();
      });
      expect(container.textContent).toContain('Точность координат');

      // Re-render parent with same open modal
      act(() => {
        root.render(
          createElement(VectorExportModal, {
            isOpen: true,
            initialFormat: 'locus',
            scene: { ...scene },
            activeArtboardId: 'artboard_1',
            onClose: () => {},
            onSaved: () => {},
            onError: () => {},
          })
        );
      });
      expect(container.textContent).toContain('Точность координат');
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });

  it('preserves checkbox selection in BatchExportModal when parent re-renders', () => {
    const scene = createDefaultScene();
    useEditorStore.setState({ scene });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      act(() => {
        root.render(createElement(BatchExportModal, { open: true, onClose: () => {} }));
      });
      expect(container.textContent).toContain('Файлов в архиве: 2');

      const abCheckbox = container.querySelector('[role="checkbox"]') as HTMLButtonElement;
      expect(abCheckbox).toBeTruthy();
      act(() => {
        abCheckbox.click();
      });
      expect(container.textContent).toContain('Файлов в архиве: 0');

      act(() => {
        root.render(createElement(BatchExportModal, { open: true, onClose: () => {} }));
      });
      expect(container.textContent).toContain('Файлов в архиве: 0');
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });

  it('renders ErrorBoundary fallback UI when a child throws', () => {
    const Broken = (): null => {
      throw new Error('Boom test error');
    };
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      act(() => {
        root.render(createElement(ErrorBoundary, null, createElement(Broken)));
      });
      expect(container.textContent).toContain('Произошла ошибка интерфейса');
      expect(container.textContent).toContain('Boom test error');
    } finally {
      errSpy.mockRestore();
      act(() => root.unmount());
      container.remove();
    }
  });

  it('invalidates rasterEffectCache keys when fills, strokes, or textTransform change', () => {
    const pathLayer: PathLayer = {
      id: 'p1',
      name: 'p1',
      type: 'path',
      visible: true,
      locked: false,
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      fillRule: 'nonzero',
      fill: '#000000',
      stroke: null,
      subpaths: [],
      fills: [{ id: 'f1', paint: '#000000', visible: true, opacity: 1 }],
    };
    const k1 = buildEffectCacheKey(pathLayer, 512);
    const k2 = buildEffectCacheKey(
      { ...pathLayer, fills: [{ id: 'f1', paint: '#ff0000', visible: true, opacity: 1 }] },
      512
    );
    expect(k1).not.toBe(k2);

    const textLayer: TextLayer = {
      id: 't1',
      name: 't1',
      type: 'text',
      visible: true,
      locked: false,
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      content: 'Hi',
      fontFamily: 'Inter',
      fontSize: 24,
      fontWeight: 400,
      lineHeight: 1.2,
      align: 'left',
      fill: '#000000',
      stroke: null,
      textTransform: 'none',
    };
    const tk1 = buildEffectCacheKey(textLayer, 512);
    const tk2 = buildEffectCacheKey({ ...textLayer, textTransform: 'uppercase' }, 512);
    expect(tk1).not.toBe(tk2);
  });
});
