import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runAiCommand } from '../src/ai/executor';
import { recolorSceneWithPalette } from '../src/ai/palette';
import { runPreflightCheck } from '../src/ai/preflight';
import { createSendChat } from '../src/ai/providers';
import { TOOL_DEFINITIONS, executeTool } from '../src/ai/registry';
import { useAiTaskStore } from '../src/ai/taskStore';
import type { AiProviderReply, AiSendChat } from '../src/ai/types';
import { fetchProviderModels } from '../src/core/aiModels';
import {
  addArtboard,
  createShapeLayer,
  createTextLayer,
  groupLayers,
  resetDocument,
  updateLayers,
} from '../src/core/commands';
import { DEFAULT_AI_CONFIG, useSettingsStore } from '../src/core/settings';
import { useEditorStore } from '../src/core/store';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('AI providers, executor, and tool registry regressions', () => {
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
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('handles OpenAI JSON fallback with onToken, mid-stream error with reader.cancel, UTF-8 flush, and non-JSON 200', async () => {
    const baseMessages = [{ role: 'user' as const, text: 'Тест' }];

    // 1. JSON response with content-type application/json when onToken is provided
    const tokensA: string[] = [];
    const sendJsonFallback = createSendChat(
      { ...DEFAULT_AI_CONFIG, provider: 'openai', openaiApiKey: 'sk-test' },
      async () =>
        jsonResponse({
          choices: [{ message: { content: 'Обычный JSON' }, finish_reason: 'stop' }],
        })
    );
    const replyA = await sendJsonFallback({
      system: 's',
      messages: baseMessages,
      tools: TOOL_DEFINITIONS,
      onToken: (d) => tokensA.push(d),
    });
    expect(replyA.text).toBe('Обычный JSON');
    expect(tokensA.join('')).toBe('Обычный JSON');

    // 2. Non-SSE JSON body even with text/event-stream content-type
    const tokensB: string[] = [];
    const sendStreamJsonFallback = createSendChat(
      { ...DEFAULT_AI_CONFIG, provider: 'openai', openaiApiKey: 'sk-test' },
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: 'JSON без SSE' }, finish_reason: 'stop' }],
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
        )
    );
    const replyB = await sendStreamJsonFallback({
      system: 's',
      messages: baseMessages,
      tools: TOOL_DEFINITIONS,
      onToken: (d) => tokensB.push(d),
    });
    expect(replyB.text).toBe('JSON без SSE');
    expect(tokensB.join('')).toBe('JSON без SSE');

    // 3. Mid-stream error cancels reader
    let cancelled = false;
    const encoder = new TextEncoder();
    const sendMidError = createSendChat(
      { ...DEFAULT_AI_CONFIG, provider: 'openai', openaiApiKey: 'sk-test' },
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(
                encoder.encode('data: {"choices":[{"delta":{"content":"Часть"}}]}\n\n')
              );
              controller.enqueue(
                encoder.encode('data: {"error":{"message":"Quota exceeded"}}\n\n')
              );
            },
            cancel() {
              cancelled = true;
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
        )
    );
    await expect(
      sendMidError({
        system: 's',
        messages: baseMessages,
        tools: TOOL_DEFINITIONS,
        onToken: () => {},
      })
    ).rejects.toThrow('Quota exceeded');
    expect(cancelled).toBe(true);

    // 4. Multibyte UTF-8 split across chunks without trailing newline flushes cleanly
    const sseLine = encoder.encode(
      'data: {"choices":[{"delta":{"content":"Привет мир"}}]}'
    );
    const splitAt = sseLine.indexOf(0xd0) + 1; // split inside multi-byte Cyrillic char
    const sendUtf8Split = createSendChat(
      { ...DEFAULT_AI_CONFIG, provider: 'openai', openaiApiKey: 'sk-test' },
      async () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(sseLine.slice(0, splitAt));
              controller.enqueue(sseLine.slice(splitAt));
              controller.close();
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
        )
    );
    const replyUtf8 = await sendUtf8Split({
      system: 's',
      messages: baseMessages,
      tools: TOOL_DEFINITIONS,
      onToken: () => {},
    });
    expect(replyUtf8.text).toBe('Привет мир');

    // 5. HTML / non-JSON HTTP 200 gives readable error
    const sendHtml = createSendChat(
      { ...DEFAULT_AI_CONFIG, provider: 'openai', openaiApiKey: 'sk-test' },
      async () =>
        new Response('<html><body>502 Bad Gateway</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        })
    );
    await expect(
      sendHtml({
        system: 's',
        messages: baseMessages,
        tools: TOOL_DEFINITIONS,
      })
    ).rejects.toThrow('некорректный JSON');
  });

  it('rejects max_tokens truncation across OpenAI, Anthropic, and Gemini, and keeps Gemini model-fetch key in header', async () => {
    const baseMessages = [{ role: 'user' as const, text: 'Тест' }];

    const openaiTrunc = createSendChat(
      { ...DEFAULT_AI_CONFIG, provider: 'openai', openaiApiKey: 'k' },
      async () =>
        jsonResponse({
          choices: [{ message: { content: 'Неполный' }, finish_reason: 'length' }],
        })
    );
    await expect(
      openaiTrunc({ system: 's', messages: baseMessages, tools: TOOL_DEFINITIONS })
    ).rejects.toThrow('лимиту токенов');

    const anthropicTrunc = createSendChat(
      { ...DEFAULT_AI_CONFIG, provider: 'anthropic', anthropicApiKey: 'k' },
      async () =>
        jsonResponse({
          stop_reason: 'max_tokens',
          content: [{ type: 'text', text: 'Обрезано' }],
        })
    );
    await expect(
      anthropicTrunc({ system: 's', messages: baseMessages, tools: TOOL_DEFINITIONS })
    ).rejects.toThrow('лимиту токенов');

    const geminiTrunc = createSendChat(
      { ...DEFAULT_AI_CONFIG, provider: 'gemini', geminiApiKey: 'k' },
      async () =>
        jsonResponse({
          candidates: [
            { finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'Обрезано' }] } },
          ],
        })
    );
    await expect(
      geminiTrunc({ system: 's', messages: baseMessages, tools: TOOL_DEFINITIONS })
    ).rejects.toThrow('лимиту токенов');

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        models: [
          { name: 'models/gemini-4-hydrogen', supportedGenerationMethods: ['generateContent'] },
        ],
      })
    );
    const models = await fetchProviderModels({
      ...DEFAULT_AI_CONFIG,
      provider: 'gemini',
      geminiApiKey: 'secret-gem-key',
    });
    expect(models).toEqual(['gemini-4-hydrogen']);
    const [calledUrl, calledInit] = fetchSpy.mock.calls[0]!;
    expect(String(calledUrl)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models'
    );
    expect(String(calledUrl)).not.toContain('secret-gem-key');
    expect((calledInit?.headers as Record<string, string>)['x-goog-api-key']).toBe(
      'secret-gem-key'
    );

    const ac = new AbortController();
    ac.abort();
    await expect(
      fetchProviderModels(
        { ...DEFAULT_AI_CONFIG, provider: 'gemini', geminiApiKey: 'secret-gem-key' },
        ac.signal
      )
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('allows step 2 after report_plan({ steps: 1 }) and manages taskStore undo/streamText safely', async () => {
    const replies: AiProviderReply[] = [
      {
        text: '',
        toolCalls: [{ id: 'p1', name: 'report_plan', args: { steps: 1, summary: '1 шаг' } }],
      },
      {
        text: '',
        toolCalls: [
          {
            id: 'c1',
            name: 'create_shape',
            args: { preset: 'rect', x: 200, y: 200, width: 100, height: 100 },
          },
        ],
      },
      { text: 'Готово', toolCalls: [] },
    ];
    const sendChat: AiSendChat = async () => replies.shift()!;
    const res = await runAiCommand({
      prompt: 'Сделай прямоугольник',
      ai: DEFAULT_AI_CONFIG,
      sendChat,
    });
    expect(res.steps).toBe(2);
    expect(useEditorStore.getState().scene.layers).toHaveLength(1);

    // taskStore: error after partial mutation preserves canUndo and reverts cleanly
    resetDocument({ name: 'TaskStore', width: 800, height: 600, dpi: 72 });
    const settings = useSettingsStore.getState().settings;
    useSettingsStore.setState({
      settings: {
        ...settings,
        ai: { ...settings.ai, provider: 'openai', openaiApiKey: 'sk-task' },
      },
    });
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        jsonResponse({
          choices: [
            {
              message: {
                content: '',
                tool_calls: [
                  {
                    id: 'tc_1',
                    type: 'function',
                    function: {
                      name: 'create_shape',
                      arguments: '{"preset":"rect","x":120,"y":120,"width":80,"height":80}',
                    },
                  },
                ],
              },
            },
          ],
        })
      )
      .mockResolvedValueOnce(jsonResponse({ error: { message: 'Boom' } }, 500));

    await useAiTaskStore.getState().start('Нарисуй и упади');
    expect(useAiTaskStore.getState().status).toBe('error');
    expect(useAiTaskStore.getState().canUndo).toBe(true);
    expect(useEditorStore.getState().scene.layers).toHaveLength(1);

    useAiTaskStore.getState().revertLastRun();
    expect(useEditorStore.getState().scene.layers).toHaveLength(0);
    expect(useAiTaskStore.getState().canUndo).toBe(false);

    // Manual edit after AI completes clears canUndo and blocks revertLastRun
    fetchSpy
      .mockResolvedValueOnce(
        jsonResponse({
          choices: [
            {
              message: {
                content: '',
                tool_calls: [
                  {
                    id: 'tc_2',
                    type: 'function',
                    function: {
                      name: 'create_shape',
                      arguments: '{"preset":"ellipse","x":150,"y":150,"width":60,"height":60}',
                    },
                  },
                ],
              },
            },
          ],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          choices: [{ message: { content: 'Готово' }, finish_reason: 'stop' }],
        })
      );

    await useAiTaskStore.getState().start('Круг');
    expect(useAiTaskStore.getState().canUndo).toBe(true);
    createShapeLayer({ preset: 'rect', x: 300, y: 300, width: 40, height: 40 });
    expect(useAiTaskStore.getState().canUndo).toBe(false);
    useAiTaskStore.getState().revertLastRun();
    expect(useEditorStore.getState().scene.layers).toHaveLength(2);

    // streamText separates across steps without duplicating separator on report_plan
    resetDocument();
    const encoder = new TextEncoder();
    const streamSeen: string[] = [];
    const unsub = useAiTaskStore.subscribe((st) => {
      if (st.streamText) streamSeen.push(st.streamText);
    });
    fetchSpy
      .mockResolvedValueOnce(
        new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(
                encoder.encode(
                  'data: {"choices":[{"delta":{"content":"Думаю..."}}]}\n\n'
                )
              );
              c.enqueue(
                encoder.encode(
                  'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"rp","function":{"name":"report_plan","arguments":"{\\"steps\\":2,\\"summary\\":\\"План\\"}"}},{"index":1,"id":"cs","function":{"name":"create_shape","arguments":"{\\"preset\\":\\"rect\\",\\"x\\":100,\\"y\\":100,\\"width\\":50,\\"height\\":50}"}}]}}]}\n\n'
                )
              );
              c.enqueue(encoder.encode('data: [DONE]\n\n'));
              c.close();
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          new ReadableStream({
            start(c) {
              c.enqueue(
                encoder.encode(
                  'data: {"choices":[{"delta":{"content":"Делаю дальше"}}]}\n\n'
                )
              );
              c.enqueue(encoder.encode('data: [DONE]\n\n'));
              c.close();
            },
          }),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
        )
      );

    await useAiTaskStore.getState().start('Поток');
    unsub();
    expect(streamSeen.at(-1)).toBe('Думаю...\n\nДелаю дальше');
  });

  it('validates registry tools, group geometry, active artboard, hidden groups in preflight/palette, and defaultFill isolation', () => {
    const shape = createShapeLayer({
      preset: 'rect',
      x: 100,
      y: 100,
      width: 80,
      height: 60,
      fill: '#da7756',
    });
    const txt = createTextLayer({
      content: 'Привет',
      x: 100,
      y: 100,
      fontSize: 32,
      fill: '#1c1b1a',
    });

    // recolor_palette strict types
    expect(
      executeTool('recolor_palette', {
        palette: ['#ffffff', '#000000'],
        includeBackground: 'false',
      }).ok
    ).toBe(false);
    expect(
      executeTool('recolor_palette', {
        palette: ['#ffffff', '#000000'],
        layerIds: shape.id,
      }).ok
    ).toBe(false);

    // set_clip_mask clears on null / "null" / "" / "none"
    for (const clearVal of [null, 'null', '', 'none']) {
      expect(
        executeTool('set_clip_mask', { maskLayerId: shape.id, targetLayerIds: [txt.id] }).ok
      ).toBe(true);
      expect(
        executeTool('set_clip_mask', { maskLayerId: clearVal, targetLayerIds: [txt.id] }).ok
      ).toBe(true);
      expect(
        useEditorStore.getState().scene.layers.find((l) => l.id === txt.id)?.clipMaskId
      ).toBeUndefined();
    }

    // update_layers clamps scaleX: 0 via safeScale and rejects fill: null on TextLayer
    expect(
      executeTool('update_layers', { layerIds: [shape.id], patch: { scaleX: 0 } }).ok
    ).toBe(true);
    const scaled = useEditorStore.getState().scene.layers.find((l) => l.id === shape.id)!;
    expect(scaled.scaleX).not.toBe(0);
    expect(
      executeTool('update_layers', { layerIds: [txt.id], patch: { fill: null } }).ok
    ).toBe(false);

    // get_layer_geometry returns world bbox reflecting parent group transform
    const grp = groupLayers([shape.id])!;
    updateLayers([grp.id], { x: grp.x + 250, y: grp.y + 120 });
    const geomRes = executeTool('get_layer_geometry', { layerIds: [shape.id] });
    expect(geomRes.ok).toBe(true);
    if (geomRes.ok) {
      const layers = geomRes.result.layers as Array<{
        bbox: { x: number; y: number };
        world: { x: number; y: number };
      }>;
      expect(Math.round(layers[0].bbox.x)).toBeGreaterThan(250);
      expect(Math.round(layers[0].world.x)).toBe(350);
    }

    // set_artboard returns active artboard #2 dimensions
    const ab2 = addArtboard({ width: 1200, height: 900, background: '#f5f2eb' });
    expect(useEditorStore.getState().activeArtboardId).toBe(ab2.id);
    const abRes = executeTool('set_artboard', { width: 1400, background: '#112233' });
    expect(abRes.ok).toBe(true);
    if (abRes.ok) {
      expect((abRes.result.artboard as { width: number; background: string }).width).toBe(
        1400
      );
      expect(
        (abRes.result.artboard as { width: number; background: string }).background
      ).toBe('#112233');
    }

    // Lock and missing ID checks for apply_palette, randomize_anchors, text_case, round_corners
    updateLayers([shape.id, txt.id], { locked: true });
    expect(executeTool('apply_palette', { layerIds: ['missing'], colors: ['#111111'] }).ok).toBe(false);
    expect(executeTool('apply_palette', { layerIds: [shape.id], colors: ['#111111'] }).ok).toBe(false);
    expect(executeTool('randomize_anchors', { layerIds: [shape.id], intensity: 5 }).ok).toBe(false);
    expect(executeTool('text_case', { layerIds: [txt.id], mode: 'upper' }).ok).toBe(false);
    expect(executeTool('round_corners', { layerIds: [shape.id], radius: 4 }).ok).toBe(false);

    // Preflight ignores hidden group children (both outside bounds and as text background)
    resetDocument({ name: 'HiddenGroup', width: 800, height: 600, dpi: 72, background: '#ffffff' });
    const hiddenOutside = createShapeLayer({
      preset: 'rect',
      x: -500,
      y: -500,
      width: 100,
      height: 100,
      fill: '#000000',
    });
    const hiddenBg = createShapeLayer({
      preset: 'rect',
      x: 400,
      y: 300,
      width: 500,
      height: 300,
      fill: '#111111',
    });
    const hiddenGroup = groupLayers([hiddenOutside.id, hiddenBg.id])!;
    updateLayers([hiddenGroup.id], { visible: false });
    createTextLayer({
      content: 'Тест',
      x: 400,
      y: 280,
      fontSize: 32,
      align: 'center',
      fill: '#111111',
    });
    const report = runPreflightCheck(useEditorStore.getState().scene);
    expect(report.issues).toHaveLength(0);

    // recolorSceneWithPalette ignores hidden group bg and preserves defaultFill
    useEditorStore.getState().setDefaultFill('#da7756');
    recolorSceneWithPalette(['#ffffff', '#111111']);
    expect(useEditorStore.getState().defaultFill).toBe('#da7756');
  });

});
