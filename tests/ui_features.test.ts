import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { sanitizeSettings } from '../src/core/settings';
import type { SmartShapePreset, ToolType } from '../src/core/types';
import { getToolHint } from '../src/ui/CanvasHintBar';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import packageJson from '../package.json';
import {
  APP_INFO,
  LEGAL_DOCUMENTS,
  formatDiagnostics,
  getRuntimeDiagnostics,
} from '../src/core/appInfo';
import {
  getWheelZoomFactor,
  isCanvasZoomWheel,
} from '../src/engine/zoom';
import { openExternalUrl } from '../src/platform/io';
import {
  CONTEXT_MENU_ACTION_KINDS,
  buildContextMenuModel,
  isObjectContextAction,
  runTextContextAction,
} from '../src/core/contextMenu';
import { DEFAULT_SMART_SHAPE_OPTIONS, useEditorStore } from '../src/core/store';
import { hexToHsv, hsvToHex, hsvToRgb, rgbToHsv } from '../src/core/themes';
import { Toolbar } from '../src/ui/Toolbar';

describe('UI features: context menu and canvas zoom', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('builds object actions and an AI action for a layer context', () => {
    const items = buildContextMenuModel({
      area: 'canvas',
      layerIds: ['layer-1'],
      hasCopiedLayers: false,
    });
    const ids = items.map((item) => item.id);

    expect(ids).toEqual(
      expect.arrayContaining([
        'copy',
        'cut',
        'duplicate',
        'delete',
        'bringForward',
        'sendBackward',
        'ai',
      ])
    );
    expect(items.find((item) => item.id === 'ai')).toMatchObject({
      disabled: false,
      emphasis: 'accent',
    });
  });

  it('maps every object action kind explicitly', () => {
    for (const action of [
      'copy',
      'cut',
      'duplicate',
      'delete',
      'bringForward',
      'sendBackward',
      'ai',
    ] as const) {
      expect(CONTEXT_MENU_ACTION_KINDS[action]).toBeTruthy();
    }

    expect(isObjectContextAction('delete')).toBe(true);
    expect(isObjectContextAction('bringForward')).toBe(true);
    expect(isObjectContextAction('ai')).toBe(true);
    expect(isObjectContextAction('selectAll')).toBe(false);
    expect(isObjectContextAction('paste')).toBe(false);
  });

  it('builds empty-area actions without object-only actions', () => {
    const items = buildContextMenuModel({
      area: 'canvas',
      layerIds: [],
      hasCopiedLayers: true,
    });
    const ids = items.map((item) => item.id);

    expect(ids).toEqual(expect.arrayContaining(['paste', 'selectAll', 'deselect']));
    expect(ids).not.toEqual(
      expect.arrayContaining(['delete', 'ai', 'duplicate', 'bringForward', 'sendBackward'])
    );
  });

  it('builds text editing actions for an editable target', () => {
    const items = buildContextMenuModel({
      area: 'editable',
      layerIds: ['layer-1'],
      hasCopiedLayers: true,
    });
    const ids = items.map((item) => item.id);

    expect(ids).toEqual(expect.arrayContaining(['cut', 'copy', 'paste', 'selectAll']));
    expect(ids).not.toEqual(expect.arrayContaining(['delete', 'ai', 'bringForward']));
  });

  it('recognizes ctrl and meta wheel gestures but not ordinary wheel', () => {
    expect(isCanvasZoomWheel({ ctrlKey: true, metaKey: false })).toBe(true);
    expect(isCanvasZoomWheel({ ctrlKey: false, metaKey: true })).toBe(true);
    expect(isCanvasZoomWheel({ ctrlKey: false, metaKey: false })).toBe(false);
  });

  it('uses modifier-only wheel zoom semantics', () => {
    expect(isCanvasZoomWheel({ ctrlKey: false, metaKey: false })).toBe(false);
    expect(isCanvasZoomWheel({ ctrlKey: true, metaKey: false })).toBe(true);
    expect(isCanvasZoomWheel({ ctrlKey: false, metaKey: true })).toBe(true);
  });

  it('computes a stable zoom factor from wheel delta and speed', () => {
    const zoomOut = getWheelZoomFactor(120, 1);
    const zoomIn = getWheelZoomFactor(-120, 1.5);

    expect(zoomOut).toBeLessThan(1);
    expect(zoomIn).toBeGreaterThan(1);
    expect(Number.isFinite(zoomOut)).toBe(true);
    expect(Number.isFinite(zoomIn)).toBe(true);
  });

  it('formats safe diagnostic information without secrets', () => {
    const diagnostics = formatDiagnostics({
      appVersion: APP_INFO.version,
      platform: 'Linux x86_64',
      userAgent: 'TestBrowser/1.0',
      mode: 'Browser',
    });

    expect(diagnostics).toContain(APP_INFO.version);
    expect(diagnostics).toContain('Linux x86_64');
    expect(diagnostics).toContain('Browser');
    expect(diagnostics).not.toContain('fake-api-key');
  });

  it('exposes identity-only about data without a capabilities list', () => {
    expect(APP_INFO.name).toBe('Locus');
    expect(APP_INFO.version).toBe(packageJson.version);
    const splashHtml = readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(splashHtml).toContain(`class="locus-splash-version">${packageJson.version}</div>`);
    expect(Object.keys(APP_INFO)).not.toContain('capabilities');
    expect(Object.keys(APP_INFO)).not.toContain('features');
  });

  it('never copies API keys into diagnostics', () => {
    const runtime = {
      ...getRuntimeDiagnostics(),
      ai: {
        geminiApiKey: 'fake-api-key',
        openaiApiKey: 'fake-api-key',
      },
    };
    const diagnostics = formatDiagnostics(runtime);

    expect(diagnostics).not.toContain('fake-api-key');
  });

  it('provides Russian email contact link without blocked platforms', () => {
    expect(APP_INFO.contacts).toBe('qualbyyyy@yandex.ru');
    expect(APP_INFO.contactsLinks).toEqual([
      { label: 'qualbyyyy@yandex.ru', url: 'mailto:qualbyyyy@yandex.ru' },
    ]);
  });

  it('rejects non-http external links', async () => {
    await expect(openExternalUrl('javascript:alert(1)')).rejects.toThrow();
  });

  it('uses neutral labels when license or contacts are unavailable', () => {
    expect(APP_INFO.license.trim().length).toBeGreaterThan(0);
    expect(APP_INFO.creator.trim().length).toBeGreaterThan(0);
    expect(APP_INFO.contacts.trim().length).toBeGreaterThan(0);
  });

  it('bundles all required legal documents for offline viewing', () => {
    const ids = LEGAL_DOCUMENTS.map((doc) => doc.id);
    expect(ids).toEqual(['eula', 'license', 'privacy', 'third-party']);
    for (const doc of LEGAL_DOCUMENTS) {
      expect(doc.content.trim().length).toBeGreaterThan(100);
    }
    expect(LEGAL_DOCUMENTS[0].content).toContain('1286');
    expect(LEGAL_DOCUMENTS[2].content).toContain('152-ФЗ');
  });

  it('runs text actions against the active selection', async () => {
    const input = document.createElement('input');
    input.value = 'Привет мир';
    document.body.append(input);
    input.focus();
    input.setSelectionRange(0, 6);

    Object.defineProperty(document, 'execCommand', {
      configurable: true,
      value: () => true,
    });
    const execCommand = vi
      .spyOn(document, 'execCommand')
      .mockImplementation((command) => {
        if (command === 'selectAll') {
          input.setSelectionRange(0, input.value.length);
        }
        if (command === 'cut') {
          input.value = input.value.slice(input.selectionEnd ?? 0);
        }
        return true;
      });

    await runTextContextAction('selectAll', input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(input.value.length);

    await runTextContextAction('cut', input);
    expect(input.value).toBe('');
    expect(execCommand).toHaveBeenCalledWith('cut');
  });

  it('converts RGB/HEX to HSV and back accurately for color wheel', () => {
    expect(rgbToHsv(255, 0, 0)).toEqual({ h: 0, s: 1, v: 1 });
    expect(rgbToHsv(0, 255, 0)).toEqual({ h: 120, s: 1, v: 1 });
    expect(rgbToHsv(0, 0, 255)).toEqual({ h: 240, s: 1, v: 1 });
    expect(hsvToRgb(120, 1, 1)).toEqual({ r: 0, g: 255, b: 0 });
    expect(hsvToHex(0, 0, 0)).toBe('#000000');
    expect(hsvToHex(0, 0, 1)).toBe('#ffffff');

    const hsv = hexToHsv('#da7756');
    expect(hsv).not.toBeNull();
    expect(hsvToHex(hsv!.h, hsv!.s, hsv!.v)).toBe('#da7756');
  });

  it('opens tool flyouts via contextmenu/hold and extended drawer via "..." button', () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    document.body.innerHTML = '';
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const onSelectTool = vi.fn();
    const onSelectShapePreset = vi.fn();
    const onSelectTextMode = vi.fn();
    const onCreateCircleText = vi.fn();
    const onSelectKnifeMode = vi.fn();

    act(() => {
      root.render(
        createElement(Toolbar, {
          activeTool: 'select',
          showGrid: false,
          snapEnabled: true,
          smartShapePreset: 'blob',
          textToolMode: 'point',
          knifeToolMode: 'knife',
          onSelectTool,
          onSelectShapePreset,
          onSelectTextMode,
          onCreateCircleText,
          onSelectKnifeMode,
          onPlaceImage: vi.fn(),
          onToggleGrid: vi.fn(),
          onToggleSnap: vi.fn(),
          onFitArtboard: vi.fn(),
        })
      );
    });

    // Default smart shape preset is ellipse (circle), default fill is black (#1c1b1a), and blob menu ends with Capsule after Star without Blob
    expect(DEFAULT_SMART_SHAPE_OPTIONS.preset).toBe('ellipse');
    expect(useEditorStore.getState().defaultFill).toBe('#1c1b1a');

    // Right-click on Smart Shape opens flyout and picks Ellipse
    const blobBtn = container.querySelector('[data-tour="tool.blob"]') as HTMLButtonElement;
    expect(blobBtn).not.toBeNull();
    act(() => {
      blobBtn.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    });
    const popover = document.body.querySelector('[data-toolbar-popover="true"]');
    expect(popover).not.toBeNull();
    const flyoutLabels = Array.from(popover!.querySelectorAll('button')).map((b) =>
      b.textContent?.replace(/B$/, '').trim()
    );
    expect(flyoutLabels).toEqual([
      'Круг / Эллипс',
      'Прямоугольник',
      'Многоугольник',
      'Звезда',
      'Капсула',
    ]);
    const ellipseItem = Array.from(popover!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Круг / Эллипс')
    );
    expect(ellipseItem).toBeDefined();
    act(() => {
      ellipseItem!.click();
    });
    expect(onSelectShapePreset).toHaveBeenCalledWith('ellipse');
    expect(onSelectTool).toHaveBeenCalledWith('blob');
    expect(document.body.querySelector('[data-toolbar-popover="true"]')).toBeNull();

    // Hold on Text tool (>= 280ms) opens text mode flyout
    vi.useFakeTimers();
    const textBtn = container.querySelector('[data-tour="tool.text"]') as HTMLButtonElement;
    act(() => {
      textBtn.dispatchEvent(
        new MouseEvent('pointerdown', { button: 0, bubbles: true, cancelable: true })
      );
      vi.advanceTimersByTime(320);
    });
    vi.useRealTimers();
    const textPopover = document.body.querySelector('[data-toolbar-popover="true"]');
    expect(textPopover?.textContent).toContain('Текст по контуру (вокруг фигуры)');
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.body.querySelector('[data-toolbar-popover="true"]')).toBeNull();

    // Clicking "..." button opens extended tools drawer and allows invoking circle text
    const moreBtn = container.querySelector('[data-tour="toolbar.more"]') as HTMLButtonElement;
    expect(moreBtn).not.toBeNull();
    act(() => {
      moreBtn.click();
    });
    const drawer = document.body.querySelector('[data-toolbar-popover="true"]');
    expect(drawer).not.toBeNull();
    expect(drawer!.textContent).toContain('Фигуры (B)');
    expect(drawer!.textContent).toContain('Текст и кривые (T)');
    expect(drawer!.textContent).toContain('Резка и рисование');

    const circlePresetBtn = Array.from(drawer!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Создать текст по кругу')
    );
    expect(circlePresetBtn).toBeDefined();
    act(() => {
      circlePresetBtn!.click();
    });
    expect(onCreateCircleText).toHaveBeenCalledTimes(1);

    act(() => {
      root.unmount();
    });
  });

  it('builds scoped context menus for toolbar and topbar', () => {
    const toolbarItems = buildContextMenuModel({
      area: 'toolbar',
      layerIds: [],
      hasCopiedLayers: false,
      toolbarPosition: 'left',
      toolbarOrientation: 'vertical',
    });
    expect(toolbarItems.map((i) => i.id)).toEqual(
      expect.arrayContaining(['toolbarLeft', 'toolbarRight', 'toolbarFloat', 'toggleToolbar', 'resetLayout'])
    );
    expect(toolbarItems.find((i) => i.id === 'toolbarLeft')?.disabled).toBe(true);

    const topbarItems = buildContextMenuModel({
      area: 'topbar',
      layerIds: [],
      hasCopiedLayers: false,
      showToolbar: true,
      showLayers: false,
      showInspector: true,
    });
    expect(topbarItems.find((i) => i.id === 'toggleToolbar')?.label).toBe('Скрыть панель инструментов');
    expect(topbarItems.find((i) => i.id === 'toggleLayers')?.label).toBe('Показать панель слоёв');
    expect(topbarItems.map((i) => i.id)).toContain('openSettings');
  });

  it('moves flyout hover focus to pointer target during hold-drag and selects on release', () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    document.body.innerHTML = '';
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const onSelectTool = vi.fn();
    const onSelectShapePreset = vi.fn();

    act(() => {
      root.render(
        createElement(Toolbar, {
          activeTool: 'blob',
          showGrid: false,
          snapEnabled: true,
          smartShapePreset: 'star',
          onSelectTool,
          onSelectShapePreset,
          onPlaceImage: vi.fn(),
          onToggleGrid: vi.fn(),
          onToggleSnap: vi.fn(),
          onFitArtboard: vi.fn(),
        })
      );
    });

    vi.useFakeTimers();
    const blobBtn = container.querySelector('[data-tour="tool.blob"]') as HTMLButtonElement;
    act(() => {
      blobBtn.dispatchEvent(
        new MouseEvent('pointerdown', { button: 0, bubbles: true, cancelable: true })
      );
      vi.advanceTimersByTime(320);
    });
    vi.useRealTimers();

    const popover = document.body.querySelector('[data-toolbar-popover="true"]') as HTMLElement;
    expect(popover).not.toBeNull();
    const starBtn = popover.querySelector('[data-flyout-item-id="shape:star"]') as HTMLButtonElement;
    const rectBtn = popover.querySelector('[data-flyout-item-id="shape:rect"]') as HTMLButtonElement;
    expect(starBtn.className).toContain('bg-paper-hover');
    expect(rectBtn.className).not.toContain('bg-paper-hover');

    const origElementFromPoint = document.elementFromPoint;
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => rectBtn,
    });
    try {
      act(() => {
        window.dispatchEvent(
          new MouseEvent('pointermove', { clientX: 50, clientY: 50, bubbles: true })
        );
      });
      expect(rectBtn.className).toContain('bg-paper-hover');
      expect(starBtn.className).not.toContain('bg-paper-hover');

      act(() => {
        window.dispatchEvent(
          new MouseEvent('pointerup', { clientX: 50, clientY: 50, bubbles: true })
        );
      });
      expect(onSelectShapePreset).toHaveBeenCalledWith('rect');
      expect(onSelectTool).toHaveBeenCalledWith('blob');
    } finally {
      Object.defineProperty(document, 'elementFromPoint', {
        configurable: true,
        value: origElementFromPoint,
      });
    }

    act(() => {
      root.unmount();
    });
  });
});

