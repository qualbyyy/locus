import {
  createComponentFromSelection,
  detachInstance,
  resetInstanceOverrides,
  resizeFrameLayer,
} from '../../core/commands';
import { useEditorStore } from '../../core/store';
import type {
  FrameLayer,
  HorizontalConstraint,
  InstanceLayer,
  Layer,
  LayerConstraints,
  VerticalConstraint,
} from '../../core/types';
import { Checkbox, ScrubPill, Select } from '../controls';
import { NumberField } from '../InspectorControls';
import { PaintEditor } from './PaintEditor';

const H_CONSTRAINTS: Array<{ value: HorizontalConstraint; label: string }> = [
  { value: 'left', label: 'Слева' },
  { value: 'right', label: 'Справа' },
  { value: 'left-right', label: 'Слева и справа' },
  { value: 'center', label: 'По центру' },
  { value: 'scale', label: 'Масштаб' },
];

const V_CONSTRAINTS: Array<{ value: VerticalConstraint; label: string }> = [
  { value: 'top', label: 'Сверху' },
  { value: 'bottom', label: 'Снизу' },
  { value: 'top-bottom', label: 'Сверху и снизу' },
  { value: 'center', label: 'По центру' },
  { value: 'scale', label: 'Масштаб' },
];

export function InspectorFrameSection({
  layer,
  documentColors,
  onUpdateLayers,
}: {
  layer: FrameLayer;
  documentColors: string[];
  onUpdateLayers: (
    layerIds: string[],
    patch: Partial<Layer> | ((layer: Layer) => Layer)
  ) => void;
}) {
  const uniformRadius =
    typeof layer.cornerRadius === 'number'
      ? layer.cornerRadius
      : Array.isArray(layer.cornerRadius)
        ? layer.cornerRadius[0]
        : 0;

  return (
    <div className="flex flex-col gap-2.5 border-t border-ui-border-soft pt-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-paper-muted">Фрейм</span>
        <Checkbox
          checked={layer.clipContent}
          onChange={(clipContent) => onUpdateLayers([layer.id], { clipContent })}
          label="Обрезать"
        />
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <NumberField
          label="Ширина"
          value={layer.width}
          min={1}
          decimals={1}
          onCommit={(w) => resizeFrameLayer(layer.id, w, layer.height)}
        />
        <NumberField
          label="Высота"
          value={layer.height}
          min={1}
          decimals={1}
          onCommit={(h) => resizeFrameLayer(layer.id, layer.width, h)}
        />
      </div>

      <ScrubPill
        label="Скругление"
        value={uniformRadius}
        min={0}
        max={Math.floor(Math.min(layer.width, layer.height) / 2)}
        step={1}
        unit="px"
        defaultValue={0}
        onChange={(cornerRadius) => onUpdateLayers([layer.id], { cornerRadius })}
      />

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] text-paper-muted">Фон фрейма</span>
          {layer.fill !== null ? (
            <button
              type="button"
              onClick={() => onUpdateLayers([layer.id], { fill: null })}
              className="text-[11px] text-paper-muted hover:text-paper-danger"
            >
              Убрать
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onUpdateLayers([layer.id], { fill: '#ffffff' })}
              className="text-[11px] text-paper-accent hover:underline"
            >
              Добавить
            </button>
          )}
        </div>
        {layer.fill !== null && (
          <PaintEditor
            value={layer.fill}
            documentColors={documentColors}
            onChange={(fill) => onUpdateLayers([layer.id], { fill })}
          />
        )}
      </div>

      {layer.isComponent ? (
        <div className="flex items-center justify-between rounded-lg bg-purple-500/15 px-2.5 py-1.5 text-[11px] font-medium text-purple-300">
          <span>❖ Мастер-компонент</span>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => createComponentFromSelection([layer.id])}
          className="flex h-7 items-center justify-center gap-1.5 rounded-lg bg-ui-control text-[11px] font-medium text-paper-ink transition-colors hover:bg-paper-hover"
        >
          <span className="text-purple-400">❖</span>
          <span>Создать компонент (Ctrl+Alt+K)</span>
        </button>
      )}
    </div>
  );
}

