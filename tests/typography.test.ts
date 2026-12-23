import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { afterEach, describe, expect, it } from 'vitest';
import {
  clearTextSpanStyle,
  createShapeLayer,
  createTextLayer,
  createTextOnPathFromShape,
  detachTextFromPath,
  resetDocument,
  undoCommand,
  updateLayers,
  updateTextSpanStyle,
} from '../src/core/commands';
import {
  applyTextSpanPatch,
  adjustSpansForTextEdit,
  reconcileTextareaEdit,
  sourceOffset,
  resolveRangeTextStyle,
  sliceTextIntoStyledRuns,
} from '../src/core/textSpans';
import {
  clearProjectFonts,
  getFontUrl,
  getProjectFontBytes,
  getProjectFonts,
  hasItalicFont,
  loadFontBytes,
  primeFontBytesCache,
  registerProjectFontFromBytes,
  resolveEffectiveFontStyle,
} from '../src/core/fonts';
import {
  DEFAULT_AI_CONFIG,
  sanitizeSettings,
  useSettingsStore,
} from '../src/core/settings';
import { useEditorStore } from '../src/core/store';
import type { TextLayer } from '../src/core/types';
import { applyThemeToDom } from '../src/core/themes';
import {
  FONT_PRESETS,
  generatePlaceholderText,
  getFontStacks,
} from '../src/core/typography';
import { convertTextLayerToOutlines } from '../src/engine/textOutlines';
import { buildLocusArchive, parseLocusArchive } from '../src/export/projectFile';
import { sceneToAiBytes } from '../src/export/toAi';
import { sceneToSvg } from '../src/export/toSvg';

describe('UI typography presets', () => {
  it('offers designer presets without monospace families', () => {
    expect(FONT_PRESETS.length).toBeGreaterThanOrEqual(4);
    const ids = new Set(FONT_PRESETS.map((preset) => preset.id));
    expect(ids.size).toBe(FONT_PRESETS.length);
    for (const preset of FONT_PRESETS) {
      expect(preset.ui).not.toMatch(/mono/i);
      expect(preset.display).not.toMatch(/mono/i);
    }
  });

  it('builds font stacks for presets and a custom family', () => {
    expect(getFontStacks('lytkin', null).ui).toContain('Lytkin');
    expect(getFontStacks('paper', null).ui).toContain('Golos Text');
    expect(getFontStacks('editorial', null).display).toContain('Playfair Display');
    expect(getFontStacks('custom', 'My Font').ui).toContain('"My Font"');
    expect(getFontStacks('custom', null).ui).toContain('Locus Custom');
  });

  it('defaults AI to OpenAI and applies studio theme tokens to the DOM', () => {
    expect(DEFAULT_AI_CONFIG.provider).toBe('openai');

    applyThemeToDom({
      themeId: 'paper',
    });
    const root = document.documentElement;
    expect(root.dataset.theme).toBe('studio');
    expect(root.style.getPropertyValue('--canvas-selection')).toBe('#0284c7');
  });

  it('toggles interface animations through settings', () => {
    const store = useSettingsStore.getState();
    expect(sanitizeSettings({}).animationsEnabled).toBe(true);
    store.updateSettings({ animationsEnabled: false });
    expect(document.documentElement.dataset.motion).toBe('off');
    store.updateSettings({ animationsEnabled: true });
    expect(document.documentElement.dataset.motion).toBe('on');
  });
});

function loadDiskFont(relPath: string): Uint8Array {
  return new Uint8Array(readFileSync(resolve(process.cwd(), relPath)));
}