describe('Stage 2B UX helpers and contrast invariants', () => {
  it('returns concise Russian hints for every tool and shape preset', () => {
    const tools: ToolType[] = [
      'select',
      'node',
      'frame',
      'pen',
      'pencil',
      'blob',
      'shapeBuilder',
      'knife',
      'text',
      'eyedropper',
    ];
    for (const tool of tools) {
      expect(getToolHint(tool, 'ellipse', 0).length).toBeGreaterThan(10);
    }

    const presets: SmartShapePreset[] = [
      'ellipse',
      'rect',
      'polygon',
      'star',
      'capsule',
      'blob',
    ];
    for (const preset of presets) {
      expect(getToolHint('blob', preset, 0).length).toBeGreaterThan(10);
    }

    expect(getToolHint('select', 'rect', 1)).toContain('Alt');
    expect(getToolHint('blob', 'rect', 0)).toContain('скруглить');
    expect(getToolHint('blob', 'star', 0)).toContain('звезда');
  });

  it('has no white-on-white bg-paper-accent + text-white classes in src/ui', () => {
    const collectTsx = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of readdirSync(dir)) {
        const full = path.join(dir, entry);
        if (statSync(full).isDirectory()) out.push(...collectTsx(full));
        else if (full.endsWith('.tsx')) out.push(full);
      }
      return out;
    };

    const uiFiles = collectTsx(path.resolve(__dirname, '../src/ui'));
    for (const file of uiFiles) {
      const content = readFileSync(file, 'utf8');
      const lines = content.split('\n');
      for (const line of lines) {
        if (line.includes('bg-paper-accent') && line.includes('text-white')) {
          throw new Error(`Found white-on-white class combination in ${file}: ${line.trim()}`);
        }
      }
    }
    expect(uiFiles.length).toBeGreaterThan(5);
  });

  it('keeps ToggleRow checked knob high-contrast via --tool-active-fg and migrates toolbarPosition', () => {
    const primitives = readFileSync(
      path.resolve(__dirname, '../src/ui/settings/SettingsPrimitives.tsx'),
      'utf8'
    );
    expect(primitives).toContain('bg-[var(--tool-active-fg)]');

    const migrated = sanitizeSettings({ toolbarSide: 'right' });
    expect(migrated.toolbarPosition).toBe('right');

    const floating = sanitizeSettings({
      toolbarPosition: 'floating',
      toolbarFloatingPos: { x: 220, y: 140 },
      toolbarFloatingOrientation: 'horizontal',
    });
    expect(floating.toolbarPosition).toBe('floating');
    expect(floating.toolbarFloatingPos).toEqual({ x: 220, y: 140 });
    expect(floating.toolbarFloatingOrientation).toBe('horizontal');
  });
});
