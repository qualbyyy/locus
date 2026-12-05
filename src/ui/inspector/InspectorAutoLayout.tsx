import { ArrowDown, ArrowRight, Plus, WrapText, X } from 'lucide-react';
import { DEFAULT_AUTO_LAYOUT } from '../../core/autoLayout';
import type { AutoLayoutConfig, FrameLayer, Layer, LayoutSizing } from '../../core/types';
import { ScrubPill, Select } from '../controls';
import { SegmentedButton } from '../InspectorControls';

const ALIGN_CELLS: Array<{
  justify: 'start' | 'center' | 'end';
  align: 'start' | 'center' | 'end';
  label: string;
}> = [
  { justify: 'start', align: 'start', label: 'Верхний левый' },
  { justify: 'center', align: 'start', label: 'Верхний центр' },
  { justify: 'end', align: 'start', label: 'Верхний правый' },
  { justify: 'start', align: 'center', label: 'Левый центр' },
  { justify: 'center', align: 'center', label: 'Центр' },
  { justify: 'end', align: 'center', label: 'Правый центр' },
  { justify: 'start', align: 'end', label: 'Нижний левый' },
  { justify: 'center', align: 'end', label: 'Нижний центр' },
  { justify: 'end', align: 'end', label: 'Нижний правый' },
];

const SIZING_OPTIONS: Array<{ value: LayoutSizing; label: string }> = [
  { value: 'fixed', label: 'Fixed' },
  { value: 'hug', label: 'Hug' },
  { value: 'fill', label: 'Fill' },
];

