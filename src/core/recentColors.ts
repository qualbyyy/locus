import { create } from 'zustand';
import { normalizeHexColor } from './colorCmyk';

const STORAGE_KEY = 'locus.recentColors.v1';
const MAX_RECENT_COLORS = 8;

function loadInitialRecentColors(): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: string[] = [];
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const norm = normalizeHexColor(item);
      if (norm && !out.includes(norm)) out.push(norm);
      if (out.length >= MAX_RECENT_COLORS) break;
    }
    return out;
  } catch {
    return [];
  }
}

function persistRecentColors(colors: string[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(colors));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

interface RecentColorsState {
  colors: string[];
  pushColor: (hex: string) => void;
  clear: () => void;
}

export const useRecentColorsStore = create<RecentColorsState>((set) => ({
  colors: loadInitialRecentColors(),
  pushColor: (hex: string) => {
    const norm = normalizeHexColor(hex);
    if (!norm) return;
    set((state) => {
      if (state.colors[0] === norm) return state;
      const next = [norm, ...state.colors.filter((c) => c !== norm)].slice(
        0,
        MAX_RECENT_COLORS
      );
      persistRecentColors(next);
      return { colors: next };
    });
  },
  clear: () => {
    persistRecentColors([]);
    set({ colors: [] });
  },
}));

export function pushRecentColor(hex: string): void {
  useRecentColorsStore.getState().pushColor(hex);
}
