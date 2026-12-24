import { beforeEach, describe, expect, it } from 'vitest';
import { createFrameLayer, loadScene, updateArtboard } from './commands';
import { useDocumentTabsStore } from './documentTabs';
import { useEditorStore } from './store';
import { createDefaultScene } from './types';

describe('documentTabs store', () => {
  beforeEach(() => {
    loadScene(createDefaultScene());
    useDocumentTabsStore.getState().resetTabsForTest();
  });

  it('switches between tabs preserving scene, undo history, dirty state, filePath, and camera', () => {
    // Вкладка 1: переименовываем и добавляем фигуру (становится dirty + появляется undo)
    updateArtboard({ name: 'Афиша A3' });
    createFrameLayer({ name: 'Карточка', x: 100, y: 100, width: 120, height: 80 });
    useEditorStore.getState().setCurrentFilePath('/tmp/afisha.locus');

    const tab1Id = useDocumentTabsStore.getState().activeTabId;
    const tab1LayerCount = useEditorStore.getState().scene.layers.length;
    const tab1PastLen = useEditorStore.temporal.getState().pastStates.length;
    expect(tab1LayerCount).toBe(1);
    expect(tab1PastLen).toBeGreaterThan(0);

    // Открываем новую пустую вкладку с сохранением камеры вкладки 1
    const tab2Id = useDocumentTabsStore
      .getState()
      .openBlankTab({ zoom: 1.5, centerX: 320, centerY: 240 });

    expect(useDocumentTabsStore.getState().tabs).toHaveLength(2);
    expect(useDocumentTabsStore.getState().activeTabId).toBe(tab2Id);
    expect(useEditorStore.getState().scene.layers).toHaveLength(0);
    expect(useEditorStore.getState().isDirty).toBe(false);
    expect(useEditorStore.temporal.getState().pastStates).toHaveLength(0);

    // Делаем изменение на вкладке 2
    updateArtboard({ name: 'Логотип' });
    expect(useDocumentTabsStore.getState().tabs[1].name).toBe('Логотип');

    // Переключаемся обратно на вкладку 1
    const res = useDocumentTabsStore
      .getState()
      .switchTab(tab1Id, { zoom: 0.75, centerX: 500, centerY: 400 });

    expect(res.switched).toBe(true);
    expect(res.camera).toEqual({ zoom: 1.5, centerX: 320, centerY: 240 });
    expect(useEditorStore.getState().scene.name).toBe('Афиша A3');
    expect(useEditorStore.getState().scene.layers).toHaveLength(1);
    expect(useEditorStore.getState().isDirty).toBe(true);
    expect(useEditorStore.getState().currentFilePath).toBe('/tmp/afisha.locus');
    expect(useEditorStore.temporal.getState().pastStates).toHaveLength(tab1PastLen);

    // Переключаемся обратно на вкладку 2 и проверяем восстановление камеры
    const res2 = useDocumentTabsStore.getState().switchTab(tab2Id);
    expect(res2.switched).toBe(true);
    expect(res2.camera).toEqual({ zoom: 0.75, centerX: 500, centerY: 400 });
    expect(useEditorStore.getState().scene.name).toBe('Логотип');
  });

  it('replaces pristine blank tab when opening first document, then creates new tabs for subsequent ones', () => {
    const slot1 = useDocumentTabsStore
      .getState()
      .prepareSlotForIncomingDocument('/tmp/doc1.locus');
    expect(slot1.outcome).toBe('replaced');
    expect(useDocumentTabsStore.getState().tabs).toHaveLength(1);

    loadScene({ ...createDefaultScene(), name: 'Документ 1' });
    useEditorStore.getState().setCurrentFilePath('/tmp/doc1.locus');

    // Повторное открытие того же файла фокусирует существующую вкладку
    const dup = useDocumentTabsStore
      .getState()
      .prepareSlotForIncomingDocument('/tmp/doc1.locus');
    expect(dup.outcome).toBe('existing');
    expect(useDocumentTabsStore.getState().tabs).toHaveLength(1);

    // Открытие второго файла создаёт новую вкладку
    const slot2 = useDocumentTabsStore
      .getState()
      .prepareSlotForIncomingDocument('/tmp/doc2.locus');
    expect(slot2.outcome).toBe('created');
    expect(useDocumentTabsStore.getState().tabs).toHaveLength(2);
  });

  it('detects dirty background tabs and handles closing inactive, active, and last tab', () => {
    createFrameLayer({ name: 'Карточка', x: 10, y: 10, width: 50, height: 50 });
    const tab1Id = useDocumentTabsStore.getState().activeTabId;
    const tab2Id = useDocumentTabsStore.getState().openBlankTab();

    // Активная вкладка чистая, но фоновая dirty
    expect(useEditorStore.getState().isDirty).toBe(false);
    expect(useDocumentTabsStore.getState().hasAnyDirtyTab()).toBe(true);
    expect(useDocumentTabsStore.getState().getFirstDirtyTabId()).toBe(tab1Id);

    // Закрываем неактивную вкладку
    const closeBg = useDocumentTabsStore.getState().closeTab(tab1Id);
    expect(closeBg.closed).toBe(true);
    expect(closeBg.closedLast).toBe(false);
    expect(useDocumentTabsStore.getState().activeTabId).toBe(tab2Id);
    expect(useDocumentTabsStore.getState().hasAnyDirtyTab()).toBe(false);

    // Закрываем последнюю вкладку — остаётся чистый документ
    const closeLast = useDocumentTabsStore.getState().closeTab(tab2Id);
    expect(closeLast.closed).toBe(true);
    expect(closeLast.closedLast).toBe(true);
    expect(useDocumentTabsStore.getState().tabs).toHaveLength(1);
    expect(useEditorStore.getState().isDirty).toBe(false);
  });
});
