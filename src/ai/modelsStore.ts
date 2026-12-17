import { create } from 'zustand';
import { fetchProviderModels } from '../core/aiModels';
import type { AIConfig, AIProviderType } from '../core/types';

const STORAGE_KEY = 'locus.fetchedModels.v1';

type FetchedModelsMap = Partial<Record<AIProviderType, string[]>>;

function loadPersistedModels(): FetchedModelsMap {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: FetchedModelsMap = {};
    for (const key of ['gemini', 'anthropic', 'ollama', 'openai'] as const) {
      const list = (parsed as Record<string, unknown>)[key];
      if (Array.isArray(list)) {
        out[key] = list.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
      }
    }
    return out;
  } catch {
    return {};
  }
}

function savePersistedModels(map: FetchedModelsMap): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Игнорируем ограничения storage (например, приватный режим или квота).
  }
}

interface AiModelsState {
  fetchedModelsMap: FetchedModelsMap;
  fetchingProvider: AIProviderType | null;
  fetchError: string | null;
  setFetchedModels: (provider: AIProviderType, models: string[]) => void;
  setFetchedModelsMap: (
    updater: FetchedModelsMap | ((prev: FetchedModelsMap) => FetchedModelsMap)
  ) => void;
  fetchModels: (ai: AIConfig, signal?: AbortSignal) => Promise<string[]>;
  clearFetchError: () => void;
}

export const useAiModelsStore = create<AiModelsState>((set, get) => ({
  fetchedModelsMap: loadPersistedModels(),
  fetchingProvider: null,
  fetchError: null,

  setFetchedModels: (provider, models) => {
    const next = { ...get().fetchedModelsMap, [provider]: models };
    savePersistedModels(next);
    set({ fetchedModelsMap: next, fetchError: null });
  },

  setFetchedModelsMap: (updater) => {
    const prev = get().fetchedModelsMap;
    const next = typeof updater === 'function' ? updater(prev) : updater;
    savePersistedModels(next);
    set({ fetchedModelsMap: next });
  },

  fetchModels: async (ai, signal) => {
    const provider = ai.provider;
    set({ fetchingProvider: provider, fetchError: null });
    try {
      const models = await fetchProviderModels(ai, signal);
      if (signal?.aborted) {
        set((state) => (state.fetchingProvider === provider ? { fetchingProvider: null } : state));
        return models;
      }
      const next = { ...get().fetchedModelsMap, [provider]: models };
      savePersistedModels(next);
      set((state) => ({
        fetchedModelsMap: next,
        fetchingProvider: state.fetchingProvider === provider ? null : state.fetchingProvider,
        fetchError: null,
      }));
      return models;
    } catch (err) {
      if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
        set((state) => (state.fetchingProvider === provider ? { fetchingProvider: null } : state));
        return [];
      }
      const message = err instanceof Error ? err.message : 'Не удалось загрузить список моделей';
      set((state) => ({
        fetchingProvider: state.fetchingProvider === provider ? null : state.fetchingProvider,
        fetchError: message,
      }));
      throw err;
    }
  },

  clearFetchError: () => set({ fetchError: null }),
}));
