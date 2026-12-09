import { describe, expect, it } from 'vitest';
import { hashAiLockPassword, verifyAiLockPassword } from '../src/core/aiLock';
import { getActiveArtboard } from '../src/core/artboards';
import { DEFAULT_RUNTIME_POLICY, isAiDisabled } from '../src/core/runtimePolicy';
import { sanitizeSettings, useSettingsStore } from '../src/core/settings';
import { createDefaultScene, type Scene, type TextLayer } from '../src/core/types';
import {
  ALL_CRITERION_KINDS,
  evaluateCriterion,
  getCriterionGuidance,
} from '../src/education/taskEvaluator';

function makeText(overrides: Partial<TextLayer> = {}): TextLayer {
  return {
    id: 'txt_1',
    type: 'text',
    name: 'Заголовок',
    visible: true,
    locked: false,
    x: 200,
    y: 200,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    blendMode: 'normal',
    content: 'Locus',
    fontFamily: 'Inter',
    fontSize: 36,
    fontWeight: 700,
    align: 'center',
    lineHeight: 1.2,
    letterSpacing: 0,
    fill: '#111111',
    ...overrides,
  };
}

function makeScene(overrides: Partial<Scene> = {}): Scene {
  return {
    ...createDefaultScene(),
    dpi: 300,
    print: {
      colorMode: 'cmyk',
      bleedMm: 3,
      safeMarginMm: 5,
    },
    ...overrides,
  };
}

describe('Stage 4: Practicum criteria, hints and AI password lock', () => {
  it('evaluates safe_margin against minimum mm and text intrusion', () => {
    const crit = {
      id: 'c_safe',
      title: 'Охранная зона от 3 мм',
      kind: 'safe_margin' as const,
      params: { minSafeMarginMm: 3 },
    };

    const noMarginScene = makeScene({
      print: { colorMode: 'cmyk', bleedMm: 3, safeMarginMm: 0 },
    });
    expect(evaluateCriterion(crit, noMarginScene).passed).toBe(false);

    // Text near left edge (x=5 px on 1063 px wide artboard at 300 dpi -> < 5 mm)
    const edgeTextScene = makeScene({
      layers: [makeText({ x: 5, y: 200 })],
    });
    expect(evaluateCriterion(crit, edgeTextScene).passed).toBe(false);

    // Text safely centered inside artboard
    const base = makeScene();
    const ab = getActiveArtboard(base);
    const safeScene = makeScene({
      layers: [makeText({ x: ab.x + ab.width / 2, y: ab.y + ab.height / 2 })],
    });
    expect(evaluateCriterion(crit, safeScene).passed).toBe(true);
  });

  it('evaluates min_text_size in points at 300 DPI and passes when no text exists', () => {
    const crit = {
      id: 'c_text',
      title: 'Кегль от 8 pt',
      kind: 'min_text_size' as const,
      params: { minFontPt: 8 },
    };

    expect(evaluateCriterion(crit, makeScene({ layers: [] })).passed).toBe(true);

    // At 300 DPI, 20 px = 4.8 pt (< 8 pt)
    const smallScene = makeScene({ layers: [makeText({ fontSize: 20 })] });
    expect(evaluateCriterion(crit, smallScene).passed).toBe(false);

    // At 300 DPI, 40 px = 9.6 pt (>= 8 pt)
    const okScene = makeScene({ layers: [makeText({ fontSize: 40 })] });
    expect(evaluateCriterion(crit, okScene).passed).toBe(true);
  });

  it('provides human-readable Russian guidance and action targets for all 13 criteria', () => {
    expect(ALL_CRITERION_KINDS).toHaveLength(13);
    for (const kind of ALL_CRITERION_KINDS) {
      const guidance = getCriterionGuidance({ id: `id_${kind}`, title: kind, kind });
      expect(guidance.hint.length).toBeGreaterThan(15);
      expect(guidance.actionLabel.length).toBeGreaterThan(5);
      expect(['doc_setup', 'preflight', 'inspector', 'layers']).toContain(
        guidance.actionTarget
      );
    }

    const custom = getCriterionGuidance({
      id: 'custom',
      title: 'Custom',
      kind: 'min_dpi',
      hint: 'Своя подсказка преподавателя',
      actionTarget: 'preflight',
    });
    expect(custom.hint).toBe('Своя подсказка преподавателя');
    expect(custom.actionTarget).toBe('preflight');
  });

  it('hashes/verifies AI lock password and preserves lock across settings reset', async () => {
    const hash = await hashAiLockPassword('class-2026');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await verifyAiLockPassword('class-2026', hash)).toBe(true);
    expect(await verifyAiLockPassword('wrong-pass', hash)).toBe(false);
    expect(await verifyAiLockPassword('class-2026', null)).toBe(false);

    expect(isAiDisabled(DEFAULT_RUNTIME_POLICY, false, hash)).toBe(true);

    const sanitized = sanitizeSettings({ aiLockHash: hash, hideAi: false });
    expect(sanitized.aiLockHash).toBe(hash);
    expect(sanitized.hideAi).toBe(true);

    useSettingsStore.getState().updateSettings({ aiLockHash: hash, hideAi: true });
    const afterReset = useSettingsStore.getState().resetSettings();
    expect(afterReset.aiLockHash).toBe(hash);
    expect(afterReset.hideAi).toBe(true);

    useSettingsStore.getState().updateSettings({ aiLockHash: null, hideAi: false });
  });
});
