import { create } from 'zustand';
import type { Scene } from '../core/types';
import { readAppConfigText, writeAppConfigText } from '../platform/io';
import { BUILTIN_TASKS } from './builtinTasks';
import { DEMO_ITEMS, type DemoPackageItem } from './demoScenes';
import type { LocusTask } from './taskTypes';

export const EDUCATION_LIBRARY_FILE = 'education-library.json';

export interface DemoMetaPatch {
  title: string;
  subtitle: string;
  badges: string[];
}

export interface PersistedEducationLibrary {
  version: 1;
  customTasks: LocusTask[];
  taskOverrides: Record<string, LocusTask>;
  hiddenBuiltinTaskIds: string[];
  customDemos: DemoPackageItem[];
  demoOverrides: Record<string, DemoMetaPatch>;
  hiddenBuiltinDemoIds: string[];
}

const EMPTY_LIBRARY: PersistedEducationLibrary = {
  version: 1,
  customTasks: [],
  taskOverrides: {},
  hiddenBuiltinTaskIds: [],
  customDemos: [],
  demoOverrides: {},
  hiddenBuiltinDemoIds: [],
};

const BUILTIN_TASK_IDS = new Set(BUILTIN_TASKS.map((t) => t.id));
const BUILTIN_DEMO_IDS = new Set(DEMO_ITEMS.map((d) => d.id));

