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
import { setUndoLimit } from './store';
import {
  applyThemeToDom,
  getThemePreset,
  isValidHexColor,
  THEME_PRESETS,
  type ThemeId,
} from './themes';
import {
  FONT_PRESET_IDS,
  useCustomFontStore,
  type FontPresetId,
} from './typography';
import type { AIConfig, AIProviderType, Scene } from './types';
import {
  DEFAULT_TUTORIAL_PROGRESS,
  sanitizeTutorialProgress,
  type TutorialProgress,
} from '../tutorial/progress';

export const SETTINGS_FILE_PATH = 'settings.json';
export const AUTOSAVE_DRAFT_PATH = 'autosave-draft.json';

export type UiScale = 'compact' | 'normal' | 'large';
export type WorkspaceLayout = 'dock' | 'island' | 'free';
export type PanelArrangement = 'standard' | 'swapped' | 'right-stack' | 'left-stack';
export type ToolbarPosition = 'left' | 'right' | 'bottom' | 'floating';
export type ToolbarOrientation = 'vertical' | 'horizontal';

export interface AppSettings {
  version: 1;
  themeId: ThemeId;
  accentColor: string;
  customCanvasBg: string | null;
  fontPreset: FontPresetId;
  customFontFamily: string;
  uiScale: UiScale;
  workspaceLayout: WorkspaceLayout;
  panelArrangement: PanelArrangement;
  toolbarPosition: ToolbarPosition;
  toolbarFloatingPos: { x: number; y: number };
  toolbarFloatingOrientation: ToolbarOrientation;
  layersFloatingPos: { x: number; y: number };
  layersFloatingHeight: number | null;
  inspectorFloatingPos: { x: number; y: number };
  inspectorFloatingHeight: number | null;
  layersWidth: number | null;
  inspectorWidth: number | null;
  animationsEnabled: boolean;
  showGrid: boolean;
  gridSize: number;
  gridOpacity: number;
  showRulers: boolean;
  showGuides: boolean;
  showPrintMarks: boolean;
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
  showPerfStats: boolean;
  hideAi: boolean;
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
  accentColor: '#0070e7',
  customCanvasBg: null,
  fontPreset: 'lytkin',
  customFontFamily: '',
  uiScale: 'normal',
  workspaceLayout: 'dock',
  panelArrangement: 'standard',
  toolbarPosition: 'left',
  toolbarFloatingPos: { x: 16, y: 64 },
  toolbarFloatingOrientation: 'vertical',
  layersFloatingPos: { x: 68, y: 60 },
  layersFloatingHeight: null,
  inspectorFloatingPos: { x: -1, y: 60 },
  inspectorFloatingHeight: null,
  layersWidth: null,
  inspectorWidth: null,
  animationsEnabled: true,
  showGrid: false,
  gridSize: 16,
  gridOpacity: 0.16,
  showRulers: false,
  showGuides: true,
  showPrintMarks: true,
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
  showPerfStats: false,
  hideAi: false,
  customShortcuts: {},
  tutorial: { ...DEFAULT_TUTORIAL_PROGRESS },
  ai: { ...DEFAULT_AI_CONFIG },
};

