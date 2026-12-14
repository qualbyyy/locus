import { Eye, EyeOff, Minus, Plus } from 'lucide-react';
import { createLayerId } from '../../core/commands';
import {
  getPrimaryVisibleFill,
  getPrimaryVisibleStroke,
  resolveLayerFills,
  resolveLayerStrokes,
  sanitizeDashArray,
} from '../../core/paint';
import { useEditorStore } from '../../core/store';
import type {
  Layer,
  PaintEntry,
  PathLayer,
  StrokeEntry,
  StrokeStyle,
} from '../../core/types';
import { ScrubPill } from '../controls';
import { NumberField, SegmentedButton } from '../InspectorControls';
import {
  collectDocumentColors,
  DocumentColorSwatches,
  PaintEditor,
} from './PaintEditor';

export { collectDocumentColors, DocumentColorSwatches };

const DEFAULT_STROKE: StrokeStyle = {
  color: '#1c1b1a',
  width: 2,
  lineCap: 'round',
  lineJoin: 'round',
};

const LINE_CAP_OPTIONS: Array<{
  value: NonNullable<StrokeStyle['lineCap']>;
  label: string;
}> = [
  { value: 'butt', label: 'Плоский' },
  { value: 'round', label: 'Круглый' },
  { value: 'square', label: 'Квадратный' },
];

const LINE_JOIN_OPTIONS: Array<{
  value: NonNullable<StrokeStyle['lineJoin']>;
  label: string;
}> = [
  { value: 'miter', label: 'Острый' },
  { value: 'round', label: 'Круглый' },
  { value: 'bevel', label: 'Скошенный' },
];

const FILL_RULE_OPTIONS: Array<{
  value: PathLayer['fillRule'];
  label: string;
  title: string;
}> = [
  { value: 'nonzero', label: 'Сплошная', title: 'Сплошная (nonzero)' },
  { value: 'evenodd', label: 'С вырезами', title: 'С вырезами (evenodd)' },
];

interface InspectorAppearanceProps {
  layer: PathLayer;
  documentColors: string[];
  onUpdateLayers: (
    layerIds: string[],
    patch: Partial<Layer> | ((layer: Layer) => Layer)
  ) => void;
}