describe('Honest Italic font support', () => {
  afterEach(() => {
    clearProjectFonts();
  });

  it('reports italic availability accurately for built-in families and resolves font URLs/bytes without faux-italic', async () => {
    expect(hasItalicFont('Inter')).toBe(true);
    expect(hasItalicFont('Playfair Display')).toBe(true);
    expect(hasItalicFont('JetBrains Mono')).toBe(true);
    expect(hasItalicFont('Manrope')).toBe(false);
    expect(hasItalicFont('Golos Text')).toBe(false);
    expect(hasItalicFont('Unbounded')).toBe(false);

    expect(resolveEffectiveFontStyle('Inter', 'italic')).toBe('italic');
    expect(resolveEffectiveFontStyle('Manrope', 'italic')).toBe('normal');

    expect(getFontUrl('Inter', 400, 'italic')).toBe('/fonts/Inter-Italic.ttf');
    expect(getFontUrl('Inter', 700, 'italic')).toBe('/fonts/Inter-BoldItalic.ttf');
    expect(getFontUrl('Manrope', 400, 'italic')).toBe('/fonts/Manrope-Regular.ttf');

    const interRegular = loadDiskFont('public/fonts/Inter-Regular.ttf');
    const interItalic = loadDiskFont('public/fonts/Inter-Italic.ttf');
    const manropeRegular = loadDiskFont('public/fonts/Manrope-Regular.ttf');
    primeFontBytesCache('Inter', 400, interRegular, 'normal');
    primeFontBytesCache('Inter', 400, interItalic, 'italic');
    primeFontBytesCache('Manrope', 400, manropeRegular, 'normal');

    expect(await loadFontBytes('Inter', 400, 'italic')).toBe(interItalic);
    expect(await loadFontBytes('Inter', 400, 'normal')).toBe(interRegular);
    expect(await loadFontBytes('Manrope', 400, 'italic')).toBe(manropeRegular);
  });

  it('keeps custom Regular and Italic project fonts separate and round-trips through .locus', async () => {
    resetDocument({ name: 'Italic Roundtrip', width: 800, height: 600 });

    const interRegular = loadDiskFont('public/fonts/Inter-Regular.ttf');
    const interItalic = loadDiskFont('public/fonts/Inter-Italic.ttf');

    await registerProjectFontFromBytes({
      bytes: interRegular,
      fileName: 'CustomSerif-Regular.ttf',
      family: 'CustomSerif',
    });
    await registerProjectFontFromBytes({
      bytes: interItalic,
      fileName: 'CustomSerif-Italic.ttf',
      family: 'CustomSerif',
    });

    const fonts = getProjectFonts();
    expect(fonts).toHaveLength(2);
    expect(hasItalicFont('CustomSerif')).toBe(true);
    expect(getProjectFontBytes('CustomSerif', 400, 'normal')?.style).toBe('normal');
    expect(getProjectFontBytes('CustomSerif', 400, 'italic')?.style).toBe('italic');

    createTextLayer({
      x: 100,
      y: 100,
      content: 'Курсив',
      fontFamily: 'CustomSerif',
      fontStyle: 'italic',
    });

    const archive = await buildLocusArchive(useEditorStore.getState().scene);
    const parsed = await parseLocusArchive(archive);
    expect(parsed.fonts).toHaveLength(2);
    expect(parsed.fonts.map((f) => f.style).sort()).toEqual(['italic', 'normal']);
  });

  it('threads fontStyle into SVG, PDF embedding, and vector outlines', async () => {
    const interRegular = loadDiskFont('public/fonts/Inter-Regular.ttf');
    const interItalic = loadDiskFont('public/fonts/Inter-Italic.ttf');
    const manropeRegular = loadDiskFont('public/fonts/Manrope-Regular.ttf');
    primeFontBytesCache('Inter', 400, interRegular, 'normal');
    primeFontBytesCache('Inter', 400, interItalic, 'italic');
    primeFontBytesCache('Manrope', 400, manropeRegular, 'normal');

    resetDocument({ name: 'Italic Export', width: 800, height: 600 });
    const uprightLayer = createTextLayer({
      x: 80,
      y: 100,
      content: 'Привет',
      fontFamily: 'Inter',
      fontWeight: 400,
      fontStyle: 'normal',
    });
    const italicLayer = createTextLayer({
      x: 80,
      y: 220,
      content: 'Привет',
      fontFamily: 'Inter',
      fontWeight: 400,
      fontStyle: 'italic',
    });
    createTextLayer({
      x: 80,
      y: 340,
      content: 'Без курсива',
      fontFamily: 'Manrope',
      fontWeight: 400,
      fontStyle: 'italic',
    });

    const svg = await sceneToSvg(useEditorStore.getState().scene);
    expect(svg).toContain('font-style="italic"');
    const italicCount = (svg.match(/font-style="italic"/g) ?? []).length;
    expect(italicCount).toBe(1);

    const pdfBytes = await sceneToAiBytes(useEditorStore.getState().scene, {
      colorSpace: 'rgb',
      outlineText: false,
    });
    const loadedPdf = await PDFDocument.load(pdfBytes);
    const fontEntries = loadedPdf.context
      .enumerateIndirectObjects()
      .filter(([, obj]) => obj.toString().includes('/Type /FontDescriptor'));
    expect(fontEntries.length).toBeGreaterThanOrEqual(3);

    const uprightOutlines = await convertTextLayerToOutlines(uprightLayer);
    const italicOutlines = await convertTextLayerToOutlines(italicLayer);
    expect(uprightOutlines).not.toBeNull();
    expect(italicOutlines).not.toBeNull();
    expect(JSON.stringify(italicOutlines!.subpaths)).not.toBe(
      JSON.stringify(uprightOutlines!.subpaths)
    );
  });
});

