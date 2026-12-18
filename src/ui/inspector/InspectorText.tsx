import { useEffect, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Italic,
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
import { hasItalicFont, subscribeFonts } from '../../core/fonts';
import { useEditorStore } from '../../core/store';
import { resolveRangeTextStyle } from '../../core/textSpans';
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
  const effectiveFontFamily = rangeStyle ? rangeStyle.fontFamily : layer.fontFamily;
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
          value={effectiveFontFamily}
          onHoverFamily={(family) => {
            if (activeRange) return;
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
            const nextFontStyle =
              effectiveFontStyle === 'italic' && !hasItalicFont(fontFamily)
                ? 'normal'
                : undefined;
            if (activeRange) {
              updateTextSpanStyle(layer.id, rangeStart, rangeEnd, {
                fontFamily,
                ...(nextFontStyle ? { fontStyle: nextFontStyle } : {}),
              });
            } else {
              onUpdateLayers([layer.id], {
                fontFamily,
                ...(layer.fontStyle === 'italic' && !hasItalicFont(fontFamily)
                  ? { fontStyle: 'normal' }
                  : {}),
              });
            }
          }}
          onUploadFont={onUploadFont}
        />
      </div>

      <div className="flex flex-col gap-1">
        <span className="text-[11px] text-paper-muted">Начертание</span>
        <div className="flex gap-1">
          <SegmentedButton
            active={effectiveFontWeight === 400}
            label="Regular 400"
            onClick={() =>
              activeRange
                ? updateTextSpanStyle(layer.id, rangeStart, rangeEnd, { fontWeight: 400 })
                : onUpdateLayers([layer.id], { fontWeight: 400 })
            }
          />
          <SegmentedButton
            active={effectiveFontWeight === 700}
            label="Bold 700"
            onClick={() =>
              activeRange
                ? updateTextSpanStyle(layer.id, rangeStart, rangeEnd, { fontWeight: 700 })
                : onUpdateLayers([layer.id], { fontWeight: 700 })
            }
          />
          <button
            type="button"
            aria-label="Курсив"
            aria-pressed={isItalic}
            disabled={!italicAvailable}
            title={
              italicAvailable
                ? 'Курсив (Italic)'
                : 'У этого шрифта нет курсивного начертания (выберите Inter, Playfair Display, JetBrains Mono или загрузите Italic .ttf)'
            }
            onClick={() =>
              activeRange
                ? updateTextSpanStyle(layer.id, rangeStart, rangeEnd, {
                    fontStyle: isItalic ? 'normal' : 'italic',
                  })
                : onUpdateLayers([layer.id], {
                    fontStyle: isItalic ? 'normal' : 'italic',
                  })
            }
            className={`flex h-7 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
              !italicAvailable
                ? 'cursor-not-allowed border-transparent bg-ui-control text-paper-muted opacity-45'
                : isItalic
                  ? 'border-transparent ui-seg-active'
                  : 'border-transparent bg-ui-control text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
            }`}
          >
            <Italic className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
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
        <span className="text-[11px] text-paper-muted">Регистр</span>
        <div className="flex gap-1">
          <SegmentedButton
            active={(layer.textTransform ?? 'none') === 'none'}
            label="Аа"
            title="Обычный регистр (как введено)"
            onClick={() => onUpdateLayers([layer.id], { textTransform: 'none' })}
          />
          <SegmentedButton
            active={layer.textTransform === 'uppercase'}
            label="АА"
            title="Прописные (ВСЕ ЗАГЛАВНЫЕ)"
            onClick={() => onUpdateLayers([layer.id], { textTransform: 'uppercase' })}
          />
          <SegmentedButton
            active={layer.textTransform === 'lowercase'}
            label="аа"
            title="Строчные (все маленькие)"
            onClick={() => onUpdateLayers([layer.id], { textTransform: 'lowercase' })}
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
              onClick={() => onUpdateLayers([layer.id], { boxWidth: undefined })}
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
          {layer.boxWidth && layer.boxWidth > 0 ? (
            <NumberField
              label="Ширина блока (px)"
              value={layer.boxWidth}
              min={24}
              max={10000}
              onCommit={(boxWidth) => onUpdateLayers([layer.id], { boxWidth })}
            />
          ) : null}
          <span className="text-[10px] text-paper-muted">
            Автоперенос строк внутри заданной ширины (тяните боковой маркер на холсте)
          </span>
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
                  onChange={(pathOffset) =>
                    onUpdateLayers([layer.id], { pathOffset })
                  }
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
                  min={-120}
                  max={120}
                  step={1}
                  ariaLabel="Отступ текста от края контура"
                  formatValue={(v) => `${Math.round(v)} px`}
                  onChange={(pathBaselineOffset) =>
                    onUpdateLayers([layer.id], { pathBaselineOffset })
                  }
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
