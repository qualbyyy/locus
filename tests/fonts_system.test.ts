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

  it('keeps obsidian monochrome tokens in index.css @theme without legacy blue #0070e7', () => {
    const css = readFileSync(path.resolve(__dirname, '../src/index.css'), 'utf8');
    expect(css).not.toContain('#0070e7');
    expect(css).toContain('--color-paper-accent: #f4f4f6;');
    expect(css).toContain('--color-paper-bg: #131316;');
  });

  it('restores cached theme synchronously via applyCachedThemeEarly', () => {
    applyThemeToDom({ themeId: 'studio', uiScale: 110 });
    document.documentElement.dataset.theme = 'obsidian';
    document.documentElement.style.setProperty('--color-paper-accent', '#000000');

    applyCachedThemeEarly();

    expect(document.documentElement.dataset.theme).toBe('studio');
    expect(document.documentElement.style.getPropertyValue('--color-paper-accent')).toBe('#18181b');
    expect(document.documentElement.style.getPropertyValue('--ui-scale')).toBe('1.100');
  });
});
