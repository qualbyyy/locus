import { beforeEach, describe, expect, it } from 'vitest';
import { buildSceneContext } from '../src/ai/context';
import { runAiCommand } from '../src/ai/executor';
import {
  contrastRatio,
  extractPaletteFromRgba,
  recolorSceneWithPalette,
} from '../src/ai/palette';
import { runPreflightCheck } from '../src/ai/preflight';
import { createSendChat } from '../src/ai/providers';
import { TOOL_DEFINITIONS, executeTool, TOOL_LABELS } from '../src/ai/registry';
import { useAiTaskStore } from '../src/ai/taskStore';
import { normalizeBaseUrl, normalizeOllamaBaseUrl } from '../src/core/aiModels';
import {
  createShapeLayer,
  createTextLayer,
  groupLayers,
  resetDocument,
  undoCommand,
  updateLayers,
} from '../src/core/commands';
import { DEFAULT_RUNTIME_POLICY, useRuntimePolicyStore } from '../src/core/runtimePolicy';
import { DEFAULT_AI_CONFIG, useSettingsStore } from '../src/core/settings';
import { useEditorStore } from '../src/core/store';
import { createDefaultScene, type PathLayer, type Scene, type TextLayer } from '../src/core/types';

function makeBox(id: string, x: number, y: number): PathLayer {
  return {
    id,
    name: id,
    type: 'path',
    visible: true,
    locked: false,
    x,
    y,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    fillRule: 'nonzero',
    fill: '#da7756',
    stroke: null,
    subpaths: [
      {
        closed: true,
        anchors: [
          { x: -10, y: -10, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: 10, y: -10, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: 10, y: 10, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
          { x: -10, y: 10, handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 }, smooth: false },
        ],
      },
    ],
  };
}

describe('26.12.3 Phase 3: New AI Tools & Scene Context', () => {
  it('supports new effects in set_effects tool', () => {
    const layer = makeBox('fx_ai', 50, 50);
    useEditorStore.setState({ scene: { ...createDefaultScene(), layers: [layer] }, selectedIds: [layer.id] });

    const res = executeTool('set_effects', {
      layerIds: [layer.id],
      distort: { kind: 'scribble', angle: 30, spacing: 6, variation: 25, seed: 2 },
      liveTransform: { copies: 3, moveX: 20, moveY: 0, scaleX: 90, scaleY: 90, rotate: 10 },
      innerGlow: { color: '#ffffff', opacity: 0.5, blur: 8, source: 'edge' },
      feather: { radius: 4 },
      grain: { intensity: 20, size: 2, monochrome: true },
      posterize: { levels: 4 },
      duotone: { shadowColor: '#111827', highlightColor: '#da7756', intensity: 0.8 },
    });
    expect(res.ok).toBe(true);
    const updated = useEditorStore.getState().scene.layers[0];
    expect(updated.effects?.distort?.kind).toBe('scribble');
    expect(updated.effects?.liveTransform?.copies).toBe(3);
    expect(updated.effects?.duotone?.highlightColor).toBe('#da7756');
    expect(updated.effects?.posterize?.levels).toBe(4);
  });

  it('registers Russian labels and executes tidy_up_layers, manage_snapshots, and set_view_mode', () => {
    expect(TOOL_LABELS.tidy_up_layers).toBeTruthy();
    expect(TOOL_LABELS.manage_snapshots).toBeTruthy();
    expect(TOOL_LABELS.set_view_mode).toBeTruthy();
    expect(TOOL_LABELS.extract_image_palette).toBeTruthy();

    const scene: Scene = {
      ...createDefaultScene(),
      layers: [makeBox('b1', 20, 20), makeBox('b2', 70, 30), makeBox('b3', 130, 10)],
    };
    useEditorStore.setState({ scene, selectedIds: ['b1', 'b2', 'b3'], trimView: false });

    const tidyRes = executeTool('tidy_up_layers', { gap: 12 });
    expect(tidyRes.ok).toBe(true);
    const lAfter = useEditorStore.getState().scene.layers;
    expect(lAfter[1].x - lAfter[0].x).toBe(32); // width 20 + gap 12

    const snapCreate = executeTool('manage_snapshots', { action: 'create', name: 'До правок' });
    expect(snapCreate.ok).toBe(true);
    const ctx = buildSceneContext(useEditorStore.getState().scene, []);
    expect(ctx.snapshots?.length).toBe(1);
    expect(ctx.snapshots?.[0].name).toBe('До правок');

    const snapList = executeTool('manage_snapshots', { action: 'list' });
    expect(snapList.ok).toBe(true);

    const viewRes = executeTool('set_view_mode', { trimView: true });
    expect(viewRes.ok).toBe(true);
    expect(useEditorStore.getState().trimView).toBe(true);
  });
});

