import { create } from 'zustand';
import {
  alignLayers,
  deselectAllLayers,
  groupLayers,
  runCommandBatch,
  selectAllLayers,
  updateLayers,
  type AlignMode,
} from './commands';
import { flattenLayers } from './layerTree';
import { useEditorStore } from './store';
import { applyRussianTypograf } from './typograf';

export type MacroStep =
  | { kind: 'typografAllText' }
  | { kind: 'typografSelectedText' }
  | { kind: 'selectAll' }
  | { kind: 'deselect' }
  | { kind: 'align'; mode: AlignMode }
  | { kind: 'distribute'; axis: 'horizontal' | 'vertical' }
  | { kind: 'group' }
  | { kind: 'uppercaseSelectedText' };

export interface MacroRecipe {
  id: string;
  name: string;
  description: string;
  builtIn?: boolean;
  steps: MacroStep[];
}

export const BUILT_IN_MACROS: MacroRecipe[] = [
  {
    id: 'builtin-typograf-all',
    name: 'Русская типографика на всём макете',
    description: 'Заменяет прямые кавычки на «ёлочки», дефисы на тире — и ставит неразрывные пробелы во всех текстовых слоях.',
    builtIn: true,
    steps: [{ kind: 'typografAllText' }],
  },
  {
    id: 'builtin-center-artboard',
    name: 'По центру артборда',
    description: 'Выравнивает выделенные объекты строго по центру активного артборда по горизонтали и вертикали.',
    builtIn: true,
    steps: [{ kind: 'align', mode: 'artboard_center' }],
  },
  {
    id: 'builtin-align-row',
    name: 'Аккуратный горизонтальный ряд',
    description: 'Выравнивает выделенные объекты по вертикальному центру и распределяет их с равными интервалами.',
    builtIn: true,
    steps: [
      { kind: 'align', mode: 'middle' },
      { kind: 'distribute', axis: 'horizontal' },
    ],
  },
  {
    id: 'builtin-group-center',
    name: 'Сгруппировать и отцентровать',
    description: 'Объединяет выделенные слои в группу и ставит её точно по центру артборда.',
    builtIn: true,
    steps: [
      { kind: 'group' },
      { kind: 'align', mode: 'artboard_center' },
    ],
  },
];

export interface MacroRunResult {
  stepsExecuted: number;
  changedTextLayers: number;
  message: string;
}

export function runMacroRecipe(recipe: MacroRecipe): MacroRunResult {
  let stepsExecuted = 0;
  let changedTextLayers = 0;

  runCommandBatch(() => {
    for (const step of recipe.steps) {
      const state = useEditorStore.getState();
      switch (step.kind) {
        case 'typografAllText': {
          const textIds = flattenLayers(state.scene.layers)
            .filter((l) => l.type === 'text' && !l.locked)
            .map((l) => l.id);
          if (textIds.length > 0) {
            updateLayers(textIds, (layer) => {
              if (layer.type !== 'text') return layer;
              const next = applyRussianTypograf(layer.content);
              if (next !== layer.content) {
                changedTextLayers += 1;
                return { ...layer, content: next };
              }
              return layer;
            });
          }
          stepsExecuted += 1;
          break;
        }
        case 'typografSelectedText': {
          const selected = state.selectedIds;
          if (selected.length > 0) {
            updateLayers(selected, (layer) => {
              if (layer.type !== 'text' || layer.locked) return layer;
              const next = applyRussianTypograf(layer.content);
              if (next !== layer.content) {
                changedTextLayers += 1;
                return { ...layer, content: next };
              }
              return layer;
            });
          }
          stepsExecuted += 1;
          break;
        }
        case 'uppercaseSelectedText': {
          const selected = state.selectedIds;
          if (selected.length > 0) {
            updateLayers(selected, (layer) => {
              if (layer.type !== 'text' || layer.locked) return layer;
              const next = layer.content.toLocaleUpperCase('ru-RU');
              if (next !== layer.content) {
                changedTextLayers += 1;
                return { ...layer, content: next };
              }
              return layer;
            });
          }
          stepsExecuted += 1;
          break;
        }
        case 'selectAll':
          selectAllLayers();
          stepsExecuted += 1;
          break;
        case 'deselect':
          deselectAllLayers();
          stepsExecuted += 1;
          break;
        case 'align': {
          const ids = state.selectedIds;
          if (ids.length > 0) {
            alignLayers(ids, step.mode, step.mode === 'artboard_center' ? 'artboard' : 'auto');
          }
          stepsExecuted += 1;
          break;
        }
        case 'distribute': {
          if (state.selectedIds.length >= 3) {
            alignLayers(
              state.selectedIds,
              step.axis === 'horizontal' ? 'distribute_h' : 'distribute_v',
              'selection'
            );
          }
          stepsExecuted += 1;
          break;
        }
        case 'group': {
          if (state.selectedIds.length >= 2) {
            groupLayers(state.selectedIds);
          }
          stepsExecuted += 1;
          break;
        }
      }
    }
  });

  const message =
    changedTextLayers > 0
      ? `Выполнено «${recipe.name}» (обновлено текстовых слоёв: ${changedTextLayers})`
      : `Выполнено «${recipe.name}»`;

  return { stepsExecuted, changedTextLayers, message };
}

const STORAGE_KEY = 'locus.customMacros.v1';

function loadCustomMacros(): MacroRecipe[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is MacroRecipe =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as MacroRecipe).id === 'string' &&
        typeof (item as MacroRecipe).name === 'string' &&
        Array.isArray((item as MacroRecipe).steps)
    );
  } catch {
    return [];
  }
}

function persistCustomMacros(macros: MacroRecipe[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(macros));
  } catch {
    // Ignore storage quota errors
  }
}

interface MacrosState {
  customMacros: MacroRecipe[];
  addMacro: (recipe: Omit<MacroRecipe, 'id' | 'builtIn'>) => MacroRecipe;
  removeMacro: (id: string) => void;
  clearCustom: () => void;
}

export const useMacrosStore = create<MacrosState>((set) => ({
  customMacros: loadCustomMacros(),
  addMacro: (recipe) => {
    const created: MacroRecipe = {
      id: `macro-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: recipe.name.trim() || 'Новое действие',
      description: recipe.description.trim(),
      steps: recipe.steps,
    };
    set((state) => {
      const next = [created, ...state.customMacros];
      persistCustomMacros(next);
      return { customMacros: next };
    });
    return created;
  },
  removeMacro: (id) => {
    set((state) => {
      const next = state.customMacros.filter((m) => m.id !== id);
      persistCustomMacros(next);
      return { customMacros: next };
    });
  },
  clearCustom: () => {
    persistCustomMacros([]);
    set({ customMacros: [] });
  },
}));
