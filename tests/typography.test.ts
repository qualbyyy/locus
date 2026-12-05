import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { afterEach, describe, expect, it } from 'vitest';
import { createTextLayer, resetDocument } from '../src/core/commands';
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
  DEFAULT_SETTINGS,
  sanitizeSettings,
  useSettingsStore,
} from '../src/core/settings';
import { useEditorStore } from '../src/core/store';
import { applyThemeToDom } from '../src/core/themes';
import { FONT_PRESETS, getFontStacks } from '../src/core/typography';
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

  it('defaults AI to OpenAI and applies font settings to the DOM', () => {
    expect(DEFAULT_AI_CONFIG.provider).toBe('openai');

    const settings = sanitizeSettings({
      fontPreset: 'editorial',
      customFontFamily: '  My Font  ',
    });
    expect(settings.fontPreset).toBe('editorial');
    expect(settings.customFontFamily).toBe('My Font');
    expect(sanitizeSettings({ fontPreset: 'unknown' }).fontPreset).toBe(
      DEFAULT_SETTINGS.fontPreset
    );

    applyThemeToDom({
      themeId: 'paper',
      fontPreset: 'editorial',
      customFontFamily: null,
    });
    const root = document.documentElement;
    expect(root.dataset.fontPreset).toBe('editorial');
    expect(root.style.getPropertyValue('--font-ui')).toContain('Golos Text');
    expect(root.style.getPropertyValue('--font-display')).toContain(
      'Playfair Display'
    );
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
