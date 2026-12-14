import { act, createElement } from 'react';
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

import { useAiTaskStore } from '../src/ai/taskStore';
import { DEFAULT_RUNTIME_POLICY, useRuntimePolicyStore } from '../src/core/runtimePolicy';
import { resetDocument } from '../src/core/commands';
import { useSettingsStore } from '../src/core/settings';
import { matchShortcut } from '../src/core/shortcuts';
import { useEditorStore } from '../src/core/store';
import type { Layer, PathLayer } from '../src/core/types';
import { CommandBar } from '../src/ui/CommandBar';
import {
  HexColorRow,
  NumberField,
  TextContentField,
} from '../src/ui/InspectorControls';
import { LayersPanel } from '../src/ui/LayersPanel';
import { MenuBar, type MenuBarActions, type MenuBarState } from '../src/ui/MenuBar';
import { SettingsModal } from '../src/ui/SettingsModal';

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
});
