import { create } from 'zustand';
import { undoCommand } from '../core/commands';
import {
  DEFAULT_RUNTIME_POLICY,
  isAiDisabled,
  useRuntimePolicyStore,
} from '../core/runtimePolicy';
import { useSettingsStore } from '../core/settings';
import { useEditorStore } from '../core/store';
import type { Scene } from '../core/types';
import { isAbortError, runAiCommand, type AiToolLogEntry } from './executor';
import { getAiProviderIssue } from './providers';
import type { AiImageAttachment, AiRunEvent } from './types';

export type AiTaskStatus = 'idle' | 'running' | 'done' | 'error' | 'stopped';

export interface AiTaskStep {
  step: number;
  maxSteps: number;
}

interface AiTaskState {
  status: AiTaskStatus;
  prompt: string;
  log: AiToolLogEntry[];
  answer: string;
  streamText: string;
  error: string | null;
  errorRetryable: boolean;
  promptHistory: string[];
  step: AiTaskStep | null;
  minimized: boolean;
  canUndo: boolean;
  attachments: AiImageAttachment[];
  addAttachment: (attachment: AiImageAttachment) => void;
  updateAttachmentPalette: (id: string, extractedPalette: string[]) => void;
  removeAttachment: (id: string) => void;
  clearAttachments: () => void;
  start: (rawPrompt: string) => Promise<void>;
  retry: () => Promise<void>;
  stop: () => void;
  clearResult: () => void;
  revertLastRun: () => void;
  minimize: () => void;
  restore: () => void;
  reset: () => void;
}

let currentController: AbortController | null = null;
let runId = 0;
let lastAiResultScene: Scene | null = null;
let lastAiSessionId: number | null = null;

useEditorStore.subscribe((state) => {
  if (
    lastAiResultScene !== null &&
    (state.scene !== lastAiResultScene || state.documentSessionId !== lastAiSessionId)
  ) {
    lastAiResultScene = null;
    lastAiSessionId = null;
    if (useAiTaskStore.getState().canUndo) {
      useAiTaskStore.setState({ canUndo: false });
    }
  }
});

