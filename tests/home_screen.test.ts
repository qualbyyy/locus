// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import packageJson from '../package.json';
import {
  clearRecentProjects,
  inferRecentFormatFromFileName,
  loadRecentProjects,
  recordRecentProject,
  removeRecentProject,
  subscribeRecentProjects,
} from '../src/core/recentProjects';
import { DEFAULT_RUNTIME_POLICY, useRuntimePolicyStore } from '../src/core/runtimePolicy';
import { DEFAULT_SETTINGS, sanitizeSettings, useSettingsStore } from '../src/core/settings';
import { TUTORIAL_CHAPTERS } from '../src/tutorial/content';
import { useTutorialStore } from '../src/tutorial/store';
import { HomeScreen } from '../src/ui/HomeScreen';
import { SettingsWorkspaceView } from '../src/ui/settings/SettingsWorkspaceView';
import { TutorialSpotlight } from '../src/ui/tutorial/TutorialSpotlight';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mount(node: React.ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(node);
  });
  return {
    container,
    root,
    cleanup: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe('HomeScreen, RecentProjects, Integrated Settings & Tutorial + Splash Screen', () => {
  beforeEach(() => {
    clearRecentProjects();
    useSettingsStore.setState({
      settings: sanitizeSettings(DEFAULT_SETTINGS),
      loaded: true,
    });
    useRuntimePolicyStore.setState({
      policy: { ...DEFAULT_RUNTIME_POLICY, aiEnabled: true, classroomMode: false },
      loaded: true,
    });
    useTutorialStore.setState({
      isAcademyOpen: false,
      activeChapterId: null,
      activeLessonId: null,
      search: '',
      highlight: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('records, deduplicates, notifies subscribers, removes, and survives localStorage quota errors', () => {
    expect(inferRecentFormatFromFileName('poster.ai')).toBe('ai');
    expect(inferRecentFormatFromFileName('ui.fig')).toBe('fig');
    expect(inferRecentFormatFromFileName('logo.svg')).toBe('svg');
    expect(inferRecentFormatFromFileName('exam.locus-task')).toBe('task');
    expect(inferRecentFormatFromFileName('work.locus')).toBe('locus');

    const listener = vi.fn();
    const unsubscribe = subscribeRecentProjects(listener);

    recordRecentProject({
      name: 'Музыкальный вечер',
      format: 'ai',
      path: '/tmp/poster.ai',
      width: 612,
      height: 792,
      colorMode: 'cmyk',
      background: '#213988',
      openedAt: 1000,
    });
    recordRecentProject({
      name: 'Музыкальный вечер v2',
      format: 'ai',
      path: '/tmp/poster.ai',
      width: 612,
      height: 792,
      colorMode: 'cmyk',
      background: '#213988',
      openedAt: 2000,
    });

    expect(listener).toHaveBeenCalledTimes(2);
    const list = loadRecentProjects();
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe('Музыкальный вечер v2');
    expect(list[0].openedAt).toBe(2000);

    // Quota fallback: first write with big thumbnail throws, fallback strips thumbnails and succeeds
    const origSetItem = Storage.prototype.setItem;
    let throwFirst = true;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      k: string,
      v: string
    ) {
      if (throwFirst && v.includes('data:image/webp')) {
        throwFirst = false;
        throw new DOMException('QuotaExceededError', 'QuotaExceededError');
      }
      return origSetItem.call(this, k, v);
    });

    recordRecentProject({
      name: 'Большой макет',
      format: 'locus',
      path: '/tmp/big.locus',
      width: 1920,
      height: 1080,
      background: '#ffffff',
      thumbnail: 'data:image/webp;base64,AAAA',
      openedAt: 3000,
    });

    const afterQuota = loadRecentProjects();
    expect(afterQuota[0].name).toBe('Большой макет');

    const afterRemove = removeRecentProject(afterQuota[0].id);
    expect(afterRemove).toHaveLength(1);
    unsubscribe();
  });

  it('renders HomeScreen, switches to inline create builder (preserving foldLines), templates, tutorial, settings, and handles Esc', () => {
    const onReturnToCanvas = vi.fn();
    const onCreateDocument = vi.fn();
    const onOpenProject = vi.fn();
    const onOpenRecentProject = vi.fn();
    const onStartLiveTutorialStep = vi.fn();

    const { container, cleanup } = mount(
      createElement(HomeScreen, {
        isOpen: true,
        canReturnToCanvas: true,
        activeDocumentName: 'Без названия',
        onReturnToCanvas,
        onCreateDocument,
        onOpenProject,
        onOpenRecentProject,
        onStartLiveTutorialStep,
      })
    );

    try {
      expect(container.querySelector('[data-testid="locus-home-screen"]')).not.toBeNull();
      expect(container.textContent).toContain('Быстрый старт');
      expect(container.textContent).toContain('Недавние проекты');

      // Search Escape clears search query without returning to canvas
      const searchInput = container.querySelector('input[placeholder="Поиск проектов…"]') as HTMLInputElement;
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setter.call(searchInput, 'несуществующий_файл');
        searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(container.textContent).toContain('Ничего не найдено по запросу');
      act(() => {
        searchInput.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        );
      });
      expect(searchInput.value).toBe('');
      expect(onReturnToCanvas).not.toHaveBeenCalled();

      // Click "Новый документ" -> switches to inline builder inside HomeScreen (no modal!)
      const newDocBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Новый документ')
      );
      expect(newDocBtn).toBeDefined();
      act(() => newDocBtn!.click());
      expect(container.textContent).toContain('Параметры артборда');

      // Select print mode and booklet preset -> preserves foldLines on submit
      const printTabBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Полиграфия (мм)')
      );
      act(() => printTabBtn!.click());
      const bookletBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Евробуклет')
      );
      expect(bookletBtn).toBeDefined();
      act(() => bookletBtn!.click());

      const createBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Создать документ')
      );
      expect(createBtn).toBeDefined();
      act(() => createBtn!.click());
      expect(onCreateDocument).toHaveBeenCalledTimes(1);
      expect(onCreateDocument.mock.calls[0][0].foldLines).toEqual([
        { axis: 'x', offsetMm: 99 },
        { axis: 'x', offsetMm: 198 },
      ]);

      // Switch to Templates tab and test empty search state
      const templatesBtn = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Шаблоны'
      );
      expect(templatesBtn).toBeDefined();
      act(() => templatesBtn!.click());
      expect(container.textContent).toContain('Шаблоны документов');
      const tplSearch = container.querySelector('input[placeholder="Поиск шаблонов…"]') as HTMLInputElement;
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setter.call(tplSearch, 'zzzz_no_match');
        tplSearch.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(container.textContent).toContain('Шаблоны не найдены');

      // Switch to integrated Tutorial section and launch Live Demo
      const tutorialBtn = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Обучение'
      );
      expect(tutorialBtn).toBeDefined();
      act(() => tutorialBtn!.click());
      expect(container.querySelector('[data-testid="home-tutorial-view"]')).not.toBeNull();
      const firstLessonCard = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes(TUTORIAL_CHAPTERS[0].lessons[0].title)
      );
      expect(firstLessonCard).toBeDefined();
      act(() => firstLessonCard!.click());
      const liveDemoBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Живая демонстрация')
      );
      expect(liveDemoBtn).toBeDefined();
      act(() => liveDemoBtn!.click());
      expect(onStartLiveTutorialStep).toHaveBeenCalledTimes(1);

      // Switch to Settings tab inside HomeScreen
      const settingsBtn = Array.from(container.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Настройки'
      );
      expect(settingsBtn).toBeDefined();
      act(() => settingsBtn!.click());
      expect(container.querySelector('[data-testid="home-settings-view"]')).not.toBeNull();
      expect(container.textContent).toContain('сохраняются автоматически');

      // Escape returns to canvas
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      });
      expect(onReturnToCanvas).toHaveBeenCalledTimes(1);
    } finally {
      cleanup();
    }
  });

  it('allows switching tabs freely in SettingsWorkspaceView even when initialTab is set, and hides AI in classroomMode', () => {
    const { container, root, cleanup } = mount(
      createElement(SettingsWorkspaceView, {
        initialTab: 'shortcuts',
      })
    );

    try {
      expect(container.textContent).toContain('Сбросить клавиши');

      // Click "Темы и цвета" -> must switch and NOT snap back to 'shortcuts'
      const appearanceTab = Array.from(container.querySelectorAll('[role="tab"]')).find((b) =>
        b.textContent?.includes('Темы и цвета')
      ) as HTMLButtonElement;
      expect(appearanceTab).toBeDefined();
      act(() => appearanceTab.click());

      expect(appearanceTab.getAttribute('aria-selected')).toBe('true');
      expect(container.textContent).toContain('Расположение панелей');

      // Classroom mode hides AI tab completely
      act(() => {
        useRuntimePolicyStore.setState({
          policy: { ...DEFAULT_RUNTIME_POLICY, classroomMode: true, aiEnabled: false },
          loaded: true,
        });
        root.render(
          createElement(SettingsWorkspaceView, {
            initialTab: 'ai',
          })
        );
      });
      const tabLabels = Array.from(container.querySelectorAll('[role="tab"]')).map((el) =>
        el.textContent?.trim()
      );
      expect(tabLabels).not.toContain('ИИ');
      expect(container.textContent).toContain('Расположение панелей');
    } finally {
      cleanup();
    }
  });

  it('cancels shortcut recording on Escape without closing HomeScreen and resets AI key visibility when leaving Settings', () => {
    const onReturnToCanvas = vi.fn();
    useSettingsStore.setState({
      settings: {
        ...useSettingsStore.getState().settings,
        ai: {
          ...useSettingsStore.getState().settings.ai,
          provider: 'openai',
          openaiApiKey: 'sk-secret-home-test',
        },
      },
    });

    const { container, cleanup } = mount(
      createElement(HomeScreen, {
        isOpen: true,
        initialSection: 'settings',
        initialSettingsTab: 'shortcuts',
        canReturnToCanvas: true,
        activeDocumentName: 'Макет',
        onReturnToCanvas,
        onCreateDocument: vi.fn(),
        onOpenProject: vi.fn(),
        onOpenRecentProject: vi.fn(),
      })
    );

    try {
      // Start recording a shortcut
      const recordBtn = Array.from(container.querySelectorAll('button')).find(
        (b) => !b.hasAttribute('disabled') && b.textContent?.trim() === 'V'
      ) as HTMLButtonElement;
      expect(recordBtn).toBeDefined();
      act(() => recordBtn.click());
      expect(recordBtn.textContent).toContain('Нажмите…');

      // Pressing Escape cancels recording only; HomeScreen stays open!
      act(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      });
      expect(onReturnToCanvas).not.toHaveBeenCalled();
      expect(recordBtn.textContent).not.toContain('Нажмите…');

      // Switch to AI tab, reveal API key, leave Settings to Home, return -> key is hidden again
      const aiTab = Array.from(container.querySelectorAll('[role="tab"]')).find((b) =>
        b.textContent?.trim() === 'ИИ'
      ) as HTMLButtonElement;
      if (aiTab) {
        act(() => aiTab.click());
        const keyInput = container.querySelector('input[placeholder="sk-..."]') as HTMLInputElement;
        expect(keyInput.type).toBe('password');
        const eyeBtn = keyInput.parentElement!.querySelector('button')!;
        act(() => eyeBtn.click());
        expect(keyInput.type).toBe('text');

        const homeBtn = Array.from(container.querySelectorAll('button')).find(
          (b) => b.textContent?.trim() === 'Главная'
        )!;
        act(() => homeBtn.click());

        const settingsBtn = Array.from(container.querySelectorAll('button')).find(
          (b) => b.textContent?.trim() === 'Настройки'
        )!;
        act(() => settingsBtn.click());
        const aiTabAgain = Array.from(container.querySelectorAll('[role="tab"]')).find((b) =>
          b.textContent?.trim() === 'ИИ'
        ) as HTMLButtonElement;
        act(() => aiTabAgain.click());
        const reopenedKey = container.querySelector('input[placeholder="sk-..."]') as HTMLInputElement;
        expect(reopenedKey.type).toBe('password');
      }
    } finally {
      cleanup();
    }
  });

  it('runs interactive live tour in TutorialSpotlight with step navigation, completion, and Escape', () => {
    const lesson = TUTORIAL_CHAPTERS[0].lessons[0];
    const onReturnToLesson = vi.fn();
    const onLessonCompleted = vi.fn();

    act(() => {
      useTutorialStore
        .getState()
        .highlightTarget(lesson.steps[0].target ?? null, lesson.steps[0].id);
    });

    const { container, cleanup } = mount(
      createElement(TutorialSpotlight, {
        onEnsurePanel: vi.fn(),
        onReturnToLesson,
        onLessonCompleted,
      })
    );

    try {
      expect(container.textContent).toContain(lesson.title);
      expect(container.textContent).toContain(`Шаг 1 из ${lesson.steps.length}`);

      // Click "Далее" -> marks step 1 complete and advances to step 2
      const nextBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Далее')
      )!;
      act(() => nextBtn.click());
      expect(container.textContent).toContain(`Шаг 2 из ${lesson.steps.length}`);
      expect(useSettingsStore.getState().settings.tutorial.completedStepIds).toContain(
        lesson.steps[0].id
      );

      // Click "К уроку" -> calls onReturnToLesson
      const backToLessonBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('К уроку')
      )!;
      act(() => backToLessonBtn.click());
      expect(onReturnToLesson).toHaveBeenCalledTimes(1);

      // Press Escape -> clears highlight
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        );
      });
      expect(useTutorialStore.getState().highlight).toBeNull();
    } finally {
      cleanup();
    }
  });

  it('keeps splash screen clean with baked Unbounded SVG wordmark, grid background, spinner, and current package version', () => {
    const html = readFileSync(resolve(process.cwd(), 'index.html'), 'utf8');
    expect(html).toContain('class="locus-splash-wordmark"');
    expect(html).toContain('aria-label="Locus"');
    expect(html).toContain('class="locus-splash-spinner"');
    expect(html).toContain(`class="locus-splash-version">${packageJson.version}</div>`);
    expect(html).toContain('background-size: 28px 28px');
  });
});
