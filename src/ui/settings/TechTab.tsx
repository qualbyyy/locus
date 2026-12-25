import { useEffect, useState } from 'react';
import { Lock, RotateCcw, Unlock } from 'lucide-react';
import {
  AI_LOCK_MIN_LENGTH,
  hashAiLockPassword,
  verifyAiLockPassword,
} from '../../core/aiLock';
import {
  PERFORMANCE_MODE_LABELS,
  PERFORMANCE_MODE_ORDER,
  PERFORMANCE_TIER_LABELS,
  resolvePerformanceConfig,
} from '../../core/performance';
import { useRuntimePolicyStore } from '../../core/runtimePolicy';
import {
  type AppSettings,
  type SettingsPatch,
  loadSceneDraft,
  useSettingsStore,
} from '../../core/settings';
import type { Scene } from '../../core/types';
import { isTauri } from '../../platform/io';
import {
  clearCustomCatalog,
  CUSTOM_CATALOG_MAX_BYTES_DESKTOP,
  CUSTOM_CATALOG_MAX_BYTES_WEB,
  listCustomCatalog,
} from '../catalogs/customStore';
import { Slider } from '../controls';
import { NumberField } from '../InspectorControls';
import { SettingNumberRow, ToggleRow } from './SettingsPrimitives';

interface TechTabProps {
  settings: AppSettings;
  updateSettings: (patch: SettingsPatch) => void;
  resetSettings: () => void;
  onRestoreDraft?: (scene: Scene) => void;
}