function createLibraryId(prefix: string): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `${prefix}_${globalThis.crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function sanitizeBadges(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === 'string')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .slice(0, 6);
}

export function sanitizeEducationLibrary(raw: unknown): PersistedEducationLibrary {
  const src =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const customTasks = Array.isArray(src.customTasks)
    ? src.customTasks.filter(
        (t): t is LocusTask =>
          Boolean(t) &&
          typeof t === 'object' &&
          (t as LocusTask).version === 1 &&
          typeof (t as LocusTask).id === 'string' &&
          typeof (t as LocusTask).title === 'string' &&
          Array.isArray((t as LocusTask).criteria)
      )
    : [];

  const taskOverrides: Record<string, LocusTask> = {};
  if (src.taskOverrides && typeof src.taskOverrides === 'object') {
    for (const [id, task] of Object.entries(
      src.taskOverrides as Record<string, unknown>
    )) {
      if (
        BUILTIN_TASK_IDS.has(id) &&
        task &&
        typeof task === 'object' &&
        (task as LocusTask).version === 1 &&
        typeof (task as LocusTask).title === 'string'
      ) {
        taskOverrides[id] = { ...(task as LocusTask), id };
      }
    }
  }

  const hiddenBuiltinTaskIds = Array.isArray(src.hiddenBuiltinTaskIds)
    ? src.hiddenBuiltinTaskIds.filter(
        (id): id is string => typeof id === 'string' && BUILTIN_TASK_IDS.has(id)
      )
    : [];

  const customDemos = Array.isArray(src.customDemos)
    ? src.customDemos.filter(
        (d): d is DemoPackageItem =>
          Boolean(d) &&
          typeof d === 'object' &&
          typeof (d as DemoPackageItem).id === 'string' &&
          typeof (d as DemoPackageItem).title === 'string' &&
          ((d as DemoPackageItem).kind === 'scene' ||
            (d as DemoPackageItem).kind === 'task')
      )
    : [];

  const demoOverrides: Record<string, DemoMetaPatch> = {};
  if (src.demoOverrides && typeof src.demoOverrides === 'object') {
    for (const [id, patch] of Object.entries(
      src.demoOverrides as Record<string, unknown>
    )) {
      if (BUILTIN_DEMO_IDS.has(id) && patch && typeof patch === 'object') {
        const p = patch as Partial<DemoMetaPatch>;
        if (typeof p.title === 'string' && p.title.trim().length > 0) {
          demoOverrides[id] = {
            title: p.title.trim(),
            subtitle: typeof p.subtitle === 'string' ? p.subtitle.trim() : '',
            badges: sanitizeBadges(p.badges),
          };
        }
      }
    }
  }

  const hiddenBuiltinDemoIds = Array.isArray(src.hiddenBuiltinDemoIds)
    ? src.hiddenBuiltinDemoIds.filter(
        (id): id is string => typeof id === 'string' && BUILTIN_DEMO_IDS.has(id)
      )
    : [];

  return {
    version: 1,
    customTasks,
    taskOverrides,
    hiddenBuiltinTaskIds,
    customDemos,
    demoOverrides,
    hiddenBuiltinDemoIds,
  };
}

export function getManagedTasks(lib: PersistedEducationLibrary): LocusTask[] {
  const hidden = new Set(lib.hiddenBuiltinTaskIds);
  const builtins = BUILTIN_TASKS.filter((t) => !hidden.has(t.id)).map(
    (t) => lib.taskOverrides[t.id] ?? t
  );
  return [...builtins, ...lib.customTasks];
}

export function getManagedDemos(lib: PersistedEducationLibrary): DemoPackageItem[] {
  const hidden = new Set(lib.hiddenBuiltinDemoIds);
  const builtins = DEMO_ITEMS.filter((d) => !hidden.has(d.id)).map((d) => {
    const ov = lib.demoOverrides[d.id];
    if (!ov) return d;
    return {
      ...d,
      title: ov.title,
      subtitle: ov.subtitle,
      badges: ov.badges,
    };
  });
  return [...builtins, ...lib.customDemos];
}

export function isBuiltinTaskId(id: string): boolean {
  return BUILTIN_TASK_IDS.has(id);
}

export function isBuiltinDemoId(id: string): boolean {
  return BUILTIN_DEMO_IDS.has(id);
}

function persistLibraryAsync(lib: PersistedEducationLibrary): void {
  void writeAppConfigText(
    EDUCATION_LIBRARY_FILE,
    JSON.stringify(lib, null, 2)
  ).catch(() => {});
}

export interface EducationLibraryState extends PersistedEducationLibrary {
  loaded: boolean;
  loadLibrary: () => Promise<PersistedEducationLibrary>;
  saveTask: (task: LocusTask) => LocusTask;
  renameTask: (
    id: string,
    patch: { title: string; course?: string; brief?: string }
  ) => void;
  duplicateTask: (id: string) => LocusTask | null;
  deleteTask: (id: string) => void;
  restoreBuiltinTasks: () => void;
  addDemoFromScene: (scene: Scene, meta: DemoMetaPatch) => DemoPackageItem;
  updateDemoMeta: (id: string, meta: DemoMetaPatch) => void;
  duplicateDemo: (id: string) => DemoPackageItem | null;
  deleteDemo: (id: string) => void;
  restoreBuiltinDemos: () => void;
  resetLibraryForTest: () => void;
}

function extractPersisted(state: EducationLibraryState): PersistedEducationLibrary {
  return {
    version: 1,
    customTasks: state.customTasks,
    taskOverrides: state.taskOverrides,
    hiddenBuiltinTaskIds: state.hiddenBuiltinTaskIds,
    customDemos: state.customDemos,
    demoOverrides: state.demoOverrides,
    hiddenBuiltinDemoIds: state.hiddenBuiltinDemoIds,
  };
}

let inFlightLibraryLoad: Promise<PersistedEducationLibrary> | null = null;

export const useEducationLibraryStore = create<EducationLibraryState>((set, get) => ({
  ...EMPTY_LIBRARY,
  loaded: false,

  loadLibrary: async () => {
    if (get().loaded) return extractPersisted(get());
    if (inFlightLibraryLoad) return inFlightLibraryLoad;
    inFlightLibraryLoad = (async () => {
      let parsed: unknown = null;
      try {
        const text = await readAppConfigText(EDUCATION_LIBRARY_FILE);
        if (text) parsed = JSON.parse(text) as unknown;
      } catch {
        parsed = null;
      }
      const next = sanitizeEducationLibrary(parsed);
      set({ ...next, loaded: true });
      return next;
    })();
    try {
      return await inFlightLibraryLoad;
    } finally {
      inFlightLibraryLoad = null;
    }
  },

  saveTask: (task) => {
    const cleanTask: LocusTask = {
      ...structuredClone(task),
      id: task.id || createLibraryId('task'),
      title: task.title.trim() || 'Практическое задание',
      course: task.course?.trim() || undefined,
      author: task.author?.trim() || undefined,
      brief: task.brief.trim() || 'Выполните макет согласно критериям.',
    };
    const state = get();
    const base = extractPersisted(state);
    let next: PersistedEducationLibrary;
    if (BUILTIN_TASK_IDS.has(cleanTask.id)) {
      next = {
        ...base,
        hiddenBuiltinTaskIds: base.hiddenBuiltinTaskIds.filter(
          (id) => id !== cleanTask.id
        ),
        taskOverrides: {
          ...base.taskOverrides,
          [cleanTask.id]: cleanTask,
        },
      };
    } else {
      const exists = base.customTasks.some((t) => t.id === cleanTask.id);
      next = {
        ...base,
        customTasks: exists
          ? base.customTasks.map((t) => (t.id === cleanTask.id ? cleanTask : t))
          : [...base.customTasks, cleanTask],
      };
    }
    set({ ...next, loaded: true });
    persistLibraryAsync(next);
    return cleanTask;
  },

  renameTask: (id, patch) => {
    const existing = getManagedTasks(extractPersisted(get())).find((t) => t.id === id);
    if (!existing) return;
    const title = patch.title.trim();
    if (!title) return;
    get().saveTask({
      ...existing,
      title,
      course: patch.course !== undefined ? patch.course.trim() || undefined : existing.course,
      brief: patch.brief !== undefined ? patch.brief.trim() || existing.brief : existing.brief,
    });
  },

  duplicateTask: (id) => {
    const existing = getManagedTasks(extractPersisted(get())).find((t) => t.id === id);
    if (!existing) return null;
    const copy: LocusTask = {
      ...structuredClone(existing),
      id: createLibraryId('task'),
      title: `${existing.title} (копия)`,
    };
    return get().saveTask(copy);
  },

  deleteTask: (id) => {
    const base = extractPersisted(get());
    let next: PersistedEducationLibrary;
    if (BUILTIN_TASK_IDS.has(id)) {
      const nextOverrides = { ...base.taskOverrides };
      delete nextOverrides[id];
      next = {
        ...base,
        taskOverrides: nextOverrides,
        hiddenBuiltinTaskIds: base.hiddenBuiltinTaskIds.includes(id)
          ? base.hiddenBuiltinTaskIds
          : [...base.hiddenBuiltinTaskIds, id],
      };
    } else {
      next = {
        ...base,
        customTasks: base.customTasks.filter((t) => t.id !== id),
      };
    }
    set({ ...next, loaded: true });
    persistLibraryAsync(next);
  },

  restoreBuiltinTasks: () => {
    const base = extractPersisted(get());
    const next: PersistedEducationLibrary = {
      ...base,
      hiddenBuiltinTaskIds: [],
      taskOverrides: {},
    };
    set({ ...next, loaded: true });
    persistLibraryAsync(next);
  },

  addDemoFromScene: (scene, meta) => {
    const item: DemoPackageItem = {
      kind: 'scene',
      id: createLibraryId('demo'),
      title: meta.title.trim() || scene.name || 'Демо-макет',
      subtitle: meta.subtitle.trim() || 'Пользовательский демонстрационный макет',
      badges: sanitizeBadges(meta.badges),
      scene: structuredClone(scene),
    };
    const base = extractPersisted(get());
    const next: PersistedEducationLibrary = {
      ...base,
      customDemos: [...base.customDemos, item],
    };
    set({ ...next, loaded: true });
    persistLibraryAsync(next);
    return item;
  },

  updateDemoMeta: (id, meta) => {
    const title = meta.title.trim();
    if (!title) return;
    const cleanMeta: DemoMetaPatch = {
      title,
      subtitle: meta.subtitle.trim(),
      badges: sanitizeBadges(meta.badges),
    };
    const base = extractPersisted(get());
    let next: PersistedEducationLibrary;
    if (BUILTIN_DEMO_IDS.has(id)) {
      next = {
        ...base,
        demoOverrides: {
          ...base.demoOverrides,
          [id]: cleanMeta,
        },
      };
    } else {
      next = {
        ...base,
        customDemos: base.customDemos.map((d) =>
          d.id === id ? { ...d, ...cleanMeta } : d
        ),
      };
    }
    set({ ...next, loaded: true });
    persistLibraryAsync(next);
  },

  duplicateDemo: (id) => {
    const existing = getManagedDemos(extractPersisted(get())).find((d) => d.id === id);
    if (!existing) return null;
    const copy: DemoPackageItem =
      existing.kind === 'scene'
        ? {
            ...structuredClone(existing),
            id: createLibraryId('demo'),
            title: `${existing.title} (копия)`,
          }
        : {
            ...structuredClone(existing),
            id: createLibraryId('demo'),
            title: `${existing.title} (копия)`,
            task: {
              ...structuredClone(existing.task),
              id: createLibraryId('task'),
            },
          };
    const base = extractPersisted(get());
    const next: PersistedEducationLibrary = {
      ...base,
      customDemos: [...base.customDemos, copy],
    };
    set({ ...next, loaded: true });
    persistLibraryAsync(next);
    return copy;
  },

  deleteDemo: (id) => {
    const base = extractPersisted(get());
    let next: PersistedEducationLibrary;
    if (BUILTIN_DEMO_IDS.has(id)) {
      const nextOverrides = { ...base.demoOverrides };
      delete nextOverrides[id];
      next = {
        ...base,
        demoOverrides: nextOverrides,
        hiddenBuiltinDemoIds: base.hiddenBuiltinDemoIds.includes(id)
          ? base.hiddenBuiltinDemoIds
          : [...base.hiddenBuiltinDemoIds, id],
      };
    } else {
      next = {
        ...base,
        customDemos: base.customDemos.filter((d) => d.id !== id),
      };
    }
    set({ ...next, loaded: true });
    persistLibraryAsync(next);
  },

  restoreBuiltinDemos: () => {
    const base = extractPersisted(get());
    const next: PersistedEducationLibrary = {
      ...base,
      hiddenBuiltinDemoIds: [],
      demoOverrides: {},
    };
    set({ ...next, loaded: true });
    persistLibraryAsync(next);
  },

  resetLibraryForTest: () => {
    set({ ...EMPTY_LIBRARY, loaded: false });
  },
}));
