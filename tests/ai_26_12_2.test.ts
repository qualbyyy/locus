import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const runMock = vi.hoisted(() => vi.fn());

vi.mock('../src/ai/executor', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/ai/executor')>();
  return { ...actual, runAiCommand: runMock };
});

import { buildSceneContext } from '../src/ai/context';
import { useAiModelsStore } from '../src/ai/modelsStore';
import { createGeminiSend } from '../src/ai/providers/gemini';
import { createOpenAISend } from '../src/ai/providers/openai';
import { useAiTaskStore } from '../src/ai/taskStore';
import {
  addColorSwatch,
  addGuide,
  createFrameLayer,
  resetDocument,
  updateLayerEffects,
} from '../src/core/commands';
import { useSettingsStore } from '../src/core/settings';
import { useEditorStore } from '../src/core/store';
import { AiTaskIndicator } from '../src/ui/AiTaskIndicator';
import { CommandBar } from '../src/ui/CommandBar';
import { SettingsModal } from '../src/ui/SettingsModal';

function setGeminiKey(key: string): void {
  const settings = useSettingsStore.getState().settings;
  useSettingsStore.setState({
    settings: {
      ...settings,
      ai: { ...settings.ai, provider: 'gemini', geminiApiKey: key },
    },
  });
}

const mounted: Array<{ container: HTMLElement; root: Root }> = [];

function mountUi(element: ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(element);
  });
  mounted.push({ container, root });
  return { container, root };
}

function setTextareaValue(textarea: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    'value'
  )?.set;
  setter?.call(textarea, value);
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

function findButtonByText(container: HTMLElement, text: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll('button')).find((btn) =>
    btn.textContent?.includes(text)
  );
}

