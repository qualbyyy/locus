import { describe, expect, it } from 'vitest';
import {
  normalizeUiScale,
  sanitizeSettings,
  uiScaleToTier,
} from '../src/core/settings';

describe('uiScale slider and legacy migration', () => {
  it('migrates legacy string presets to numeric percentages', () => {
    expect(normalizeUiScale('compact')).toBe(90);
    expect(normalizeUiScale('normal')).toBe(100);
    expect(normalizeUiScale('large')).toBe(112);
  });

  it('clamps numeric values to 85..125 and falls back to 100 for invalid input', () => {
    expect(normalizeUiScale(50)).toBe(85);
    expect(normalizeUiScale(200)).toBe(125);
    expect(normalizeUiScale(105)).toBe(105);
    expect(normalizeUiScale(undefined)).toBe(100);
    expect(normalizeUiScale(Number.NaN)).toBe(100);
  });

  it('maps numeric scale to toolbar tiers cleanly', () => {
    expect(uiScaleToTier(85)).toBe('compact');
    expect(uiScaleToTier(92)).toBe('compact');
    expect(uiScaleToTier(100)).toBe('normal');
    expect(uiScaleToTier(108)).toBe('large');
    expect(uiScaleToTier(125)).toBe('large');
  });

  it('sanitizes persisted settings with numeric or legacy uiScale', () => {
    expect(sanitizeSettings({ uiScale: 'compact' }).uiScale).toBe(90);
    expect(sanitizeSettings({ uiScale: 115 }).uiScale).toBe(115);
  });
});
