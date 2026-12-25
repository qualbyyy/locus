import { create } from 'zustand';
import {
  readAppConfigText,
  removeAppConfigFile,
  writeAppConfigText,
} from '../platform/io';
import { getAsset } from './assets';
import { flattenLayers } from './layerTree';
import { useCanvasBackdropStore } from './canvasBackdrop';
import { clamp } from './math';
import {
  normalizePerformanceMode,
  resolvePerformanceConfig,
  type PerformanceMode,
} from './performance';
import { setRasterEffectCacheLimits } from '../engine/effects/rasterEffectCache';
import { setUndoLimit } from './store';
import {
  applyThemeToDom,
  isValidHexColor,
  normalizeThemeId,
  normalizeUiScale,
  UI_SCALE_DEFAULT,
  UI_SCALE_MAX,
  UI_SCALE_MIN,
  UI_SCALE_STEP,
  uiScaleToTier,
  type ThemeId,
  type UiScale,
} from './themes';
import type { AIConfig, AIProviderType, Scene } from './types';
import {
  DEFAULT_TUTORIAL_PROGRESS,
  sanitizeTutorialProgress,
  type TutorialProgress,
} from '../tutorial/progress';

export const SETTINGS_FILE_PATH = 'settings.json';
export const AUTOSAVE_DRAFT_PATH = 'autosave-draft.json';

export {
  normalizeUiScale,
  UI_SCALE_DEFAULT,
  UI_SCALE_MAX,
  UI_SCALE_MIN,
  UI_SCALE_STEP,
  uiScaleToTier,
  type UiScale,
};
export type PanelArrangement = 'standard' | 'swapped';
export type ToolbarPosition = 'left' | 'right' | 'floating';
export type ToolbarOrientation = 'vertical' | 'horizontal';

export interface AppSettings {
  version: 1;
  themeId: ThemeId;
  customCanvasBg: string | null;
  uiScale: UiScale;
  panelArrangement: PanelArrangement;
  toolbarPosition: ToolbarPosition;
  toolbarFloatingPos: { x: number; y: number };
  toolbarFloatingOrientation: ToolbarOrientation;
  layersWidth: number | null;
  inspectorWidth: number | null;
  animationsEnabled: boolean;
  showGrid: boolean;
  gridSize: number;
  gridOpacity: number;
  showRulers: boolean;
  showGuides: boolean;
  showPrintMarks: boolean;
  showHoverPreview: boolean;
  areaTextPlaceholder: boolean;
  snapToGuides: boolean;
  snapToGrid: boolean;
  snapToObjects: boolean;
  snapToArtboard: boolean;
  snapThreshold: number;
  undoLimit: number;
  nudgeStep: number;
  nudgeShiftStep: number;
  autosaveEnabled: boolean;
  autosaveIntervalSec: number;
  wheelZoomSpeed: number;
  performanceMode: PerformanceMode;
  showPerfStats: boolean;
  onlineIconsEnabled: boolean;
  hideAi: boolean;
  aiLockHash: string | null;
  customShortcuts: Record<string, string>;
  tutorial: TutorialProgress;
  ai: AIConfig;
}

export const DEFAULT_AI_CONFIG: AIConfig = {
  provider: 'openai',
  geminiApiKey: '',
  geminiModel: 'gemini-4-hydrogen',
  anthropicApiKey: '',
  anthropicModel: 'claude-haiku-5-5',
  ollamaBaseUrl: 'http://localhost:11434',
  ollamaModel: 'qwen3.8',
  openaiBaseUrl: 'https://api.openai.com/v1',
  openaiApiKey: '',
  openaiModel: 'gpt-6-luna',
};