function makePaletteRgba(
  blocks: Array<{ hex: [number, number, number]; pixels: number }>
): { rgba: Uint8ClampedArray; width: number; height: number } {
  const total = blocks.reduce((acc, b) => acc + b.pixels, 0);
  const rgba = new Uint8ClampedArray(total * 4);
  let idx = 0;
  for (const b of blocks) {
    for (let i = 0; i < b.pixels; i += 1) {
      rgba[idx * 4] = b.hex[0];
      rgba[idx * 4 + 1] = b.hex[1];
      rgba[idx * 4 + 2] = b.hex[2];
      rgba[idx * 4 + 3] = 255;
      idx += 1;
    }
  }
  return { rgba, width: total, height: 1 };
}

describe('Section 4 Roadmap AI Assistant', () => {
  beforeEach(() => {
    resetDocument({
      name: 'Poster',
      width: 800,
      height: 600,
      dpi: 72,
      background: '#ffffff',
    });
  });

  it('1. Extracts dominant palette colors from RGBA reference image', () => {
    const { rgba, width, height } = makePaletteRgba([
      { hex: [218, 119, 86], pixels: 120 }, // #da7756
      { hex: [30, 41, 59], pixels: 80 }, // #1e293b
      { hex: [248, 250, 252], pixels: 60 }, // #f8fafc
    ]);
    const extracted = extractPaletteFromRgba(rgba, width, height, 3);
    const hexes = extracted.map((c) => c.hex);
    expect(hexes).toContain('#da7756');
    expect(hexes).toContain('#1e293b');
    expect(hexes).toContain('#f8fafc');
    expect(extracted[0].hex).toBe('#da7756');
  });

  it('2. Smart palette recolor updates layers + background with WCAG text contrast protection and atomic undo', () => {
    const card = createShapeLayer({
      preset: 'rect',
      x: 400,
      y: 300,
      width: 300,
      height: 200,
      fill: '#cccccc',
      stroke: { color: '#333333', width: 2 },
    });
    const heading = createTextLayer({
      content: 'Заголовок',
      x: 400,
      y: 260,
      fontSize: 32,
      fill: '#222222',
    });

    const result = recolorSceneWithPalette(['#1e293b', '#f8fafc', '#f59e0b'], {
      includeBackground: true,
      preserveContrast: true,
    });
    expect(result.updatedLayers).toBe(2);
    expect(result.updatedBackground).toBe(true);

    const stateAfter = useEditorStore.getState();
    const updatedCard = stateAfter.scene.layers[0] as PathLayer;
    const updatedText = stateAfter.scene.layers[1] as TextLayer;
    expect(typeof updatedCard.fill).toBe('string');
    const underFill = String(updatedCard.fill);
    const textFill = String(updatedText.fill);
    expect(contrastRatio(textFill, underFill)).toBeGreaterThanOrEqual(4.5);

    undoCommand();
    const stateReverted = useEditorStore.getState();
    expect(stateReverted.scene.background).toBe('#ffffff');
    expect((stateReverted.scene.layers.find((l) => l.id === card.id) as PathLayer).fill).toBe('#cccccc');
    expect((stateReverted.scene.layers.find((l) => l.id === heading.id) as TextLayer).fill).toBe('#222222');
  });

  it('3. Preflight check flags low contrast, small 300 DPI type, out-of-artboard layers, and passes clean layouts', () => {
    resetDocument({
      name: 'Print Flyer',
      width: 800,
      height: 600,
      dpi: 300,
      background: '#ffffff',
    });

    // Out of bounds layer
    const outside = createShapeLayer({
      preset: 'rect',
      x: -300,
      y: -300,
      width: 100,
      height: 100,
      fill: '#da7756',
      stroke: null,
    });
    // Low contrast + tiny print font (~4.8 pt at 300 DPI = 20 px)
    const tinyLowContrast = createTextLayer({
      content: 'Мелкий светлый текст',
      x: 200,
      y: 200,
      fontSize: 20,
      fill: '#f1f5f9',
    });

    const badReport = runPreflightCheck(useEditorStore.getState().scene);
    expect(badReport.issues.some((i) => i.category === 'bounds' && i.layerId === outside.id && i.severity === 'error')).toBe(true);
    expect(badReport.issues.some((i) => i.category === 'typography' && i.layerId === tinyLowContrast.id)).toBe(true);
    expect(badReport.issues.some((i) => i.category === 'contrast' && i.layerId === tinyLowContrast.id)).toBe(true);

    // Clean layout -> 0 issues
    resetDocument({
      name: 'Clean Print',
      width: 800,
      height: 600,
      dpi: 300,
      background: '#ffffff',
    });
    createShapeLayer({
      preset: 'rect',
      x: 400,
      y: 300,
      width: 400,
      height: 300,
      fill: '#f8fafc',
      stroke: null,
    });
    createTextLayer({
      content: 'Заголовок',
      x: 400,
      y: 280,
      fontSize: 48, // ~11.5 pt at 300 dpi
      align: 'center',
      fill: '#0f172a',
    });

    const cleanReport = runPreflightCheck(useEditorStore.getState().scene);
    expect(cleanReport.issues).toHaveLength(0);
  });

  it('4. AI tool registry exposes recolor_palette and preflight_check', () => {
    createShapeLayer({
      preset: 'rect',
      x: 400,
      y: 300,
      width: 200,
      height: 200,
      fill: '#334155',
    });
    createTextLayer({
      content: 'HI',
      x: 400,
      y: 280,
      fontSize: 36,
      fill: '#475569',
    });

    const preflightBefore = executeTool('preflight_check', {});
    expect(preflightBefore.ok).toBe(true);
    if (preflightBefore.ok) {
      expect(Number(preflightBefore.result.issueCount)).toBeGreaterThan(0);
    }

    const recolored = executeTool('recolor_palette', {
      palette: ['#ffffff', '#0f172a', '#e11d48'],
      includeBackground: true,
      preserveContrast: true,
    });
    expect(recolored.ok).toBe(true);
  });
});