describe('Placeholder text and text-on-path detach', () => {
  it('generates non-empty Russian editorial placeholder text ending with punctuation', () => {
    const text = generatePlaceholderText(480, 320, 20, 1.4);
    expect(text.trim().length).toBeGreaterThan(0);
    expect(text).toMatch(/[А-Яа-яЁё]/);
    expect(text).toMatch(/[.!?…]$/);
  });

  it('produces longer placeholder text for larger boxes', () => {
    const small = generatePlaceholderText(200, 100, 16, 1.4);
    const wider = generatePlaceholderText(600, 100, 16, 1.4);
    const taller = generatePlaceholderText(200, 600, 16, 1.4);
    const large = generatePlaceholderText(600, 600, 16, 1.4);
    expect(wider.length).toBeGreaterThan(small.length);
    expect(taller.length).toBeGreaterThan(small.length);
    expect(large.length).toBeGreaterThan(small.length);
  });

  it('returns a valid short phrase for tiny boxes', () => {
    const tiny = generatePlaceholderText(10, 5, 24, 1.2);
    expect(tiny).toMatch(/[А-Яа-яЁё]/);
    expect(tiny).toMatch(/[.!?…]$/);
    expect(tiny.length).toBeLessThanOrEqual(20);
  });

  it('keeps detached centered text-on-path near the host path horizontal center', () => {
    resetDocument({ name: 'Detach Test', width: 800, height: 800 });
    const host = createShapeLayer({
      preset: 'ellipse',
      x: 400,
      y: 400,
      width: 240,
      height: 240,
      fill: null,
      stroke: { color: '#1c1b1a', width: 2 },
    });
    const onPath = createTextOnPathFromShape(host.id, {
      content: 'AROUND CIRCLE',
      fontSize: 24,
      baselineOffset: 16,
      arc: 'top',
    })!;
    expect(onPath.pathId).toBe(host.id);

    const detached = detachTextFromPath(onPath.id);
    expect(detached).not.toBeNull();
    expect(detached!.pathId).toBeUndefined();
    expect(Math.abs(detached!.x - host.x)).toBeLessThanOrEqual(30);
    expect(detached!.x).toBeGreaterThan(host.x - 120 + 60);
  });
});

