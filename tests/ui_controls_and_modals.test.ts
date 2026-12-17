import { act, createElement, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const pickOpenFileMock = vi.hoisted(() => vi.fn());

vi.mock('../src/platform/io', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/platform/io')>();
  return {
    ...actual,
    pickOpenFile: (...args: Parameters<typeof actual.pickOpenFile>) =>
      pickOpenFileMock.getMockImplementation()
        ? pickOpenFileMock(...args)
        : actual.pickOpenFile(...args),
  };
});

import { useGlobalShortcuts } from '../src/app/useGlobalShortcuts';
import { useAiTaskStore } from '../src/ai/taskStore';
import { DEFAULT_RUNTIME_POLICY, useRuntimePolicyStore } from '../src/core/runtimePolicy';
import {
  createShapeLayer,
  deleteLayers,
  resetDocument,
  undoCommand,
  updateLayerEffects,
  updateLayers,
} from '../src/core/commands';
import { useSettingsStore } from '../src/core/settings';
import { matchShortcut } from '../src/core/shortcuts';
import { useEditorStore } from '../src/core/store';
import type { Layer, PathLayer } from '../src/core/types';
import { mmToPx } from '../src/core/units';
import { CommandBar } from '../src/ui/CommandBar';
import { ErrorBoundary } from '../src/ui/ErrorBoundary';
import {
  HexColorRow,
  NumberField,
  TextContentField,
} from '../src/ui/InspectorControls';
import { QrCodeModal } from '../src/ui/QrCodeModal';
import { LayersPanel } from '../src/ui/LayersPanel';
import { MenuBar, type MenuBarActions, type MenuBarState } from '../src/ui/MenuBar';
import { SettingsModal } from '../src/ui/SettingsModal';
import { ScrubPill } from '../src/ui/controls';
import { InspectorEffects } from '../src/ui/inspector/InspectorEffects';
import { InspectorTransform } from '../src/ui/inspector/InspectorTransform';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function setNativeValue(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string
): void {
  const proto =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
}

function mountUi(node: ReturnType<typeof createElement>): {
  container: HTMLDivElement;
  root: Root;
} {
  document.body.innerHTML = '';
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(node);
  });
  return { container, root };
}

function makeMenuProps(): { state: MenuBarState; actions: MenuBarActions } {
  const noop = () => {};
  return {
    state: {
      hasSelection: false,
      hasMultiSelection: false,
      hasPathSelection: false,
      hasTextSelection: false,
      hasImageSelection: false,
      hasGroupSelection: false,
      canAttachTextToPath: false,
      canDetachTextFromPath: false,
      canSplitTextChars: false,
      canSplitTextLines: false,
      hasEffects: false,
      canUndo: false,
      canRedo: false,
      showGrid: false,
      showRulers: false,
      showGuides: false,
      showPrintMarks: true,
      snapEnabled: true,
      snapToGuides: false,
      hasGuides: false,
      outlineMode: false,
      showToolbar: true,
      showLayers: true,
      showInspector: true,
    },
    actions: {
      onNewDocument: noop,
      onOpenDocument: noop,
      onSaveDocument: noop,
      onImportImage: noop,
      onImportSvg: noop,
      onQuickExportPng: noop,
      onOpenRasterExport: noop,
      onOpenPrintExport: noop,
      onExportDocument: noop,
      onExportSelectionSvg: noop,
      onExportSelectionRaster: noop,
      onAddArtboard: noop,
      onOpenDocSetup: noop,
      onUndo: noop,
      onRedo: noop,
      onCut: noop,
      onCopy: noop,
      onCopySvg: noop,
      onPaste: noop,
      onDuplicate: noop,
      onDelete: noop,
      onGroup: noop,
      onUngroup: noop,
      onToggleLock: noop,
      onUploadFont: noop,
      onOpenSettings: noop,
      onOpenTutorial: noop,
      onOpenShortcuts: noop,
      onOpenAbout: noop,
      onRotateBy: noop,
      onFlip: noop,
      onReorder: noop,
      onBooleanOp: noop,
      onOffsetPath: noop,
      onOutlineStroke: noop,
      onSimplifyPath: noop,
      onCreateClipMask: noop,
      onExpandAppearance: noop,
      onTraceImage: noop,
      onConvertToOutlines: noop,
      onAttachTextToPath: noop,
      onDetachTextFromPath: noop,
      onCreateCircleText: noop,
      onSplitText: noop,
      onTransformTextCase: noop,
      onSelectAll: noop,
      onDeselect: noop,
      onInvertSelection: noop,
      onSelectSimilar: noop,
      onOpenEffect: noop,
      onClearEffects: noop,
      onZoomIn: noop,
      onZoomOut: noop,
      onFitArtboard: noop,
      onZoomToSelection: noop,
      onResetZoom100: noop,
      onToggleGrid: noop,
      onToggleRulers: noop,
      onToggleGuides: noop,
      onTogglePrintMarks: noop,
      onToggleSnap: noop,
      onToggleSnapToGuides: noop,
      onClearGuides: noop,
      onToggleOutline: noop,
      onToggleToolbar: noop,
      onToggleLayers: noop,
      onToggleInspector: noop,
      onOpenCommandBar: noop,
      onRunPreflight: noop,
    },
  };
}

