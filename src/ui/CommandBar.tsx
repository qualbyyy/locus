import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  History,
  Loader2,
  Palette,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Sparkles,
  Square,
  SwatchBook,
  Undo2,
  X,
} from 'lucide-react';
import { useAiModelsStore } from '../ai/modelsStore';
import {
  extractPaletteFromDataUrl,
  recolorSceneWithPalette,
} from '../ai/palette';
import { runPreflightCheck, type PreflightReport } from '../ai/preflight';
import {
  PROVIDER_LABELS,
  getAiModelLabel,
  getAiModelName,
  getAiProviderIssue,
} from '../ai/providers';
import { useAiTaskStore } from '../ai/taskStore';
import { PROVIDER_QUICK_MODELS } from '../core/aiModels';
import { bytesToDataUrl, inferImageMimeType } from '../core/assets';
import { addColorSwatch } from '../core/commands';
import { findLayerById } from '../core/layerTree';
import { useSettingsStore } from '../core/settings';
import { useEditorStore } from '../core/store';
import type { AIConfig, AIProviderType } from '../core/types';
import { pickOpenFile } from '../platform/io';
import { useRotatingStatusWord } from './useRotatingStatusWord';

export interface CommandBarProps {
  isOpen: boolean;
  preflightTrigger?: number;
  onPreflightConsumed?: () => void;
  onClose: () => void;
  onOpenSettings?: (tab?: 'ai') => void;
}

interface QuickChip {
  label: string;
  prompt: string;
}

const SELECTION_CHIPS: QuickChip[] = [
  { label: 'Мягкая тень', prompt: 'Добавь выделенным слоям мягкую естественную тень' },
  { label: 'Градиент', prompt: 'Назначь гармоничный линейный градиент выделенным фигурам' },
  { label: 'Выровнять', prompt: 'Выровняй выделенные слои по центру артборда и наведи порядок' },
  { label: 'Во фрейм', prompt: 'Собери выделенные слои во фрейм с Auto-Layout и отступами 16px' },
];

const TEXT_CHIP: QuickChip = {
  label: 'Текст по дуге',
  prompt: 'Пусти выделенный текст аккуратно по верхней дуге',
};

const CANVAS_CHIPS: QuickChip[] = [
  {
    label: 'Постер / афиша',
    prompt: 'Сделай выразительный современный постер по размеру артборда с иерархией текста и акцентами',
  },
  {
    label: 'Карточка UI',
    prompt: 'Сверстай аккуратную UI-карточку во фрейме с Auto-Layout, градиентом и мягкой тенью',
  },
  {
    label: 'Модульная сетка',
    prompt: 'Построй модульную сетку из направляющих: 4 колонки и 3 строки с отступами',
  },
  {
    label: 'Палитра',
    prompt: 'Подбери гармоничную палитру для текущего макета и сохрани цвета в свотчи',
  },
];

function isProviderConfigured(ai: AIConfig, provider: AIProviderType): boolean {
  if (provider === 'ollama') return true;
  if (provider === 'gemini') return Boolean(ai.geminiApiKey.trim());
  if (provider === 'anthropic') return Boolean(ai.anthropicApiKey.trim());
  return Boolean(ai.openaiApiKey.trim()) || /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])/i.test(ai.openaiBaseUrl.trim());
}

function modelPatchForProvider(provider: AIProviderType, model: string): Partial<AIConfig> {
  if (provider === 'gemini') return { provider, geminiModel: model };
  if (provider === 'anthropic') return { provider, anthropicModel: model };
  if (provider === 'ollama') return { provider, ollamaModel: model };
  return { provider, openaiModel: model };
}

