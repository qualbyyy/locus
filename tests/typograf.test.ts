import { describe, expect, it } from 'vitest';
import { applyRussianTypograf } from '../src/core/typograf';

describe('applyRussianTypograf', () => {
  it('converts straight quotes to Russian guillemets and handles nesting', () => {
    expect(applyRussianTypograf('Магазин "Весна"')).toBe('Магазин «Весна»');
    expect(applyRussianTypograf('ООО "Завод "Прогресс""')).toBe(
      'ООО «Завод „Прогресс“»'
    );
  });

  it('replaces spaced hyphens with nbsp + em-dash', () => {
    expect(applyRussianTypograf('Locus - векторный редактор')).toBe(
      'Locus\u00A0— векторный редактор'
    );
    expect(applyRussianTypograf('быстро -- и просто')).toBe(
      'быстро\u00A0— и\u00A0просто'
    );
  });

  it('adds non-breaking spaces after short Russian words', () => {
    expect(applyRussianTypograf('в доме и на улице')).toBe(
      'в\u00A0доме и\u00A0на\u00A0улице'
    );
  });

  it('replaces ellipsis, plus-minus, and multiplication between digits', () => {
    expect(applyRussianTypograf('Формат 90x50 мм, допуск +-2 мм...')).toBe(
      'Формат 90×50 мм, допуск ±2 мм…'
    );
  });

  it('returns empty string untouched', () => {
    expect(applyRussianTypograf('')).toBe('');
  });
});