export function TechTab({
  settings,
  updateSettings,
  resetSettings,
  onRestoreDraft,
}: TechTabProps) {
  const lastAutosaveAt = useSettingsStore((s) => s.lastAutosaveAt);
  const runtimePolicy = useRuntimePolicyStore((s) => s.policy);
  const perf = resolvePerformanceConfig(settings.performanceMode);
  const perfIndex = Math.max(0, PERFORMANCE_MODE_ORDER.indexOf(settings.performanceMode));
  const forcedNoAi = runtimePolicy.classroomMode || !runtimePolicy.aiEnabled;
  const isAiLocked = Boolean(settings.aiLockHash);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmClearCatalog, setConfirmClearCatalog] = useState(false);
  const [clearingCatalog, setClearingCatalog] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogStats, setCatalogStats] = useState<{ count: number; bytes: number } | null>(null);
  const [lockFormOpen, setLockFormOpen] = useState(false);
  const [lockPassword, setLockPassword] = useState('');
  const [lockConfirm, setLockConfirm] = useState('');
  const [unlockPassword, setUnlockPassword] = useState('');
  const [lockError, setLockError] = useState<string | null>(null);
  const [draftState, setDraftState] = useState<{
    savedAt: number;
    scene: Scene;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadSceneDraft().then((draft) => {
      if (!cancelled) {
        setDraftState(draft);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [lastAutosaveAt]);

  useEffect(() => {
    let cancelled = false;
    void listCustomCatalog()
      .then((list) => {
        if (!cancelled) {
          const bytes = list.reduce((sum, item) => sum + (item.byteSize || 0), 0);
          setCatalogStats({ count: list.length, bytes });
        }
      })
      .catch(() => {
        if (!cancelled) setCatalogStats(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const maxCatalogMb = Math.round(
    (isTauri() ? CUSTOM_CATALOG_MAX_BYTES_DESKTOP : CUSTOM_CATALOG_MAX_BYTES_WEB) /
      (1024 * 1024)
  );

  return (
    <div className="flex flex-col gap-4">
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
            Производительность
          </span>
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-paper-ink">
              {settings.performanceMode === 'auto'
                ? `Авто (${PERFORMANCE_TIER_LABELS[perf.tier]})`
                : PERFORMANCE_MODE_LABELS[settings.performanceMode]}
            </span>
            {settings.performanceMode !== 'auto' && (
              <button
                type="button"
                title="Сбросить на Авто"
                aria-label="Сбросить профиль производительности на Авто"
                onClick={() => updateSettings({ performanceMode: 'auto' })}
                className="flex h-5 w-5 items-center justify-center rounded-md text-paper-muted hover:bg-ui-control hover:text-paper-ink"
              >
                <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-chrome)]/75 px-3.5 py-3">
          <Slider
            size="md"
            min={0}
            max={PERFORMANCE_MODE_ORDER.length - 1}
            step={1}
            ticks={[0, 1, 2, 3]}
            value={perfIndex}
            ariaLabel="Режим производительности"
            formatValue={(idx) =>
              PERFORMANCE_MODE_LABELS[PERFORMANCE_MODE_ORDER[Math.round(idx)] ?? 'auto']
            }
            onChange={(idx) => {
              const mode = PERFORMANCE_MODE_ORDER[Math.round(idx)] ?? 'auto';
              updateSettings({ performanceMode: mode });
            }}
          />
          <div className="relative h-4 w-full text-[10px]">
            {PERFORMANCE_MODE_ORDER.map((mode, idx) => {
              const active = settings.performanceMode === mode;
              const lastIdx = PERFORMANCE_MODE_ORDER.length - 1;
              const ratio = lastIdx > 0 ? idx / lastIdx : 0;
              const alignClass =
                idx === 0
                  ? 'translate-x-0 text-left'
                  : idx === lastIdx
                    ? '-translate-x-full text-right'
                    : '-translate-x-1/2 text-center';
              const leftCss =
                idx === 0
                  ? '0px'
                  : idx === lastIdx
                    ? '100%'
                    : `calc(0.625rem + ${ratio} * (100% - 1.25rem))`;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => updateSettings({ performanceMode: mode })}
                  style={{ left: leftCss }}
                  className={`absolute top-0 whitespace-nowrap transition-colors ${alignClass} ${
                    active
                      ? 'font-medium text-paper-ink'
                      : 'text-paper-muted hover:text-paper-ink'
                  }`}
                >
                  {PERFORMANCE_MODE_LABELS[mode]}
                </button>
              );
            })}
          </div>
          <div className="text-[10px] text-paper-muted">
            DPR {perf.maxDpr >= 3 ? 'нативный' : perf.maxDpr.toFixed(1)} · кэш эффектов{' '}
            {perf.effectMaxDim}px / {Math.round(perf.effectCacheMaxBytes / 1048576)} МБ ·
            экспорт 100%
          </div>
        </div>
      </div>

      <div>
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
          Быстрые действия
        </div>
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-chrome)]/75 p-3.5">
          <NumberField
            label="Лимит истории Undo"
            value={settings.undoLimit}
            min={20}
            max={300}
            onCommit={(undoLimit) => updateSettings({ undoLimit })}
          />
          <NumberField
            label="Скорость зума колёсиком"
            value={settings.wheelZoomSpeed}
            min={0.5}
            max={2.5}
            step={0.1}
            decimals={2}
            onCommit={(wheelZoomSpeed) =>
              updateSettings({ wheelZoomSpeed })
            }
          />
          <NumberField
            label="Сдвиг стрелками (px)"
            value={settings.nudgeStep}
            min={1}
            max={50}
            onCommit={(nudgeStep) => updateSettings({ nudgeStep })}
          />
          <NumberField
            label="Сдвиг Shift + стрелка (px)"
            value={settings.nudgeShiftStep}
            min={2}
            max={100}
            onCommit={(nudgeShiftStep) =>
              updateSettings({ nudgeShiftStep })
            }
          />
        </div>
      </div>

      <div>
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
          Поведение
        </div>
        <div className="flex flex-col gap-2">
          <ToggleRow
            label="Анимации интерфейса"
            hint={
              perf.disableBackdropAndMotion
                ? 'Отключено профилем «Картошка»'
                : 'Отключите на слабом ПК — переходы и появления станут мгновенными'
            }
            checked={perf.disableBackdropAndMotion ? false : settings.animationsEnabled}
            disabled={perf.disableBackdropAndMotion}
            onChange={(animationsEnabled) =>
              updateSettings({ animationsEnabled })
            }
          />

          {isTauri() && (
            <>
              <ToggleRow
                label="Скрыть функции ИИ"
                hint={
                  forcedNoAi
                    ? 'Учебный режим активирован политикой класса (classroom.json / --classroom)'
                    : isAiLocked
                      ? 'ИИ заблокирован паролем — введите пароль ниже для разблокировки'
                      : 'Убирает кнопку ИИ, командную строку и вкладку настроек ИИ — удобно на занятиях'
                }
                checked={forcedNoAi || isAiLocked ? true : settings.hideAi}
                disabled={forcedNoAi || isAiLocked}
                onChange={(hideAi) => updateSettings({ hideAi })}
              />

              {!forcedNoAi && (
              <div
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.stopPropagation();
              }}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-chrome)]/75 px-3.5 py-2.5"
            >
              {isAiLocked ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setLockError(null);
                    void verifyAiLockPassword(unlockPassword, settings.aiLockHash).then(
                      (ok) => {
                        if (ok) {
                          updateSettings({ aiLockHash: null, hideAi: false });
                          setUnlockPassword('');
                          setLockError(null);
                        } else {
                          setLockError('Неверный пароль');
                        }
                      }
                    );
                  }}
                  className="flex flex-col gap-2"
                >
                  <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-paper-ink">
                    <Lock className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                    <span>ИИ защищён паролем</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="password"
                      value={unlockPassword}
                      onChange={(e) => {
                        setUnlockPassword(e.target.value);
                        setLockError(null);
                      }}
                      placeholder="Пароль для разблокировки ИИ"
                      className="ui-field h-7 flex-1 rounded-md px-2 text-[12px] text-paper-ink outline-none"
                    />
                    <button
                      type="submit"
                      className="flex h-7 shrink-0 items-center gap-1 rounded-md border border-paper-border bg-ui-control px-2.5 text-[11.5px] font-medium text-paper-ink hover:bg-paper-hover"
                    >
                      <Unlock className="h-3 w-3" strokeWidth={1.75} />
                      Разблокировать
                    </button>
                  </div>
                  {lockError && (
                    <div className="text-[11px] text-paper-danger">{lockError}</div>
                  )}
                </form>
              ) : lockFormOpen ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (lockPassword.length < AI_LOCK_MIN_LENGTH) {
                      setLockError(`Минимум ${AI_LOCK_MIN_LENGTH} символа`);
                      return;
                    }
                    if (lockPassword !== lockConfirm) {
                      setLockError('Пароли не совпадают');
                      return;
                    }
                    void hashAiLockPassword(lockPassword).then((hash) => {
                      updateSettings({ aiLockHash: hash, hideAi: true });
                      setLockPassword('');
                      setLockConfirm('');
                      setLockError(null);
                      setLockFormOpen(false);
                    });
                  }}
                  className="flex flex-col gap-2"
                >
                  <div className="text-[11.5px] font-medium text-paper-ink">
                    Установить пароль на включение ИИ
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="password"
                      value={lockPassword}
                      onChange={(e) => {
                        setLockPassword(e.target.value);
                        setLockError(null);
                      }}
                      placeholder="Новый пароль (от 4 символов)"
                      className="ui-field h-7 rounded-md px-2 text-[12px] text-paper-ink outline-none"
                    />
                    <input
                      type="password"
                      value={lockConfirm}
                      onChange={(e) => {
                        setLockConfirm(e.target.value);
                        setLockError(null);
                      }}
                      placeholder="Повторите пароль"
                      className="ui-field h-7 rounded-md px-2 text-[12px] text-paper-ink outline-none"
                    />
                  </div>
                  {lockError && (
                    <div className="text-[11px] text-paper-danger">{lockError}</div>
                  )}
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setLockFormOpen(false);
                        setLockPassword('');
                        setLockConfirm('');
                        setLockError(null);
                      }}
                      className="h-7 rounded-md border border-paper-border px-2.5 text-[11px] text-paper-muted hover:text-paper-ink"
                    >
                      Отмена
                    </button>
                    <button
                      type="submit"
                      className="ui-cta h-7 rounded-md px-3 text-[11px] font-medium"
                    >
                      Заблокировать
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-paper-muted">
                    Защита для учебного класса: без пароля тумблер ИИ нельзя включить обратно
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setLockError(null);
                      setLockFormOpen(true);
                    }}
                    className="flex h-7 shrink-0 items-center gap-1.5 rounded-md border border-paper-border bg-ui-control px-2.5 text-[11px] font-medium text-paper-ink hover:bg-paper-hover"
                  >
                    <Lock className="h-3 w-3" strokeWidth={1.75} />
                    Заблокировать паролем
                  </button>
                </div>
              )}
            </div>
          )}
            </>
          )}

          <ToggleRow
            label="Счётчик слоёв и узлов внизу холста"
            checked={settings.showPerfStats}
            onChange={(showPerfStats) => updateSettings({ showPerfStats })}
          />

          <ToggleRow
            label="Автосохранение черновика"
            hint="Сохраняет сцену локально для защиты от случайного закрытия"
            checked={settings.autosaveEnabled}
            onChange={(autosaveEnabled) =>
              updateSettings({ autosaveEnabled })
            }
          />
        </div>
      </div>

      {settings.autosaveEnabled && (
        <div>
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
            Интервал сохранения
          </div>
          <SettingNumberRow
            label="Интервал автосохранения (сек)"
            hint="Период записи резервной копии (15–300 сек)"
            value={settings.autosaveIntervalSec}
            min={15}
            max={300}
            onCommit={(autosaveIntervalSec) =>
              updateSettings({ autosaveIntervalSec })
            }
          />
        </div>
      )}

      <div>
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
          Каталог иконок
        </div>
        <div className="flex flex-col gap-2">
          <ToggleRow
            label="Онлайн-каталог Iconify"
            hint="Открывает поиск по 200 000+ иконок. Отключите для полной работы без сети"
            checked={settings.onlineIconsEnabled}
            onChange={(onlineIconsEnabled) => updateSettings({ onlineIconsEnabled })}
          />
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-chrome)]/75 px-3.5 py-2.5">
            <div className="text-[11px] text-paper-muted tabular-nums">
              {catalogStats
                ? `Библиотека "Мои": ${catalogStats.count} шт. · ${(catalogStats.bytes / (1024 * 1024)).toFixed(1)} из ${maxCatalogMb} МБ`
                : 'Локальная библиотека "Мои" недоступна'}
            </div>
            {catalogStats && catalogStats.count > 0 && (
              confirmClearCatalog ? (
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={clearingCatalog}
                    onClick={() => {
                      setConfirmClearCatalog(false);
                      setCatalogError(null);
                    }}
                    className="h-7 rounded-lg border border-paper-border bg-paper-bg px-2.5 text-[11px] text-paper-ink hover:bg-paper-hover disabled:opacity-50"
                  >
                    Нет
                  </button>
                  <button
                    type="button"
                    disabled={clearingCatalog}
                    onClick={() => {
                      if (clearingCatalog) return;
                      setClearingCatalog(true);
                      setCatalogError(null);
                      void clearCustomCatalog()
                        .then(() => {
                          setCatalogStats({ count: 0, bytes: 0 });
                          setConfirmClearCatalog(false);
                        })
                        .catch((err) => {
                          setCatalogError(
                            err instanceof Error ? err.message : 'Не удалось очистить библиотеку'
                          );
                        })
                        .finally(() => {
                          setClearingCatalog(false);
                        });
                    }}
                    className="h-7 rounded-lg bg-paper-danger px-2.5 text-[11px] font-medium text-white hover:bg-paper-danger/90 disabled:opacity-50"
                  >
                    {clearingCatalog ? 'Очищаю...' : 'Очистить'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setCatalogError(null);
                    setConfirmClearCatalog(true);
                  }}
                  className="h-7 shrink-0 rounded-lg border border-paper-border bg-paper-panel px-2.5 text-[11px] font-medium text-paper-ink hover:bg-paper-hover"
                >
                  Очистить
                </button>
              )
            )}
          </div>
          {catalogError && (
            <div className="px-1 text-[11px] text-paper-danger">{catalogError}</div>
          )}
        </div>
      </div>

      <div>
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
            Черновик и восстановление
          </div>
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-chrome)]/75 px-3.5 py-2.5 transition-colors hover:border-[var(--border-hover)]">
            <div className="text-[11px] text-paper-muted">
              {draftState
                ? `Черновик: ${draftState.scene.name} (${new Date(
                    draftState.savedAt
                  ).toLocaleTimeString('ru-RU', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}, слоёв: ${draftState.scene.layers.length})`
                : 'Сохранённого черновика пока нет'}
            </div>
            <button
              type="button"
              disabled={!draftState || !onRestoreDraft}
              onClick={() => {
                if (draftState && onRestoreDraft) {
                  onRestoreDraft(draftState.scene);
                }
              }}
              className="h-7 shrink-0 rounded-lg border border-paper-border bg-paper-panel px-2.5 text-[11px] font-medium text-paper-ink hover:bg-paper-hover disabled:opacity-40 transition-colors"
            >
              Восстановить
            </button>
          </div>
        </div>

      <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-4">
        <span className="text-[11px] text-paper-muted">
          Вернуть все параметры к исходным значениям
        </span>
        {confirmReset ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              className="h-7 rounded-lg border border-paper-border bg-paper-bg px-2.5 text-[11px] text-paper-ink hover:bg-paper-hover transition-colors"
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={() => {
                resetSettings();
                setConfirmReset(false);
              }}
              className="h-7 rounded-lg bg-paper-danger px-2.5 text-[11px] font-medium text-white hover:bg-paper-danger/90 transition-colors"
            >
              Подтвердить сброс
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="flex h-7 items-center gap-1.5 rounded-lg border border-paper-border bg-paper-bg px-2.5 text-[11px] text-paper-danger hover:bg-paper-hover transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Сбросить настройки</span>
          </button>
        )}
      </div>
    </div>
  );
}