export const DEFAULT_SETTINGS: AppSettings = {
  version: 1,
  themeId: 'obsidian',
  customCanvasBg: null,
  uiScale: UI_SCALE_DEFAULT,
  panelArrangement: 'standard',
  toolbarPosition: 'left',
  toolbarFloatingPos: { x: 16, y: 76 },
  toolbarFloatingOrientation: 'vertical',
  layersWidth: null,
  inspectorWidth: null,
  animationsEnabled: true,
  showGrid: false,
  gridSize: 16,
  gridOpacity: 0.16,
  showRulers: false,
  showGuides: true,
  showPrintMarks: true,
  showHoverPreview: true,
  areaTextPlaceholder: true,
  snapToGuides: true,
  snapToGrid: false,
  snapToObjects: true,
  snapToArtboard: true,
  snapThreshold: 6,
  undoLimit: 100,
  nudgeStep: 1,
  nudgeShiftStep: 10,
  autosaveEnabled: true,
  autosaveIntervalSec: 45,
  wheelZoomSpeed: 1,
  performanceMode: 'auto',
  showPerfStats: false,
  onlineIconsEnabled: true,
  hideAi: false,
  aiLockHash: null,
  customShortcuts: {},
  tutorial: { ...DEFAULT_TUTORIAL_PROGRESS },
  ai: { ...DEFAULT_AI_CONFIG },
};

function readFinite(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? clamp(value, min, max)
    : fallback;
}

function readBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function readString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