export function CommandBar({
  isOpen,
  preflightTrigger = 0,
  onPreflightConsumed,
  onClose,
  onOpenSettings,
}: CommandBarProps): ReactElement | null {
  const ai = useSettingsStore((s) => s.settings.ai);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const selectedCount = selectedIds.length;

  const status = useAiTaskStore((s) => s.status);
  const taskPrompt = useAiTaskStore((s) => s.prompt);
  const log = useAiTaskStore((s) => s.log);
  const answer = useAiTaskStore((s) => s.answer);
  const streamText = useAiTaskStore((s) => s.streamText);
  const error = useAiTaskStore((s) => s.error);
  const errorRetryable = useAiTaskStore((s) => s.errorRetryable);
  const step = useAiTaskStore((s) => s.step);
  const promptHistory = useAiTaskStore((s) => s.promptHistory);
  const canUndo = useAiTaskStore((s) => s.canUndo);
  const attachments = useAiTaskStore((s) => s.attachments);
  const addAttachment = useAiTaskStore((s) => s.addAttachment);
  const updateAttachmentPalette = useAiTaskStore((s) => s.updateAttachmentPalette);
  const removeAttachment = useAiTaskStore((s) => s.removeAttachment);
  const start = useAiTaskStore((s) => s.start);
  const retry = useAiTaskStore((s) => s.retry);
  const stop = useAiTaskStore((s) => s.stop);
  const clearResult = useAiTaskStore((s) => s.clearResult);
  const revertLastRun = useAiTaskStore((s) => s.revertLastRun);
  const minimize = useAiTaskStore((s) => s.minimize);
  const restore = useAiTaskStore((s) => s.restore);

  const [prompt, setPrompt] = useState('');
  const [attachError, setAttachError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [logExpanded, setLogExpanded] = useState(false);
  const [preflightReport, setPreflightReport] = useState<PreflightReport | null>(null);
  const [recolorNotice, setRecolorNotice] = useState<string | null>(null);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [modelMenuPos, setModelMenuPos] = useState<{ left: number; top: number } | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyMenuPos, setHistoryMenuPos] = useState<{ left: number; bottom: number } | null>(null);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [copiedAnswer, setCopiedAnswer] = useState(false);

  const fetchedModelsMap = useAiModelsStore((s) => s.fetchedModelsMap);
  const fetchingProvider = useAiModelsStore((s) => s.fetchingProvider);
  const fetchError = useAiModelsStore((s) => s.fetchError);
  const fetchModels = useAiModelsStore((s) => s.fetchModels);
  const clearFetchError = useAiModelsStore((s) => s.clearFetchError);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const modelTriggerRef = useRef<HTMLButtonElement | null>(null);
  const modelPopoverRef = useRef<HTMLDivElement | null>(null);
  const historyTriggerRef = useRef<HTMLButtonElement | null>(null);
  const historyPopoverRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(true);
  const lastPreflightTriggerRef = useRef(0);
  const isRunning = status === 'running';

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const statusWord = useRotatingStatusWord(isRunning);
  const planText = useMemo(
    () => log.find((entry) => entry.name === 'report_plan' && entry.ok)?.summary,
    [log]
  );
  const actionLog = useMemo(
    () => log.filter((entry) => entry.name !== 'report_plan'),
    [log]
  );
  const lastAction = actionLog[actionLog.length - 1];

  const providerIssue = useMemo(() => getAiProviderIssue(ai), [ai]);
  const hasImages = attachments.length > 0;
  const currentModelName = useMemo(() => getAiModelName(ai).trim(), [ai]);

  const hasSelectedText = useMemo(() => {
    if (selectedCount === 0) return false;
    const layers = useEditorStore.getState().scene.layers;
    return selectedIds.some((id) => findLayerById(layers, id)?.type === 'text');
  }, [selectedCount, selectedIds]);

  const quickChips = useMemo(() => {
    if (selectedCount === 0) return CANVAS_CHIPS;
    return hasSelectedText ? [...SELECTION_CHIPS.slice(0, 3), TEXT_CHIP] : SELECTION_CHIPS;
  }, [hasSelectedText, selectedCount]);

  const handleClose = useCallback(() => {
    setModelMenuOpen(false);
    setHistoryOpen(false);
    if (useAiTaskStore.getState().status === 'running') {
      minimize();
    }
    onClose();
  }, [minimize, onClose]);

  useEffect(() => {
    if (!isOpen) {
      setModelMenuOpen(false);
      setHistoryOpen(false);
      return;
    }
    restore();
    const task = useAiTaskStore.getState();
    if ((task.status === 'error' || task.status === 'stopped') && task.prompt) {
      setPrompt((prev) => (!prev.trim() ? task.prompt : prev));
    }
    const frame = requestAnimationFrame(() => textareaRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isOpen, restore]);

  // Live-восстановление промпта, если ошибка или остановка произошла при открытом окне.
  useEffect(() => {
    if (!isOpen) return;
    if ((status === 'error' || status === 'stopped') && taskPrompt) {
      setPrompt((prev) => (!prev.trim() ? taskPrompt : prev));
    }
  }, [isOpen, status, taskPrompt]);

  // Авто-подстройка высоты textarea (2–7 строк).
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(168, Math.max(54, el.scrollHeight));
    el.style.height = `${nextHeight}px`;
  }, [prompt, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (modelMenuOpen) {
          setModelMenuOpen(false);
          return;
        }
        if (historyOpen) {
          setHistoryOpen(false);
          return;
        }
        handleClose();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.code === 'KeyK') {
        event.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleClose, modelMenuOpen, historyOpen]);

  useEffect(() => {
    if (!modelMenuOpen && !historyOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        modelMenuOpen &&
        !modelTriggerRef.current?.contains(target) &&
        !modelPopoverRef.current?.contains(target)
      ) {
        setModelMenuOpen(false);
      }
      if (
        historyOpen &&
        !historyTriggerRef.current?.contains(target) &&
        !historyPopoverRef.current?.contains(target)
      ) {
        setHistoryOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    return () => window.removeEventListener('mousedown', handlePointerDown);
  }, [modelMenuOpen, historyOpen]);

  useLayoutEffect(() => {
    if (!modelMenuOpen) {
      setModelMenuPos(null);
      setModelSearch('');
      clearFetchError();
      return;
    }
    const updatePos = () => {
      const trigger = modelTriggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const width = 280;
      const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.left));
      const top = Math.min(window.innerHeight - 160, rect.bottom + 6);
      setModelMenuPos({ left, top });
    };
    updatePos();
    window.addEventListener('resize', updatePos);
    return () => window.removeEventListener('resize', updatePos);
  }, [modelMenuOpen, clearFetchError]);

  useLayoutEffect(() => {
    if (!historyOpen) {
      setHistoryMenuPos(null);
      return;
    }
    const updatePos = () => {
      const trigger = historyTriggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const width = 288;
      const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.left));
      const bottom = Math.max(8, window.innerHeight - rect.top + 6);
      setHistoryMenuPos({ left, bottom });
    };
    updatePos();
    window.addEventListener('resize', updatePos);
    return () => window.removeEventListener('resize', updatePos);
  }, [historyOpen]);

  const attachImageBytes = useCallback(
    (name: string, bytes: Uint8Array): boolean => {
      const mimeType = inferImageMimeType(name, bytes);
      if (!/^image\/(png|jpeg|webp)$/.test(mimeType)) {
        setAttachError('Поддерживаются PNG, JPEG и WebP');
        return false;
      }
      if (bytes.byteLength > 8 * 1024 * 1024) {
        setAttachError('Файл больше 8 МБ');
        return false;
      }
      const dataUrl = bytesToDataUrl(bytes, mimeType);
      const dataBase64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
      if (!dataBase64) {
        setAttachError('Не удалось прочитать изображение');
        return false;
      }
      if (useAiTaskStore.getState().attachments.length >= 4) {
        return false;
      }
      const id = `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      addAttachment({
        id,
        name,
        mimeType,
        dataUrl,
        dataBase64,
      });
      void extractPaletteFromDataUrl(dataUrl, 5).then((colors) => {
        if (mountedRef.current && colors.length > 0) {
          updateAttachmentPalette(
            id,
            colors.map((c) => c.hex)
          );
        }
      });
      return true;
    },
    [addAttachment, updateAttachmentPalette]
  );

  const handleRunPreflight = useCallback(() => {
    const st = useEditorStore.getState();
    setPreflightReport(runPreflightCheck(st.scene, st.activeArtboardId));
  }, []);

  useEffect(() => {
    if (preflightTrigger === 0) {
      lastPreflightTriggerRef.current = 0;
      return;
    }
    if (
      isOpen &&
      preflightTrigger > 0 &&
      preflightTrigger !== lastPreflightTriggerRef.current
    ) {
      lastPreflightTriggerRef.current = preflightTrigger;
      handleRunPreflight();
      onPreflightConsumed?.();
    }
  }, [handleRunPreflight, isOpen, onPreflightConsumed, preflightTrigger]);

  const activeReferencePalette = useMemo(
    () =>
      attachments.find((a) => a.extractedPalette && a.extractedPalette.length > 0)
        ?.extractedPalette ?? null,
    [attachments]
  );

  const handleRecolorFromReference = useCallback(() => {
    if (!activeReferencePalette || activeReferencePalette.length === 0) return;
    try {
      const selected = useEditorStore.getState().selectedIds;
      const res = recolorSceneWithPalette(activeReferencePalette, {
        ...(selected.length > 0 ? { layerIds: selected } : {}),
      });
      setRecolorNotice(
        `Перекрашено слоёв: ${res.updatedLayers}${res.updatedBackground && res.backgroundColor ? `, фон ${res.backgroundColor}` : ''}. Можно отменить (Ctrl+Z).`
      );
    } catch (err) {
      setRecolorNotice(
        err instanceof Error ? err.message : 'Не удалось применить палитру'
      );
    }
  }, [activeReferencePalette]);

  const handleSavePaletteSwatches = useCallback(() => {
    if (!activeReferencePalette || activeReferencePalette.length === 0) return;
    let added = 0;
    for (const hex of activeReferencePalette) {
      if (addColorSwatch({ color: hex, global: true })) added += 1;
    }
    setRecolorNotice(`Сохранено свотчей в документ: ${added}`);
  }, [activeReferencePalette]);

  const handleCopyHex = useCallback((hex: string) => {
    const clip = navigator.clipboard?.writeText?.(hex);
    if (!clip) return;
    void clip
      .then(() => {
        if (!mountedRef.current) return;
        setCopiedHex(hex);
        window.setTimeout(() => {
          if (mountedRef.current) {
            setCopiedHex((prev) => (prev === hex ? null : prev));
          }
        }, 1200);
      })
      .catch(() => {});
  }, []);

  const handleCopyAnswer = useCallback(() => {
    if (!answer) return;
    const clip = navigator.clipboard?.writeText?.(answer);
    if (!clip) return;
    void clip
      .then(() => {
        if (!mountedRef.current) return;
        setCopiedAnswer(true);
        window.setTimeout(() => {
          if (mountedRef.current) setCopiedAnswer(false);
        }, 1400);
      })
      .catch(() => {});
  }, [answer]);

  const attachBrowserFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0 || isRunning) return;
      setAttachError(null);
      for (const file of files) {
        if (!mountedRef.current) return;
        const taskState = useAiTaskStore.getState();
        if (taskState.status === 'running' || taskState.attachments.length >= 4) break;
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          if (!mountedRef.current) return;
          const postState = useAiTaskStore.getState();
          if (postState.status === 'running' || postState.attachments.length >= 4) break;
          attachImageBytes(file.name || 'image.png', bytes);
        } catch (err) {
          if (!mountedRef.current) return;
          setAttachError(
            err instanceof Error ? err.message : 'Не удалось прочитать изображение'
          );
        }
      }
    },
    [attachImageBytes, isRunning]
  );

  const handleAttach = useCallback(async () => {
    if (attachments.length >= 4 || isRunning) return;
    setAttachError(null);
    try {
      const file = await pickOpenFile({
        title: 'Прикрепить изображение',
        filters: [
          { name: 'Изображения', extensions: ['png', 'jpg', 'jpeg', 'webp'] },
        ],
      });
      if (!mountedRef.current || !file) return;
      const taskState = useAiTaskStore.getState();
      if (taskState.status === 'running' || taskState.attachments.length >= 4) return;
      attachImageBytes(file.name, file.bytes);
    } catch (err) {
      if (!mountedRef.current) return;
      setAttachError(
        err instanceof Error ? err.message : 'Не удалось прикрепить изображение'
      );
    }
  }, [attachImageBytes, attachments.length, isRunning]);

  const handlePaste = useCallback(
    (event: ClipboardEvent<HTMLTextAreaElement>) => {
      if (isRunning || attachments.length >= 4) return;
      const items = Array.from(event.clipboardData?.items ?? []);
      const imageFiles = items
        .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
        .map((item) => item.getAsFile())
        .filter((file): file is File => file !== null);
      if (imageFiles.length === 0) return;
      event.preventDefault();
      void attachBrowserFiles(imageFiles);
    },
    [attachBrowserFiles, attachments.length, isRunning]
  );

  const handleDragOver = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (isRunning || !event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      if (!isDragOver) setIsDragOver(true);
    },
    [isDragOver, isRunning]
  );

  const handleDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      setIsDragOver(false);
      if (isRunning) return;
      const files = Array.from(event.dataTransfer.files ?? []);
      if (files.length === 0) return;
      event.preventDefault();
      void attachBrowserFiles(files);
    },
    [attachBrowserFiles, isRunning]
  );

  const submitText = useCallback(
    (raw: string) => {
      const value = raw.trim();
      if (!value || isRunning) return;
      setHistoryIndex(-1);
      setModelMenuOpen(false);
      setHistoryOpen(false);
      void start(value);
      if (providerIssue) {
        onOpenSettings?.('ai');
      } else {
        setPrompt('');
        setAttachError(null);
        setLogExpanded(false);
      }
    },
    [isRunning, onOpenSettings, providerIssue, start]
  );

  const submit = useCallback(() => {
    submitText(prompt);
  }, [prompt, submitText]);

  const handleRetry = useCallback(() => {
    if (isRunning) return;
    const candidate = prompt.trim() || taskPrompt.trim();
    if (!candidate) return;
    if (prompt.trim()) {
      submitText(candidate);
    } else {
      void retry();
    }
  }, [isRunning, prompt, retry, submitText, taskPrompt]);

  const handleTextareaKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
      return;
    }
    if (promptHistory.length === 0 || isRunning) return;
    const el = event.currentTarget;
    if (event.key === 'ArrowUp' && el.selectionStart === 0 && el.selectionEnd === 0) {
      const nextIdx = Math.min(promptHistory.length - 1, historyIndex + 1);
      if (nextIdx !== historyIndex || !prompt.trim()) {
        event.preventDefault();
        setHistoryIndex(nextIdx);
        setPrompt(promptHistory[nextIdx]);
      }
    } else if (
      event.key === 'ArrowDown' &&
      historyIndex >= 0 &&
      el.selectionStart === el.value.length
    ) {
      event.preventDefault();
      const nextIdx = historyIndex - 1;
      setHistoryIndex(nextIdx);
      setPrompt(nextIdx < 0 ? '' : promptHistory[nextIdx]);
    }
  };

  const handleChipClick = (chip: QuickChip, event: ReactMouseEvent<HTMLButtonElement>) => {
    if (event.ctrlKey || event.metaKey) {
      submitText(chip.prompt);
      return;
    }
    setPrompt(chip.prompt);
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const quickModels = useMemo(() => {
    const fetched = fetchedModelsMap[ai.provider];
    const base = fetched && fetched.length > 0 ? fetched : (PROVIDER_QUICK_MODELS[ai.provider] ?? []);
    const merged = currentModelName && !base.includes(currentModelName)
      ? [currentModelName, ...base]
      : base;
    const q = modelSearch.trim().toLowerCase();
    return q ? merged.filter((m) => m.toLowerCase().includes(q)) : merged;
  }, [ai.provider, currentModelName, fetchedModelsMap, modelSearch]);
  const allProviderModelsCount =
    (fetchedModelsMap[ai.provider]?.length ?? 0) ||
    (PROVIDER_QUICK_MODELS[ai.provider]?.length ?? 0);
  const isFetchingCurrentProvider = fetchingProvider === ai.provider;
  const configuredProviders = (Object.keys(PROVIDER_LABELS) as AIProviderType[]).filter(
    (p) => isProviderConfigured(ai, p)
  );

  if (!isOpen) return null;

  const progressPct = step
    ? Math.max(8, Math.min(100, Math.round((step.step / Math.max(1, step.maxSteps)) * 100)))
    : 18;

  return (
    <div
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) handleClose();
      }}
      className="animate-fade-in ui-backdrop fixed inset-0 z-[50] flex items-start justify-center bg-black/55 px-4 pt-[9vh]"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Командная строка ИИ"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`animate-modal-in flex max-h-[82vh] w-full max-w-[700px] flex-col overflow-hidden rounded-2xl border bg-paper-panel text-paper-ink ui-surface-shadow ${
          isDragOver ? 'border-paper-accent ring-2 ring-paper-accent/40' : 'border-paper-border'
        }`}
      >
        {/* Шапка */}
        <div className="flex items-center justify-between gap-2 border-b border-ui-border-soft px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <Sparkles
              className={`h-4 w-4 shrink-0 text-paper-accent ${isRunning ? 'animate-ai-pulse' : ''}`}
              strokeWidth={1.75}
            />
            <h2 className="shrink-0 text-[13px] font-medium">Командная строка ИИ</h2>

            {/* Быстрый переключатель модели */}
            <button
              ref={modelTriggerRef}
              type="button"
              disabled={isRunning}
              onClick={() => setModelMenuOpen((v) => !v)}
              title="Быстро сменить модель или провайдера"
              className="ui-press flex h-6 max-w-[250px] items-center gap-1 rounded-lg border border-ui-border-soft bg-ui-control px-2 text-[11px] text-paper-muted hover:border-paper-border hover:text-paper-ink disabled:opacity-50"
            >
              <span className="truncate">{getAiModelLabel(ai)}</span>
              <ChevronDown
                className={`h-3 w-3 shrink-0 transition-transform duration-150 ${modelMenuOpen ? 'rotate-180' : ''}`}
                strokeWidth={1.75}
              />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <span
              className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] tabular-nums ${
                selectedCount > 0
                  ? 'bg-paper-accent/15 text-paper-ink'
                  : 'text-paper-muted'
              }`}
            >
              {selectedCount > 0 ? `Выделено: ${selectedCount}` : 'Весь холст'}
            </span>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Свернуть"
              title="Свернуть — задача продолжится в фоне"
              className="ui-press flex h-6 w-6 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {/* Основная область */}
        <div className="flex flex-col gap-3 p-4">
          {/* Композитное поле ввода */}
          <div className="ui-field flex flex-col overflow-hidden rounded-xl transition-colors">
            <textarea
              ref={textareaRef}
              value={prompt}
              rows={2}
              placeholder="Опишите задачу для макета или вставьте референс Ctrl+V…"
              onChange={(event) => {
                setPrompt(event.target.value);
                setHistoryIndex(-1);
              }}
              onPaste={handlePaste}
              onKeyDown={handleTextareaKeyDown}
              className="w-full resize-none bg-transparent px-3.5 pt-2.5 pb-1.5 text-[13px] leading-relaxed text-paper-ink outline-none placeholder:text-paper-muted/70"
            />

            <div className="flex items-center justify-between gap-2 border-t border-ui-border-soft/70 px-2.5 py-1.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleAttach()}
                  disabled={isRunning || attachments.length >= 4}
                  title="Прикрепить изображение (PNG, JPEG, WebP)"
                  aria-label="Прикрепить изображение"
                  className="ui-press flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-ink disabled:cursor-default disabled:opacity-40"
                >
                  <Paperclip className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {attachments.length > 0 && (
                    <span className="tabular-nums">{attachments.length}/4</span>
                  )}
                </button>

                {promptHistory.length > 0 && (
                  <button
                    ref={historyTriggerRef}
                    type="button"
                    disabled={isRunning}
                    onClick={() => setHistoryOpen((v) => !v)}
                    title="История команд (или ↑ в пустом поле)"
                    className="ui-press flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-ink disabled:opacity-40"
                  >
                    <History className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                )}

                {!isRunning && (answer || error || status === 'stopped') && (
                  <button
                    type="button"
                    onClick={clearResult}
                    title="Очистить прошлый ответ"
                    className="ui-press flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-ink"
                  >
                    <X className="h-3 w-3" strokeWidth={1.75} />
                    <span>Очистить</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <span className="hidden text-[10.5px] text-paper-muted/70 sm:inline">
                  Enter
                </span>
                {isRunning ? (
                  <button
                    type="button"
                    onClick={stop}
                    className="ui-press flex h-7 items-center gap-1.5 rounded-lg border border-paper-danger/50 bg-paper-danger/10 px-2.5 text-[12px] font-medium text-paper-danger hover:bg-paper-danger/20"
                  >
                    <Square className="h-3 w-3" strokeWidth={2} />
                    Стоп
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={submit}
                    disabled={!prompt.trim()}
                    className="ui-cta flex h-7 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium hover:opacity-90 disabled:cursor-default disabled:opacity-40"
                  >
                    <ArrowUp className="h-3.5 w-3.5" strokeWidth={2} />
                    Выполнить
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Контекстные быстрые чипы */}
          {!isRunning && !prompt.trim() && !answer && !error && status !== 'stopped' && (
            <div className="animate-fade-in flex flex-wrap items-center gap-1.5">
              {quickChips.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={(e) => handleChipClick(chip, e)}
                  title={`${chip.prompt} (Ctrl+клик — запустить сразу)`}
                  className="ui-press rounded-lg border border-ui-border-soft bg-ui-control/70 px-2.5 py-1 text-[11px] text-paper-muted transition-colors hover:border-paper-border hover:bg-paper-hover hover:text-paper-ink"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          )}

          {/* Вложения и палитра референса */}
          {(hasImages || attachError) && (
            <div className="flex flex-col gap-2">
              {hasImages && (
                <div className="flex flex-wrap items-center gap-2">
                  {attachments.map((attachment) => (
                    <div
                      key={attachment.id}
                      title={`${attachment.name} · ${attachment.mimeType}`}
                      className="animate-rise group relative h-12 w-12 overflow-hidden rounded-lg border border-paper-border bg-paper-bg"
                    >
                      <img
                        src={attachment.dataUrl}
                        alt={attachment.name}
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => removeAttachment(attachment.id)}
                        aria-label={`Убрать ${attachment.name}`}
                        className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded bg-paper-panel/90 text-paper-muted opacity-90 transition-opacity hover:text-paper-danger disabled:opacity-40"
                      >
                        <X className="h-2.5 w-2.5" strokeWidth={2} />
                      </button>
                    </div>
                  ))}
                  <span className="text-[11px] text-paper-muted tabular-nums">
                    {attachments.length}/4
                  </span>
                </div>
              )}
              {activeReferencePalette && activeReferencePalette.length > 0 && (
                <div className="animate-rise flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ui-border-soft bg-paper-bg/80 px-3 py-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-paper-muted">Палитра:</span>
                    {activeReferencePalette.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => handleCopyHex(hex)}
                        title={`${hex} — клик скопирует`}
                        style={{ backgroundColor: hex }}
                        className="ui-press flex h-5 w-5 items-center justify-center rounded-md border border-paper-border transition-transform hover:scale-110"
                      >
                        {copiedHex === hex && (
                          <Check className="h-3 w-3 text-white drop-shadow" strokeWidth={2.5} />
                        )}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={handleSavePaletteSwatches}
                      className="ui-press flex h-6 items-center gap-1 rounded-lg border border-ui-border-soft bg-ui-control px-2 text-[11px] text-paper-ink hover:bg-paper-hover disabled:opacity-40"
                    >
                      <SwatchBook className="h-3 w-3 text-paper-muted" strokeWidth={1.75} />
                      <span>В свотчи</span>
                    </button>
                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={handleRecolorFromReference}
                      className="ui-press flex h-6 items-center gap-1 rounded-lg border border-paper-accent/40 bg-paper-accent/10 px-2 text-[11px] font-medium text-paper-ink hover:bg-paper-accent/20 disabled:opacity-40"
                    >
                      <Palette className="h-3 w-3 text-paper-accent" strokeWidth={1.75} />
                      <span>Перекрасить</span>
                    </button>
                  </div>
                </div>
              )}
              {recolorNotice && (
                <div className="animate-fade-in text-[11px] text-paper-ink">{recolorNotice}</div>
              )}
              {attachError && (
                <div className="animate-fade-in text-[11px] text-paper-danger">{attachError}</div>
              )}
            </div>
          )}

          {/* Отчёт проверки макета */}
          {preflightReport && (
            <div className="animate-rise flex flex-col gap-1.5 rounded-xl border border-paper-border bg-paper-bg px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5 text-[12px] font-medium text-paper-ink">
                  {preflightReport.issues.length === 0 ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" strokeWidth={2} />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-paper-accent" strokeWidth={1.75} />
                  )}
                  <span className="truncate">{preflightReport.summary}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {preflightReport.issues.length > 0 && !providerIssue && !isRunning && (
                    <button
                      type="button"
                      onClick={() => {
                        const list = preflightReport.issues
                          .slice(0, 6)
                          .map((it) => `- ${it.message} (${it.suggestion})`)
                          .join('\n');
                        void start(`Исправь замечания проверки макета:\n${list}`);
                      }}
                      className="ui-press h-6 rounded-lg border border-paper-accent/40 bg-paper-accent/10 px-2 text-[11px] font-medium text-paper-ink hover:bg-paper-accent/20"
                    >
                      Исправить с ИИ
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPreflightReport(null)}
                    title="Скрыть отчёт"
                    className="flex h-5 w-5 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                  >
                    <X className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
              {preflightReport.issues.length > 0 && (
                <div className="flex max-h-36 flex-col gap-1 overflow-y-auto pt-1">
                  {preflightReport.issues.map((issue) => (
                    <button
                      key={issue.id}
                      type="button"
                      onClick={() => {
                        if (issue.layerId) {
                          useEditorStore.getState().setSelectedIds([issue.layerId]);
                          useEditorStore.getState().setSelectedNode(null);
                        }
                      }}
                      className="flex items-start gap-1.5 rounded-lg px-1.5 py-1 text-left text-[11px] transition-colors hover:bg-paper-hover"
                    >
                      {issue.severity === 'error' ? (
                        <AlertCircle className="mt-0.5 h-3 w-3 shrink-0 text-paper-danger" strokeWidth={2} />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-500" strokeWidth={2} />
                      )}
                      <span className="min-w-0 flex-1 text-paper-ink">
                        {issue.message}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Прогресс выполнения */}
          {isRunning && (
            <div className="animate-rise flex flex-col gap-2 rounded-xl border border-ui-border-soft bg-paper-bg/70 px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2 text-[12px]">
                <div className="flex items-center gap-2 text-paper-ink">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-paper-accent" strokeWidth={1.75} />
                  <span key={statusWord} className="animate-fade-in">
                    {statusWord}…
                  </span>
                </div>
                {step && (
                  <span className="text-[11px] text-paper-muted tabular-nums">
                    Шаг {step.step} из {step.maxSteps}
                  </span>
                )}
              </div>

              <div className="h-1 w-full overflow-hidden rounded-full bg-ui-control">
                <div
                  style={{ width: `${progressPct}%` }}
                  className="animate-ai-shimmer h-full rounded-full bg-paper-accent transition-[width] duration-300 ease-out"
                />
              </div>

              {(planText || streamText || lastAction) && (
                <div className="flex flex-col gap-1.5 pt-0.5 text-[12px] leading-relaxed text-paper-muted">
                  {planText && <div className="whitespace-pre-wrap">{planText}</div>}
                  {lastAction && (
                    <div className="flex items-center gap-1.5 truncate text-[11px]">
                      {lastAction.ok ? (
                        <Check className="h-3 w-3 shrink-0 text-paper-accent" strokeWidth={2.2} />
                      ) : (
                        <X className="h-3 w-3 shrink-0 text-paper-danger" strokeWidth={2.2} />
                      )}
                      <span className="truncate">{lastAction.summary}</span>
                    </div>
                  )}
                  {streamText && (
                    <div className="whitespace-pre-wrap text-paper-ink/90">
                      {streamText}
                      <span className="ai-caret" />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Готовый ответ */}
          {answer && !isRunning && (
            <div className="animate-rise flex flex-col gap-2 rounded-xl border border-ui-border-soft bg-paper-bg px-3.5 py-2.5 text-[12px] leading-relaxed">
              <div className="whitespace-pre-wrap text-paper-ink">{answer}</div>
              <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-ui-border-soft/70 pt-2">
                <button
                  type="button"
                  onClick={handleCopyAnswer}
                  className="ui-press flex h-6 items-center gap-1 rounded-lg border border-ui-border-soft bg-paper-panel px-2 text-[11px] text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                >
                  {copiedAnswer ? (
                    <Check className="h-3 w-3 text-emerald-500" strokeWidth={2} />
                  ) : (
                    <Copy className="h-3 w-3" strokeWidth={1.75} />
                  )}
                  <span>{copiedAnswer ? 'Скопировано' : 'Копировать'}</span>
                </button>
                {taskPrompt && (
                  <button
                    type="button"
                    onClick={handleRetry}
                    className="ui-press flex h-6 items-center gap-1 rounded-lg border border-ui-border-soft bg-paper-panel px-2 text-[11px] text-paper-ink hover:bg-paper-hover"
                  >
                    <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                    <span>Повторить</span>
                  </button>
                )}
                {canUndo && (
                  <button
                    type="button"
                    onClick={revertLastRun}
                    className="ui-press flex h-6 items-center gap-1 rounded-lg border border-ui-border-soft bg-paper-panel px-2 text-[11px] text-paper-ink hover:bg-paper-hover"
                  >
                    <Undo2 className="h-3 w-3" strokeWidth={1.75} />
                    <span>Откатить</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Остановка пользователем */}
          {status === 'stopped' && (
            <div className="animate-rise flex items-center gap-2 rounded-xl border border-ui-border-soft bg-paper-bg px-3 py-2 text-[12px] text-paper-muted">
              <span className="min-w-0 flex-1">
                Команда остановлена. Сцена сохранила уже сделанные шаги.
              </span>
              {taskPrompt && (
                <button
                  type="button"
                  onClick={handleRetry}
                  className="ui-press flex shrink-0 items-center gap-1 rounded-lg border border-ui-border-soft bg-paper-panel px-2 py-1 text-[11px] text-paper-ink hover:bg-paper-hover"
                >
                  <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                  Повторить
                </button>
              )}
              {canUndo && (
                <button
                  type="button"
                  onClick={revertLastRun}
                  className="ui-press flex shrink-0 items-center gap-1 rounded-lg border border-ui-border-soft bg-paper-panel px-2 py-1 text-[11px] text-paper-ink hover:bg-paper-hover"
                >
                  <Undo2 className="h-3 w-3" strokeWidth={1.75} />
                  Откатить
                </button>
              )}
            </div>
          )}

          {/* Лог действий */}
          {!isRunning && actionLog.length > 0 && (
            <div className="flex flex-col gap-1">
              <button
                type="button"
                onClick={() => setLogExpanded((v) => !v)}
                className="flex w-fit items-center gap-1 text-[11px] text-paper-muted transition-colors hover:text-paper-ink"
              >
                {logExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                Что было сделано ({actionLog.length})
              </button>
              {logExpanded && (
                <div className="animate-rise flex max-h-36 flex-col gap-1 overflow-y-auto rounded-xl border border-ui-border-soft bg-paper-bg/60 px-3 py-2 text-[11px] text-paper-muted">
                  {actionLog.map((entry, idx) => (
                    <div key={`${entry.name}_${idx}`} className="flex items-start gap-1.5">
                      {entry.ok ? (
                        <Check className="mt-0.5 h-3 w-3 shrink-0 text-paper-accent" strokeWidth={2.2} />
                      ) : (
                        <X className="mt-0.5 h-3 w-3 shrink-0 text-paper-danger" strokeWidth={2.2} />
                      )}
                      <span className="min-w-0 flex-1">
                        {entry.summary}
                        {entry.error ? ` — ${entry.error}` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Ошибка */}
          {error && (
            <div className="animate-rise flex flex-col gap-2 rounded-xl border border-paper-danger/40 bg-paper-danger/5 px-3.5 py-2.5 text-[12px] text-paper-danger">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
                <span className="min-w-0 flex-1 leading-relaxed">{error}</span>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {errorRetryable && taskPrompt && (
                  <button
                    type="button"
                    onClick={handleRetry}
                    className="ui-press flex items-center gap-1 rounded-lg border border-paper-accent/40 bg-paper-accent/15 px-2.5 py-1 text-[11px] font-medium text-paper-ink hover:bg-paper-accent/25"
                  >
                    <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                    Повторить
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setModelMenuOpen(true)}
                  className="ui-press flex items-center gap-1 rounded-lg border border-ui-border-soft bg-paper-panel px-2 py-1 text-[11px] text-paper-ink hover:bg-paper-hover"
                >
                  <span>Сменить модель</span>
                </button>
                {canUndo && (
                  <button
                    type="button"
                    onClick={revertLastRun}
                    className="ui-press flex shrink-0 items-center gap-1 rounded-lg border border-ui-border-soft bg-paper-panel px-2 py-1 text-[11px] text-paper-ink hover:bg-paper-hover"
                  >
                    <Undo2 className="h-3 w-3" strokeWidth={1.75} />
                    Откатить
                  </button>
                )}
                {(providerIssue || /настройк|api-?ключ/i.test(error)) && onOpenSettings && (
                  <button
                    type="button"
                    onClick={() => onOpenSettings('ai')}
                    className="ui-press flex items-center gap-1 rounded-lg border border-ui-border-soft bg-paper-panel px-2 py-1 text-[11px] text-paper-ink hover:bg-paper-hover"
                  >
                    <Settings2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Настройки ИИ
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {modelMenuOpen &&
        modelMenuPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={modelPopoverRef}
            onMouseDown={(event) => event.stopPropagation()}
            style={{ left: `${modelMenuPos.left}px`, top: `${modelMenuPos.top}px` }}
            className="animate-menu-in fixed z-[95] flex w-[280px] flex-col rounded-xl border border-paper-border bg-paper-panel p-1.5 text-[11px] text-paper-ink ui-surface-shadow"
          >
            <div className="flex items-center justify-between gap-2 px-2 py-1">
              <span className="text-[10px] font-medium uppercase tracking-wider text-paper-muted">
                {PROVIDER_LABELS[ai.provider]}
              </span>
              <button
                type="button"
                disabled={isFetchingCurrentProvider}
                onClick={() => {
                  void fetchModels(ai).catch(() => {});
                }}
                title="Загрузить список моделей от провайдера"
                className="ui-press flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] text-paper-muted hover:bg-paper-hover hover:text-paper-ink disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3 w-3 ${isFetchingCurrentProvider ? 'animate-spin text-paper-accent' : ''}`}
                  strokeWidth={1.75}
                />
                <span>{isFetchingCurrentProvider ? 'Загрузка…' : 'Обновить'}</span>
              </button>
            </div>

            {fetchError && (
              <div className="mx-1 mb-1 rounded-lg bg-paper-danger/10 px-2 py-1 text-[10.5px] text-paper-danger">
                {fetchError}
              </div>
            )}

            {allProviderModelsCount > 6 && (
              <div className="relative mx-1 mb-1">
                <Search
                  className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-paper-muted"
                  strokeWidth={1.75}
                />
                <input
                  type="text"
                  value={modelSearch}
                  onChange={(e) => setModelSearch(e.target.value)}
                  placeholder="Поиск модели…"
                  className="h-7 w-full rounded-lg border border-ui-border-soft bg-paper-bg pl-6 pr-2 text-[11px] text-paper-ink outline-none focus:border-paper-accent"
                />
              </div>
            )}

            <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto">
              {quickModels.length === 0 ? (
                <div className="px-2 py-2 text-center text-[11px] text-paper-muted">
                  Ничего не найдено
                </div>
              ) : (
                quickModels.map((modelId) => {
                  const active = modelId === currentModelName;
                  return (
                    <button
                      key={modelId}
                      type="button"
                      onClick={() => {
                        updateSettings({
                          ai: { ...ai, ...modelPatchForProvider(ai.provider, modelId) },
                        });
                        setModelMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors ${
                        active ? 'bg-paper-accent/15 text-paper-ink' : 'hover:bg-paper-hover'
                      }`}
                    >
                      <span className="truncate font-display">{modelId}</span>
                      {active && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-paper-accent" strokeWidth={2} />
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {configuredProviders.length > 1 && (
              <div className="mt-1.5 border-t border-ui-border-soft pt-1.5">
                <div className="px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-paper-muted">
                  Провайдеры
                </div>
                <div className="mt-0.5 flex flex-wrap gap-1 px-1">
                  {configuredProviders.map((prov) => (
                    <button
                      key={prov}
                      type="button"
                      onClick={() => {
                        clearFetchError();
                        setModelSearch('');
                        updateSettings({ ai: { ...ai, provider: prov } });
                      }}
                      className={`rounded-md px-2 py-1 text-[10.5px] transition-colors ${
                        ai.provider === prov
                          ? 'bg-paper-accent font-medium text-paper-bg'
                          : 'bg-ui-control text-paper-muted hover:text-paper-ink'
                      }`}
                    >
                      {PROVIDER_LABELS[prov]}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {onOpenSettings && (
              <div className="mt-1.5 border-t border-ui-border-soft pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setModelMenuOpen(false);
                    onOpenSettings('ai');
                  }}
                  className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                >
                  <Settings2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Все настройки ИИ…</span>
                </button>
              </div>
            )}
          </div>,
          document.body
        )}

      {historyOpen &&
        historyMenuPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={historyPopoverRef}
            onMouseDown={(event) => event.stopPropagation()}
            style={{ left: `${historyMenuPos.left}px`, bottom: `${historyMenuPos.bottom}px` }}
            className="animate-menu-in fixed z-[95] max-h-56 w-72 overflow-y-auto rounded-xl border border-paper-border bg-paper-panel p-1 text-[11px] ui-surface-shadow"
          >
            <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-paper-muted">
              Недавние команды
            </div>
            {promptHistory.map((item, idx) => (
              <button
                key={`${idx}_${item.slice(0, 16)}`}
                type="button"
                onClick={() => {
                  setPrompt(item);
                  setHistoryOpen(false);
                  requestAnimationFrame(() => textareaRef.current?.focus());
                }}
                className="line-clamp-2 w-full rounded-lg px-2 py-1.5 text-left text-paper-ink transition-colors hover:bg-paper-hover"
              >
                {item}
              </button>
            ))}
          </div>,
          document.body
        )}
    </div>
  );
}
