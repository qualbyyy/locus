import { useEffect, useRef, useState } from 'react';
import {
  Grid3x3,
  Info,
  Keyboard,
  Lock,
  Palette,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import { useAiModelsStore } from '../ai/modelsStore';
import { isAiDisabled, useRuntimePolicyStore } from '../core/runtimePolicy';
import { useSettingsStore } from '../core/settings';
import type { ShortcutActionId } from '../core/shortcuts';
import type { Scene } from '../core/types';
import { IS_WEB_DEMO, isTauri } from '../platform/io';
import { AboutTab } from './settings/AboutTab';
import { AiTab } from './settings/AiTab';
import { AppearanceTab } from './settings/AppearanceTab';
import { CanvasTab } from './settings/CanvasTab';
import { ShortcutsTab } from './settings/ShortcutsTab';
import { TechTab } from './settings/TechTab';

export type SettingsTabId =
  | 'appearance'
  | 'canvas'
  | 'tech'
  | 'shortcuts'
  | 'ai'
  | 'about';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRestoreDraft?: (scene: Scene) => void;
  initialTab?: SettingsTabId | null;
  onOpenTutorial?: () => void;
  onLockedFeature?: (featureName: string) => void;
}

const TABS: Array<{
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

export function SettingsModal({
  isOpen,
  onClose,
  onRestoreDraft,
  initialTab = null,
  onOpenTutorial,
  onLockedFeature,
}: SettingsModalProps) {
  const settings = useSettingsStore((s) => s.settings);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const runtimePolicy = useRuntimePolicyStore((s) => s.policy);
  const aiDisabled = isAiDisabled(runtimePolicy, settings.hideAi, settings.aiLockHash);
  const visibleTabs = aiDisabled ? TABS.filter((tab) => tab.id !== 'ai') : TABS;
  const setShortcutOverride = useSettingsStore((s) => s.setShortcutOverride);
  const resetShortcuts = useSettingsStore((s) => s.resetShortcuts);
  const resetSettings = useSettingsStore((s) => s.resetSettings);

  const [activeTab, setActiveTab] = useState<SettingsTabId>('appearance');
  const contentScrollRef = useRef<HTMLDivElement | null>(null);
  const [recordingAction, setRecordingAction] = useState<ShortcutActionId | null>(
    null
  );
  const [shortcutConflict, setShortcutConflict] = useState<string | null>(null);
  const fetchedModelsMap = useAiModelsStore((s) => s.fetchedModelsMap);
  const setFetchedModelsMap = useAiModelsStore((s) => s.setFetchedModelsMap);

  useEffect(() => {
    if (!isOpen) {
      setRecordingAction(null);
      setShortcutConflict(null);
      return;
    }
    const blockedShortcutsTab = !isTauri() && initialTab === 'shortcuts';
    if (initialTab && !(aiDisabled && initialTab === 'ai') && !blockedShortcutsTab) {
      setActiveTab(initialTab);
    } else if ((aiDisabled && initialTab === 'ai') || blockedShortcutsTab) {
      setActiveTab('appearance');
    }
    if (contentScrollRef.current) {
      contentScrollRef.current.scrollTop = 0;
    }
  }, [aiDisabled, isOpen, initialTab]);

  useEffect(() => {
    if (aiDisabled && activeTab === 'ai') {
      setActiveTab('appearance');
    }
  }, [aiDisabled, activeTab]);

  useEffect(() => {
    if (!isOpen || !contentScrollRef.current) return;
    contentScrollRef.current.scrollTop = 0;
  }, [activeTab, isOpen]);

  useEffect(() => {
    if (!isOpen || recordingAction) return;

    const handleCloseKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', handleCloseKeyDown, false);
    return () => window.removeEventListener('keydown', handleCloseKeyDown, false);
  }, [isOpen, onClose, recordingAction]);

  const handleApplyAndClose = () => {
    updateSettings({});
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      onKeyDown={(e) => {
        if (
          e.defaultPrevented ||
          recordingAction ||
          e.key !== 'Enter' ||
          e.nativeEvent.isComposing
        ) {
          return;
        }
        const target = e.target as HTMLElement;
        if (target.closest('button, textarea, [role="listbox"]')) return;
        e.preventDefault();
        handleApplyAndClose();
      }}
      className="animate-fade-in ui-backdrop fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/55 p-4 sm:items-center"
    >
      <div className="animate-modal-in my-auto flex h-[min(540px,calc(100vh-2rem))] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-ui-border-soft bg-paper-panel ui-surface-shadow">
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-paper-border px-4">
          <span className="text-[14px] font-semibold text-paper-ink">
            Настройки <span className="font-brand font-bold tracking-tight">Locus</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            title="Закрыть (Esc)"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <nav className="flex w-48 shrink-0 flex-col gap-1 border-r border-paper-border bg-paper-bg/60 p-2">
            {visibleTabs.map(({ id, label, Icon }) => {
              const locked = !isTauri() && id === 'shortcuts';
              const active = !locked && activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  title={locked ? 'Недоступно в демо-версии' : undefined}
                  onClick={() => {
                    if (locked) {
                      onLockedFeature?.('Горячие клавиши');
                      return;
                    }
                    setActiveTab(id);
                    setRecordingAction(null);
                    setShortcutConflict(null);
                  }}
                  className={`flex h-8 items-center gap-2 rounded-lg px-2.5 text-left text-[12px] transition-colors ${
                    active
                      ? 'bg-paper-accent/15 font-medium text-paper-ink'
                      : locked
                        ? 'text-paper-muted/70 hover:bg-paper-hover hover:text-paper-muted'
                        : 'text-paper-ink hover:bg-paper-hover'
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 shrink-0 ${
                      active ? 'text-paper-accent' : 'text-paper-muted'
                    }`}
                    strokeWidth={1.75}
                  />
                  <span className="truncate">{label}</span>
                  {locked && (
                    <Lock className="ml-auto h-3 w-3 shrink-0 text-paper-muted/80" strokeWidth={1.8} />
                  )}
                </button>
              );
            })}
          </nav>

          <div ref={contentScrollRef} className="panel-scroll min-h-0 flex-1 p-4 pr-5">
            <div key={activeTab} className="animate-fade-in">
            {activeTab === 'appearance' && (
              <AppearanceTab
                settings={settings}
                updateSettings={updateSettings}
              />
            )}

            {activeTab === 'canvas' && (
              <CanvasTab settings={settings} updateSettings={updateSettings} />
            )}

            {activeTab === 'tech' && (
              <TechTab
                settings={settings}
                updateSettings={updateSettings}
                resetSettings={resetSettings}
                onRestoreDraft={onRestoreDraft}
              />
            )}

            {!IS_WEB_DEMO && activeTab === 'shortcuts' && (
              <ShortcutsTab
                customShortcuts={settings.customShortcuts}
                recordingAction={recordingAction}
                shortcutConflict={shortcutConflict}
                onSetRecordingAction={setRecordingAction}
                onSetShortcutConflict={setShortcutConflict}
                onSetShortcutOverride={setShortcutOverride}
                onResetShortcuts={resetShortcuts}
              />
            )}

            {!IS_WEB_DEMO && activeTab === 'ai' && !aiDisabled && (
              <AiTab
                ai={settings.ai}
                updateAi={(aiPatch) => updateSettings({ ai: aiPatch })}
                fetchedModelsMap={fetchedModelsMap}
                setFetchedModelsMap={setFetchedModelsMap}
              />
            )}

            {activeTab === 'about' && <AboutTab />}
            </div>
          </div>
        </div>

        <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-t border-paper-border px-4">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={
                isTauri()
                  ? onOpenTutorial
                  : () => onLockedFeature?.('Академия и обучение')
              }
              disabled={isTauri() && !onOpenTutorial}
              title={
                isTauri()
                  ? 'Открыть обучение (F1)'
                  : 'Академия и обучение — недоступно в демо-версии'
              }
              className={`flex h-7 items-center gap-1.5 rounded-lg border border-paper-border bg-paper-bg px-2.5 text-[12px] hover:bg-paper-hover disabled:cursor-not-allowed disabled:text-paper-muted disabled:opacity-60 ${
                isTauri() ? 'text-paper-ink' : 'text-paper-muted'
              }`}
            >
              <span>Обучение</span>
              {!isTauri() && (
                <Lock className="h-3 w-3 text-paper-muted/80" strokeWidth={1.8} />
              )}
            </button>
            <span className="truncate text-[11px] text-paper-muted">
              Настройки сохраняются автоматически
            </span>
          </div>
          <button
            type="button"
            onClick={handleApplyAndClose}
            title="Применить настройки и закрыть (Enter)"
            className="h-7 shrink-0 rounded-lg ui-cta px-3 text-[12px] font-medium  hover:opacity-90"
          >
            Применить
          </button>
        </div>
      </div>
    </div>
  );
}