export function sanitizeSettings(raw: unknown): AppSettings {
  const src =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const themeId: ThemeId =
    typeof src.themeId === 'string'
      ? normalizeThemeId(src.themeId)
      : DEFAULT_SETTINGS.themeId;

  const customCanvasBg =
    typeof src.customCanvasBg === 'string' && isValidHexColor(src.customCanvasBg)
      ? src.customCanvasBg
      : null;

  const uiScale: UiScale = normalizeUiScale(src.uiScale);
  const panelArrangement: PanelArrangement =
    src.panelArrangement === 'swapped' || src.panelArrangement === 'right-stack'
      ? 'swapped'
      : 'standard';
  const toolbarPosition: ToolbarPosition =
    src.toolbarPosition === 'left' ||
    src.toolbarPosition === 'right' ||
    src.toolbarPosition === 'floating'
      ? src.toolbarPosition
      : src.toolbarSide === 'right'
        ? 'right'
        : 'left';
  const rawFloatingPos =
    src.toolbarFloatingPos && typeof src.toolbarFloatingPos === 'object'
      ? (src.toolbarFloatingPos as Record<string, unknown>)
      : {};
  const toolbarFloatingPos = {
    x: Math.round(
      readFinite(rawFloatingPos.x, DEFAULT_SETTINGS.toolbarFloatingPos.x, 0, 4000)
    ),
    y: Math.round(
      readFinite(rawFloatingPos.y, DEFAULT_SETTINGS.toolbarFloatingPos.y, 0, 4000)
    ),
  };
  const toolbarFloatingOrientation: ToolbarOrientation =
    src.toolbarFloatingOrientation === 'horizontal' ? 'horizontal' : 'vertical';
  const aiLockHash =
    typeof src.aiLockHash === 'string' && /^[0-9a-f]{64}$/.test(src.aiLockHash)
      ? src.aiLockHash
      : null;
  const layersWidth =
    typeof src.layersWidth === 'number' && Number.isFinite(src.layersWidth)
      ? Math.round(clamp(src.layersWidth, 200, 380))
      : null;
  const inspectorWidth =
    typeof src.inspectorWidth === 'number' && Number.isFinite(src.inspectorWidth)
      ? Math.round(clamp(src.inspectorWidth, 240, 440))
      : null;

  const customShortcuts: Record<string, string> = {};
  if (src.customShortcuts && typeof src.customShortcuts === 'object') {
    for (const [k, v] of Object.entries(
      src.customShortcuts as Record<string, unknown>
    )) {
      if (typeof v === 'string' && v.trim().length > 0) {
        customShortcuts[k] = v.trim();
      }
    }
  }

  const tutorial = sanitizeTutorialProgress(src.tutorial);

  const rawAi =
    src.ai && typeof src.ai === 'object'
      ? (src.ai as Record<string, unknown>)
      : {};
  const validProviders = new Set<AIProviderType>([
    'gemini',
    'anthropic',
    'ollama',
    'openai',
  ]);
  const provider: AIProviderType =
    typeof rawAi.provider === 'string' &&
    validProviders.has(rawAi.provider as AIProviderType)
      ? (rawAi.provider as AIProviderType)
      : DEFAULT_AI_CONFIG.provider;

  return {
    version: 1,
    themeId,
    customCanvasBg,
    uiScale,
    panelArrangement,
    toolbarPosition,
    toolbarFloatingPos,
    toolbarFloatingOrientation,
    layersWidth,
    inspectorWidth,
    animationsEnabled: readBool(
      src.animationsEnabled,
      DEFAULT_SETTINGS.animationsEnabled
    ),
    showGrid: readBool(src.showGrid, DEFAULT_SETTINGS.showGrid),
    gridSize: Math.round(readFinite(src.gridSize, DEFAULT_SETTINGS.gridSize, 4, 128)),
    gridOpacity: Number(
      readFinite(src.gridOpacity, DEFAULT_SETTINGS.gridOpacity, 0.05, 0.6).toFixed(2)
    ),
    showRulers: readBool(src.showRulers, DEFAULT_SETTINGS.showRulers),
    showGuides: readBool(src.showGuides, DEFAULT_SETTINGS.showGuides),
    showPrintMarks: readBool(src.showPrintMarks, DEFAULT_SETTINGS.showPrintMarks),
    showHoverPreview: readBool(
      src.showHoverPreview,
      DEFAULT_SETTINGS.showHoverPreview
    ),
    areaTextPlaceholder:
      typeof src.areaTextPlaceholder === 'boolean'
        ? src.areaTextPlaceholder
        : DEFAULT_SETTINGS.areaTextPlaceholder,
    snapToGuides: readBool(src.snapToGuides, DEFAULT_SETTINGS.snapToGuides),
    snapToGrid: readBool(src.snapToGrid, DEFAULT_SETTINGS.snapToGrid),
    snapToObjects: readBool(src.snapToObjects, DEFAULT_SETTINGS.snapToObjects),
    snapToArtboard: readBool(src.snapToArtboard, DEFAULT_SETTINGS.snapToArtboard),
    snapThreshold: Math.round(
      readFinite(src.snapThreshold, DEFAULT_SETTINGS.snapThreshold, 2, 20)
    ),
    undoLimit: Math.round(
      readFinite(src.undoLimit, DEFAULT_SETTINGS.undoLimit, 20, 300)
    ),
    nudgeStep: Number(
      readFinite(src.nudgeStep, DEFAULT_SETTINGS.nudgeStep, 1, 50).toFixed(1)
    ),
    nudgeShiftStep: Math.round(
      readFinite(src.nudgeShiftStep, DEFAULT_SETTINGS.nudgeShiftStep, 2, 100)
    ),
    autosaveEnabled: readBool(src.autosaveEnabled, DEFAULT_SETTINGS.autosaveEnabled),
    autosaveIntervalSec: Math.round(
      readFinite(
        src.autosaveIntervalSec,
        DEFAULT_SETTINGS.autosaveIntervalSec,
        15,
        300
      )
    ),
    wheelZoomSpeed: Number(
      readFinite(src.wheelZoomSpeed, DEFAULT_SETTINGS.wheelZoomSpeed, 0.5, 2.5).toFixed(
        2
      )
    ),
    performanceMode: normalizePerformanceMode(src.performanceMode),
    showPerfStats: readBool(src.showPerfStats, DEFAULT_SETTINGS.showPerfStats),
    onlineIconsEnabled: readBool(
      src.onlineIconsEnabled,
      DEFAULT_SETTINGS.onlineIconsEnabled
    ),
    hideAi: aiLockHash ? true : readBool(src.hideAi, DEFAULT_SETTINGS.hideAi),
    aiLockHash,
    customShortcuts,
    tutorial,
    ai: {
      provider,
      geminiApiKey: readString(rawAi.geminiApiKey, DEFAULT_AI_CONFIG.geminiApiKey),
      geminiModel:
        readString(rawAi.geminiModel, DEFAULT_AI_CONFIG.geminiModel).trim() ||
        DEFAULT_AI_CONFIG.geminiModel,
      anthropicApiKey: readString(
        rawAi.anthropicApiKey,
        DEFAULT_AI_CONFIG.anthropicApiKey
      ),
      anthropicModel:
        readString(rawAi.anthropicModel, DEFAULT_AI_CONFIG.anthropicModel).trim() ||
        DEFAULT_AI_CONFIG.anthropicModel,
      ollamaBaseUrl:
        readString(rawAi.ollamaBaseUrl, DEFAULT_AI_CONFIG.ollamaBaseUrl).trim() ||
        DEFAULT_AI_CONFIG.ollamaBaseUrl,
      ollamaModel:
        readString(rawAi.ollamaModel, DEFAULT_AI_CONFIG.ollamaModel).trim() ||
        DEFAULT_AI_CONFIG.ollamaModel,
      openaiBaseUrl:
        readString(rawAi.openaiBaseUrl, DEFAULT_AI_CONFIG.openaiBaseUrl).trim() ||
        DEFAULT_AI_CONFIG.openaiBaseUrl,
      openaiApiKey: readString(rawAi.openaiApiKey, DEFAULT_AI_CONFIG.openaiApiKey),
      openaiModel:
        readString(rawAi.openaiModel, DEFAULT_AI_CONFIG.openaiModel).trim() ||
        DEFAULT_AI_CONFIG.openaiModel,
    },
  };
}