export const useAiTaskStore = create<AiTaskState>((set, get) => ({
  status: 'idle',
  prompt: '',
  log: [],
  answer: '',
  streamText: '',
  error: null,
  errorRetryable: false,
  promptHistory: [],
  step: null,
  minimized: false,
  canUndo: false,
  attachments: [],

  addAttachment: (attachment) =>
    set((state) =>
      state.attachments.length >= 4 ||
      state.attachments.some((item) => item.id === attachment.id)
        ? state
        : { attachments: [...state.attachments, attachment] }
    ),

  updateAttachmentPalette: (id, extractedPalette) =>
    set((state) => ({
      attachments: state.attachments.map((item) =>
        item.id === id ? { ...item, extractedPalette } : item
      ),
    })),

  removeAttachment: (id) =>
    set((state) => ({
      attachments: state.attachments.filter((item) => item.id !== id),
    })),

  clearAttachments: () => set({ attachments: [] }),

  start: async (rawPrompt) => {
    const prompt = rawPrompt.trim();
    if (!prompt || get().status === 'running') return;

    const settings = useSettingsStore.getState().settings;
    const ai = settings.ai;
    const policyState = useRuntimePolicyStore.getState();
    const policy = policyState.loaded ? policyState.policy : DEFAULT_RUNTIME_POLICY;
    if (isAiDisabled(policy, settings.hideAi, settings.aiLockHash)) {
      set((state) => ({
        status: 'error',
        prompt,
        error: 'ИИ отключён в этом режиме (политика или блокировка настроек)',
        errorRetryable: false,
        promptHistory: pushPromptHistory(state.promptHistory, prompt),
        step: null,
        minimized: false,
        canUndo: false,
      }));
      return;
    }
    const attachments = [...get().attachments];
    const initialEditorState = useEditorStore.getState();
    const sceneBefore = initialEditorState.scene;
    const sessionBefore = initialEditorState.documentSessionId;
    const issue = getAiProviderIssue(ai);
    if (issue) {
      set((state) => ({
        status: 'error',
        prompt,
        error: issue,
        errorRetryable: false,
        promptHistory: pushPromptHistory(state.promptHistory, prompt),
        step: null,
        minimized: false,
        canUndo: false,
      }));
      return;
    }
    runId += 1;
    const id = runId;
    lastAiResultScene = null;
    lastAiSessionId = null;
    currentController?.abort();
    const controller = new AbortController();
    currentController = controller;

    let lastStepNumber = 0;
    let needsStreamSeparator = false;

    const computeCanUndo = (): boolean => {
      const cur = useEditorStore.getState();
      const ok =
        cur.documentSessionId === sessionBefore &&
        cur.scene !== sceneBefore &&
        useEditorStore.temporal.getState().pastStates.length > 0;
      if (ok) {
        lastAiResultScene = cur.scene;
        lastAiSessionId = cur.documentSessionId;
      }
      return ok;
    };

    set((state) => ({
      status: 'running',
      prompt,
      promptHistory: pushPromptHistory(state.promptHistory, prompt),
      log: [],
      answer: '',
      streamText: '',
      error: null,
      errorRetryable: false,
      step: null,
      minimized: false,
      canUndo: false,
      attachments: [],
    }));

    try {
      const result = await runAiCommand({
        prompt,
        ai,
        signal: controller.signal,
        ...(attachments.length > 0 ? { attachments } : {}),
        onEvent: (event: AiRunEvent) => {
          if (runId !== id) return;
          if (event.type === 'step') {
            if (
              event.step > lastStepNumber &&
              lastStepNumber > 0 &&
              get().streamText.length > 0
            ) {
              needsStreamSeparator = true;
            }
            lastStepNumber = Math.max(lastStepNumber, event.step);
            set({ step: { step: event.step, maxSteps: event.maxSteps } });
          } else if (event.type === 'tool') {
            set((state) => ({
              log: [
                ...state.log,
                {
                  name: event.name,
                  args: event.args,
                  ok: event.ok,
                  summary: event.summary,
                  ...(event.error ? { error: event.error } : {}),
                },
              ],
            }));
          } else if (event.type === 'assistant-delta') {
            if (!event.text) return;
            const sep = needsStreamSeparator;
            needsStreamSeparator = false;
            set((state) => {
              const prefix =
                sep && state.streamText.trim().length > 0
                  ? state.streamText.endsWith('\n')
                    ? '\n'
                    : '\n\n'
                  : '';
              return { streamText: state.streamText + prefix + event.text };
            });
          } else if (event.type === 'assistant' && event.text.trim()) {
            set({ answer: event.text.trim() });
          }
        },
      });
      if (runId !== id) return;
      set({
        answer: result.text,
        status: 'done',
        step: null,
        streamText: '',
        canUndo: computeCanUndo(),
      });
    } catch (err) {
      if (runId !== id) return;
      if (controller.signal.aborted || isAbortError(err)) {
        set((state) => ({
          status: 'stopped',
          error: null,
          errorRetryable: false,
          step: null,
          streamText: '',
          canUndo: computeCanUndo(),
          attachments:
            state.attachments.length === 0 &&
            attachments.length > 0 &&
            state.log.length === 0
              ? attachments
              : state.attachments,
        }));
      } else {
        const described = describeAiError(
          err instanceof Error ? err.message : 'Не удалось выполнить команду'
        );
        set((state) => ({
          status: 'error',
          error: described.message,
          errorRetryable: described.retryable,
          step: null,
          streamText: '',
          canUndo: computeCanUndo(),
          attachments:
            state.attachments.length === 0 && attachments.length > 0
              ? attachments
              : state.attachments,
        }));
      }
    } finally {
      if (currentController === controller) {
        currentController = null;
      }
      if (runId === id) {
        set({ step: null });
      }
    }
  },

  retry: async () => {
    const { prompt, status, start } = get();
    if (status === 'running' || !prompt.trim()) return;
    await start(prompt);
  },

  stop: () => {
    currentController?.abort();
  },

  clearResult: () => {
    if (get().status === 'running') return;
    lastAiResultScene = null;
    lastAiSessionId = null;
    set({
      status: 'idle',
      log: [],
      answer: '',
      streamText: '',
      error: null,
      errorRetryable: false,
      step: null,
      canUndo: false,
    });
  },

  revertLastRun: () => {
    const cur = useEditorStore.getState();
    if (
      !get().canUndo ||
      lastAiResultScene === null ||
      cur.scene !== lastAiResultScene ||
      cur.documentSessionId !== lastAiSessionId
    ) {
      lastAiResultScene = null;
      lastAiSessionId = null;
      set({ canUndo: false });
      return;
    }
    lastAiResultScene = null;
    lastAiSessionId = null;
    undoCommand();
    set({ canUndo: false });
  },

  minimize: () => set({ minimized: true }),

  restore: () => set({ minimized: false }),

  reset: () => {
    runId += 1;
    lastAiResultScene = null;
    lastAiSessionId = null;
    currentController?.abort();
    currentController = null;
    set({
      status: 'idle',
      prompt: '',
      log: [],
      answer: '',
      streamText: '',
      error: null,
      errorRetryable: false,
      step: null,
      minimized: false,
      canUndo: false,
      attachments: [],
    });
  },
}));

const MAX_PROMPT_HISTORY = 15;

function pushPromptHistory(history: string[], prompt: string): string[] {
  if (history[0] === prompt) return history;
  return [prompt, ...history.filter((item) => item !== prompt)].slice(
    0,
    MAX_PROMPT_HISTORY
  );
}

function describeAiError(message: string): {
  message: string;
  retryable: boolean;
} {
  if (/(image|vision|multimodal|inlineData|inline_data)/i.test(message)) {
    return {
      message: `Модель не приняла изображение: ${message}`,
      retryable: false,
    };
  }
  if (
    /(high demand|overloaded|temporarily|rate limit|quota|429|503|502|529|504|service unavailable|upstream|could not be dispatched|bad gateway|таймаут потока)/i.test(
      message
    )
  ) {
    return {
      message: `Модель временно перегружена — попробуйте повторить или переключить модель. (${message})`,
      retryable: true,
    };
  }
  if (/(failed to fetch|network|timeout|timed out|econnrefused|enotfound)/i.test(message)) {
    return {
      message: `Нет связи с сервером модели — проверьте сеть и повторите. (${message})`,
      retryable: true,
    };
  }
  const isConfigError = /(api-?ключ|настройк|не выбран)/i.test(message);
  return {
    message,
    retryable: !isConfigError,
  };
}

export function isAiTaskRunning(): boolean {
  return useAiTaskStore.getState().status === 'running';
}