const VALID_THEME_IDS = new Set<ThemeId>(THEME_PRESETS.map((t) => t.id));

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
    typeof src.themeId === 'string' && VALID_THEME_IDS.has(src.themeId as ThemeId)
      ? (src.themeId as ThemeId)
      : DEFAULT_SETTINGS.themeId;

  const preset = getThemePreset(themeId);
  const accentColor =
    typeof src.accentColor === 'string' && isValidHexColor(src.accentColor)
      ? src.accentColor
      : preset.defaultAccent;

  const customCanvasBg =
    typeof src.customCanvasBg === 'string' && isValidHexColor(src.customCanvasBg)
      ? src.customCanvasBg
      : null;

  const fontPreset: FontPresetId =
    typeof src.fontPreset === 'string' &&
    FONT_PRESET_IDS.includes(src.fontPreset as FontPresetId)
      ? (src.fontPreset as FontPresetId)
      : DEFAULT_SETTINGS.fontPreset;

  const customFontFamily =
    typeof src.customFontFamily === 'string'
      ? src.customFontFamily.trim().slice(0, 80)
      : DEFAULT_SETTINGS.customFontFamily;

  const uiScale: UiScale =
    src.uiScale === 'compact'
      ? 'compact'
      : src.uiScale === 'large'
        ? 'large'
        : 'normal';
  const workspaceLayout: WorkspaceLayout =
    src.workspaceLayout === 'island'
      ? 'island'
      : src.workspaceLayout === 'free'
        ? 'free'
        : 'dock';
  const validArrangements: PanelArrangement[] = [
    'standard',
    'swapped',
    'right-stack',
    'left-stack',
  ];
  const panelArrangement: PanelArrangement =
    typeof src.panelArrangement === 'string' &&
    validArrangements.includes(src.panelArrangement as PanelArrangement)
      ? (src.panelArrangement as PanelArrangement)
      : 'standard';
  const validToolbarPositions: ToolbarPosition[] = [
    'left',
    'right',
    'bottom',
    'floating',
  ];
  const toolbarPosition: ToolbarPosition =
    typeof src.toolbarPosition === 'string' &&
    validToolbarPositions.includes(src.toolbarPosition as ToolbarPosition)
      ? (src.toolbarPosition as ToolbarPosition)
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
  const rawLayersFloatPos =
    src.layersFloatingPos && typeof src.layersFloatingPos === 'object'
      ? (src.layersFloatingPos as Record<string, unknown>)
      : {};
  const layersFloatingPos = {
    x: Math.round(
      readFinite(rawLayersFloatPos.x, DEFAULT_SETTINGS.layersFloatingPos.x, -1, 4000)
    ),
    y: Math.round(
      readFinite(rawLayersFloatPos.y, DEFAULT_SETTINGS.layersFloatingPos.y, 0, 4000)
    ),
  };
  const layersFloatingHeight =
    typeof src.layersFloatingHeight === 'number' && Number.isFinite(src.layersFloatingHeight)
      ? Math.round(clamp(src.layersFloatingHeight, 220, 1400))
      : null;
  const rawInspectorFloatPos =
    src.inspectorFloatingPos && typeof src.inspectorFloatingPos === 'object'
      ? (src.inspectorFloatingPos as Record<string, unknown>)
      : {};
  const inspectorFloatingPos = {
    x: Math.round(
      readFinite(rawInspectorFloatPos.x, DEFAULT_SETTINGS.inspectorFloatingPos.x, -1, 4000)
    ),
    y: Math.round(
      readFinite(rawInspectorFloatPos.y, DEFAULT_SETTINGS.inspectorFloatingPos.y, 0, 4000)
    ),
  };
  const inspectorFloatingHeight =
    typeof src.inspectorFloatingHeight === 'number' &&
    Number.isFinite(src.inspectorFloatingHeight)
      ? Math.round(clamp(src.inspectorFloatingHeight, 240, 1400))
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
    accentColor,
    customCanvasBg,
    fontPreset,
    customFontFamily,
    uiScale,
    workspaceLayout,
    panelArrangement,
    toolbarPosition,
    toolbarFloatingPos,
    toolbarFloatingOrientation,
    layersFloatingPos,
    layersFloatingHeight,
    inspectorFloatingPos,
    inspectorFloatingHeight,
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
    showPerfStats: readBool(src.showPerfStats, DEFAULT_SETTINGS.showPerfStats),
    hideAi: readBool(src.hideAi, DEFAULT_SETTINGS.hideAi),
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
    accentColor: settings.accentColor,
    customCanvasBg: settings.customCanvasBg,
    uiScale: settings.uiScale,
    fontPreset: settings.fontPreset,
    customFontFamily: settings.customFontFamily,
  });
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.motion = settings.animationsEnabled
      ? 'on'
      : 'off';
  }
  setUndoLimit(settings.undoLimit);
}

function persistSettingsAsync(settings: AppSettings): void {
  void writeAppConfigText(
    SETTINGS_FILE_PATH,
    JSON.stringify(settings, null, 2)
  ).catch(() => {});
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
      void useCustomFontStore
        .getState()
        .load()
        .then(() => applyRuntimeSideEffects(useSettingsStore.getState().settings));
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
    const preservedTutorial = get().settings.tutorial;
    const next = sanitizeSettings({
      ...DEFAULT_SETTINGS,
      tutorial: preservedTutorial,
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