export function InspectorAutoLayoutSection({
  layer,
  onUpdateLayers,
}: {
  layer: FrameLayer;
  onUpdateLayers: (
    layerIds: string[],
    patch: Partial<Layer> | ((layer: Layer) => Layer)
  ) => void;
}) {
  const cfg = layer.autoLayout;
  const enabled = Boolean(cfg?.enabled);

  const patchCfg = (patch: Partial<AutoLayoutConfig>) => {
    const base = cfg ?? DEFAULT_AUTO_LAYOUT;
    onUpdateLayers([layer.id], {
      autoLayout: { ...base, enabled: true, ...patch },
    });
  };

  if (!enabled || !cfg) {
    return (
      <div className="flex items-center justify-between border-t border-ui-border-soft pt-2.5">
        <span className="text-[11px] font-medium text-paper-muted">Auto Layout</span>
        <button
          type="button"
          onClick={() => patchCfg({ enabled: true })}
          title="Включить Auto Layout (Shift+A)"
          className="flex h-6 items-center gap-1 rounded-lg bg-ui-control px-2 text-[11px] font-medium text-paper-ink hover:bg-paper-hover"
        >
          <Plus className="h-3 w-3 text-paper-accent" strokeWidth={2} />
          <span>Добавить</span>
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5 border-t border-ui-border-soft pt-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-paper-muted">Auto Layout</span>
        <button
          type="button"
          onClick={() => patchCfg({ enabled: false })}
          title="Выключить Auto Layout"
          className="flex h-5 w-5 items-center justify-center rounded-md text-paper-muted hover:bg-ui-control hover:text-paper-danger"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </div>

      <div className="flex items-center gap-1.5">
        <div className="flex min-w-0 flex-1 gap-1 rounded-lg bg-ui-control p-0.5">
          <button
            type="button"
            title="Горизонтально"
            onClick={() => patchCfg({ direction: 'horizontal' })}
            className={`flex h-6 flex-1 items-center justify-center rounded-md transition-colors ${
              cfg.direction === 'horizontal'
                ? 'bg-paper-accent text-white'
                : 'text-paper-muted hover:text-paper-ink'
            }`}
          >
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            title="Вертикально"
            onClick={() => patchCfg({ direction: 'vertical' })}
            className={`flex h-6 flex-1 items-center justify-center rounded-md transition-colors ${
              cfg.direction === 'vertical'
                ? 'bg-paper-accent text-white'
                : 'text-paper-muted hover:text-paper-ink'
            }`}
          >
            <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            title="Перенос строк (Wrap)"
            onClick={() => patchCfg({ wrap: !cfg.wrap })}
            className={`flex h-6 flex-1 items-center justify-center rounded-md transition-colors ${
              cfg.wrap
                ? 'bg-paper-accent text-white'
                : 'text-paper-muted hover:text-paper-ink'
            }`}
          >
            <WrapText className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>

        {/* 3x3 alignment grid */}
        <div className="grid shrink-0 grid-cols-3 gap-0.5 rounded-lg bg-ui-control p-1">
          {ALIGN_CELLS.map((cell) => {
            const mappedJustify =
              cfg.direction === 'horizontal' ? cell.justify : cell.align;
            const mappedAlign =
              cfg.direction === 'horizontal' ? cell.align : cell.justify;
            const active =
              cfg.justifyContent === mappedJustify && cfg.alignItems === mappedAlign;
            return (
              <button
                key={cell.label}
                type="button"
                title={cell.label}
                onClick={() =>
                  patchCfg({
                    justifyContent: mappedJustify,
                    alignItems: mappedAlign,
                  })
                }
                className={`h-2.5 w-2.5 rounded-[2px] transition-colors ${
                  active
                    ? 'bg-paper-accent'
                    : 'bg-paper-muted/30 hover:bg-paper-muted/70'
                }`}
              />
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <ScrubPill
          label="Отступ"
          value={cfg.gap}
          min={0}
          max={200}
          step={1}
          unit="px"
          defaultValue={12}
          onChange={(gap) => patchCfg({ gap })}
        />
        <ScrubPill
          label="Поля"
          value={cfg.paddingLeft}
          min={0}
          max={200}
          step={1}
          unit="px"
          defaultValue={16}
          onChange={(p) =>
            patchCfg({
              paddingTop: p,
              paddingRight: p,
              paddingBottom: p,
              paddingLeft: p,
            })
          }
        />
      </div>

      <div className="flex items-center gap-1">
        <SegmentedButton
          active={cfg.justifyContent !== 'space-between'}
          label="Обычный"
          onClick={() => patchCfg({ justifyContent: 'start' })}
        />
        <SegmentedButton
          active={cfg.justifyContent === 'space-between'}
          label="Space Between"
          onClick={() => patchCfg({ justifyContent: 'space-between' })}
        />
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <Select
          ariaLabel="Ширина фрейма"
          value={layer.sizingX ?? 'fixed'}
          options={SIZING_OPTIONS.filter((o) => o.value !== 'fill')}
          onChange={(v) => onUpdateLayers([layer.id], { sizingX: v as LayoutSizing })}
        />
        <Select
          ariaLabel="Высота фрейма"
          value={layer.sizingY ?? 'fixed'}
          options={SIZING_OPTIONS.filter((o) => o.value !== 'fill')}
          onChange={(v) => onUpdateLayers([layer.id], { sizingY: v as LayoutSizing })}
        />
      </div>
    </div>
  );
}

export function InspectorAutoLayoutChildSizing({
  layer,
  onUpdateLayers,
}: {
  layer: Layer;
  onUpdateLayers: (
    layerIds: string[],
    patch: Partial<Layer> | ((layer: Layer) => Layer)
  ) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5 border-t border-ui-border-soft pt-2.5">
      <span className="text-[11px] font-medium text-paper-muted">
        Размер в Auto Layout
      </span>
      <div className="grid grid-cols-2 gap-1.5">
        <Select
          ariaLabel="По горизонтали"
          value={layer.sizingX ?? 'fixed'}
          options={SIZING_OPTIONS.filter((o) => o.value !== 'hug')}
          onChange={(v) => onUpdateLayers([layer.id], { sizingX: v as LayoutSizing })}
        />
        <Select
          ariaLabel="По вертикали"
          value={layer.sizingY ?? 'fixed'}
          options={SIZING_OPTIONS.filter((o) => o.value !== 'hug')}
          onChange={(v) => onUpdateLayers([layer.id], { sizingY: v as LayoutSizing })}
        />
      </div>
    </div>
  );
}
