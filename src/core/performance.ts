export type PerformanceMode = 'auto' | 'quality' | 'balanced' | 'potato';
export type ResolvedPerformanceTier = 'quality' | 'balanced' | 'potato';

export interface HardwareHints {
  cores?: number;
  ramGb?: number;
}

export interface PerformanceConfig {
  mode: PerformanceMode;
  tier: ResolvedPerformanceTier;
  maxDpr: number;
  effectMaxDim: number;
  effectCacheMaxBytes: number;
  effectCacheMaxEntries: number;
  dragLodLayerThreshold: number;
  dragLodAnchorThreshold: number;
  suppressDragShadows: boolean;
  disableBackdropAndMotion: boolean;
  autosaveDebounceMs: number;
}

export const PERFORMANCE_MODE_ORDER: readonly PerformanceMode[] = [
  'auto',
  'potato',
  'balanced',
  'quality',
];

export const PERFORMANCE_MODE_LABELS: Record<PerformanceMode, string> = {
  auto: 'Авто',
  potato: 'Картошка',
  balanced: 'Баланс',
  quality: 'Качество',
};

export const PERFORMANCE_TIER_LABELS: Record<ResolvedPerformanceTier, string> = {
  potato: 'Картошка',
  balanced: 'Баланс',
  quality: 'Качество',
};

export function normalizePerformanceMode(raw: unknown): PerformanceMode {
  if (raw === 'quality' || raw === 'balanced' || raw === 'potato' || raw === 'auto') {
    return raw;
  }
  return 'auto';
}

export function detectHardwareHints(): HardwareHints {
  if (typeof navigator === 'undefined') return {};
  const nav = navigator as Navigator & { deviceMemory?: unknown };
  const cores =
    typeof nav.hardwareConcurrency === 'number' &&
    Number.isFinite(nav.hardwareConcurrency) &&
    nav.hardwareConcurrency > 0
      ? nav.hardwareConcurrency
      : undefined;
  const ramGb =
    typeof nav.deviceMemory === 'number' &&
    Number.isFinite(nav.deviceMemory) &&
    nav.deviceMemory > 0
      ? nav.deviceMemory
      : undefined;
  return { cores, ramGb };
}

export function resolveAutoPerformanceTier(
  hints: HardwareHints = detectHardwareHints()
): ResolvedPerformanceTier {
  if (
    (hints.ramGb !== undefined && hints.ramGb <= 4) ||
    (hints.cores !== undefined && hints.cores <= 2)
  ) {
    return 'potato';
  }
  if (hints.cores !== undefined && hints.cores <= 4) {
    return 'balanced';
  }
  return 'quality';
}

const TIER_PRESETS: Record<
  ResolvedPerformanceTier,
  Omit<PerformanceConfig, 'mode' | 'tier'>
> = {
  quality: {
    maxDpr: 3,
    effectMaxDim: 2048,
    effectCacheMaxBytes: 64 * 1024 * 1024,
    effectCacheMaxEntries: 64,
    dragLodLayerThreshold: Number.POSITIVE_INFINITY,
    dragLodAnchorThreshold: Number.POSITIVE_INFINITY,
    suppressDragShadows: false,
    disableBackdropAndMotion: false,
    autosaveDebounceMs: 3000,
  },
  balanced: {
    maxDpr: 1.5,
    effectMaxDim: 1024,
    effectCacheMaxBytes: 32 * 1024 * 1024,
    effectCacheMaxEntries: 40,
    dragLodLayerThreshold: 16,
    dragLodAnchorThreshold: 800,
    suppressDragShadows: true,
    disableBackdropAndMotion: false,
    autosaveDebounceMs: 4500,
  },
  potato: {
    maxDpr: 1,
    effectMaxDim: 512,
    effectCacheMaxBytes: 16 * 1024 * 1024,
    effectCacheMaxEntries: 24,
    dragLodLayerThreshold: 8,
    dragLodAnchorThreshold: 400,
    suppressDragShadows: true,
    disableBackdropAndMotion: true,
    autosaveDebounceMs: 6000,
  },
};

export function resolvePerformanceConfig(
  mode: PerformanceMode,
  hints?: HardwareHints
): PerformanceConfig {
  const normalized = normalizePerformanceMode(mode);
  const tier: ResolvedPerformanceTier =
    normalized === 'auto' ? resolveAutoPerformanceTier(hints) : normalized;
  return {
    mode: normalized,
    tier,
    ...TIER_PRESETS[tier],
  };
}

export function getEffectiveCanvasDpr(
  config: Pick<PerformanceConfig, 'maxDpr'>
): number {
  const nativeDpr =
    typeof window !== 'undefined' &&
    typeof window.devicePixelRatio === 'number' &&
    window.devicePixelRatio > 0
      ? window.devicePixelRatio
      : 1;
  return Math.min(nativeDpr, config.maxDpr);
}