describe('Per-selection rich text styling (TextLayer.spans)', () => {
  it('snaps edits to graphemes, merges identical styles and keeps legacy families', () => {
    const base = createTextLayer({ x: 0, y: 0, content: 'a👩‍💻ßz' });
    const legacy = { ...base, spans: [{ start: 0, end: 1, fontFamily: 'Inter' }] };
    const patch = { underline: true, textTransform: 'uppercase' as const, fontFamily: 'Unbounded' };
    const first = applyTextSpanPatch(legacy, 2, 4, patch);
    const next = applyTextSpanPatch(first, 6, 7, patch);
    expect(next.spans).toEqual([legacy.spans[0], { start: 1, end: 7, underline: true, textTransform: 'uppercase' }]);
    expect(applyTextSpanPatch(next, 1, 7, { underline: false }).spans![1].underline).toBeUndefined();
    expect(adjustSpansForTextEdit(next.spans, next.content, 'a👨‍💻ßz')![1].end).toBe(7);
  });

  it('maps textarea offsets without rewriting CRLF and edits the correct repeated substring', () => {
    const text = 'а\r\n人人人';
    expect(sourceOffset(text, 2)).toBe(3);
    expect(reconcileTextareaEdit(text, 'а\n人人', 2)).toBe('а\r\n人人');
    expect(adjustSpansForTextEdit([{ start: 4, end: 5, underline: true }], text, 'а\r\n人人', 3))
      .toEqual([{ start: 3, end: 4, underline: true }]);
  });

  it('keeps source spans in the archive but clips SVG and exports styled PDF paths', async () => {
    resetDocument();
    primeFontBytesCache('Inter', 400, loadDiskFont('public/fonts/Inter-Regular.ttf'));
    const layer = createTextLayer({ x: 10, y: 5, content: 'Straße\r\nскрыто',
      fontSize: 24, boxWidth: 220, boxHeight: 30 });
    updateTextSpanStyle(layer.id, 4, 5, { textTransform: 'uppercase', underline: true, fill: '#ff0000' });
    const scene = useEditorStore.getState().scene;
    const svg = await sceneToSvg(scene, { embedLocusProject: false });
    expect(svg).toContain('>SS</tspan>');
    expect(svg).toContain('<clipPath');
    expect(svg).not.toContain('скрыто');
    const { scene: loaded } = await parseLocusArchive(await buildLocusArchive(scene));
    expect(loaded.layers[0]).toMatchObject({ content: layer.content, boxHeight: 30,
      spans: [{ start: 4, end: 5, textTransform: 'uppercase', underline: true }] });
    const ai = await sceneToAiBytes(scene);
    expect((await PDFDocument.load(ai)).getPageCount()).toBe(1);
  });

  it('styles individual substring color/fontSize/weight, adjusts indices on text edit, exports <tspan> to SVG, and undoes in 1 step', async () => {
    resetDocument({ name: 'Spans Test', width: 800, height: 600 });
    const layer = createTextLayer({
      x: 100,
      y: 120,
      content: 'Привет мир сегодня',
      fontFamily: 'Inter',
      fontSize: 32,
      fontWeight: 400,
      fill: '#1c1b1a',
    });

    // Style just "мир" (indices 7..10) with red color, larger fontSize, and Bold 700
    const styled = updateTextSpanStyle(layer.id, 7, 10, {
      fill: '#ef4444',
      fontSize: 52,
      fontWeight: 700,
    });
    expect(styled).not.toBeNull();
    expect(styled!.spans).toHaveLength(1);
    expect(styled!.spans![0]).toMatchObject({
      start: 7,
      end: 10,
      fill: '#ef4444',
      fontSize: 52,
      fontWeight: 700,
    });

    // Resolve style for selected range vs unstyled prefix
    const midStyle = resolveRangeTextStyle(styled!, 7, 10);
    expect(midStyle.fill).toBe('#ef4444');
    expect(midStyle.fontSize).toBe(52);
    expect(midStyle.fontWeight).toBe(700);
    expect(midStyle.hasCustomStyle).toBe(true);

    const runs = sliceTextIntoStyledRuns(styled!, styled!.content, 0);
    expect(runs.map((r) => r.text)).toEqual(['Привет ', 'мир', ' сегодня']);
    expect(runs[0].fontSize).toBe(32);
    expect(runs[1].fontSize).toBe(52);
    expect(runs[1].fill).toBe('#ef4444');

    // SVG export emits styled <tspan>
    const svg = await sceneToSvg(useEditorStore.getState().scene);
    expect(svg).toContain('<tspan');
    expect(svg).toContain('font-size="52"');
    expect(svg).toContain('font-weight="700"');

    // Editing content shifts span offsets automatically
    updateLayers([layer.id], { content: 'Эй! Привет мир сегодня' });
    const afterEdit = useEditorStore
      .getState()
      .scene.layers.find((l) => l.id === layer.id) as TextLayer;
    expect(afterEdit.spans).toHaveLength(1);
    expect(afterEdit.content.slice(afterEdit.spans![0].start, afterEdit.spans![0].end)).toBe('мир');

    // Pure diff helper handles deletion inside styled text cleanly
    const shrunk = adjustSpansForTextEdit(afterEdit.spans, afterEdit.content, 'Эй! Привет  сегодня');
    expect(shrunk).toBeUndefined();

    // Clear span style & undo
    undoCommand(); // revert content edit
    const cleared = clearTextSpanStyle(layer.id, 7, 10);
    expect(cleared!.spans).toBeUndefined();
    undoCommand(); // restore span
    const restored = useEditorStore
      .getState()
      .scene.layers.find((l) => l.id === layer.id) as TextLayer;
    expect(restored.spans).toHaveLength(1);
  });
});
