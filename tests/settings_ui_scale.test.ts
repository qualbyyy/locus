// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import {
  normalizeUiScale,
  sanitizeSettings,
  UI_SCALE_DEFAULT,
  UI_SCALE_MAX,
  UI_SCALE_MIN,
  uiScaleToTier,
} from '../src/core/settings';
import { Slider } from '../src/ui/controls';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('uiScale slider and legacy migration', () => {
  it('migrates legacy string presets to numeric percentages', () => {
    expect(normalizeUiScale('compact')).toBe(90);
    expect(normalizeUiScale('normal')).toBe(100);
    expect(normalizeUiScale('large')).toBe(112);
  });

  it('keeps 100% as the exact symmetric midpoint of UI scale bounds', () => {
    expect((UI_SCALE_MIN + UI_SCALE_MAX) / 2).toBe(UI_SCALE_DEFAULT);
    expect(UI_SCALE_MIN).toBe(80);
    expect(UI_SCALE_MAX).toBe(120);
  });

  it('clamps numeric values to 80..120 and falls back to 100 for invalid input', () => {
    expect(normalizeUiScale(50)).toBe(80);
    expect(normalizeUiScale(200)).toBe(120);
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

  it('uses rem-based thumb geometry and auto-generates intermediate tick dots', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      act(() => {
        root.render(
          createElement(Slider, {
            value: 100,
            min: 80,
            max: 120,
            step: 5,
            size: 'md',
            onChange: () => {},
            ariaLabel: 'UI scale',
          })
        );
      });
      const dots = container.querySelectorAll('span[aria-hidden="true"]');
      expect(dots.length).toBe(9);
      const html = container.innerHTML;
      expect(html).toContain('0.625rem');
      expect(html).toContain('calc(50% + 0rem)');
      expect(html).not.toContain('20px');

      act(() => {
        root.render(
          createElement(Slider, {
            value: 50,
            min: 0,
            max: 100,
            step: 1,
            size: 'sm',
            onChange: () => {},
            ariaLabel: 'Opacity',
          })
        );
      });
      const continuousDots = container.querySelectorAll('span[aria-hidden="true"]');
      expect(continuousDots.length).toBe(5);
    } finally {
      act(() => root.unmount());
      container.remove();
    }
  });
});
