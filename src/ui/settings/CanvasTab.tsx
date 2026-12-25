import type { AppSettings, SettingsPatch } from '../../core/settings';
import { NumberField } from '../InspectorControls';
import { Slider } from '../controls';
import { SettingNumberRow, ToggleRow } from './SettingsPrimitives';

interface CanvasTabProps {
  settings: AppSettings;
  updateSettings: (patch: SettingsPatch) => void;
}

export function CanvasTab({ settings, updateSettings }: CanvasTabProps) {
  return (
    <div className="flex flex-col gap-4">
      <ToggleRow
        label="Показывать сетку на артборде"
        hint="Горячая клавиша: Ctrl+'"
        checked={settings.showGrid}
        onChange={(showGrid) => updateSettings({ showGrid })}
      />

      {settings.showGrid && (
        <div>
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
            Параметры сетки
          </div>
          <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-chrome)]/75 p-3.5">
            <div className="flex items-end justify-between gap-3">
              <div className="w-32">
                <NumberField
                  label="Шаг сетки (px)"
                  value={settings.gridSize}
                  min={4}
                  max={128}
                  onCommit={(gridSize) => updateSettings({ gridSize })}
                />
              </div>
              <div className="ui-seg-track inline-flex gap-0.5 rounded-lg p-0.5">
                {[8, 16, 32, 64].map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => updateSettings({ gridSize: size })}
                    className={`ui-focus-ring h-7 rounded-md px-2.5 font-display text-[11px] transition-colors ${
                      settings.gridSize === size
                        ? 'ui-seg-active font-medium text-paper-ink'
                        : 'text-paper-muted hover:text-paper-ink'
                    }`}
                  >
                    {size}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px] text-paper-muted">
                <span>Прозрачность сетки</span>
                <span className="font-display text-paper-ink">
                  {Math.round(settings.gridOpacity * 100)}%
                </span>
              </div>
              <Slider
                value={settings.gridOpacity}
                min={0.05}
                max={0.6}
                step={0.01}
                ariaLabel="Прозрачность сетки"
                formatValue={(v) => `${Math.round(v * 100)}%`}
                onChange={(gridOpacity) => updateSettings({ gridOpacity })}
              />
            </label>
          </div>
        </div>
      )}

      <div>
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
          Отображение холста
        </div>
        <div className="flex flex-col gap-2">
          <ToggleRow
            label="Показывать линейки"
            hint="Горячая клавиша: Ctrl+R"
            checked={settings.showRulers}
            onChange={(showRulers) => updateSettings({ showRulers })}
          />
          <ToggleRow
            label="Показывать направляющие"
            checked={settings.showGuides}
            onChange={(showGuides) => updateSettings({ showGuides })}
          />
          <ToggleRow
            label="Вылеты и метки печати"
            checked={settings.showPrintMarks}
            onChange={(showPrintMarks) => updateSettings({ showPrintMarks })}
          />
          <ToggleRow
            label="Подсветка объекта при наведении"
            hint="Показывать контур объекта под курсором в инструменте Выбор"
            checked={settings.showHoverPreview}
            onChange={(showHoverPreview) =>
              updateSettings({ showHoverPreview })
            }
          />
          <ToggleRow
            label="Рыба-текст в новых текстовых блоках"
            hint="Подставлять стартовый текст при создании рамки текста"
            checked={settings.areaTextPlaceholder}
            onChange={(areaTextPlaceholder) =>
              updateSettings({ areaTextPlaceholder })
            }
          />
        </div>
      </div>

      <div>
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
          Привязка и направляющие
        </div>
        <div className="flex flex-col gap-2">
          <ToggleRow
            label="Привязка к направляющим"
            checked={settings.snapToGuides}
            onChange={(snapToGuides) => updateSettings({ snapToGuides })}
          />
          <ToggleRow
            label="Привязка к сетке"
            hint="Удерживайте Ctrl при перетаскивании, чтобы временно отключить"
            checked={settings.snapToGrid}
            onChange={(snapToGrid) => updateSettings({ snapToGrid })}
          />
          <ToggleRow
            label="Умные направляющие (к объектам)"
            hint="Показывает линии выравнивания с соседними слоями"
            checked={settings.snapToObjects}
            onChange={(snapToObjects) => updateSettings({ snapToObjects })}
          />
          <ToggleRow
            label="Привязка к границам и центру артборда"
            checked={settings.snapToArtboard}
            onChange={(snapToArtboard) => updateSettings({ snapToArtboard })}
          />

          <SettingNumberRow
            label="Порог привязки (px)"
            hint="Дистанция срабатывания направляющих (2–20 px)"
            value={settings.snapThreshold}
            min={2}
            max={20}
            onCommit={(snapThreshold) =>
              updateSettings({ snapThreshold })
            }
          />
        </div>
      </div>
    </div>
  );
}
