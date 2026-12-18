import { useSettingsStore } from '../../core/settings';
import type { SmartShapeOptions, SmartShapePreset, ToolType } from '../../core/types';
import { NumberField } from '../InspectorControls';
import { Checkbox, Slider } from '../controls';

const SHAPE_PRESETS: Array<{ id: SmartShapePreset; label: string }> = [
  { id: 'ellipse', label: 'Круг' },
  { id: 'rect', label: 'Прямоугольник' },
  { id: 'polygon', label: 'Полигон' },
  { id: 'star', label: 'Звезда' },
  { id: 'capsule', label: 'Капсула' },
];

export interface InspectorToolOptionsProps {
  activeTool: ToolType;
  smartShapeOptions: SmartShapeOptions;
  pencilSmoothness: number;
  onChangeSmartShapeOptions: (patch: Partial<SmartShapeOptions>) => void;
  onChangePencilSmoothness: (val: number) => void;
}

export function InspectorToolOptions({
  activeTool,
  smartShapeOptions,
  pencilSmoothness,
  onChangeSmartShapeOptions,
  onChangePencilSmoothness,
}: InspectorToolOptionsProps) {
  const areaTextPlaceholder = useSettingsStore(
    (s) => s.settings.areaTextPlaceholder
  );
  return (
    <>
      {activeTool === 'text' && (
        <div className="flex flex-col gap-2 border-b border-paper-border p-3">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
            Текст
          </span>
          <Checkbox
            checked={areaTextPlaceholder}
            onChange={(checked) =>
              useSettingsStore
                .getState()
                .updateSettings({ areaTextPlaceholder: checked })
            }
            label="Рыба-текст при выделении области"
          />
          <p className="text-[10.5px] leading-snug text-paper-muted">
            Потяните рамку инструментом «Текст» — блок заполнится осмысленным
            текстом-заглушкой под ширину.
          </p>
        </div>
      )}

      {activeTool === 'pencil' && (
        <div className="flex flex-col gap-2 border-b border-paper-border p-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
              Карандаш
            </span>
            <span className="font-display text-[11px] text-paper-ink">
              {pencilSmoothness.toFixed(1)}
            </span>
          </div>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-paper-muted">Авто-сглаживание</span>
            <Slider
              value={pencilSmoothness}
              min={0.5}
              max={12}
              step={0.5}
              ariaLabel="Сглаживание карандаша"
              onChange={onChangePencilSmoothness}
            />
          </label>
        </div>
      )}

      {activeTool === 'shapeBuilder' && (
        <div className="flex flex-col gap-1 border-b border-paper-border p-3">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
            Конструктор фигур
          </span>
          <p className="text-[11px] leading-snug text-paper-muted">
            Проведите по пересечениям для объединения; Alt + клик или штрих — удалить область.
          </p>
        </div>
      )}

      {activeTool === 'knife' && (
        <div className="flex flex-col gap-1 border-b border-paper-border p-3">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
            Нож и Ножницы
          </span>
          <p className="text-[11px] leading-snug text-paper-muted">
            Проведите линию — разрезать фигуру (Shift — прямо); клик по контуру — точка разреза.
          </p>
        </div>
      )}

      {activeTool === 'blob' && (
        <div className="flex flex-col gap-2.5 border-b border-paper-border p-3">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
            Умная фигура
          </span>

          <div className="ui-seg-track grid grid-cols-2 gap-1 rounded-lg p-0.5">
            {SHAPE_PRESETS.map((preset) => {
              const active = smartShapeOptions.preset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onChangeSmartShapeOptions({ preset: preset.id })}
                  className={`flex min-h-6 items-center justify-center whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium transition-colors ${
                    active
                      ? 'ui-seg-active'
                      : 'text-paper-muted hover:text-paper-ink'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-paper-muted">Режим</span>
            <div className="ui-seg-track grid grid-cols-2 gap-1 rounded-lg p-0.5">
              {(
                [
                  { id: 'fill', label: 'Заливка' },
                  { id: 'outline', label: 'Контур' },
                ] as const
              ).map((mode) => {
                const active = (smartShapeOptions.styleMode ?? 'fill') === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => onChangeSmartShapeOptions({ styleMode: mode.id })}
                    className={`flex min-h-6 items-center justify-center rounded-md px-1.5 text-[11px] font-medium transition-colors ${
                      active
                        ? 'ui-seg-active'
                        : 'text-paper-muted hover:text-paper-ink'
                    }`}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>
          </div>

          {(smartShapeOptions.styleMode ?? 'fill') === 'outline' && (
            <NumberField
              label="Толщина контура (px)"
              value={smartShapeOptions.strokeWidth ?? 2}
              min={0.5}
              max={200}
              step={0.5}
              decimals={1}
              onCommit={(strokeWidth) => onChangeSmartShapeOptions({ strokeWidth })}
            />
          )}

          {(smartShapeOptions.preset === 'blob' ||
            smartShapeOptions.preset === 'polygon' ||
            smartShapeOptions.preset === 'star') && (
            <label className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px] text-paper-muted">
                <span>Точки / лучи</span>
                <span className="font-display text-paper-ink">{smartShapeOptions.points}</span>
              </div>
              <Slider
                value={smartShapeOptions.points}
                min={3}
                max={24}
                step={1}
                ariaLabel="Точки и лучи"
                onChange={(points) => onChangeSmartShapeOptions({ points })}
              />
            </label>
          )}

          {smartShapeOptions.preset === 'blob' && (
            <label className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px] text-paper-muted">
                <span>Неровность (Wobble)</span>
                <span className="font-display text-paper-ink">
                  {smartShapeOptions.wobble.toFixed(2)}
                </span>
              </div>
              <Slider
                value={smartShapeOptions.wobble}
                min={0}
                max={1}
                step={0.05}
                ariaLabel="Неровность"
                onChange={(wobble) => onChangeSmartShapeOptions({ wobble })}
              />
            </label>
          )}

          {smartShapeOptions.preset === 'rect' && (
            <NumberField
              label="Скругление углов (px)"
              value={smartShapeOptions.cornerRadius}
              min={0}
              max={400}
              onCommit={(cornerRadius) => onChangeSmartShapeOptions({ cornerRadius })}
            />
          )}

          {smartShapeOptions.preset === 'star' && (
            <label className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px] text-paper-muted">
                <span>Внутренний радиус</span>
                <span className="font-display text-paper-ink">
                  {smartShapeOptions.innerRadiusRatio.toFixed(2)}
                </span>
              </div>
              <Slider
                value={smartShapeOptions.innerRadiusRatio}
                min={0.1}
                max={0.9}
                step={0.05}
                ariaLabel="Внутренний радиус"
                onChange={(innerRadiusRatio) =>
                  onChangeSmartShapeOptions({ innerRadiusRatio })
                }
              />
            </label>
          )}
        </div>
      )}
    </>
  );
}
