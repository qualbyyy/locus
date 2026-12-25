// @vitest-environment jsdom
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEditorStore } from '../src/core/store';
import { IconCatalogModal } from '../src/ui/IconCatalogModal';

async function flushPromises() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

async function waitForSelector(selector: string, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    const found = document.querySelector(selector);
    if (found) return found;
  }
  return document.querySelector(selector);
}

describe('IconCatalogModal UI & UX invariants', () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    document.body.innerHTML = '';
    useEditorStore.setState({
      scene: {
        version: 1,
        name: 'CatalogTest',
        width: 1080,
        height: 1080,
        dpi: 72,
        background: '#ffffff',
        artboards: [
          {
            id: 'ab1',
            name: 'Artboard 1',
            x: 0,
            y: 0,
            width: 1080,
            height: 1080,
            background: '#ffffff',
          },
        ],
        layers: [],
      },
      activeArtboardId: 'ab1',
      selectedIds: [],
      defaultFill: '#1c1b1a',
      editingGroupId: null,
    });
    useEditorStore.temporal.getState().clear();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('never uses dangerouslySetInnerHTML in IconCatalogModal', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/ui/IconCatalogModal.tsx'), 'utf8');
    expect(src).not.toContain('dangerouslySetInnerHTML');
  });

  it('focuses search on open, does not auto-select on empty query, supports е/ё search, two-step Escape, and single-Undo insert', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const onClose = vi.fn();
    const onNotice = vi.fn();
    const onInserted = vi.fn();

    await act(async () => {
      root.render(
        createElement(IconCatalogModal, {
          onClose,
          onNotice,
          onInserted,
        })
      );
    });
    await flushPromises();

    const searchInput = document.querySelector<HTMLInputElement>('input[aria-label="Поиск в каталоге"]');
    expect(searchInput).not.toBeNull();
    expect(document.activeElement).toBe(searchInput);

    // Пустой поиск -> ничего не выбрано, Enter не вставляет первую иконку
    act(() => {
      searchInput!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(useEditorStore.getState().scene.layers).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();

    // Поиск без "ё" находит "Шестерёнка" (или любую иконку с ё)
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(searchInput, 'шестеренка');
      searchInput!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await waitForSelector('button[role="option"]');

    const options = Array.from(document.querySelectorAll<HTMLButtonElement>('button[role="option"]'));
    expect(options.length).toBeGreaterThan(0);
    expect(options[0].getAttribute('aria-selected')).toBe('true');

    // Первый Escape очищает поиск, не закрывая окно
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(searchInput!.value).toBe('');
    expect(onClose).not.toHaveBeenCalled();

    // Второй Escape закрывает окно
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Повторно вводим запрос и вставляем через Enter -> один PathLayer и один шаг Undo
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(searchInput, 'сердце');
      searchInput!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flushPromises();

    act(() => {
      searchInput!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    const layersAfterInsert = useEditorStore.getState().scene.layers;
    expect(layersAfterInsert).toHaveLength(1);
    expect(layersAfterInsert[0].type).toBe('path');
    expect(onInserted).toHaveBeenCalledTimes(1);

    // Один шаг Undo возвращает пустую сцену
    act(() => {
      useEditorStore.temporal.getState().undo();
    });
    expect(useEditorStore.getState().scene.layers).toHaveLength(0);

    act(() => root.unmount());
  });

  it('loads all 35 Material 3 Expressive shapes on the Фигуры tab with basic shapes last and smart 360px size', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        createElement(IconCatalogModal, {
          initialTab: 'shapes',
          onClose: vi.fn(),
          onNotice: vi.fn(),
        })
      );
    });
    await flushPromises();

    const sizeInput = document.querySelector<HTMLInputElement>('input[aria-label="Размер в пикселях"]');
    expect(sizeInput?.value).toBe('360');

    const options = Array.from(document.querySelectorAll<HTMLButtonElement>('button[role="option"]'));
    expect(options).toHaveLength(35);
    const lastLabel = options[options.length - 1].getAttribute('aria-label');
    expect(lastLabel).toMatch(/круг/i);

    act(() => root.unmount());
  });

  it('switches to filled Heroicons pack and shows empty state with reset action', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        createElement(IconCatalogModal, {
          initialTab: 'icons',
          onClose: vi.fn(),
          onNotice: vi.fn(),
        })
      );
    });
    await flushPromises();

    const fillBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button[role="radio"]')).find(
      (b) => b.textContent?.trim() === 'Заливка'
    );
    expect(fillBtn).toBeDefined();
    await act(async () => {
      fillBtn!.click();
    });
    await waitForSelector('button[role="option"]');

    expect(document.querySelectorAll('button[role="option"]').length).toBeGreaterThan(0);

    const searchInput = document.querySelector<HTMLInputElement>('input[aria-label="Поиск в каталоге"]')!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(searchInput, 'абракадабра_нет_такого_123');
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flushPromises();

    expect(document.body.textContent).toContain('Ничего не нашлось');
    expect(document.body.textContent).toContain('Сбросить поиск');

    act(() => root.unmount());
  });

  it('switches cleanly between Мои, Иконки, Фигуры, and Онлайн without hanging', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        createElement(IconCatalogModal, {
          initialTab: 'custom',
          onClose: vi.fn(),
          onNotice: vi.fn(),
        })
      );
    });
    await flushPromises();

    for (const label of ['Иконки', 'Фигуры', 'Онлайн', 'Мои', 'Иконки']) {
      const tabBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('button[role="tab"]')).find(
        (b) => b.textContent?.trim() === label
      );
      expect(tabBtn).toBeDefined();
      await act(async () => {
        tabBtn!.click();
      });
      await flushPromises();
      expect(tabBtn!.getAttribute('aria-selected')).toBe('true');
    }

    act(() => root.unmount());
  });
});