function applyRuntimeSideEffects(settings: AppSettings): void {
  applyThemeToDom({
    themeId: settings.themeId,
    customCanvasBg: settings.customCanvasBg,
    uiScale: settings.uiScale,
  });
  const perf = resolvePerformanceConfig(settings.performanceMode);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.perf = perf.tier;
    document.documentElement.dataset.motion =
      !settings.animationsEnabled || perf.disableBackdropAndMotion ? 'off' : 'on';
  }
  setRasterEffectCacheLimits(perf.effectCacheMaxBytes, perf.effectCacheMaxEntries);
  setUndoLimit(settings.undoLimit);
}

let persistQueue: Promise<void> = Promise.resolve();
let pendingPersistCount = 0;

function persistSettingsAsync(settings: AppSettings): void {
  const payload = JSON.stringify(settings, null, 2);
  pendingPersistCount += 1;
  persistQueue = persistQueue
    .catch(() => {})
    .then(() => writeAppConfigText(SETTINGS_FILE_PATH, payload))
    .catch(() => {})
    .finally(() => {
      pendingPersistCount = Math.max(0, pendingPersistCount - 1);
    });
}

export type SettingsPatch = Partial<Omit<AppSettings, 'ai'>> & {
  ai?: Partial<AIConfig>;
};

export interface SettingsStoreState {
  settings: AppSettings;
  loaded: boolean;
  tutorialTouchedBeforeLoad: boolean;
  lastAutosaveAt: number | null;
  loadSettings: () => Promise<AppSettings>;
  updateSettings: (patch: SettingsPatch) => AppSettings;
  setShortcutOverride: (actionId: string, combo: string | null) => void;
  resetShortcuts: () => void;
  resetSettings: () => AppSettings;
}

let inFlightLoadPromise: Promise<AppSettings> | null = null;
const dirtyKeysBeforeLoad = new Set<string>();

