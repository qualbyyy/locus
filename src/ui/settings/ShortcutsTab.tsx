import { useEffect, type Dispatch, type SetStateAction } from 'react';
import { Lock, RotateCcw } from 'lucide-react';
import {
  eventToShortcutCombo,
  findShortcutConflict,
  formatShortcutCombo,
  getEffectiveShortcut,
  SHORTCUT_CATEGORY_LABELS,
  SHORTCUT_DEFINITIONS,
  type ShortcutActionId,
  type ShortcutCategory,
} from '../../core/shortcuts';

const SHORTCUT_CATEGORIES: ShortcutCategory[] = [
  'file',
  'tools',
  'edit',
  'view',
  'vector',
];

interface ShortcutsTabProps {
  customShortcuts: Record<string, string>;
  recordingAction: ShortcutActionId | null;
  shortcutConflict: string | null;
  onSetRecordingAction: Dispatch<SetStateAction<ShortcutActionId | null>>;
  onSetShortcutConflict: (msg: string | null) => void;
  onSetShortcutOverride: (actionId: string, combo: string | null) => void;
  onResetShortcuts: () => void;
  readOnly?: boolean;
  onLockedFeature?: (featureName: string) => void;
}

export function ShortcutsTab({
  customShortcuts,
  recordingAction,
  shortcutConflict,
  onSetRecordingAction,
  onSetShortcutConflict,
  onSetShortcutOverride,
  onResetShortcuts,
  readOnly = false,
  onLockedFeature,
}: ShortcutsTabProps) {
  useEffect(() => {
    if (!recordingAction || readOnly) return;

    const handleRecordKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();

      if (
        event.key === 'Escape' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey
      ) {
        onSetRecordingAction(null);
        onSetShortcutConflict(null);
        return;
      }

      const combo = eventToShortcutCombo(event);
      if (!combo) return;

      const conflict = findShortcutConflict(
        recordingAction,
        combo,
        customShortcuts
      );
      if (conflict) {
        onSetShortcutConflict(
          `Комбинация ${formatShortcutCombo(combo)} уже занята: «${conflict.label}»`
        );
        return;
      }

      onSetShortcutOverride(recordingAction, combo);
      onSetRecordingAction(null);
      onSetShortcutConflict(null);
    };

    window.addEventListener('keydown', handleRecordKeyDown, true);
    return () => window.removeEventListener('keydown', handleRecordKeyDown, true);
  }, [
    customShortcuts,
    onSetRecordingAction,
    onSetShortcutConflict,
    onSetShortcutOverride,
    recordingAction,
  ]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        {readOnly ? (
          <span className="inline-flex items-center gap-1.5 text-[11px] text-paper-muted">
            <Lock className="h-3 w-3 shrink-0" strokeWidth={1.8} />
            Только просмотр — переназначение клавиш доступно в версии для ПК.
          </span>
        ) : (
          <span className="text-[11px] text-paper-muted">
            Нажмите на клавишу, чтобы переназначить. Конфликты с занятыми (включая I и E) проверяются автоматически.
          </span>
        )}
        <button
          type="button"
          title={readOnly ? 'Недоступно в демо-версии' : undefined}
          onClick={() => {
            if (readOnly) {
              onLockedFeature?.('Настройка горячих клавиш');
              return;
            }
            onResetShortcuts();
            onSetRecordingAction(null);
            onSetShortcutConflict(null);
          }}
          className={`ui-press ui-focus-ring flex h-7 shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-ui-control px-2.5 text-[11px] shadow-[var(--shadow-btn)] hover:border-[var(--border-hover)] hover:bg-paper-hover ${
            readOnly ? 'text-paper-muted' : 'text-paper-ink'
          }`}
        >
          <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
          <span>Сбросить клавиши</span>
          {readOnly && (
            <Lock className="h-3 w-3 text-paper-muted/80" strokeWidth={1.8} />
          )}
        </button>
      </div>

      {shortcutConflict && (
        <div className="rounded-lg border border-paper-danger/50 bg-paper-danger/10 px-3 py-1.5 text-[11px] text-paper-danger">
          {shortcutConflict}
        </div>
      )}

      {SHORTCUT_CATEGORIES.map((category) => (
        <div key={category} className="flex flex-col gap-1">
          <span className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
            {SHORTCUT_CATEGORY_LABELS[category]}
          </span>
          <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-chrome)]/60">
            {SHORTCUT_DEFINITIONS.filter(
              (d) => d.category === category
            ).map((def) => {
              const effective = getEffectiveShortcut(
                def.id,
                customShortcuts
              );
              const isRecording = recordingAction === def.id;
              const isOverridden = Boolean(customShortcuts[def.id]);
              return (
                <div
                  key={def.id}
                  className="flex items-center justify-between gap-2 px-3 py-1.5"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-[12px] text-paper-ink">
                      {def.label}
                    </span>
                    {def.note && (
                      <span className="rounded-lg border border-paper-border bg-paper-panel px-1.5 py-0.2 text-[10px] text-paper-muted">
                        {def.note}
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {!readOnly && isOverridden && (
                      <button
                        type="button"
                        title="Вернуть стандартную клавишу"
                        onClick={() =>
                          onSetShortcutOverride(def.id, null)
                        }
                        className="text-paper-muted hover:text-paper-ink"
                      >
                        <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={!readOnly && def.editable === false}
                      title={
                        readOnly
                          ? 'Переназначение клавиш недоступно в демо-версии'
                          : undefined
                      }
                      onClick={() => {
                        if (readOnly) {
                          onLockedFeature?.('Настройка горячих клавиш');
                          return;
                        }
                        if (def.editable === false) return;
                        onSetShortcutConflict(null);
                        onSetRecordingAction((prev) =>
                          prev === def.id ? null : def.id
                        );
                      }}
                      className={`ui-focus-ring inline-flex min-w-20 items-center justify-center gap-1 rounded-lg border px-2 py-0.5 font-display text-[11px] transition-colors ${
                        isRecording && !readOnly
                          ? 'border-[var(--tool-active-bg)] bg-[var(--tool-active-bg)] text-[var(--tool-active-fg)]'
                          : readOnly
                            ? 'border-[var(--border-subtle)] bg-paper-panel text-paper-muted hover:bg-paper-hover'
                            : def.editable === false
                              ? 'border-[var(--border-subtle)] bg-paper-panel text-paper-muted opacity-65'
                              : 'border-[var(--border-subtle)] bg-paper-panel text-paper-ink hover:border-[var(--border-active)]'
                      }`}
                    >
                      <span>
                        {isRecording && !readOnly
                          ? 'Нажмите…'
                          : formatShortcutCombo(effective)}
                      </span>
                      {readOnly && (
                        <Lock
                          className="h-2.5 w-2.5 shrink-0 text-paper-muted/75"
                          strokeWidth={1.8}
                        />
                      )}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
