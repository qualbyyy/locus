import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { inferImageMimeType } from '../../core/assets';
import { useCanvasBackdropStore } from '../../core/canvasBackdrop';
import type { AppSettings, SettingsPatch } from '../../core/settings';
import {
  getThemePreset,
  THEME_PRESETS,
  UI_SCALE_DEFAULT,
  UI_SCALE_MAX,
  UI_SCALE_MIN,
  UI_SCALE_STEP,
} from '../../core/themes';
import { pickOpenFile } from '../../platform/io';
import { Slider } from '../controls';
import { HexColorRow } from '../InspectorControls';

interface AppearanceTabProps {
  settings: AppSettings;
  updateSettings: (patch: SettingsPatch) => void;
}

export function AppearanceTab({ settings, updateSettings }: AppearanceTabProps) {
  const canvasBackdrop = useCanvasBackdropStore((s) => s.meta);
  const [canvasStatus, setCanvasStatus] = useState<string | null>(null);
  const [isCanvasImageLoading, setIsCanvasImageLoading] = useState(false);
  const [uiScalePreview, setUiScalePreview] = useState<number | null>(null);
  useEffect(() => {
    setUiScalePreview(null);
  }, [settings.uiScale]);
  const displayedUiScale = uiScalePreview ?? settings.uiScale;

  const activeThemePreset = getThemePreset(settings.themeId);

  const handlePickCanvasImage = async () => {
    setCanvasStatus(null);
    setIsCanvasImageLoading(true);
    try {
      const file = await pickOpenFile({
        title: 'Фон рабочей области',
        filters: [
          { name: 'Изображения', extensions: ['png', 'jpg', 'jpeg', 'webp'] },
        ],
      });
      if (!file) return;
      const mimeType = inferImageMimeType(file.name, file.bytes);
      if (!/^image\/(png|jpeg|webp)$/.test(mimeType)) {
        setCanvasStatus('Поддерживаются PNG, JPEG и WebP');
        return;
      }
      await useCanvasBackdropStore
        .getState()
        .save({ name: file.name, mimeType, bytes: file.bytes });
      setCanvasStatus(
        useCanvasBackdropStore.getState().warning ?? 'Фон рабочей области обновлён'
      );
    } catch (err) {
      setCanvasStatus(
        err instanceof Error
          ? `Не удалось загрузить изображение: ${err.message}`
          : `Не удалось загрузить изображение: ${String(err)}`
      );
    } finally {
      setIsCanvasImageLoading(false);
    }
  };

  const handleClearCanvasImage = async () => {
    await useCanvasBackdropStore.getState().clear();
    setCanvasStatus('Фото убрано');
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
          Тема
        </span>
        <div className="grid grid-cols-2 gap-2">
          {THEME_PRESETS.map((preset) => {
            const active = settings.themeId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => updateSettings({ themeId: preset.id })}
                className={`ui-focus-ring flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-all ui-press ${
                  active
                    ? 'ui-card-active'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-chrome)]/75 hover:border-[var(--border-hover)] hover:bg-paper-hover'
                }`}
              >
                <span className="text-[12px] font-medium text-paper-ink">
                  {preset.label}
                </span>
                <div className="flex items-center gap-1">
                  <span
                    className="h-3.5 w-3.5 rounded-sm border border-[var(--border-subtle)] ring-1 ring-black/15"
                    style={{ backgroundColor: preset.tokens.bg }}
                  />
                  <span
                    className="h-3.5 w-3.5 rounded-sm border border-[var(--border-subtle)] ring-1 ring-black/15"
                    style={{ backgroundColor: preset.tokens.panel }}
                  />
                  <span
                    className="h-3.5 w-3.5 rounded-sm border border-[var(--border-subtle)] ring-1 ring-black/15"
                    style={{ backgroundColor: preset.tokens.ink }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-3.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
          Расположение панелей
        </span>
        <div className="ui-seg-track grid grid-cols-2 gap-1 rounded-lg p-0.5">
          {([
            { id: 'standard' as const, label: 'Классика' },
            { id: 'swapped' as const, label: 'Зеркало' },
          ]).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateSettings({ panelArrangement: opt.id })}
              className={`rounded-md px-3 py-1.5 text-[12px] transition-colors ${
                settings.panelArrangement === opt.id
                  ? 'ui-seg-active font-medium'
                  : 'text-paper-muted hover:text-paper-ink'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
            Панель инструментов
          </span>
          {settings.toolbarPosition !== 'left' && (
            <button
              type="button"
              onClick={() => updateSettings({ toolbarPosition: 'left' })}
              title="Вернуть панель инструментов влево"
              aria-label="Вернуть панель инструментов влево"
              className="ui-focus-ring flex h-6 w-6 items-center justify-center rounded-md text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          )}
        </div>
        <div className="ui-seg-track grid grid-cols-3 gap-1 rounded-lg p-0.5">
          {([
            { id: 'left' as const, label: 'Слева' },
            { id: 'right' as const, label: 'Справа' },
            { id: 'floating' as const, label: 'Плавающая' },
          ]).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateSettings({ toolbarPosition: opt.id })}
              className={`rounded-md px-2.5 py-1.5 text-[12px] transition-colors ${
                settings.toolbarPosition === opt.id
                  ? 'ui-seg-active font-medium'
                  : 'text-paper-muted hover:text-paper-ink'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-1.5 border-t border-[var(--border-subtle)] pt-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
            Размер интерфейса
          </span>
          {(settings.layersWidth !== null || settings.inspectorWidth !== null) && (
            <button
              type="button"
              onClick={() => updateSettings({ layersWidth: null, inspectorWidth: null })}
              title="Сбросить ширину панелей"
              aria-label="Сбросить ширину панелей"
              className="ui-focus-ring flex h-6 w-6 items-center justify-center rounded-md text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-paper-ink tabular-nums">
              {displayedUiScale}%
            </span>
            {settings.uiScale !== 100 && (
              <button
                type="button"
                onClick={() => updateSettings({ uiScale: 100 })}
                title="Сбросить масштаб интерфейса (100%)"
                aria-label="Сбросить масштаб интерфейса (100%)"
                className="ui-focus-ring flex h-6 w-6 items-center justify-center rounded-md text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            )}
          </div>
          <Slider
            min={UI_SCALE_MIN}
            max={UI_SCALE_MAX}
            step={UI_SCALE_STEP}
            size="md"
            value={settings.uiScale}
            ariaLabel="Размер интерфейса"
            formatValue={(v) => `${v}%`}
            onPreviewChange={setUiScalePreview}
            onChange={(uiScale) => {
              setUiScalePreview(null);
              updateSettings({ uiScale });
            }}
          />
          <div className="relative h-4 w-full text-[10px] text-paper-muted tabular-nums">
            <span className="absolute top-0 left-0">{UI_SCALE_MIN}%</span>
            <span
              className="absolute top-0 -translate-x-1/2"
              style={{
                left: `calc(0.625rem + ${(UI_SCALE_DEFAULT - UI_SCALE_MIN) / (UI_SCALE_MAX - UI_SCALE_MIN)} * (100% - 1.25rem))`,
              }}
            >
              {UI_SCALE_DEFAULT}%
            </span>
            <span className="absolute top-0 right-0">{UI_SCALE_MAX}%</span>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t border-[var(--border-subtle)] pt-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span
              className="h-3.5 w-3.5 rounded-sm border border-[var(--border-subtle)] ring-1 ring-black/15"
              style={{
                backgroundColor:
                  settings.customCanvasBg ?? activeThemePreset.tokens.canvas,
              }}
            />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
              Фон вокруг артборда
            </span>
          </div>
          {settings.customCanvasBg ? (
            <button
              type="button"
              onClick={() => updateSettings({ customCanvasBg: null })}
              title="Сбросить цвет фона к теме"
              aria-label="Сбросить цвет фона к теме"
              className="ui-focus-ring flex h-6 w-6 items-center justify-center rounded-md text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                updateSettings({
                  customCanvasBg: activeThemePreset.tokens.canvas,
                })
              }
              className="ui-focus-ring rounded-md px-1.5 py-0.5 text-[11px] text-paper-muted transition-colors hover:bg-ui-control hover:text-paper-ink"
            >
              Задать свой цвет
            </button>
          )}
        </div>
        {settings.customCanvasBg && (
          <HexColorRow
            value={settings.customCanvasBg}
            onChange={(customCanvasBg) => updateSettings({ customCanvasBg })}
          />
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={isCanvasImageLoading}
            onClick={() => void handlePickCanvasImage()}
            className="ui-press ui-focus-ring rounded-lg border border-[var(--border-subtle)] bg-ui-control px-2.5 py-1 text-[11.5px] font-medium text-paper-ink shadow-[var(--shadow-btn)] transition-all hover:border-[var(--border-hover)] hover:bg-paper-hover disabled:opacity-50"
          >
            {isCanvasImageLoading ? 'Загрузка…' : 'Своё фото…'}
          </button>
          {canvasBackdrop && (
            <>
              <button
                type="button"
                onClick={() => void handleClearCanvasImage()}
                className="rounded-lg px-1.5 py-1 text-[11px] text-paper-muted hover:text-paper-danger"
              >
                Убрать фото
              </button>
              <span className="max-w-40 truncate text-[10px] text-paper-muted">
                {canvasBackdrop.name}
              </span>
            </>
          )}
        </div>
        {canvasStatus && (
          <span className="text-[10px] text-paper-muted">{canvasStatus}</span>
        )}
      </div>
    </div>
  );
}
