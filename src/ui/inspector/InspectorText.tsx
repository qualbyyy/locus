import { useEffect, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Rows3,
  Spline,
  Type,
} from 'lucide-react';
import {
  applyTextStyle,
  clearTextSpanStyle,
  createTextStyle,
  detachTextStyle,
  updateTextSpanStyle,
  type TextCaseMode,
  type TextSplitMode,
} from '../../core/commands';
import {
  formatFontWeightLabel,
  getAvailableFontFaces,
  hasItalicFont,
  subscribeFonts,
} from '../../core/fonts';
import { useEditorStore } from '../../core/store';
import { layoutTextLayer } from '../../engine/textLayout';
import { resolveRangeTextStyle } from '../../core/textSpans';
import { applyRussianTypograf } from '../../core/typograf';
import { generatePlaceholderText } from '../../core/typography';
import type { Layer, StrokeStyle, TextLayer } from '../../core/types';
import { Checkbox, ScrubPill, Select, Slider } from '../controls';
import { HintTooltip } from '../HintTooltip';
import {
  FontFamilySelect,
  NumberField,
  SegmentedButton,
  TextContentField,
} from '../InspectorControls';
import { PaintEditor } from './PaintEditor';

interface InspectorTextProps {
  layer: TextLayer;
  documentColors: string[];
  availablePaths?: Array<{ id: string; name: string; closed?: boolean }>;
  onUpdateLayers: (
    layerIds: string[],
    patch: Partial<Layer> | ((layer: Layer) => Layer)
  ) => void;
  onEditTextOnCanvas: (layerId: string) => void;
  onTransformTextCase: (layerIds: string[], mode: TextCaseMode) => void;
  onConvertToOutlines: (layerIds: string[]) => void;
  onSplitText?: (layerIds: string[], mode: TextSplitMode) => void;
  onAttachTextToPath?: (textLayerId: string, pathLayerId: string) => void;
  onDetachTextFromPath?: (textLayerId: string) => void;
  onApplyTextPathArc?: (textLayerId: string, arc: 'top' | 'bottom') => void;
  onUploadFont?: () => void;
}

const DEFAULT_TEXT_STROKE: StrokeStyle = {
  color: '#ffffff',
  width: 3,
  lineCap: 'round',
  lineJoin: 'round',
};

const TEXT_STROKE_JOIN_OPTIONS: Array<{
  value: NonNullable<StrokeStyle['lineJoin']>;
  label: string;
}> = [
  { value: 'round', label: 'Круглый' },
  { value: 'miter', label: 'Острый' },
  { value: 'bevel', label: 'Скошенный' },
];

const ALIGN_BUTTONS: Array<{
  id: TextLayer['align'];
  Icon: typeof AlignLeft;
  label: string;
}> = [
  { id: 'left', Icon: AlignLeft, label: 'По левому' },
  { id: 'center', Icon: AlignCenter, label: 'По центру' },
  { id: 'right', Icon: AlignRight, label: 'По правому' },
  { id: 'justify', Icon: AlignJustify, label: 'По ширине' },
];

