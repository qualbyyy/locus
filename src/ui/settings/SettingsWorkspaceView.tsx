import { useEffect, useRef, useState } from 'react';
import {
  Grid3x3,
  Info,
  Keyboard,
  Palette,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { useAiModelsStore } from '../../ai/modelsStore';
import { isAiDisabled, useRuntimePolicyStore } from '../../core/runtimePolicy';
import { useSettingsStore } from '../../core/settings';
import type { ShortcutActionId } from '../../core/shortcuts';
import type { Scene } from '../../core/types';
import { IS_WEB_DEMO } from '../../platform/io';
import type { SettingsTabId } from '../SettingsModal';
import { AboutTab } from './AboutTab';
import { AiTab } from './AiTab';
import { AppearanceTab } from './AppearanceTab';
import { CanvasTab } from './CanvasTab';
import { ShortcutsTab } from './ShortcutsTab';
import { TechTab } from './TechTab';

interface SettingsWorkspaceViewProps {
  initialTab?: SettingsTabId | null;
  activeTab?: SettingsTabId;
  onTabChange?: (tab: SettingsTabId) => void;
  onRestoreDraft?: (scene: Scene) => void;
  onLockedFeature?: (featureName: string) => void;
  onRecordingChange?: (recording: boolean) => void;
}

const SETTINGS_TABS: Array<{
  id: SettingsTabId;
  label: string;
  Icon: typeof Palette;
}> = [
  { id: 'appearance', label: 'Темы и цвета', Icon: Palette },
  { id: 'canvas', label: 'Холст и привязки', Icon: Grid3x3 },
  { id: 'tech', label: 'Технические', Icon: Wrench },
  { id: 'shortcuts', label: 'Горячие клавиши', Icon: Keyboard },
  { id: 'ai', label: 'ИИ', Icon: Sparkles },
  { id: 'about', label: 'О приложении', Icon: Info },
];

export function SettingsWorkspaceView({
  initialTab = null,
  activeTab: controlledTab,
  onTabChange,
  onRestoreDraft,
  onLockedFeature,
  onRecordingChange,
}: SettingsWorkspaceViewProps) {
  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const runtimePolicy = useRuntimePolicyStore((s) => s.policy);
  const aiDisabled = isAiDisabled(runtimePolicy, settings.hideAi, settings.aiLockHash);
  const hideAiTab = IS_WEB_DEMO || aiDisabled;
  const visibleTabs = hideAiTab
    ? SETTINGS_TABS.filter((tab) => tab.id !== 'ai')
    : SETTINGS_TABS;
  const setShortcutOverride = useSettingsStore((s) => s.setShortcutOverride);
  const resetShortcuts = useSettingsStore((s) => s.resetShortcuts);
  const resetSettings = useSettingsStore((s) => s.resetSettings);

  const [localTab, setLocalTab] = useState<SettingsTabId>(() =>
    initialTab && !(hideAiTab && initialTab === 'ai') ? initialTab : 'appearance'
  );
  const resolvedTab = controlledTab ?? localTab;
  const currentTab: SettingsTabId =
    hideAiTab && resolvedTab === 'ai' ? 'appearance' : resolvedTab;

  const [recordingAction, setRecordingAction] = useState<ShortcutActionId | null>(null);
  const [shortcutConflict, setShortcutConflict] = useState<string | null>(null);
  const fetchedModelsMap = useAiModelsStore((s) => s.fetchedModelsMap);
  const setFetchedModelsMap = useAiModelsStore((s) => s.setFetchedModelsMap);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (controlledTab !== undefined) return;
    if (initialTab && !(hideAiTab && initialTab === 'ai')) {
      setLocalTab(initialTab);
    } else if (hideAiTab && initialTab === 'ai') {
      setLocalTab('appearance');
    }
  }, [controlledTab, hideAiTab, initialTab]);

  useEffect(() => {
    if (hideAiTab && resolvedTab === 'ai') {
      setLocalTab('appearance');
      onTabChange?.('appearance');
    }
  }, [hideAiTab, onTabChange, resolvedTab]);

  useEffect(() => {
    onRecordingChange?.(recordingAction !== null);
    return () => onRecordingChange?.(false);
  }, [recordingAction, onRecordingChange]);

  const selectTab = (next: SettingsTabId) => {
    const safeNext = hideAiTab && next === 'ai' ? 'appearance' : next;
    setLocalTab(safeNext);
    onTabChange?.(safeNext);
    setRecordingAction(null);
    setShortcutConflict(null);
  };

  const currentMeta = visibleTabs.find((t) => t.id === currentTab) ?? visibleTabs[0];

  return (
    <section
      data-testid="home-settings-view"
      className="grid w-full max-w-[920px] grid-cols-1 items-start gap-6 md:grid-cols-[168px_minmax(0,1fr)] lg:grid-cols-[184px_minmax(0,680px)] lg:gap-8"
    >
      {/* Frameless sticky vertical navigation aligned to the header's left axis */}
      <div className="flex flex-col gap-3 md:sticky md:top-6 md:self-start">
        <nav
          role="tablist"
          aria-orientation="vertical"
          aria-label="Разделы настроек"
          className="flex flex-row gap-1 overflow-x-auto md:flex-col md:overflow-visible"
        >
          {visibleTabs.map(({ id, label, Icon }, idx) => {
            const active = currentTab === id;
            return (
              <button
                key={id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                id={`settings-tab-${id}`}
                role="tab"
                aria-selected={active}
                aria-controls={active ? `settings-panel-${id}` : undefined}
                tabIndex={active ? 0 : -1}
                type="button"
                onClick={() => selectTab(id)}
                onKeyDown={(e) => {
                  let targetIdx: number | null = null;
                  if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
                    targetIdx = (idx + 1) % visibleTabs.length;
                  } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
                    targetIdx = (idx - 1 + visibleTabs.length) % visibleTabs.length;
                  } else if (e.key === 'Home') {
                    targetIdx = 0;
                  } else if (e.key === 'End') {
                    targetIdx = visibleTabs.length - 1;
                  }
                  if (targetIdx !== null) {
                    e.preventDefault();
                    const nextTab = visibleTabs[targetIdx];
                    if (nextTab) {
                      selectTab(nextTab.id);
                      tabRefs.current[targetIdx]?.focus();
                    }
                  }
                }}
                className={`ui-focus-ring flex h-8 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-2.5 text-left text-[12.5px] font-medium transition-colors ${
                  active
                    ? 'bg-ui-control text-paper-ink'
                    : 'text-paper-muted hover:bg-ui-control/50 hover:text-paper-ink'
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    active ? 'text-paper-accent' : 'text-paper-muted'
                  }`}
                  strokeWidth={1.85}
                />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </nav>
        <p className="hidden px-2.5 text-[11px] leading-snug text-paper-muted md:block">
          Настройки сохраняются автоматически · Ctrl+,
        </p>
      </div>

      {/* Clean right content area aligned left */}
      <div
        key={currentTab}
        role="tabpanel"
        id={`settings-panel-${currentTab}`}
        aria-labelledby={`settings-tab-${currentTab}`}
        className="animate-fade-in flex w-full min-w-0 flex-col gap-4 rounded-2xl border border-[var(--border-subtle)] bg-paper-panel p-5 ui-surface-shadow"
      >
        <div className="border-b border-[var(--border-subtle)] pb-3">
          <h2 className="text-[15px] font-semibold tracking-tight text-paper-ink">
            {currentMeta?.label}
          </h2>
        </div>

        <div className="min-w-0">
          {currentTab === 'appearance' && (
            <AppearanceTab settings={settings} updateSettings={updateSettings} />
          )}

          {currentTab === 'canvas' && (
            <CanvasTab settings={settings} updateSettings={updateSettings} />
          )}

          {currentTab === 'tech' && (
            <TechTab
              settings={settings}
              updateSettings={updateSettings}
              resetSettings={resetSettings}
              onRestoreDraft={onRestoreDraft}
            />
          )}

          {currentTab === 'shortcuts' && (
            <ShortcutsTab
              customShortcuts={settings.customShortcuts}
              recordingAction={recordingAction}
              shortcutConflict={shortcutConflict}
              onSetRecordingAction={setRecordingAction}
              onSetShortcutConflict={setShortcutConflict}
              onSetShortcutOverride={setShortcutOverride}
              onResetShortcuts={resetShortcuts}
              onLockedFeature={onLockedFeature}
            />
          )}

          {!hideAiTab && currentTab === 'ai' && (
            <AiTab
              ai={settings.ai}
              updateAi={(aiPatch) => updateSettings({ ai: aiPatch })}
              fetchedModelsMap={fetchedModelsMap}
              setFetchedModelsMap={setFetchedModelsMap}
            />
          )}

          {currentTab === 'about' && <AboutTab />}
        </div>
      </div>

      <p className="text-center text-[11px] text-paper-muted md:hidden">
        Настройки сохраняются автоматически · Ctrl+,
      </p>
    </section>
  );
}