describe('Bugfix 26.12.11: AI safety guards and parsing resilience', () => {
  beforeEach(() => {
    resetDocument({
      name: 'Safety',
      width: 800,
      height: 600,
      dpi: 72,
      background: '#ffffff',
    });
    useAiTaskStore.getState().reset();
    useSettingsStore.getState().resetSettings();
    useRuntimePolicyStore.setState({
      policy: { ...DEFAULT_RUNTIME_POLICY },
      loaded: false,
    });
  });

  it('blocks AI tools from modifying, unlocking, deleting, or styling locked layers and locked-group children', () => {
    const locked = createShapeLayer({
      preset: 'rect',
      x: 200,
      y: 200,
      width: 100,
      height: 80,
      fill: '#da7756',
    });
    const unlocked = createShapeLayer({
      preset: 'rect',
      x: 400,
      y: 200,
      width: 60,
      height: 60,
      fill: '#1e293b',
    });
    const text = createTextLayer({
      content: 'Locked',
      x: 200,
      y: 300,
      fontSize: 24,
      fill: '#111111',
    });
    updateLayers([locked.id, text.id], { locked: true });

    expect(
      executeTool('update_layers', { layerIds: [locked.id], patch: { opacity: 0.4 } }).ok
    ).toBe(false);
    expect(
      executeTool('update_layers', { layerIds: [locked.id], patch: { locked: false } }).ok
    ).toBe(false);
    expect(useEditorStore.getState().scene.layers.find((l) => l.id === locked.id)?.locked).toBe(
      true
    );
    expect(executeTool('delete_layers', { layerIds: [locked.id] }).ok).toBe(false);
    expect(executeTool('set_effects', { layerIds: [locked.id], clear: true }).ok).toBe(false);
    expect(
      executeTool('set_gradient', {
        layerIds: [locked.id],
        stops: [
          { offset: 0, color: '#ffffff' },
          { offset: 1, color: '#000000' },
        ],
      }).ok
    ).toBe(false);
    expect(
      executeTool('set_clip_mask', {
        maskLayerId: unlocked.id,
        targetLayerIds: [locked.id],
      }).ok
    ).toBe(false);

    const mixed = executeTool('update_layers', {
      layerIds: [locked.id, unlocked.id],
      patch: { opacity: 0.5 },
    });
    expect(mixed.ok).toBe(true);
    if (mixed.ok) {
      expect(mixed.result.layerIds).toEqual([unlocked.id]);
      expect(mixed.result.skippedLayerIds).toEqual([locked.id]);
    }

    const child = createShapeLayer({
      preset: 'rect',
      x: 300,
      y: 300,
      width: 40,
      height: 40,
      fill: '#0ea5e9',
    });
    const group = groupLayers([child.id])!;
    updateLayers([group.id], { locked: true });
    expect(
      executeTool('update_layers', { layerIds: [child.id], patch: { fill: '#ff0000' } }).ok
    ).toBe(false);
    expect(executeTool('delete_layers', { layerIds: [group.id] }).ok).toBe(false);
  });

  it('blocks AI start/execution when disabled by runtime policy or settings lock', async () => {
    useRuntimePolicyStore.setState({
      policy: { ...DEFAULT_RUNTIME_POLICY, classroomMode: true, aiEnabled: false },
      loaded: true,
    });
    const sendChat = async () => ({ text: 'не должно вызваться', toolCalls: [] });
    await expect(
      runAiCommand({ prompt: 'Тест', ai: DEFAULT_AI_CONFIG, sendChat })
    ).rejects.toThrow(/отключён/);
    await useAiTaskStore.getState().start('Тест');
    expect(useAiTaskStore.getState().status).toBe('error');
    expect(useAiTaskStore.getState().error).toMatch(/отключён/);

    useRuntimePolicyStore.setState({
      policy: { ...DEFAULT_RUNTIME_POLICY, aiEnabled: true, classroomMode: false },
      loaded: true,
    });
    const settings = useSettingsStore.getState().settings;
    useSettingsStore.setState({ settings: { ...settings, hideAi: true } });
    await expect(
      runAiCommand({ prompt: 'Тест', ai: DEFAULT_AI_CONFIG, sendChat })
    ).rejects.toThrow(/отключён/);
  });

  it('validates provider base URLs and allows only https or loopback http', () => {
    const fallback = 'https://api.openai.com/v1';
    expect(normalizeBaseUrl(' https://api.deepseek.com/v1/ ', fallback)).toBe(
      'https://api.deepseek.com/v1'
    );
    expect(normalizeBaseUrl('http://localhost:1234/v1', fallback)).toBe(
      'http://localhost:1234/v1'
    );
    expect(normalizeBaseUrl('http://127.0.0.1:11434', fallback)).toBe(
      'http://127.0.0.1:11434'
    );
    expect(normalizeBaseUrl('http://[::1]:11434/v1', fallback)).toBe(
      'http://[::1]:11434/v1'
    );
    expect(normalizeBaseUrl('http://evil.example/v1', fallback)).toBe(fallback);
    expect(normalizeBaseUrl('https://user:pass@api.example.com/v1', fallback)).toBe(fallback);
    expect(normalizeBaseUrl('file:///etc/passwd', fallback)).toBe(fallback);
    expect(normalizeBaseUrl('javascript:alert(1)', fallback)).toBe(fallback);
    expect(normalizeBaseUrl('not a url', fallback)).toBe(fallback);
    expect(normalizeOllamaBaseUrl('http://[::1]:11434/v1/')).toBe('http://[::1]:11434');
  });

  it('treats a single malformed tool-call JSON as a tool error without failing the whole step', async () => {
    const ai = {
      ...DEFAULT_AI_CONFIG,
      provider: 'openai' as const,
      openaiApiKey: 'sk-test',
    };
    const sendOnce = createSendChat(ai, async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '',
                tool_calls: [
                  {
                    id: 'bad_1',
                    type: 'function',
                    function: { name: 'create_shape', arguments: '{"preset":' },
                  },
                  {
                    id: 'ok_1',
                    type: 'function',
                    function: {
                      name: 'create_shape',
                      arguments:
                        '{"preset":"rect","x":100,"y":100,"width":40,"height":40}',
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const reply = await sendOnce({
      system: 's',
      messages: [{ role: 'user', text: 'Тест' }],
      tools: TOOL_DEFINITIONS,
    });
    expect(reply.toolCalls).toHaveLength(2);

    let step = 0;
    const res = await runAiCommand({
      prompt: 'Тест',
      ai,
      sendChat: async () => {
        step += 1;
        return step === 1
          ? reply
          : { text: 'Готово', toolCalls: [] };
      },
    });
    expect(res.toolCalls).toHaveLength(2);
    expect(res.toolCalls[0].ok).toBe(false);
    expect(res.toolCalls[0].error).toContain('некорректные аргументы');
    expect(res.toolCalls[1].ok).toBe(true);
    expect(useEditorStore.getState().scene.layers).toHaveLength(1);
  });
});
