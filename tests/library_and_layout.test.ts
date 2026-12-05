import { beforeEach, describe, expect, it } from 'vitest';
import { PRIMARY_ARTBOARD_ID } from '../src/core/artboards';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../src/core/settings';
import type { Scene } from '../src/core/types';
import { BUILTIN_TASKS } from '../src/education/builtinTasks';
import { DEMO_ITEMS } from '../src/education/demoScenes';
import {
  getManagedDemos,
  getManagedTasks,
  useEducationLibraryStore,
} from '../src/education/libraryStore';
import type { LocusTask } from '../src/education/taskTypes';

function makeDummyScene(name = 'Тестовый макет'): Scene {
  return {
    version: 1,
    name,
    width: 800,
    height: 600,
    dpi: 72,
    background: '#ffffff',
    artboards: [
      {
        id: PRIMARY_ARTBOARD_ID,
        name: 'Артборд 1',
        x: 0,
        y: 0,
        width: 800,
        height: 600,
        background: '#ffffff',
      },
    ],
    layers: [],
  };
}

describe('Customizable interface layout settings', () => {
  it('validates panelArrangement and toolbarPosition with safe fallbacks', () => {
    expect(DEFAULT_SETTINGS.panelArrangement).toBe('standard');
    expect(DEFAULT_SETTINGS.toolbarPosition).toBe('left');
    expect(DEFAULT_SETTINGS.fontPreset).toBe('lytkin');

    expect(
      sanitizeSettings({
        panelArrangement: 'swapped',
        toolbarPosition: 'bottom',
      })
    ).toMatchObject({
      panelArrangement: 'swapped',
      toolbarPosition: 'bottom',
    });

    expect(
      sanitizeSettings({
        panelArrangement: 'right-stack',
        toolbarPosition: 'right',
      })
    ).toMatchObject({
      panelArrangement: 'right-stack',
      toolbarPosition: 'right',
    });

    expect(
      sanitizeSettings({
        panelArrangement: 'invalid-mode',
        toolbarPosition: 'top',
      })
    ).toMatchObject({
      panelArrangement: 'standard',
      toolbarPosition: 'left',
    });

    expect(
      sanitizeSettings({
        uiScale: 'large',
        toolbarPosition: 'floating',
        toolbarFloatingPos: { x: 120, y: 84 },
        toolbarFloatingOrientation: 'horizontal',
        layersWidth: 999,
        inspectorWidth: 10,
      })
    ).toMatchObject({
      uiScale: 'large',
      toolbarPosition: 'floating',
      toolbarFloatingPos: { x: 120, y: 84 },
      toolbarFloatingOrientation: 'horizontal',
      layersWidth: 380,
      inspectorWidth: 240,
    });
  });
});

describe('Education library manager (practicums & demos)', () => {
  beforeEach(() => {
    useEducationLibraryStore.getState().resetLibraryForTest();
  });

  it('creates, renames, duplicates, deletes and restores tasks', () => {
    const store = useEducationLibraryStore.getState();
    const initialCount = getManagedTasks(useEducationLibraryStore.getState()).length;
    expect(initialCount).toBe(BUILTIN_TASKS.length);

    const custom: LocusTask = {
      version: 1,
      id: 'custom_task_1',
      title: 'Афиша колледжа',
      course: 'Типографика',
      brief: 'Сверстайте афишу А4',
      criteria: [{ id: 'c1', title: 'Нет ошибок', kind: 'preflight_no_errors' }],
    };
    store.saveTask(custom);
    expect(getManagedTasks(useEducationLibraryStore.getState())).toHaveLength(
      initialCount + 1
    );

    store.renameTask('custom_task_1', { title: 'Афиша колледжа (финал)' });
    expect(
      getManagedTasks(useEducationLibraryStore.getState()).find(
        (t) => t.id === 'custom_task_1'
      )?.title
    ).toBe('Афиша колледжа (финал)');

    const dup = store.duplicateTask('custom_task_1');
    expect(dup?.title).toBe('Афиша колледжа (финал) (копия)');

    const builtinId = BUILTIN_TASKS[0].id;
    store.deleteTask(builtinId);
    expect(
      getManagedTasks(useEducationLibraryStore.getState()).some(
        (t) => t.id === builtinId
      )
    ).toBe(false);

    store.restoreBuiltinTasks();
    expect(
      getManagedTasks(useEducationLibraryStore.getState()).some(
        (t) => t.id === builtinId
      )
    ).toBe(true);
  });

  it('adds, edits, duplicates, deletes and restores demos', () => {
    const store = useEducationLibraryStore.getState();
    const initialCount = getManagedDemos(useEducationLibraryStore.getState()).length;
    expect(initialCount).toBe(DEMO_ITEMS.length);

    const added = store.addDemoFromScene(makeDummyScene('Лого'), {
      title: 'Демо логотипа',
      subtitle: 'Векторный знак',
      badges: ['Вектор', 'Бренд'],
    });
    expect(added.kind).toBe('scene');
    expect(getManagedDemos(useEducationLibraryStore.getState())).toHaveLength(
      initialCount + 1
    );

    store.updateDemoMeta(added.id, {
      title: 'Демо логотипа v2',
      subtitle: 'Обновлённое описание',
      badges: ['Вектор'],
    });
    const updated = getManagedDemos(useEducationLibraryStore.getState()).find(
      (d) => d.id === added.id
    );
    expect(updated?.title).toBe('Демо логотипа v2');
    expect(updated?.badges).toEqual(['Вектор']);

    const copy = store.duplicateDemo(added.id);
    expect(copy?.title).toBe('Демо логотипа v2 (копия)');

    const builtinDemoId = DEMO_ITEMS[0].id;
    store.deleteDemo(builtinDemoId);
    expect(
      getManagedDemos(useEducationLibraryStore.getState()).some(
        (d) => d.id === builtinDemoId
      )
    ).toBe(false);

    store.restoreBuiltinDemos();
    expect(
      getManagedDemos(useEducationLibraryStore.getState()).some(
        (d) => d.id === builtinDemoId
      )
    ).toBe(true);
  });
});
