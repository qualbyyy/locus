import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { getAllowedFontFamilies } from '../src/ai/tools/validation';
import {
  getSystemFontFamilies,
  hasItalicFont,
  setSystemFontsForTest,
} from '../src/core/fonts';
import { applyCachedThemeEarly, applyThemeToDom } from '../src/core/themes';

describe('system fonts and early theme startup', () => {
  afterEach(() => {
    setSystemFontsForTest([]);
    window.localStorage.clear();
  });

  it('registers system fonts, excludes builtins, and exposes italic + AI validation support', () => {
    setSystemFontsForTest([
      {
        id: 'sys_1',
        family: 'Inter',
        fileName: 'Inter-Regular.ttf',
        weight: 400,
        style: 'normal',
      },
      {
        id: 'sys_2',
        family: 'PT Serif',
        fileName: 'PTSerif-Regular.ttf',
        weight: 400,
        style: 'normal',
      },
      {
        id: 'sys_3',
        family: 'PT Serif',
        fileName: 'PTSerif-Italic.ttf',
        weight: 400,
        style: 'italic',
      },
      {
        id: 'sys_4',
        family: 'Arial',
        fileName: 'arial.ttf',
        weight: 400,
        style: 'normal',
      },
    ]);

    expect(getSystemFontFamilies()).toEqual(['Arial', 'PT Serif']);
    expect(hasItalicFont('PT Serif')).toBe(true);
    expect(hasItalicFont('Arial')).toBe(false);
    expect(getAllowedFontFamilies()).toContain('PT Serif');
    expect(getAllowedFontFamilies()).toContain('Arial');
  });

  it('keeps obsidian monochrome semantic tokens in index.css with @theme inline aliases and no legacy blue #0070e7', () => {
    const css = readFileSync(path.resolve(__dirname, '../src/index.css'), 'utf8');
    expect(css).not.toContain('#0070e7');
    expect(css).toContain('@theme inline');
    expect(css).toContain('--accent-primary: #f4f4f6;');
    expect(css).toContain('--bg-chrome: #131316;');
    expect(css).toContain('--font-mono: "JetBrains Mono", ui-monospace, monospace;');
  });

  it('restores cached theme synchronously via applyCachedThemeEarly', () => {
    applyThemeToDom({ themeId: 'studio', uiScale: 110 });
    document.documentElement.dataset.theme = 'obsidian';
    document.documentElement.style.setProperty('--accent-primary', '#000000');

    applyCachedThemeEarly();

    expect(document.documentElement.dataset.theme).toBe('studio');
    expect(document.documentElement.style.getPropertyValue('--accent-primary')).toBe('#18181b');
    expect(document.documentElement.style.getPropertyValue('--ui-scale')).toBe('1.100');
  });

  it('exposes only real font weights and preserves custom weights without squashing', async () => {
    const { getAvailableFontFaces, normalizeFontWeight } = await import('../src/core/fonts');
    expect(normalizeFontWeight(350)).toBe(350);
    expect(normalizeFontWeight(600)).toBe(600);
    expect(normalizeFontWeight(900)).toBe(900);

    const lytkinFaces = getAvailableFontFaces('Lytkin');
    expect(lytkinFaces.map((f) => `${f.weight}:${f.style}`)).toEqual([
      '400:normal',
      '500:normal',
      '600:normal',
      '700:normal',
    ]);

    const manropeFaces = getAvailableFontFaces('Manrope');
    expect(manropeFaces.map((f) => `${f.weight}:${f.style}`)).toEqual([
      '400:normal',
      '700:normal',
    ]);
  });
});