export function InspectorText({
  layer,
  documentColors,
  availablePaths = [],
  onUpdateLayers,
  onEditTextOnCanvas,
  onConvertToOutlines,
  onSplitText,
  onAttachTextToPath,
  onDetachTextFromPath,
  onApplyTextPathArc,
  onUploadFont,
}: InspectorTextProps) {
  const [, setFontsTick] = useState(0);
  useEffect(() => subscribeFonts(() => setFontsTick((t) => t + 1)), []);

  const hostPathMeta = layer.pathId
    ? availablePaths.find((p) => p.id === layer.pathId)
    : undefined;
  const hostIsClosed = hostPathMeta?.closed ?? true;
  const baselineOffset = layer.pathBaselineOffset ?? 0;
  const canSplitLines = !layer.pathId && (layer.content || '').split('\n').filter((l) => l.trim().length > 0).length >= 2;
  const canSplitChars = Array.from(layer.content || '').filter((c) => c.trim().length > 0).length >= 2;
  const textStroke = layer.stroke ?? null;
  const textStyles = useEditorStore((s) => s.scene.textStyles);
  const textSelection = useEditorStore((s) => s.textSelection);
  const setTextSelection = useEditorStore((s) => s.setTextSelection);
  const activeRange = Boolean(
    textSelection &&
      textSelection.layerId === layer.id &&
      textSelection.end > textSelection.start &&
      textSelection.start < layer.content.length
  );
  const rangeStart = activeRange
    ? Math.max(0, Math.min(textSelection!.start, layer.content.length))
    : 0;
  const rangeEnd = activeRange
    ? Math.max(rangeStart, Math.min(textSelection!.end, layer.content.length))
    : 0;
  const rangeStyle = activeRange
    ? resolveRangeTextStyle(layer, rangeStart, rangeEnd)
    : null;
  const rangeSnippet = activeRange
    ? layer.content
        .slice(rangeStart, rangeEnd)
        .replace(/\r?\n/g, ' ')
        .slice(0, 20) + (rangeEnd - rangeStart > 20 ? '…' : '')
    : '';
  const effectiveFontFamily = layer.fontFamily;
  const transform = rangeStyle?.textTransform ?? layer.textTransform ?? 'none';
  const underline = rangeStyle?.underline ?? layer.underline ?? false;
  const area = layer.boxWidth && !layer.pathId ? layoutTextLayer(layer) : null;
  const formatRange = (patch: Pick<TextLayer, 'underline' | 'textTransform'>) =>
    activeRange ? updateTextSpanStyle(layer.id, rangeStart, rangeEnd, patch) : onUpdateLayers([layer.id], patch);
  const effectiveFontWeight = rangeStyle ? rangeStyle.fontWeight : layer.fontWeight;
  const effectiveFontStyle = rangeStyle ? rangeStyle.fontStyle : layer.fontStyle;
  const effectiveFontSize = rangeStyle ? rangeStyle.fontSize : layer.fontSize;
  const effectiveLetterSpacing = rangeStyle
    ? rangeStyle.letterSpacing
    : layer.letterSpacing ?? 0;
  const italicAvailable = hasItalicFont(effectiveFontFamily);
  const isItalic = italicAvailable && effectiveFontStyle === 'italic';

  return (
    <div
      data-tour="inspector.text"
      className="flex flex-col gap-2.5 border-t border-ui-border-soft pt-2.5"
    >
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[11px] font-medium text-paper-muted">Стиль текста</span>
        <div className="flex items-center gap-1">
          {layer.textStyleId && (
            <button
              type="button"
              onClick={() => detachTextStyle([layer.id])}
              className="rounded-md bg-ui-control px-1.5 py-0.5 text-[10px] text-paper-muted hover:text-paper-ink"
            >
              Отвязать
            </button>
          )}
          <button
            type="button"
            onClick={() => createTextStyle(`${layer.fontFamily} ${layer.fontSize}`, layer.id)}
            className="rounded-md bg-ui-control px-1.5 py-0.5 text-[10px] font-medium text-paper-accent hover:bg-paper-hover"
          >
            + Стиль
          </button>
        </div>
      </div>

      {textStyles && textStyles.length > 0 && (
        <Select
          ariaLabel="Стиль текста"
          value={layer.textStyleId ?? ''}
          options={[
            { value: '', label: 'Без стиля' },
            ...textStyles.map((st) => ({ value: st.id, label: st.name })),
          ]}
          onChange={(val) => {
            if (!val) detachTextStyle([layer.id]);
            else applyTextStyle([layer.id], val);
          }}
        />
      )}
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-paper-muted">
          Типографика
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            title="Заполнить блок осмысленным текстом-заглушкой под его ширину"
            onClick={() =>
              onUpdateLayers([layer.id], {
                content: generatePlaceholderText(
                  layer.boxWidth ?? 320,
                  Math.max(120, layer.fontSize * layer.lineHeight * 3),
                  layer.fontSize,
                  layer.lineHeight
                ),
              })
            }
            className="text-[11px] text-paper-muted hover:text-paper-accent hover:underline"
          >
            Рыба-текст
          </button>
          <button
            type="button"
            onClick={() => onEditTextOnCanvas(layer.id)}
            className="text-[11px] text-paper-accent hover:underline"
          >
            Редактировать на холсте
          </button>
        </div>
      </div>

      <TextContentField
        value={layer.content}
        onCommit={(content) => onUpdateLayers([layer.id], { content })}
        onSelectionChange={(range) =>
          setTextSelection(range ? { layerId: layer.id, ...range } : null)
        }
      />

      {activeRange ? (
        <div className="flex items-center gap-1.5 rounded-lg border border-paper-accent/40 bg-paper-accent/10 px-2 py-1.5 text-[11px]">
          <span className="min-w-0 flex-1 truncate text-paper-ink">
            «{rangeSnippet}»
          </span>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => clearTextSpanStyle(layer.id, rangeStart, rangeEnd)}
            className="shrink-0 text-paper-accent hover:underline"
          >
            Сбросить
          </button>
          <button
            type="button"
            title="Снять выделение"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setTextSelection(null)}
            className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
          >
            ×
          </button>
        </div>
      ) : layer.spans && layer.spans.length > 0 ? (
        <div className="flex items-center justify-between gap-1.5 text-[10.5px] text-paper-muted">
          <span>Фрагментов со стилем: {layer.spans.length}</span>
          <button
            type="button"
            onClick={() => clearTextSpanStyle(layer.id, 0, layer.content.length)}
            className="shrink-0 text-paper-accent hover:underline"
          >
            Сбросить стили
          </button>
        </div>
      ) : null}

      <div className="flex flex-col gap-1">
        <span className="text-[11px] text-paper-muted">Шрифт</span>
        <FontFamilySelect
          value={layer.fontFamily}
          onHoverFamily={(family) => {
            useEditorStore
              .getState()
              .setLivePreview(
                family
                  ? {
                      layerIds: [layer.id],
                      patch: {
                        fontFamily: family,
                        ...(layer.fontStyle === 'italic' && !hasItalicFont(family)
                          ? { fontStyle: 'normal' }
                          : {}),
                      },
                    }
                  : null
              );
          }}
          onChange={(fontFamily) => {
            useEditorStore.getState().setLivePreview(null);
            onUpdateLayers([layer.id], {
              fontFamily,
              fontFaceId: undefined,
              fontAxes: undefined,
              ...(layer.fontStyle === 'italic' && !hasItalicFont(fontFamily) ? { fontStyle: 'normal' } : {}),
            });
          }}
          onUploadFont={onUploadFont}
        />
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-[11px] text-paper-muted">Начертание</span>
        {(() => {
          const faces = getAvailableFontFaces(effectiveFontFamily);
          const currentKey = `${effectiveFontWeight}:${isItalic ? 'italic' : 'normal'}`;
          const matched = faces.find((f) => f.key === currentKey);
          const faceOptions = matched
            ? faces.map((f) => ({ value: f.key, label: f.label }))
            : [
                {
                  value: currentKey,
                  label: `${formatFontWeightLabel(effectiveFontWeight)} ${effectiveFontWeight}${isItalic ? ' Italic' : ''} (нет файла)`,
                },
                ...faces.map((f) => ({ value: f.key, label: f.label })),
              ];
          return (
            <Select
              ariaLabel="Начертание шрифта"
              value={currentKey}
              options={faceOptions}
              disabled={faceOptions.length <= 1}
              onChange={(nextKey) => {
                const picked = faces.find((f) => f.key === nextKey);
                if (!picked) return;
                const patch = {
                  fontWeight: picked.weight,
                  fontStyle: picked.style,
                  ...(picked.fontFaceId ? { fontFaceId: picked.fontFaceId } : {}),
                };
                if (activeRange) {
                  updateTextSpanStyle(layer.id, rangeStart, rangeEnd, patch);
                } else {
                  onUpdateLayers([layer.id], patch);
                }
              }}
            />
          );
        })()}
      </div>

      <div className="flex flex-col gap-1.5">
        <ScrubPill
          label="Кегль"
          value={effectiveFontSize}
          min={6}
          max={300}
          step={1}
          unit="px"
          defaultValue={32}
          onChange={(fontSize) =>
            activeRange
              ? updateTextSpanStyle(layer.id, rangeStart, rangeEnd, { fontSize })
              : onUpdateLayers([layer.id], { fontSize })
          }
        />
        <ScrubPill
          label="Интерлиньяж"
          value={layer.lineHeight}
          min={0.6}
          max={3.5}
          step={0.05}
          decimals={2}
          defaultValue={1.2}
          onChange={(lineHeight) => onUpdateLayers([layer.id], { lineHeight })}
        />
        <ScrubPill
          label="Трекинг"
          value={effectiveLetterSpacing}
          min={-20}
          max={100}
          step={0.5}
          decimals={1}
          unit="px"
          defaultValue={0}
          onChange={(letterSpacing) =>
            activeRange
              ? updateTextSpanStyle(layer.id, rangeStart, rangeEnd, { letterSpacing })
              : onUpdateLayers([layer.id], { letterSpacing })
          }
        />
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-[11px] text-paper-muted">Регистр и подчёркивание</span>
        <div className="flex gap-1">
          <SegmentedButton
            active={underline}
            label="U̲"
            title="Подчеркнуть"
            onClick={() => formatRange({ underline: !underline })}
          />
          <SegmentedButton
            active={transform === 'none'}
            label="Аа"
            title="Обычный регистр (как введено)"
            onClick={() => formatRange({ textTransform: 'none' })}
          />
          <SegmentedButton
            active={transform === 'uppercase'}
            label="АА"
            title="Прописные (ВСЕ ЗАГЛАВНЫЕ)"
            onClick={() => formatRange({ textTransform: 'uppercase' })}
          />
          <SegmentedButton
            active={transform === 'lowercase'}
            label="аа"
            title="Строчные (все маленькие)"
            onClick={() => formatRange({ textTransform: 'lowercase' })}
          />
          <SegmentedButton
            active={false}
            label="«—»"
            title="Типограф: кавычки «ёлочки», тире — и неразрывные пробелы (к выделенному фрагменту или всему тексту)"
            onClick={() => {
              const next = activeRange
                ? `${layer.content.slice(0, rangeStart)}${applyRussianTypograf(
                    layer.content.slice(rangeStart, rangeEnd)
                  )}${layer.content.slice(rangeEnd)}`
                : applyRussianTypograf(layer.content);
              if (next !== layer.content) {
                onUpdateLayers([layer.id], { content: next });
              }
            }}
          />
        </div>
      </div>

      {!layer.pathId && (
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] text-paper-muted">Формат текстового блока</span>
          <div className="flex gap-1">
            <SegmentedButton
              active={!layer.boxWidth}
              label="Строка"
              title="Свободная строка без автопереноса"
              onClick={() => onUpdateLayers([layer.id], { boxWidth: undefined, boxHeight: undefined })}
            />
            <SegmentedButton
              active={Boolean(layer.boxWidth && layer.boxWidth > 0)}
              label="В рамке"
              title="Текстовый блок с переносом строк по ширине рамки"
              onClick={() =>
                onUpdateLayers([layer.id], {
                  boxWidth: layer.boxWidth && layer.boxWidth > 0 ? layer.boxWidth : 280,
                })
              }
            />
          </div>
          {area && (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                <NumberField label="Ширина" value={area.width} min={20} max={10000}
                  onCommit={(boxWidth) => onUpdateLayers([layer.id], { boxWidth })} />
                <NumberField label="Высота" value={area.height} min={1} max={10000}
                  onCommit={(boxHeight) => onUpdateLayers([layer.id], { boxHeight })} />
              </div>
              <button type="button" className="self-start text-[11px] text-paper-accent disabled:text-paper-muted"
                disabled={!layer.boxHeight}
                onClick={() => onUpdateLayers([layer.id], { boxHeight: undefined })}>
                {layer.boxHeight ? 'Подогнать высоту по тексту' : 'Высота по тексту'}
              </button>
              {area.overflow && <span role="status" className="text-[11px] text-paper-danger">+ Текст не помещается</span>}
            </>
          )}
        </div>
      )}

      <div className="flex flex-col gap-1">
        <span className="text-[11px] text-paper-muted">Выравнивание</span>
        <div className="flex gap-1">
          {ALIGN_BUTTONS.map(({ id, Icon, label }) => {
            const active = layer.align === id;
            return (
              <button
                key={id}
                type="button"
                title={label}
                onClick={() => onUpdateLayers([layer.id], { align: id })}
                className={`flex h-7 flex-1 items-center justify-center rounded-lg border transition-colors ${
                  active
                    ? 'border-[var(--tool-active-bg)] bg-[var(--tool-active-bg)] text-[var(--tool-active-fg)]'
                    : 'border-paper-border bg-paper-bg text-paper-ink hover:bg-paper-hover'
                }`}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-[11px] text-paper-muted">Цвет текста</span>
        <PaintEditor
          value={rangeStyle ? rangeStyle.fill : layer.fill}
          documentColors={documentColors}
          onFocusGradient={() =>
            useEditorStore.getState().setActiveGradientTarget('fill')
          }
          onChange={(fill) =>
            activeRange
              ? updateTextSpanStyle(layer.id, rangeStart, rangeEnd, { fill })
              : onUpdateLayers([layer.id], { fill })
          }
        />
      </div>

      <div className="flex flex-col gap-2 border-t border-paper-border pt-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-paper-muted">
            Обводка текста
          </span>
          {textStroke ? (
            <button
              type="button"
              onClick={() => onUpdateLayers([layer.id], { stroke: null })}
              className="text-[11px] text-paper-muted hover:text-paper-danger"
            >
              Убрать
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                onUpdateLayers([layer.id], {
                  stroke: { ...DEFAULT_TEXT_STROKE },
                })
              }
              className="text-[11px] text-paper-accent hover:underline"
            >
              Добавить
            </button>
          )}
        </div>

        {textStroke && (
          <div className="flex flex-col gap-2">
            <PaintEditor
              value={textStroke.color}
              documentColors={documentColors}
              onFocusGradient={() =>
                useEditorStore.getState().setActiveGradientTarget('stroke')
              }
              onChange={(color) =>
                onUpdateLayers([layer.id], {
                  stroke: { ...textStroke, color },
                })
              }
            />
            <NumberField
              label="Толщина (px)"
              value={textStroke.width}
              min={0.5}
              max={50}
              step={0.5}
              decimals={1}
              onCommit={(width) =>
                onUpdateLayers([layer.id], {
                  stroke: { ...textStroke, width },
                })
              }
            />
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-paper-muted">Углы контура</span>
              <div className="flex gap-1">
                {TEXT_STROKE_JOIN_OPTIONS.map((opt) => (
                  <SegmentedButton
                    key={opt.value}
                    active={(textStroke.lineJoin ?? 'round') === opt.value}
                    label={opt.label}
                    onClick={() =>
                      onUpdateLayers([layer.id], {
                        stroke: { ...textStroke, lineJoin: opt.value },
                      })
                    }
                  />
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {(availablePaths.length > 0 || layer.pathId) && (
        <div className="flex flex-col gap-2 border-t border-paper-border pt-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-paper-muted">
              Текст по контуру
            </span>
            {layer.pathId && onDetachTextFromPath && (
              <button
                type="button"
                onClick={() => onDetachTextFromPath(layer.id)}
                className="text-[11px] text-paper-muted hover:text-paper-danger"
              >
                Открепить
              </button>
            )}
          </div>
          <Select
            ariaLabel="Контур для текста"
            value={layer.pathId ?? ''}
            options={[
              { value: '', label: 'Нет (свободный текст)' },
              ...availablePaths.map((p) => ({ value: p.id, label: p.name })),
            ]}
            onChange={(nextId) => {
              if (!nextId) {
                onDetachTextFromPath?.(layer.id);
              } else {
                onAttachTextToPath?.(layer.id, nextId);
              }
            }}
          />
          {layer.pathId && (
            <>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (onApplyTextPathArc) {
                      onApplyTextPathArc(layer.id, 'top');
                      return;
                    }
                    const margin = baselineOffset > 0 ? Math.max(8, Math.min(48, baselineOffset)) : 10;
                    onUpdateLayers([layer.id], {
                      align: 'center',
                      pathFlip: false,
                      pathOffset: hostIsClosed ? 50 : 0,
                      pathBaselineOffset: margin,
                    });
                  }}
                  className="h-7 rounded-lg border border-paper-border bg-paper-bg px-1.5 text-[11px] text-paper-ink hover:bg-paper-hover"
                >
                  Сверху дугой
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (onApplyTextPathArc) {
                      onApplyTextPathArc(layer.id, 'bottom');
                      return;
                    }
                    const margin = baselineOffset > 0 ? Math.max(8, Math.min(48, baselineOffset)) : 10;
                    onUpdateLayers([layer.id], {
                      align: 'center',
                      pathFlip: true,
                      pathOffset: 0,
                      pathBaselineOffset: -Math.round(layer.fontSize * 0.72 + margin),
                    });
                  }}
                  className="h-7 rounded-lg border border-paper-border bg-paper-bg px-1.5 text-[11px] text-paper-ink hover:bg-paper-hover"
                >
                  Снизу дугой
                </button>
              </div>
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[11px] text-paper-muted">
                  <span>Смещение по кривой</span>
                  <span className="font-display text-paper-ink">
                    {Math.round(layer.pathOffset ?? 0)}%
                  </span>
                </div>
                <Slider
                  value={layer.pathOffset ?? 0}
                  min={0}
                  max={100}
                  step={1}
                  ariaLabel="Смещение текста по контуру"
                  formatValue={(v) => `${Math.round(v)}%`}
                  onPreviewChange={(pathOffset) =>
                    useEditorStore.getState().setLivePreview({
                      layerIds: [layer.id],
                      patch: { pathOffset },
                    })
                  }
                  onChange={(pathOffset) => {
                    useEditorStore.getState().setLivePreview(null);
                    onUpdateLayers([layer.id], { pathOffset });
                  }}
                />
              </div>
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[11px] text-paper-muted">
                  <span>Отступ от края</span>
                  <div className="flex items-center gap-1.5">
                    {Math.abs(baselineOffset) > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateLayers([layer.id], { pathBaselineOffset: 0 })
                        }
                        className="text-[10px] text-paper-accent hover:underline"
                      >
                        Сброс
                      </button>
                    )}
                    <span className="font-display text-paper-ink">
                      {Math.round(baselineOffset)} px
                    </span>
                  </div>
                </div>
                <Slider
                  value={baselineOffset}
                  min={-200}
                  max={200}
                  step={1}
                  ariaLabel="Отступ текста от края контура"
                  formatValue={(v) => `${Math.round(v)} px`}
                  onPreviewChange={(pathBaselineOffset) =>
                    useEditorStore.getState().setLivePreview({
                      layerIds: [layer.id],
                      patch: { pathBaselineOffset },
                    })
                  }
                  onChange={(pathBaselineOffset) => {
                    useEditorStore.getState().setLivePreview(null);
                    onUpdateLayers([layer.id], { pathBaselineOffset });
                  }}
                />
              </div>
              <Checkbox
                checked={Boolean(layer.pathFlip)}
                onChange={(pathFlip) => onUpdateLayers([layer.id], { pathFlip })}
                label="Перевернуть сторону"
              />
              <Checkbox
                checked={Boolean(layer.pathStretch)}
                onChange={(pathStretch) =>
                  onUpdateLayers([layer.id], { pathStretch })
                }
                label="Растянуть по контуру"
              />
            </>
          )}
        </div>
      )}

      <div className="flex flex-col gap-1.5 border-t border-paper-border pt-2.5">
        {onSplitText && (
          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              disabled={!canSplitChars}
              onClick={() => onSplitText([layer.id], 'chars')}
              className="flex h-7 items-center justify-center gap-1 rounded-lg border border-paper-border bg-paper-bg text-[11px] text-paper-ink hover:bg-paper-hover disabled:opacity-40"
            >
              <Type className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
              <span>На буквы</span>
            </button>
            <button
              type="button"
              disabled={!canSplitLines}
              onClick={() => onSplitText([layer.id], 'lines')}
              className="flex h-7 items-center justify-center gap-1 rounded-lg border border-paper-border bg-paper-bg text-[11px] text-paper-ink hover:bg-paper-hover disabled:opacity-40"
            >
              <Rows3 className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
              <span>На строки</span>
            </button>
          </div>
        )}
        <HintTooltip
          title="Перевести текст в фигуры"
          shortcut="Ctrl+Shift+O"
          description="Для типографии: буквы станут векторными фигурами (в кривые). Редактировать текст уже не получится"
          className="flex w-full"
        >
          <button
            type="button"
            onClick={() => onConvertToOutlines([layer.id])}
            className="flex h-7 w-full items-center justify-center gap-1.5 rounded-lg border border-paper-border bg-paper-bg text-[12px] font-medium text-paper-ink hover:bg-paper-hover"
          >
            <Spline className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
            <span>Перевести текст в фигуры</span>
          </button>
        </HintTooltip>
      </div>
    </div>
  );
}
