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

  return (
    <section
      data-testid="home-settings-view"
      className="mx-auto flex w-full max-w-[820px] flex-col gap-4"
    >
      {/* Monolithic single-row tab bar (constant font-medium prevents width jitter) */}
      <div className="flex justify-center">
        <div
          role="tablist"
          aria-label="Разделы настроек"
          className="ui-seg-track flex w-full flex-nowrap items-center gap-0.5 overflow-x-auto rounded-xl p-1"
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
                aria-controls={`settings-panel-${id}`}
                tabIndex={active ? 0 : -1}
                type="button"
                onClick={() => selectTab(id)}
                onKeyDown={(e) => {
                  let targetIdx: number | null = null;
                  if (e.key === 'ArrowRight') {
                    targetIdx = (idx + 1) % visibleTabs.length;
                  } else if (e.key === 'ArrowLeft') {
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
                className={`flex h-8 flex-auto shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[12px] font-medium transition-colors ui-press ui-focus-ring ${
                  active
                    ? 'ui-seg-active text-paper-ink'
                    : 'text-paper-muted hover:text-paper-ink'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Spacious centered settings surface */}
      <div
        key={currentTab}
        role="tabpanel"
        id={`settings-panel-${currentTab}`}
        aria-labelledby={`settings-tab-${currentTab}`}
        className="animate-fade-in w-full rounded-2xl border border-[var(--border-subtle)] bg-paper-panel p-6 ui-surface-shadow"
      >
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

      <p className="text-center text-[11px] text-paper-muted">
        Настройки сохраняются автоматически · Ctrl+,
      </p>
    </section>
  );
}