export const useSettingsStore = create<SettingsStoreState>((set, get) => ({
  settings: sanitizeSettings(DEFAULT_SETTINGS),
  loaded: false,
  tutorialTouchedBeforeLoad: false,
  lastAutosaveAt: null,

  loadSettings: async () => {
    if (inFlightLoadPromise) {
      return inFlightLoadPromise;
    }
    inFlightLoadPromise = (async () => {
      let parsed: unknown = null;
      try {
        if (pendingPersistCount > 0) {
          await persistQueue;
        }
        const text = await readAppConfigText(SETTINGS_FILE_PATH);
        if (text) {
          parsed = JSON.parse(text) as unknown;
        }
      } catch {
        parsed = null;
      }
      const currentSettings = get().settings;
      const loadedSanitized = sanitizeSettings(parsed);
      const next: AppSettings = { ...loadedSanitized };
      const hadPendingChanges =
        dirtyKeysBeforeLoad.size > 0 || get().tutorialTouchedBeforeLoad;
      for (const key of dirtyKeysBeforeLoad) {
        if (key === 'ai') {
          next.ai = currentSettings.ai;
        } else {
          (next as unknown as Record<string, unknown>)[key] = (
            currentSettings as unknown as Record<string, unknown>
          )[key];
        }
      }
      if (get().tutorialTouchedBeforeLoad) {
        next.tutorial = currentSettings.tutorial;
      }
      dirtyKeysBeforeLoad.clear();
      set({ settings: next, loaded: true, tutorialTouchedBeforeLoad: false });
      applyRuntimeSideEffects(next);
      if (hadPendingChanges) {
        persistSettingsAsync(next);
      }
      void useCanvasBackdropStore.getState().load();
      return next;
    })();
    try {
      return await inFlightLoadPromise;
    } finally {
      inFlightLoadPromise = null;
    }
  },

  updateSettings: (patch) => {
    const current = get().settings;
    const isLoaded = get().loaded;
    if (!isLoaded) {
      for (const k of Object.keys(patch)) {
        dirtyKeysBeforeLoad.add(k);
      }
    }
    const merged = {
      ...current,
      ...patch,
      ai: patch.ai ? { ...current.ai, ...patch.ai } : current.ai,
    };
    const next = sanitizeSettings(merged);
    if (!isLoaded) {
      set(
        patch.tutorial !== undefined
          ? { settings: next, tutorialTouchedBeforeLoad: true }
          : { settings: next }
      );
      applyRuntimeSideEffects(next);
      return next;
    }
    if (patch.tutorial !== undefined) {
      set({ settings: next, loaded: true, tutorialTouchedBeforeLoad: true });
    } else {
      set({ settings: next, loaded: true });
    }
    applyRuntimeSideEffects(next);
    persistSettingsAsync(next);
    return next;
  },

  setShortcutOverride: (actionId, combo) => {
    const nextShortcuts = { ...get().settings.customShortcuts };
    if (!combo) {
      delete nextShortcuts[actionId];
    } else {
      nextShortcuts[actionId] = combo;
    }
    get().updateSettings({ customShortcuts: nextShortcuts });
  },

  resetShortcuts: () => {
    get().updateSettings({ customShortcuts: {} });
  },

  resetSettings: () => {
    const current = get().settings;
    const preservedTutorial = current.tutorial;
    const preservedAiLockHash = current.aiLockHash;
    const next = sanitizeSettings({
      ...DEFAULT_SETTINGS,
      tutorial: preservedTutorial,
      aiLockHash: preservedAiLockHash,
      hideAi: preservedAiLockHash ? true : DEFAULT_SETTINGS.hideAi,
    });
    set({ settings: next, loaded: true, tutorialTouchedBeforeLoad: true });
    applyRuntimeSideEffects(next);
    persistSettingsAsync(next);
    return next;
  },
}));

export async function saveSceneDraft(scene: Scene): Promise<number | null> {
  const savedAt = Date.now();
  try {
    await writeAppConfigText(
      AUTOSAVE_DRAFT_PATH,
      JSON.stringify({ savedAt, scene })
    );
    useSettingsStore.setState({ lastAutosaveAt: savedAt });
    return savedAt;
  } catch {
    return null;
  }
}

export async function loadSceneDraft(): Promise<{
  savedAt: number;
  scene: Scene;
  hasMissingAssets?: boolean;
} | null> {
  try {
    const text = await readAppConfigText(AUTOSAVE_DRAFT_PATH);
    if (!text) return null;
    const parsed = JSON.parse(text) as { savedAt?: unknown; scene?: unknown };
    if (
      !parsed ||
      typeof parsed.savedAt !== 'number' ||
      !parsed.scene ||
      typeof parsed.scene !== 'object'
    ) {
      return null;
    }
    const scene = parsed.scene as Partial<Scene>;
    if (
      scene.version !== 1 ||
      typeof scene.width !== 'number' ||
      typeof scene.height !== 'number' ||
      !Array.isArray(scene.layers)
    ) {
      return null;
    }
    const typedScene = scene as Scene;
    const hasMissingAssets = flattenLayers(typedScene.layers).some(
      (l) => l.type === 'image' && !getAsset(l.assetId)
    );
    return {
      savedAt: parsed.savedAt,
      scene: typedScene,
      ...(hasMissingAssets ? { hasMissingAssets } : {}),
    };
  } catch {
    return null;
  }
}

export async function clearSceneDraft(): Promise<void> {
  await removeAppConfigFile(AUTOSAVE_DRAFT_PATH);
  useSettingsStore.setState({ lastAutosaveAt: null });
}