export function InspectorAppearance({
  layer,
  documentColors,
  onUpdateLayers,
}: InspectorAppearanceProps) {
  const activeDash = layer.stroke ? sanitizeDashArray(layer.stroke.dashArray) : undefined;
  const dashMode: 'solid' | 'dashed' | 'dotted' = !activeDash
    ? 'solid'
    : activeDash[0] <= 2
      ? 'dotted'
      : 'dashed';

  const fills = resolveLayerFills(layer);
  const strokes = resolveLayerStrokes(layer);

  const commitFills = (nextFills: PaintEntry[]) => {
    onUpdateLayers([layer.id], {
      fills: nextFills,
      fill: getPrimaryVisibleFill(nextFills),
    });
  };

  const commitStrokes = (nextStrokes: StrokeEntry[]) => {
    onUpdateLayers([layer.id], {
      strokes: nextStrokes,
      stroke: getPrimaryVisibleStroke(nextStrokes),
    });
  };

  const updatePrimaryStroke = (nextStroke: StrokeStyle) => {
    if (layer.strokes && layer.strokes.length > 0) {
      const idx = layer.strokes.findIndex((s) => s.visible);
      const targetIdx = idx >= 0 ? idx : 0;
      const nextStrokes = layer.strokes.map((s, i) =>
        i === targetIdx ? { ...s, stroke: nextStroke } : s
      );
      commitStrokes(nextStrokes);
      return;
    }
    onUpdateLayers([layer.id], { stroke: nextStroke });
  };

  const hasFill = layer.fill !== null;
  const hasStroke = layer.stroke !== null;
  const showFillRule =
    hasFill && (layer.subpaths.length > 1 || layer.fillRule === 'evenodd');

  return (
    <div data-tour="inspector.appearance" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1 border-t border-ui-border-soft pt-2.5">
        <span className="text-[11px] text-paper-muted">Вид фигуры</span>
        <div className="flex gap-1">
          <SegmentedButton
            active={hasFill && !hasStroke}
            label="Заливка"
            title="Залитая фигура без контура"
            onClick={() => {
              const nextFill = layer.fill ?? layer.stroke?.color ?? '#1c1b1a';
              onUpdateLayers([layer.id], {
                fills: [
                  {
                    id: createLayerId('fill'),
                    paint: nextFill,
                    visible: true,
                    opacity: 1,
                  },
                ],
                fill: nextFill,
                strokes: [],
                stroke: null,
              });
            }}
          />
          <SegmentedButton
            active={!hasFill && hasStroke}
            label="Контур"
            title="Пустая фигура с контуром без заливки"
            onClick={() => {
              const nextStroke: StrokeStyle = layer.stroke ?? {
                ...DEFAULT_STROKE,
                color: layer.fill ?? DEFAULT_STROKE.color,
              };
              onUpdateLayers([layer.id], {
                fills: [],
                fill: null,
                strokes: [
                  {
                    id: createLayerId('stroke'),
                    stroke: nextStroke,
                    visible: true,
                    opacity: 1,
                  },
                ],
                stroke: nextStroke,
              });
            }}
          />
          <SegmentedButton
            active={hasFill && hasStroke}
            label="Оба"
            title="Заливка + контур"
            onClick={() => {
              const nextFill = layer.fill ?? layer.stroke?.color ?? '#1c1b1a';
              const nextStroke: StrokeStyle = layer.stroke ?? { ...DEFAULT_STROKE };
              onUpdateLayers([layer.id], {
                fills:
                  fills.length > 0
                    ? fills
                    : [
                        {
                          id: createLayerId('fill'),
                          paint: nextFill,
                          visible: true,
                          opacity: 1,
                        },
                      ],
                fill: nextFill,
                strokes:
                  strokes.length > 0
                    ? strokes
                    : [
                        {
                          id: createLayerId('stroke'),
                          stroke: nextStroke,
                          visible: true,
                          opacity: 1,
                        },
                      ],
                stroke: nextStroke,
              });
            }}
          />
        </div>
      </div>

      <div className="border-t border-ui-border-soft pt-2.5">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11px] font-medium text-paper-muted">
            Заливка {fills.length > 1 ? `(${fills.length})` : ''}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              title="Добавить заливку в стек"
              onClick={() =>
                commitFills([
                  ...fills,
                  {
                    id: createLayerId('fill'),
                    paint: fills.length === 0 ? '#1c1b1a' : '#0070e7',
                    visible: true,
                    opacity: fills.length === 0 ? 1 : 0.4,
                  },
                ])
              }
              className="flex h-5 w-5 items-center justify-center rounded-md bg-ui-control text-paper-accent hover:bg-paper-hover"
            >
              <Plus className="h-3 w-3" strokeWidth={2} />
            </button>
            {fills.length > 0 && (
              <button
                type="button"
                onClick={() => commitFills([])}
                className="text-[11px] text-paper-muted hover:text-paper-danger"
              >
                Убрать
              </button>
            )}
          </div>
        </div>

        {fills.length === 1 ? (
          <PaintEditor
            value={fills[0].paint}
            documentColors={documentColors}
            onFocusGradient={() =>
              useEditorStore.getState().setActiveGradientTarget('fill')
            }
            onChange={(paint) =>
              commitFills([{ ...fills[0], paint }])
            }
          />
        ) : (
          fills.length > 1 && (
            <div className="flex flex-col gap-2">
              {fills.map((entry, idx) => (
                <div
                  key={entry.id}
                  className="flex flex-col gap-1.5 rounded-xl bg-ui-control/50 p-2"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[10px] text-paper-muted">Слой {idx + 1}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          commitFills(
                            fills.map((f) =>
                              f.id === entry.id ? { ...f, visible: !f.visible } : f
                            )
                          )
                        }
                        className="text-paper-muted hover:text-paper-ink"
                      >
                        {entry.visible ? (
                          <Eye className="h-3 w-3" />
                        ) : (
                          <EyeOff className="h-3 w-3" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          commitFills(fills.filter((f) => f.id !== entry.id))
                        }
                        className="text-paper-muted hover:text-paper-danger"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <PaintEditor
                    value={entry.paint}
                    documentColors={documentColors}
                    onChange={(paint) =>
                      commitFills(
                        fills.map((f) => (f.id === entry.id ? { ...f, paint } : f))
                      )
                    }
                  />
                  <ScrubPill
                    label="Непрозрачность"
                    value={Math.round(entry.opacity * 100)}
                    min={0}
                    max={100}
                    step={1}
                    unit="%"
                    defaultValue={100}
                    onChange={(pct) =>
                      commitFills(
                        fills.map((f) =>
                          f.id === entry.id ? { ...f, opacity: pct / 100 } : f
                        )
                      )
                    }
                  />
                </div>
              ))}
            </div>
          )
        )}
      </div>

      <div className="border-t border-ui-border-soft pt-2.5">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-[11px] font-medium text-paper-muted">
            Обводка {strokes.length > 1 ? `(${strokes.length})` : ''}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              title="Добавить обводку в стек"
              onClick={() =>
                commitStrokes([
                  ...strokes,
                  {
                    id: createLayerId('stroke'),
                    stroke: { ...DEFAULT_STROKE },
                    visible: true,
                    opacity: 1,
                  },
                ])
              }
              className="flex h-5 w-5 items-center justify-center rounded-md bg-ui-control text-paper-accent hover:bg-paper-hover"
            >
              <Plus className="h-3 w-3" strokeWidth={2} />
            </button>
            {strokes.length > 0 && (
              <button
                type="button"
                onClick={() => commitStrokes([])}
                className="text-[11px] text-paper-muted hover:text-paper-danger"
              >
                Убрать
              </button>
            )}
          </div>
        </div>

        {strokes.length > 1 ? (
          <div className="flex flex-col gap-2">
            {strokes.map((entry, idx) => (
              <div
                key={entry.id}
                className="flex flex-col gap-1.5 rounded-xl bg-ui-control/50 p-2"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] text-paper-muted">Обводка {idx + 1}</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        commitStrokes(
                          strokes.map((s) =>
                            s.id === entry.id ? { ...s, visible: !s.visible } : s
                          )
                        )
                      }
                      className="text-paper-muted hover:text-paper-ink"
                    >
                      {entry.visible ? (
                        <Eye className="h-3 w-3" />
                      ) : (
                        <EyeOff className="h-3 w-3" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        commitStrokes(strokes.filter((s) => s.id !== entry.id))
                      }
                      className="text-paper-muted hover:text-paper-danger"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <PaintEditor
                  value={entry.stroke.color}
                  documentColors={documentColors}
                  onChange={(color) =>
                    commitStrokes(
                      strokes.map((s) =>
                        s.id === entry.id
                          ? { ...s, stroke: { ...s.stroke, color } }
                          : s
                      )
                    )
                  }
                />
                <ScrubPill
                  label="Толщина"
                  value={entry.stroke.width}
                  min={0.5}
                  max={200}
                  step={0.5}
                  decimals={1}
                  unit="px"
                  defaultValue={2}
                  onChange={(width) =>
                    commitStrokes(
                      strokes.map((s) =>
                        s.id === entry.id
                          ? { ...s, stroke: { ...s.stroke, width } }
                          : s
                      )
                    )
                  }
                />
                <ScrubPill
                  label="Непрозрачность"
                  value={Math.round(entry.opacity * 100)}
                  min={0}
                  max={100}
                  step={1}
                  unit="%"
                  defaultValue={100}
                  onChange={(pct) =>
                    commitStrokes(
                      strokes.map((s) =>
                        s.id === entry.id ? { ...s, opacity: pct / 100 } : s
                      )
                    )
                  }
                />
              </div>
            ))}
          </div>
        ) : layer.stroke !== null && (
          <div className="flex flex-col gap-2">
            <PaintEditor
              value={layer.stroke.color}
              documentColors={documentColors}
              onFocusGradient={() =>
                useEditorStore.getState().setActiveGradientTarget('stroke')
              }
              onChange={(color) =>
                updatePrimaryStroke({ ...layer.stroke!, color })
              }
            />

            <ScrubPill
              label="Толщина"
              value={layer.stroke.width}
              min={0.5}
              max={200}
              step={0.5}
              decimals={1}
              unit="px"
              defaultValue={2}
              onChange={(width) =>
                updatePrimaryStroke({ ...layer.stroke!, width })
              }
            />

            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-paper-muted">Концы линии</span>
              <div className="flex gap-1">
                {LINE_CAP_OPTIONS.map((opt) => (
                  <SegmentedButton
                    key={opt.value}
                    active={(layer.stroke?.lineCap ?? 'round') === opt.value}
                    label={opt.label}
                    title={`${opt.label} (${opt.value})`}
                    onClick={() =>
                      updatePrimaryStroke({ ...layer.stroke!, lineCap: opt.value })
                    }
                  />
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-paper-muted">Углы линии</span>
              <div className="flex gap-1">
                {LINE_JOIN_OPTIONS.map((opt) => (
                  <SegmentedButton
                    key={opt.value}
                    active={(layer.stroke?.lineJoin ?? 'round') === opt.value}
                    label={opt.label}
                    title={`${opt.label} (${opt.value})`}
                    onClick={() =>
                      updatePrimaryStroke({ ...layer.stroke!, lineJoin: opt.value })
                    }
                  />
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] text-paper-muted">Пунктир</span>
              <div className="flex gap-1">
                <SegmentedButton
                  active={dashMode === 'solid'}
                  label="Сплошная"
                  onClick={() => {
                    const { dashArray: _d, dashOffset: _o, ...rest } = layer.stroke!;
                    updatePrimaryStroke(rest);
                  }}
                />
                <SegmentedButton
                  active={dashMode === 'dashed'}
                  label="Пунктир"
                  onClick={() =>
                    updatePrimaryStroke({ ...layer.stroke!, dashArray: [8, 6] })
                  }
                />
                <SegmentedButton
                  active={dashMode === 'dotted'}
                  label="Точки"
                  onClick={() =>
                    updatePrimaryStroke({ ...layer.stroke!, dashArray: [1, 6] })
                  }
                />
              </div>

              {activeDash && (
                <div className="grid grid-cols-3 gap-1.5">
                  <NumberField
                    label="Штрих"
                    value={activeDash[0]}
                    min={0.5}
                    max={500}
                    step={0.5}
                    decimals={1}
                    onCommit={(dashLen) =>
                      updatePrimaryStroke({
                        ...layer.stroke!,
                        dashArray: [dashLen, activeDash[1] ?? activeDash[0]],
                      })
                    }
                  />
                  <NumberField
                    label="Пробел"
                    value={activeDash[1] ?? activeDash[0]}
                    min={0.5}
                    max={500}
                    step={0.5}
                    decimals={1}
                    onCommit={(gapLen) =>
                      updatePrimaryStroke({
                        ...layer.stroke!,
                        dashArray: [activeDash[0], gapLen],
                      })
                    }
                  />
                  <NumberField
                    label="Сдвиг"
                    value={layer.stroke.dashOffset ?? 0}
                    min={-500}
                    max={500}
                    step={1}
                    decimals={1}
                    onCommit={(dashOffset) =>
                      updatePrimaryStroke({ ...layer.stroke!, dashOffset })
                    }
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {showFillRule && (
        <div className="flex flex-col gap-1 border-t border-ui-border-soft pt-2.5">
          <span className="text-[11px] text-paper-muted">Правило заливки</span>
          <div className="flex gap-1">
            {FILL_RULE_OPTIONS.map((opt) => (
              <SegmentedButton
                key={opt.value}
                active={layer.fillRule === opt.value}
                label={opt.label}
                title={opt.title}
                onClick={() => onUpdateLayers([layer.id], { fillRule: opt.value })}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
