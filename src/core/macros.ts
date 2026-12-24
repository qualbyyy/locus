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
import { findLayerPath, flattenLayers } from './layerTree';
import { useEditorStore } from './store';
import { adjustSpansForTextEdit } from './textSpans';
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

const VALID_ALIGN_MODES = new Set<AlignMode>([
  'left',
  'center',
  'right',
  'top',
  'middle',
  'bottom',
  'distribute_h',
  'distribute_v',
  'artboard_center',
]);

function isValidMacroStep(raw: unknown): raw is MacroStep {
  if (!raw || typeof raw !== 'object') return false;
  const step = raw as Record<string, unknown>;
  switch (step.kind) {
    case 'typografAllText':
    case 'typografSelectedText':
    case 'selectAll':
    case 'deselect':
    case 'group':
    case 'uppercaseSelectedText':
      return true;
    case 'align':
      return typeof step.mode === 'string' && VALID_ALIGN_MODES.has(step.mode as AlignMode);
    case 'distribute':
      return step.axis === 'horizontal' || step.axis === 'vertical';
    default:
      return false;
  }
}

function hasLockedAncestor(layers: ReturnType<typeof useEditorStore.getState>['scene']['layers'], id: string): boolean {
  const path = findLayerPath(layers, id);
  if (!path) return true;
  return path.some((l) => l.locked);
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
  skippedSteps: number;
  changedTextLayers: number;
  message: string;
}

export function runMacroRecipe(recipe: MacroRecipe): MacroRunResult {
  const validSteps = recipe.steps.filter(isValidMacroStep);
  let stepsExecuted = 0;
  let skippedSteps = recipe.steps.length - validSteps.length;
  let changedTextLayers = 0;

  runCommandBatch(() => {
    for (const step of validSteps) {
      const state = useEditorStore.getState();
      switch (step.kind) {
        case 'typografAllText': {
          const textIds = flattenLayers(state.scene.layers)
            .filter((l) => l.type === 'text' && !hasLockedAncestor(state.scene.layers, l.id))
            .map((l) => l.id);
          if (textIds.length === 0) {
            skippedSteps += 1;
            break;
          }
          updateLayers(textIds, (layer) => {
            if (layer.type !== 'text') return layer;
            const next = applyRussianTypograf(layer.content);
            if (next !== layer.content) {
              changedTextLayers += 1;
              return {
                ...layer,
                content: next,
                spans: adjustSpansForTextEdit(layer.spans, layer.content, next),
              };
            }
            return layer;
          });
          stepsExecuted += 1;
          break;
        }
        case 'typografSelectedText': {
          const textIds = state.selectedIds.filter(
            (id) => !hasLockedAncestor(state.scene.layers, id)
          );
          if (textIds.length === 0) {
            skippedSteps += 1;
            break;
          }
          updateLayers(textIds, (layer) => {
            if (layer.type !== 'text') return layer;
            const next = applyRussianTypograf(layer.content);
            if (next !== layer.content) {
              changedTextLayers += 1;
              return {
                ...layer,
                content: next,
                spans: adjustSpansForTextEdit(layer.spans, layer.content, next),
              };
            }
            return layer;
          });
          stepsExecuted += 1;
          break;
        }
        case 'uppercaseSelectedText': {
          const textIds = state.selectedIds.filter(
            (id) => !hasLockedAncestor(state.scene.layers, id)
          );
          if (textIds.length === 0) {
            skippedSteps += 1;
            break;
          }
          updateLayers(textIds, (layer) => {
            if (layer.type !== 'text') return layer;
            const next = layer.content.toLocaleUpperCase('ru-RU');
            if (next !== layer.content) {
              changedTextLayers += 1;
              return {
                ...layer,
                content: next,
                spans: adjustSpansForTextEdit(layer.spans, layer.content, next),
              };
            }
            return layer;
          });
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
          const ids = state.selectedIds.filter(
            (id) => !hasLockedAncestor(state.scene.layers, id)
          );
          if (ids.length === 0) {
            skippedSteps += 1;
            break;
          }
          alignLayers(ids, step.mode, step.mode === 'artboard_center' ? 'artboard' : 'auto');
          stepsExecuted += 1;
          break;
        }
        case 'distribute': {
          const ids = state.selectedIds.filter(
            (id) => !hasLockedAncestor(state.scene.layers, id)
          );
          if (ids.length < 3) {
            skippedSteps += 1;
            break;
          }
          alignLayers(
            ids,
            step.axis === 'horizontal' ? 'distribute_h' : 'distribute_v',
            'selection'
          );
          stepsExecuted += 1;
          break;
        }
        case 'group': {
          const ids = state.selectedIds.filter(
            (id) => !hasLockedAncestor(state.scene.layers, id)
          );
          if (ids.length < 2) {
            skippedSteps += 1;
            break;
          }
          const created = groupLayers(ids);
          if (created) {
            stepsExecuted += 1;
          } else {
            skippedSteps += 1;
          }
          break;
        }
      }
    }
  });

  let message: string;
  if (stepsExecuted === 0) {
    message = `«${recipe.name}»: ничего не выполнено (выберите подходящие разблокированные объекты)`;
  } else if (changedTextLayers > 0) {
    message = `Выполнено «${recipe.name}» (обновлено текстовых слоёв: ${changedTextLayers})`;
  } else if (skippedSteps > 0) {
    message = `Выполнено шагов: ${stepsExecuted} из ${recipe.steps.length} («${recipe.name}»)`;
  } else {
    message = `Выполнено «${recipe.name}»`;
  }

  return { stepsExecuted, skippedSteps, changedTextLayers, message };
}

const STORAGE_KEY = 'locus.customMacros.v1';

function loadCustomMacros(): MacroRecipe[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is MacroRecipe => {
        if (!item || typeof item !== 'object') return false;
        const r = item as Record<string, unknown>;
        return (
          typeof r.id === 'string' &&
          typeof r.name === 'string' &&
          Array.isArray(r.steps)
        );
      })
      .map((r) => ({
        id: r.id,
        name: r.name,
        description: typeof r.description === 'string' ? r.description : '',
        steps: r.steps.filter(isValidMacroStep),
      }))
      .filter((r) => r.steps.length > 0);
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
    const validSteps = recipe.steps.filter(isValidMacroStep);
    const created: MacroRecipe = {
      id: `macro-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: recipe.name.trim() || 'Новое действие',
      description: recipe.description.trim(),
      steps: validSteps,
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