describe('Locus 26.12.2 AI updates', () => {
  beforeEach(() => {
    resetDocument();
    useAiTaskStore.getState().reset();
    runMock.mockReset();
    setGeminiKey('test-key');
  });

  afterEach(() => {
    while (mounted.length > 0) {
      const item = mounted.pop()!;
      act(() => {
        item.root.unmount();
      });
      item.container.remove();
    }
  });

  it('classifies transient overload errors as retryable and retries with attachments', async () => {
    useAiTaskStore.getState().addAttachment({
      id: 'att_1',
      name: 'ref.png',
      mimeType: 'image/png',
      dataUrl: 'data:image/png;base64,QUJD',
      dataBase64: 'QUJD',
    });
    runMock.mockRejectedValueOnce(new Error('This model is currently experiencing high demand.'));
    runMock.mockResolvedValueOnce({ text: 'Успешно', steps: 1, toolCalls: [] });

    await useAiTaskStore.getState().start('Сделай постер');
    const failed = useAiTaskStore.getState();
    expect(failed.status).toBe('error');
    expect(failed.errorRetryable).toBe(true);
    expect(failed.error).toContain('временно перегружена');
    expect(failed.prompt).toBe('Сделай постер');
    expect(failed.promptHistory[0]).toBe('Сделай постер');
    expect(failed.attachments).toHaveLength(1);

    await useAiTaskStore.getState().retry();
    const retried = useAiTaskStore.getState();
    expect(retried.status).toBe('done');
    expect(retried.answer).toBe('Успешно');
    expect(runMock).toHaveBeenCalledTimes(2);
    const secondCall = runMock.mock.calls[1]?.[0] as { attachments?: unknown[] };
    expect(secondCall.attachments).toHaveLength(1);
  });

  it('restores prompt live in CommandBar after error and allows immediate retry', async () => {
    runMock.mockRejectedValueOnce(new Error('HTTP 503: service unavailable'));
    runMock.mockResolvedValueOnce({ text: 'Повтор сработал', steps: 1, toolCalls: [] });

    const { container } = mountUi(
      createElement(CommandBar, {
        isOpen: true,
        onClose: () => {},
      })
    );

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    act(() => {
      setTextareaValue(textarea, 'Нарисуй карточку');
    });

    const submitBtn = findButtonByText(container, 'Выполнить');
    expect(submitBtn).toBeDefined();
    await act(async () => {
      submitBtn!.click();
    });

    expect(container.textContent).toContain('временно перегружена');
    // Live-восстановление промпта без закрытия окна
    expect(textarea.value).toBe('Нарисуй карточку');

    const retryBtn = findButtonByText(container, 'Повторить');
    expect(retryBtn).toBeDefined();
    await act(async () => {
      retryBtn!.click();
    });

    expect(container.textContent).toContain('Повтор сработал');
  });

  it('serializes frame, effects, swatches and guides in scene context', () => {
    const frame = createFrameLayer({
      name: 'Карточка',
      x: 100,
      y: 120,
      width: 320,
      height: 200,
      cornerRadius: 16,
    });
    updateLayerEffects([frame.id], {
      dropShadow: { color: '#000000', opacity: 0.2, offsetX: 0, offsetY: 8, blur: 24 },
    });
    addColorSwatch({ name: 'Accent', color: '#38bdf8', global: true });
    addGuide('vertical', 64);

    const state = useEditorStore.getState();
    const ctx = buildSceneContext(state.scene, [frame.id]);
    const serializedFrame = ctx.layers.find((l) => l.id === frame.id);

    expect(serializedFrame?.frameWidth).toBe(320);
    expect(serializedFrame?.frameHeight).toBe(200);
    expect(serializedFrame?.cornerRadius).toBe(16);
    expect(serializedFrame?.effects?.dropShadow?.blur).toBe(24);
    expect(ctx.swatches?.some((s) => s.color === '#38bdf8')).toBe(true);
    expect(ctx.guides?.some((g) => g.position === 64)).toBe(true);
  });

  it('preserves Gemini thoughtSignature and rawModelParts across turns while hiding thought text', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  role: 'model',
                  parts: [
                    { text: 'internal reasoning', thought: true },
                    {
                      functionCall: { name: 'report_plan', args: { steps: 2 } },
                      thoughtSignature: 'sig_abc_123',
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: { role: 'model', parts: [{ text: 'Готово' }] },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const ai = useSettingsStore.getState().settings.ai;
    const send = createGeminiSend(ai, fetchMock);
    const first = await send({
      system: 'sys',
      messages: [{ role: 'user', text: 'test' }],
      tools: [],
    });

    expect(first.text).toBe('');
    expect(first.toolCalls[0]?.thoughtSignature).toBe('sig_abc_123');
    expect(first.rawModelParts).toHaveLength(2);

    await send({
      system: 'sys',
      messages: [
        { role: 'user', text: 'test' },
        {
          role: 'assistant',
          text: first.text,
          toolCalls: first.toolCalls,
          rawModelParts: first.rawModelParts,
        },
        { role: 'tool', toolCallId: 'gemini_call_1', name: 'report_plan', content: '{}' },
      ],
      tools: [],
    });

    const secondReqBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as {
      contents: Array<{ role: string; parts: Array<{ thoughtSignature?: string; thought?: boolean }> }>;
    };
    const modelTurn = secondReqBody.contents.find((c) => c.role === 'model');
    expect(modelTurn?.parts[0]?.thought).toBe(true);
    expect(modelTurn?.parts[1]?.thoughtSignature).toBe('sig_abc_123');
  });

  it('finishes OpenAI SSE stream immediately on [DONE] even if socket stays open', async () => {
    const encoder = new TextEncoder();
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"choices":[{"delta":{"content":"Привет"}}]}\n\n')
        );
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        // намеренно не закрываем controller.close()
      },
      cancel() {
        cancelled = true;
      },
    });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      })
    );

    const ai = {
      ...useSettingsStore.getState().settings.ai,
      provider: 'openai' as const,
      openaiBaseUrl: 'https://example.com/v1',
      openaiApiKey: 'k',
      openaiModel: 'glm-5.3-flash',
    };
    const send = createOpenAISend(ai, fetchMock);
    const tokens: string[] = [];
    const reply = await send({
      system: 'sys',
      messages: [{ role: 'user', text: 'hi' }],
      tools: [],
      onToken: (t) => tokens.push(t),
    });

    expect(reply.text).toBe('Привет');
    expect(tokens).toEqual(['Привет']);
    expect(cancelled).toBe(true);
  });

  it('omits preflight button in CommandBar header and shows fetched non-preset models in portal', () => {
    useAiModelsStore.getState().setFetchedModels('gemini', [
      'gemini-4-hydrogen',
      'custom-experimental-model',
    ]);

    const { container } = mountUi(
      createElement(CommandBar, {
        isOpen: true,
        onClose: () => {},
      })
    );

    expect(findButtonByText(container, 'Проверить макет')).toBeUndefined();

    const modelBtn = findButtonByText(container, 'gemini-4-hydrogen');
    expect(modelBtn).toBeDefined();
    act(() => {
      modelBtn!.click();
    });

    expect(document.body.textContent).toContain('custom-experimental-model');
    expect(document.body.textContent).toContain('Обновить');
  });

  it('survives real false -> true -> false -> true lifecycle in CommandBar without hook errors', () => {
    useAiModelsStore.getState().setFetchedModels('gemini', [
      'gemini-4-hydrogen',
      'custom-model-x',
    ]);

    const { container, root } = mountUi(
      createElement(CommandBar, {
        isOpen: false,
        onClose: () => {},
      })
    );
    expect(container.innerHTML).toBe('');

    act(() => {
      root.render(
        createElement(CommandBar, {
          isOpen: true,
          onClose: () => {},
        })
      );
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    const modelBtn = findButtonByText(container, 'gemini-4-hydrogen');
    expect(modelBtn).toBeDefined();
    act(() => {
      modelBtn!.click();
    });
    expect(document.body.textContent).toContain('custom-model-x');

    const customBtn = findButtonByText(document.body, 'custom-model-x');
    expect(customBtn).toBeDefined();
    act(() => {
      customBtn!.click();
    });
    expect(useSettingsStore.getState().settings.ai.geminiModel).toBe('custom-model-x');

    // Закрытие и повторное открытие не должно оставлять открытый поповер или ломать хуки
    act(() => {
      root.render(
        createElement(CommandBar, {
          isOpen: false,
          onClose: () => {},
        })
      );
    });
    expect(container.innerHTML).toBe('');

    act(() => {
      root.render(
        createElement(CommandBar, {
          isOpen: true,
          onClose: () => {},
        })
      );
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('survives false -> true -> false lifecycle in SettingsModal and AiTaskIndicator states', () => {
    const { container, root } = mountUi(
      createElement(SettingsModal, {
        isOpen: false,
        onClose: () => {},
      })
    );
    expect(container.innerHTML).toBe('');

    act(() => {
      root.render(
        createElement(SettingsModal, {
          isOpen: true,
          initialTab: 'ai',
          onClose: () => {},
        })
      );
    });
    expect(container.textContent).toContain('Настройки');

    act(() => {
      root.render(
        createElement(SettingsModal, {
          isOpen: false,
          onClose: () => {},
        })
      );
    });
    expect(container.innerHTML).toBe('');

    const indicator = mountUi(
      createElement(AiTaskIndicator, {
        onOpen: () => {},
      })
    );
    expect(indicator.container.innerHTML).toBe('');

    act(() => {
      useAiTaskStore.setState({
        minimized: true,
        status: 'error',
        prompt: 'Повтори',
        error: 'Временная ошибка',
        errorRetryable: true,
      });
    });
    expect(indicator.container.textContent).toContain('Ошибка ИИ');
    expect(
      indicator.container.querySelector('button[aria-label="Повторить команду ИИ"]')
    ).not.toBeNull();

    act(() => {
      useAiTaskStore.getState().reset();
    });
    expect(indicator.container.innerHTML).toBe('');
  });
});