export function InspectorInstanceSection({
  layer,
}: {
  layer: InstanceLayer;
}) {
  const overrideCount = Object.keys(layer.overrides ?? {}).length;

  return (
    <div className="flex flex-col gap-1.5 border-t border-ui-border-soft pt-2.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-medium text-purple-300">◇ Экземпляр компонента</span>
        {overrideCount > 0 && (
          <span className="font-display text-[10px] text-paper-muted">
            {overrideCount} изм.
          </span>
        )}
      </div>
      <button
        type="button"
        onClick={() =>
          useEditorStore.setState({ selectedIds: [layer.masterId], selectedNode: null })
        }
        className="flex h-7 items-center justify-center rounded-lg bg-ui-control text-[11px] text-paper-ink transition-colors hover:bg-paper-hover"
      >
        Перейти к мастеру
      </button>
      {overrideCount > 0 && (
        <button
          type="button"
          onClick={() => resetInstanceOverrides(layer.id)}
          className="flex h-7 items-center justify-center rounded-lg bg-ui-control text-[11px] text-paper-ink transition-colors hover:bg-paper-hover"
        >
          Сбросить overrides
        </button>
      )}
      <button
        type="button"
        onClick={() => detachInstance(layer.id)}
        className="flex h-7 items-center justify-center rounded-lg bg-ui-control text-[11px] text-paper-muted transition-colors hover:bg-paper-hover hover:text-paper-ink"
      >
        Отвязать (Ctrl+Alt+B)
      </button>
    </div>
  );
}

export function InspectorConstraintsSection({
  layer,
  onUpdateLayers,
}: {
  layer: Layer;
  onUpdateLayers: (
    layerIds: string[],
    patch: Partial<Layer> | ((layer: Layer) => Layer)
  ) => void;
}) {
  const c: LayerConstraints = layer.constraints ?? {
    horizontal: 'left',
    vertical: 'top',
  };

  const update = (patch: Partial<LayerConstraints>) => {
    onUpdateLayers([layer.id], {
      constraints: { ...c, ...patch },
    });
  };

  const isH = (val: HorizontalConstraint) => c.horizontal === val;
  const isV = (val: VerticalConstraint) => c.vertical === val;

  return (
    <div className="flex flex-col gap-2 border-t border-ui-border-soft pt-2.5">
      <span className="text-[11px] font-medium text-paper-muted">Привязки (Constraints)</span>
      <div className="flex items-center gap-2.5">
        {/* Visual cross-hair widget */}
        <div className="relative h-14 w-14 shrink-0 rounded-lg bg-ui-control">
          <div className="absolute inset-3.5 rounded-sm border border-paper-border" />
          <button
            type="button"
            title="Слева"
            onClick={() => update({ horizontal: 'left' })}
            className={`absolute left-1 top-1/2 h-1 w-2.5 -translate-y-1/2 rounded-full ${
              isH('left') || isH('left-right') ? 'bg-paper-accent' : 'bg-paper-muted/40'
            }`}
          />
          <button
            type="button"
            title="Справа"
            onClick={() => update({ horizontal: 'right' })}
            className={`absolute right-1 top-1/2 h-1 w-2.5 -translate-y-1/2 rounded-full ${
              isH('right') || isH('left-right') ? 'bg-paper-accent' : 'bg-paper-muted/40'
            }`}
          />
          <button
            type="button"
            title="Сверху"
            onClick={() => update({ vertical: 'top' })}
            className={`absolute top-1 left-1/2 h-2.5 w-1 -translate-x-1/2 rounded-full ${
              isV('top') || isV('top-bottom') ? 'bg-paper-accent' : 'bg-paper-muted/40'
            }`}
          />
          <button
            type="button"
            title="Снизу"
            onClick={() => update({ vertical: 'bottom' })}
            className={`absolute bottom-1 left-1/2 h-2.5 w-1 -translate-x-1/2 rounded-full ${
              isV('bottom') || isV('top-bottom') ? 'bg-paper-accent' : 'bg-paper-muted/40'
            }`}
          />
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Select
            ariaLabel="Горизонтальная привязка"
            value={c.horizontal}
            options={H_CONSTRAINTS}
            onChange={(v) => update({ horizontal: v as HorizontalConstraint })}
          />
          <Select
            ariaLabel="Вертикальная привязка"
            value={c.vertical}
            options={V_CONSTRAINTS}
            onChange={(v) => update({ vertical: v as VerticalConstraint })}
          />
        </div>
      </div>
    </div>
  );
}