describe('UI controls, modals, panels, and shortcut regressions', () => {
  beforeEach(() => {
    resetDocument({
      name: 'Stage 4',
      width: 1080,
      height: 1080,
      dpi: 72,
      background: '#ffffff',
    });
    useAiTaskStore.getState().reset();
    useSettingsStore.getState().resetSettings();
    useEditorStore.getState().setDefaultFill('#1c1b1a');
    pickOpenFileMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });


  it('assigns Ctrl+Y exclusively to view.toggleOutline and keeps Ctrl+Shift+Z for edit.redo', () => {
    expect(
      matchShortcut({
        code: 'KeyY',
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: false,
      })
    ).toBe('view.toggleOutline');
    expect(
      matchShortcut({
        code: 'KeyZ',
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: true,
      })
    ).toBe('edit.redo');
  });

  it('commits NumberField, HexColorRow, and TextContentField only on Enter/blur and cancels cleanly on Escape', () => {
    const onNumCommit = vi.fn();
    const { container: numBox, root: numRoot } = mountUi(
      createElement(NumberField, { value: 10, onCommit: onNumCommit })
    );
    const numInput = numBox.querySelector('input')!;
    act(() => {
      numInput.focus();
      setNativeValue(numInput, '25');
    });
    expect(onNumCommit).not.toHaveBeenCalled();

    act(() => {
      numInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      numInput.blur();
    });
    expect(onNumCommit).not.toHaveBeenCalled();
    expect(numInput.value).toBe('10');

    act(() => {
      numInput.focus();
      setNativeValue(numInput, '42');
      numInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      numInput.blur();
    });
    expect(onNumCommit).toHaveBeenCalledTimes(1);
    expect(onNumCommit).toHaveBeenCalledWith(42);
    act(() => numRoot.unmount());

    const onColorChange = vi.fn();
    const { container: hexBox, root: hexRoot } = mountUi(
      createElement(HexColorRow, { value: '#112233', onChange: onColorChange })
    );
    const hexInput = hexBox.querySelector('input[type="text"]') as HTMLInputElement;
    act(() => {
      hexInput.focus();
      setNativeValue(hexInput, '#abcdef');
    });
    expect(onColorChange).not.toHaveBeenCalled();
    act(() => {
      hexInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      hexInput.blur();
    });
    expect(onColorChange).not.toHaveBeenCalled();
    act(() => {
      hexInput.focus();
      setNativeValue(hexInput, '#445566');
      hexInput.blur();
    });
    expect(onColorChange).toHaveBeenCalledTimes(1);
    expect(onColorChange).toHaveBeenCalledWith('#445566');
    act(() => hexRoot.unmount());

    const onTextCommit = vi.fn();
    const { container: txtBox, root: txtRoot } = mountUi(
      createElement(TextContentField, { value: 'Исходный', onCommit: onTextCommit })
    );
    const textarea = txtBox.querySelector('textarea')!;
    act(() => {
      textarea.focus();
      setNativeValue(textarea, 'Отменённый');
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      textarea.blur();
    });
    expect(onTextCommit).not.toHaveBeenCalled();
    act(() => {
      textarea.focus();
      setNativeValue(textarea, 'Финальный');
      textarea.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true })
      );
      textarea.blur();
    });
    expect(onTextCommit).toHaveBeenCalledTimes(1);
    expect(onTextCommit).toHaveBeenCalledWith('Финальный');
    act(() => txtRoot.unmount());
  });

  it('fixes LayersPanel button double-click, cross-group mask detection, and Escape rename cancel', () => {
    const mask: PathLayer = {
      id: 'mask_top',
      name: 'Маска',
      type: 'path',
      visible: true,
      locked: false,
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      subpaths: [],
      fillRule: 'nonzero',
      fill: '#000000',
      stroke: null,
    };
    const groupedTarget: Layer = {
      id: 'grp_1',
      name: 'Группа',
      type: 'group',
      visible: true,
      locked: false,
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      children: [
        {
          id: 'child_1',
          name: 'Внутри',
          type: 'path',
          visible: true,
          locked: false,
          x: 0,
          y: 0,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          opacity: 1,
          clipMaskId: 'mask_top',
          subpaths: [],
          fillRule: 'nonzero',
          fill: '#da7756',
          stroke: null,
        },
      ],
    };

    const onRenameLayer = vi.fn();
    const { container, root } = mountUi(
      createElement(LayersPanel, {
        layers: [mask, groupedTarget],
        selectedIds: [],
        onSelectLayer: vi.fn(),
        onToggleVisible: vi.fn(),
        onToggleLocked: vi.fn(),
        onRenameLayer,
        onMoveLayer: vi.fn(),
        onDeleteLayer: vi.fn(),
        onReleaseMask: vi.fn(),
      })
    );

    const maskRow = container.querySelector('[data-layer-id="mask_top"]')!;
    expect(maskRow.textContent).toContain('Mask');

    const lockBtn = maskRow.querySelector('button[title="Заблокировать"]')!;
    act(() => {
      lockBtn.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    expect(maskRow.querySelector('input')).toBeNull();

    act(() => {
      maskRow.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    const renameInput = maskRow.querySelector('input')!;
    expect(renameInput).not.toBeNull();
    act(() => {
      setNativeValue(renameInput, 'Новое имя');
      renameInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      renameInput.blur();
    });
    expect(onRenameLayer).not.toHaveBeenCalled();
    act(() => root.unmount());
  });

  it('closes MenuBar on Escape while stopping propagation', () => {
    const props = makeMenuProps();
    const { container, root } = mountUi(createElement(MenuBar, props));
    const windowEscape = vi.fn();
    window.addEventListener('keydown', windowEscape);

    const fileBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Файл')
    )!;
    act(() => {
      fileBtn.click();
    });
    expect(container.textContent).toContain('Новый…');

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      );
    });
    expect(container.textContent).not.toContain('Новый…');
    expect(windowEscape).not.toHaveBeenCalled();

    window.removeEventListener('keydown', windowEscape);
    act(() => root.unmount());
  });

  it('resets SettingsModal key visibility on close, keeps modal open on child Escape, and drops stale model fetches', async () => {
    const onClose = vi.fn();
    let resolveFirstFetch: ((r: Response) => void) | null = null;
    let resolveSecondFetch: ((r: Response) => void) | null = null;
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveFirstFetch = resolve;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            resolveSecondFetch = resolve;
          })
      );

    useSettingsStore.setState({
      settings: {
        ...useSettingsStore.getState().settings,
        ai: {
          ...useSettingsStore.getState().settings.ai,
          provider: 'openai',
          openaiApiKey: 'sk-visible-test',
        },
      },
    });

    const prevPolicy = useRuntimePolicyStore.getState();
    useRuntimePolicyStore.setState({
      policy: { ...DEFAULT_RUNTIME_POLICY, aiEnabled: true },
      loaded: true,
    });

    try {
      const { container, root } = mountUi(
        createElement(SettingsModal, {
          isOpen: true,
          initialTab: 'ai',
          onClose,
        })
      );

    // Toggle API key visibility to text, then close modal -> resets back to password on reopen
    const keyInput = container.querySelector('input[placeholder="sk-..."]') as HTMLInputElement;
    expect(keyInput.type).toBe('password');
    const eyeBtn = keyInput.parentElement!.querySelector('button')!;
    act(() => {
      eyeBtn.click();
    });
    expect(keyInput.type).toBe('text');

    // Race two fetchProviderModels requests across preset switch and ensure stale response does not overwrite newer one
    const refreshBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Обновить')
    )!;
    const deepseekBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'DeepSeek'
    )!;
    act(() => {
      refreshBtn.click();
    });
    act(() => {
      deepseekBtn.click();
    });
    act(() => {
      refreshBtn.click();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    await act(async () => {
      resolveSecondFetch!(jsonResponse({ data: [{ id: 'new-model' }] }));
      await Promise.resolve();
      await Promise.resolve();
    });
    await act(async () => {
      resolveFirstFetch!(jsonResponse({ data: [{ id: 'stale-model' }] }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.textContent).toContain('new-model');
    expect(container.textContent).not.toContain('stale-model');

    // Switch to Tech tab and press Escape inside NumberField -> modal stays open
    const techTab = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Технические')
    )!;
    act(() => {
      techTab.click();
    });
    const undoField = container.querySelector('input[inputmode="decimal"]') as HTMLInputElement;
    act(() => {
      undoField.focus();
      setNativeValue(undoField, '99');
      undoField.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      );
    });
    expect(onClose).not.toHaveBeenCalled();

    // Close and reopen SettingsModal -> API key input resets to password
    act(() => {
      root.render(
        createElement(SettingsModal, {
          isOpen: false,
          initialTab: 'ai',
          onClose,
        })
      );
    });
    act(() => {
      root.render(
        createElement(SettingsModal, {
          isOpen: true,
          initialTab: 'ai',
          onClose,
        })
      );
    });
    const reopenedKey = container.querySelector(
      'input[placeholder="sk-..."]'
    ) as HTMLInputElement;
    expect(reopenedKey.type).toBe('password');
    act(() => root.unmount());
    } finally {
      useRuntimePolicyStore.setState({
        policy: prevPolicy.policy,
        loaded: prevPolicy.loaded,
      });
    }
  });

  it('consumes CommandBar preflightTrigger once and drops late handleAttach after run starts', async () => {
    const onPreflightConsumed = vi.fn();
    let resolveFilePicker: ((file: { name: string; bytes: Uint8Array } | null) => void) | null =
      null;
    pickOpenFileMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFilePicker = resolve;
        })
    );

    const { container, root } = mountUi(
      createElement(CommandBar, {
        isOpen: true,
        preflightTrigger: 1,
        onPreflightConsumed,
        onClose: vi.fn(),
      })
    );
    expect(onPreflightConsumed).toHaveBeenCalledTimes(1);

    // Re-rendering with the same preflightTrigger does not re-trigger preflight
    act(() => {
      root.render(
        createElement(CommandBar, {
          isOpen: true,
          preflightTrigger: 1,
          onPreflightConsumed,
          onClose: vi.fn(),
        })
      );
    });
    expect(onPreflightConsumed).toHaveBeenCalledTimes(1);

    // Start file attach, transition taskStore to 'running' while picker awaits, then resolve picker
    const attachBtn = container.querySelector(
      'button[aria-label="Прикрепить изображение"]'
    ) as HTMLButtonElement;
    act(() => {
      attachBtn.click();
    });
    act(() => {
      useAiTaskStore.setState({ status: 'running' });
    });

    const tinyPng = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    await act(async () => {
      resolveFilePicker!({ name: 'late.png', bytes: tinyPng });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(useAiTaskStore.getState().attachments).toHaveLength(0);
    act(() => root.unmount());
  });

  it('formats InspectorTransform fields in document units and converts commits back to pixels', () => {
    resetDocument({ name: 'Units', width: 1080, height: 1080, dpi: 300, unit: 'mm' });
    const layer = createShapeLayer({
      preset: 'rect',
      x: mmToPx(10, 300),
      y: mmToPx(20, 300),
      width: 100,
      height: 50,
    });
    const onUpdateLayers = vi.fn();
    const { container, root } = mountUi(
      createElement(InspectorTransform, {
        layer,
        layerIndex: 0,
        totalLayers: 1,
        onUpdateLayers,
        onAlignLayers: vi.fn(),
        onFlipLayers: vi.fn(),
        onReorderLayer: vi.fn(),
      })
    );
    const fieldInput = (label: string) => {
      const span = Array.from(container.querySelectorAll('label > span')).find(
        (el) => el.textContent === label
      );
      expect(span, `не найдено поле ${label}`).toBeTruthy();
      return span!.parentElement!.querySelector('input') as HTMLInputElement;
    };
    const xInput = fieldInput('X (мм)');
    const yInput = fieldInput('Y (мм)');
    fieldInput('W (мм)');
    fieldInput('H (мм)');
    expect(Number.parseFloat(xInput.value)).toBeCloseTo(10, 1);
    expect(Number.parseFloat(yInput.value)).toBeCloseTo(20, 1);

    act(() => {
      xInput.focus();
      setNativeValue(xInput, '20');
      xInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(onUpdateLayers).toHaveBeenCalledTimes(1);
    const [ids, patch] = onUpdateLayers.mock.calls[0] as unknown as [
      string[],
      { x: number },
    ];
    expect(ids).toEqual([layer.id]);
    expect(Math.abs(patch.x - mmToPx(20, 300))).toBeLessThan(1e-6);
    act(() => root.unmount());
  });

  it('ErrorBoundary resets to canvas, safely formats non-Error throws, and survives clipboard rejection', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    let shouldThrow = true;
    function Bomb() {
      if (shouldThrow) throw 'строковый сбой';
      return createElement('div', null, 'Снова на холсте');
    }
    const writeText = vi.fn((_text: string) =>
      Promise.reject(new Error('clipboard denied'))
    );
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    try {
      const { container, root } = mountUi(
        createElement(ErrorBoundary, null, createElement(Bomb))
      );
      expect(container.textContent).toContain('Произошла ошибка интерфейса');
      expect(container.textContent).toContain('строковый сбой');
      const findButton = (text: string) =>
        Array.from(container.querySelectorAll('button')).find((b) =>
          b.textContent?.includes(text)
        )!;
      await act(async () => {
        findButton('Скопировать детали').click();
        await Promise.resolve();
      });
      expect(writeText).toHaveBeenCalledTimes(1);
      expect(writeText.mock.calls[0][0]).toContain('строковый сбой');

      shouldThrow = false;
      act(() => {
        findButton('Вернуться к холсту').click();
      });
      expect(container.textContent).toContain('Снова на холсте');
      act(() => root.unmount());
    } finally {
      consoleError.mockRestore();
      if (originalClipboard) {
        Object.defineProperty(navigator, 'clipboard', originalClipboard);
      } else {
        delete (navigator as unknown as { clipboard?: unknown }).clipboard;
      }
    }
  });

  it('useGlobalShortcuts keeps Tab on panel controls, blocks keys behind locked features, and reorders multi-selection with brackets', () => {
    const noop = () => {};
    const togglePresentationMode = vi.fn();
    function ShortcutsHarness({
      lockedFeatureName = null,
    }: {
      lockedFeatureName?: string | null;
    }) {
      const canvasRef = useRef(null);
      useGlobalShortcuts({
        canvasRef,
        isStartModalOpen: false,
        isAcademyOpen: false,
        isCommandBarOpen: false,
        rasterExportOpen: false,
        lockedFeatureName,
        isUnsavedOpen: false,
        effectModalTarget: null,
        togglePresentationMode,
        setActiveTool: (tool) => useEditorStore.getState().setActiveTool(tool),
        setSelectedIds: (ids) => useEditorStore.getState().setSelectedIds(ids),
        setSelectedNode: (node) => useEditorStore.getState().setSelectedNode(node),
        setEditingGroupId: (id) =>
          useEditorStore.getState().setEditingGroupId(id),
        setOutlineMode: noop,
        setNotice: noop,
        openTutorial: noop,
        toggleSettingsModal: noop,
        openCommandBar: noop,
        openRasterExport: noop,
        openVectorExport: noop,
        requestNewProject: noop,
        requestOpenProject: noop,
        handleSaveProject: noop,
        handlePlaceImage: noop,
        handleCopySvg: noop,
        handleToggleRulers: noop,
        handleToggleGrid: noop,
        handleToggleSnap: noop,
        handleConvertToOutlines: noop,
        handleCombineCompound: noop,
        handleSplitCompound: noop,
        handleGroupLayers: noop,
        handleUngroupLayers: noop,
        handleToggleLock: noop,
        showNotice: noop,
      });
      return null;
    }

    resetDocument({ name: 'Shortcuts', width: 800, height: 600 });
    const a = createShapeLayer({ preset: 'rect', x: 10, y: 10, width: 40, height: 40 });
    const b = createShapeLayer({ preset: 'rect', x: 60, y: 10, width: 40, height: 40 });
    const c = createShapeLayer({ preset: 'rect', x: 110, y: 10, width: 40, height: 40 });
    useEditorStore.getState().setSelectedIds([a.id, b.id]);

    const { container, root } = mountUi(
      createElement(
        'div',
        null,
        createElement(ShortcutsHarness, { lockedFeatureName: null }),
        createElement(
          'section',
          null,
          createElement('button', { id: 'panel-btn' }, 'Панель')
        )
      )
    );

    const panelBtn = container.querySelector('#panel-btn') as HTMLButtonElement;
    let panelTabEvent!: KeyboardEvent;
    act(() => {
      panelBtn.focus();
      panelTabEvent = new KeyboardEvent('keydown', {
        code: 'Tab',
        key: 'Tab',
        bubbles: true,
        cancelable: true,
      });
      window.dispatchEvent(panelTabEvent);
    });
    expect(togglePresentationMode).not.toHaveBeenCalled();
    expect(panelTabEvent.defaultPrevented).toBe(false);

    let bodyTabEvent!: KeyboardEvent;
    act(() => {
      panelBtn.blur();
      bodyTabEvent = new KeyboardEvent('keydown', {
        code: 'Tab',
        key: 'Tab',
        bubbles: true,
        cancelable: true,
      });
      window.dispatchEvent(bodyTabEvent);
    });
    expect(togglePresentationMode).toHaveBeenCalledTimes(1);
    expect(bodyTabEvent.defaultPrevented).toBe(true);

    const order = () =>
      useEditorStore.getState().scene.layers.map((layer) => layer.id);
    expect(order()).toEqual([a.id, b.id, c.id]);

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          code: 'BracketRight',
          key: ']',
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(order()).toEqual([c.id, a.id, b.id]);

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          code: 'BracketLeft',
          key: '[',
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(order()).toEqual([a.id, b.id, c.id]);

    act(() => {
      root.render(createElement(ShortcutsHarness, { lockedFeatureName: 'AI' }));
    });
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          code: 'Delete',
          key: 'Delete',
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(order()).toEqual([a.id, b.id, c.id]);

    act(() => {
      root.render(createElement(ShortcutsHarness, { lockedFeatureName: null }));
    });
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          code: 'Delete',
          key: 'Delete',
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(order()).toEqual([c.id]);
    act(() => root.unmount());
  });

  it('QrCodeModal keeps default size stable across scene updates and resets only on reopen', () => {
    resetDocument({ name: 'QR', width: 1000, height: 1000 });
    const scene = useEditorStore.getState().scene;
    const sizeInput = (container: HTMLElement) => {
      const span = Array.from(container.querySelectorAll('label > span')).find(
        (el) => el.textContent === 'Размер (px)'
      );
      expect(span).toBeTruthy();
      return span!.parentElement!.querySelector('input') as HTMLInputElement;
    };
    const renderModal = (
      root: Root,
      isOpen: boolean,
      sc: typeof scene
    ) => {
      act(() => {
        root.render(
          createElement(QrCodeModal, {
            isOpen,
            scene: sc,
            activeArtboardId: '',
            onClose: vi.fn(),
            onInserted: vi.fn(),
          })
        );
      });
    };
    const { container, root } = mountUi(
      createElement(QrCodeModal, {
        isOpen: true,
        scene,
        activeArtboardId: '',
        onClose: vi.fn(),
        onInserted: vi.fn(),
      })
    );
    expect(sizeInput(container).value).toBe('280');
    const widerScene = { ...scene, width: 2000, height: 2000 };
    renderModal(root, true, widerScene);
    expect(sizeInput(container).value).toBe('280');
    renderModal(root, false, widerScene);
    renderModal(root, true, widerScene);
    expect(sizeInput(container).value).toBe('560');
    act(() => root.unmount());
  });

  it('InspectorEffects resumes history and preserves Undo when live Slider unmounts mid-drag', () => {
    resetDocument({ name: 'Effects Drag', width: 800, height: 600 });
    const shape = createShapeLayer({ preset: 'rect', x: 100, y: 100, width: 80, height: 80 });
    updateLayerEffects([shape.id], { blur: 4 });
    const withBlur = useEditorStore.getState().scene.layers[0];
    expect(withBlur.effects?.blur).toBe(4);

    const { container, root } = mountUi(
      createElement(InspectorEffects, {
        layers: [withBlur],
        focusedEffect: null,
        onConsumeFocus: vi.fn(),
        onUpdateEffects: updateLayerEffects,
      })
    );

    const expandBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Размытие по Гауссу')
    ) as HTMLButtonElement;
    expect(expandBtn).toBeTruthy();
    act(() => {
      expandBtn.click();
    });

    const slider = container.querySelector('[role="slider"]') as HTMLElement;
    expect(slider).toBeTruthy();
    const track = slider.firstElementChild as HTMLElement;
    vi.spyOn(track, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 114,
      bottom: 14,
      width: 114,
      height: 14,
      x: 0,
      y: 0,
      toJSON: () => {},
    });

    act(() => {
      slider.dispatchEvent(new MouseEvent('pointerdown', { clientX: 57, bubbles: true }));
      slider.dispatchEvent(new MouseEvent('pointermove', { clientX: 87, bubbles: true }));
    });

    expect(useEditorStore.temporal.getState().isTracking).toBe(false);
    expect(useEditorStore.getState().scene.layers[0].effects?.blur).toBeGreaterThan(4);

    // Simulate Undo (Ctrl+Z) mid-drag before pointerup, unmounting the blur Slider
    act(() => {
      undoCommand();
      const undoneLayer = useEditorStore.getState().scene.layers[0];
      root.render(
        createElement(InspectorEffects, {
          layers: [undoneLayer],
          focusedEffect: null,
          onConsumeFocus: vi.fn(),
          onUpdateEffects: updateLayerEffects,
        })
      );
    });

    expect(useEditorStore.temporal.getState().isTracking).toBe(true);
    expect(useEditorStore.getState().scene.layers[0].effects?.blur).toBeUndefined();

    // Subsequent edits still record cleanly in Undo history
    const pastBefore = useEditorStore.temporal.getState().pastStates.length;
    updateLayerEffects([shape.id], { blur: 8 });
    expect(useEditorStore.temporal.getState().pastStates.length).toBe(pastBefore + 1);
    act(() => root.unmount());
  });

  it('ScrubPill does not resurrect deleted layer or stick pauseHistory when unmounted mid-drag', () => {
    resetDocument({ name: 'ScrubPill Drag', width: 800, height: 600 });
    const shape = createShapeLayer({ preset: 'rect', x: 100, y: 100, width: 80, height: 80 });

    const { container, root } = mountUi(
      createElement(ScrubPill, {
        label: 'Угол',
        value: 0,
        min: -180,
        max: 180,
        step: 1,
        onChange: (next) => updateLayers([shape.id], { rotation: next }),
      })
    );

    const pill = container.querySelector('[role="slider"]') as HTMLElement;
    vi.spyOn(pill, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 100,
      bottom: 28,
      width: 100,
      height: 28,
      x: 0,
      y: 0,
      toJSON: () => {},
    });

    act(() => {
      pill.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 20, bubbles: true }));
      pill.dispatchEvent(new MouseEvent('pointermove', { button: 0, clientX: 45, bubbles: true }));
    });
    expect(useEditorStore.temporal.getState().isTracking).toBe(false);
    expect(useEditorStore.getState().scene.layers[0].rotation).toBe(90);

    // Delete layer mid-drag and unmount ScrubPill
    act(() => {
      deleteLayers([shape.id]);
      root.unmount();
    });

    expect(useEditorStore.getState().scene.layers).toHaveLength(0);
    expect(useEditorStore.temporal.getState().isTracking).toBe(true);

    // Normal scrub still records as 1 Undo step
    const shape2 = createShapeLayer({ preset: 'rect', x: 50, y: 50, width: 40, height: 40 });
    const mount2 = mountUi(
      createElement(ScrubPill, {
        label: 'Угол',
        value: 0,
        min: -180,
        max: 180,
        step: 1,
        onChange: (next) => updateLayers([shape2.id], { rotation: next }),
      })
    );
    const pill2 = mount2.container.querySelector('[role="slider"]') as HTMLElement;
    vi.spyOn(pill2, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 100,
      bottom: 28,
      width: 100,
      height: 28,
      x: 0,
      y: 0,
      toJSON: () => {},
    });
    const pastBefore = useEditorStore.temporal.getState().pastStates.length;
    act(() => {
      pill2.dispatchEvent(new MouseEvent('pointerdown', { button: 0, clientX: 10, bubbles: true }));
      pill2.dispatchEvent(new MouseEvent('pointermove', { button: 0, clientX: 20, bubbles: true }));
      pill2.dispatchEvent(new MouseEvent('pointermove', { button: 0, clientX: 35, bubbles: true }));
      pill2.dispatchEvent(new MouseEvent('pointerup', { button: 0, clientX: 35, bubbles: true }));
    });
    expect(useEditorStore.temporal.getState().isTracking).toBe(true);
    expect(useEditorStore.temporal.getState().pastStates.length).toBe(pastBefore + 1);
    expect(useEditorStore.getState().scene.layers[0].rotation).toBe(90);
    act(() => mount2.root.unmount());
  });
});
