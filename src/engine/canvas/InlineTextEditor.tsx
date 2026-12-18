import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearTextSpanStyle,
  deleteLayers,
  updateLayers,
  updateTextSpanStyle,
} from '../../core/commands';
import {
  buildCanvasFontString,
  hasItalicFont,
  resolveEffectiveFontStyle,
} from '../../core/fonts';
import { findLayerById, getLayerWorldMatrix } from '../../core/layerTree';
import { applyMatrixToPoint, decomposeMatrix } from '../../core/math';
import { getPrimaryColor } from '../../core/paint';
import { useEditorStore } from '../../core/store';
import {
  resolveRangeTextStyle,
  type TextSpanStylePatch,
} from '../../core/textSpans';
import type { Scene, TextLayer } from '../../core/types';
import { layoutTextLayer } from '../textLayout';
import { computeTextOnPathLocalBBox, resolveHostPathLayer } from '../textOnPath';

export interface EditingTextState {
  layerId: string;
  draft: string;
  selectAll: boolean;
  caretIndex: number;
  selectionStart: number;
  selectionEnd: number;
}

const INLINE_QUICK_COLORS = [
  '#1c1b1a',
  '#ffffff',
  '#ef4444',
  '#f59e0b',
  '#10b981',
  '#3b82f6',
] as const;

let textMeasureCtx: CanvasRenderingContext2D | null | undefined;

function getTextMeasureContext(): CanvasRenderingContext2D | null {
  if (textMeasureCtx !== undefined) return textMeasureCtx;
  if (typeof document === 'undefined') {
    textMeasureCtx = null;
    return null;
  }
  try {
    textMeasureCtx = document.createElement('canvas').getContext('2d');
  } catch {
    textMeasureCtx = null;
  }
  return textMeasureCtx;
}

function measureTextDraftWorldWidth(layer: TextLayer, draft: string): number {
  const lines = (draft || '').split('\n');
  const ctx = getTextMeasureContext();
  const tracking = layer.letterSpacing ?? 0;
  let maxW = layer.fontSize * 2.5;
  if (ctx) {
    ctx.font = buildCanvasFontString(layer);
    for (const line of lines) {
      const trackingExtra = Math.max(0, line.length - 1) * tracking;
      const w = ctx.measureText(line).width + trackingExtra;
      if (w > maxW) maxW = w;
    }
  } else {
    for (const line of lines) {
      const trackingExtra = Math.max(0, line.length - 1) * tracking;
      const w = line.length * layer.fontSize * 0.6 + trackingExtra;
      if (w > maxW) maxW = w;
    }
  }
  return maxW + layer.fontSize * 0.8;
}

export function useInlineTextEditing(scene: Scene) {
  const [editingText, setEditingText] = useState<EditingTextState | null>(null);
  const editingTextRef = useRef<EditingTextState | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const committingTextRef = useRef(false);
  const lastFocusedTextIdRef = useRef<string | null>(null);

  editingTextRef.current = editingText;

  const commitTextEditing = useCallback(() => {
    if (committingTextRef.current) return;
    const current = editingTextRef.current;
    if (!current) return;
    committingTextRef.current = true;
    try {
      editingTextRef.current = null;
      setEditingText(null);
      const found = findLayerById(
        useEditorStore.getState().scene.layers,
        current.layerId
      );
      const layer = found?.type === 'text' ? found : null;
      if (!layer) return;
      if (current.draft.trim().length === 0) {
        deleteLayers([layer.id]);
        useEditorStore.getState().setTextSelection(null);
      } else {
        if (current.draft !== layer.content) {
          updateLayers([layer.id], { content: current.draft });
        }
        if (
          current.selectionEnd > current.selectionStart &&
          current.selectionEnd < current.draft.length
        ) {
          useEditorStore.getState().setTextSelection({
            layerId: layer.id,
            start: current.selectionStart,
            end: current.selectionEnd,
          });
        } else {
          useEditorStore.getState().setTextSelection(null);
        }
      }
    } finally {
      committingTextRef.current = false;
    }
  }, []);

  const startTextEditing = useCallback(
    (layerId: string, selectAll = false) => {
      if (
        editingTextRef.current &&
        editingTextRef.current.layerId !== layerId
      ) {
        commitTextEditing();
      }
      const found = findLayerById(
        useEditorStore.getState().scene.layers,
        layerId
      );
      const layer = found?.type === 'text' ? found : null;
      if (!layer || layer.locked) return;
      const len = layer.content.length;
      const nextState: EditingTextState = {
        layerId: layer.id,
        draft: layer.content,
        selectAll,
        caretIndex: len,
        selectionStart: selectAll ? 0 : len,
        selectionEnd: len,
      };
      editingTextRef.current = nextState;
      setEditingText(nextState);
    },
    [commitTextEditing]
  );

  useEffect(() => {
    if (!editingText) return;
    const found = findLayerById(scene.layers, editingText.layerId);
    if (!found || found.type !== 'text' || found.locked) {
      editingTextRef.current = null;
      setEditingText(null);
    }
  }, [editingText, scene]);

  useEffect(() => {
    if (!editingText) {
      lastFocusedTextIdRef.current = null;
      return;
    }
    if (lastFocusedTextIdRef.current === editingText.layerId) {
      return;
    }
    lastFocusedTextIdRef.current = editingText.layerId;
    const shouldSelectAll = editingText.selectAll;
    const raf = requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      if (shouldSelectAll) {
        el.select();
      } else {
        const end = el.value.length;
        el.setSelectionRange(end, end);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [editingText?.layerId]);

  return {
    editingText,
    setEditingText,
    editingTextRef,
    textareaRef,
    commitTextEditing,
    startTextEditing,
  };
}

interface InlineTextEditorProps {
  scope: paper.PaperScope | null;
  scene: Scene;
  editingText: EditingTextState | null;
  setEditingText: React.Dispatch<React.SetStateAction<EditingTextState | null>>;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  viewTick: number;
  commitTextEditing: () => void;
}

export function InlineTextEditor({
  scope,
  scene,
  editingText,
  setEditingText,
  textareaRef,
  viewTick,
  commitTextEditing,
}: InlineTextEditorProps) {
  void viewTick;
  if (!editingText || !scope) return null;

  const foundEditing = findLayerById(scene.layers, editingText.layerId);
  const editingLayer = foundEditing?.type === 'text' ? foundEditing : null;
  if (!editingLayer) return null;

  const zoom = Math.max(0.05, scope.view.zoom);
  const worldM = getLayerWorldMatrix(scene.layers, editingLayer.id);
  const worldTransform = decomposeMatrix(worldM);
  const hostPath = resolveHostPathLayer(scene.layers, editingLayer.pathId);
  const pathBox = hostPath
    ? computeTextOnPathLocalBBox(editingLayer, hostPath, scene.layers)
    : null;
  const draftLayer: TextLayer = { ...editingLayer, content: editingText.draft };
  const hasBox = Boolean(editingLayer.boxWidth && editingLayer.boxWidth > 0);
  const layout = layoutTextLayer(draftLayer);
  const worldWidth = hasBox
    ? editingLayer.boxWidth!
    : measureTextDraftWorldWidth(editingLayer, editingText.draft);
  const boxWidthPx = Math.max(hasBox ? 24 : 80, worldWidth * zoom);
  const lineStepPx = editingLayer.fontSize * editingLayer.lineHeight * zoom;
  const boxHeightPx = Math.max(
    lineStepPx,
    (hasBox ? layout.height * zoom : (editingText.draft || '').split('\n').length * lineStepPx) + 4
  );
  const anchorWorld = pathBox
    ? applyMatrixToPoint(worldM, {
        x: pathBox.x + pathBox.width / 2,
        y: pathBox.y + pathBox.height / 2 - lineStepPx / (2 * zoom),
      })
    : { x: worldTransform.x, y: worldTransform.y };
  const viewPt = scope.view.projectToView(
    new scope.Point(anchorWorld.x, anchorWorld.y)
  );
  const offsetX =
    pathBox || editingLayer.align === 'center'
      ? -boxWidthPx / 2
      : editingLayer.align === 'right'
        ? -boxWidthPx
        : 0;
  const originX = -offsetX;

  const isPathText = Boolean(hostPath);
  const syncCaretFromInput = (el: HTMLTextAreaElement) => {
    const selStart = el.selectionStart ?? el.value.length;
    const selEnd = el.selectionEnd ?? selStart;
    setEditingText((prev) =>
      prev &&
      (prev.caretIndex !== selStart ||
        prev.selectionStart !== selStart ||
        prev.selectionEnd !== selEnd ||
        prev.selectAll)
        ? {
            ...prev,
            caretIndex: selStart,
            selectionStart: selStart,
            selectionEnd: selEnd,
            selectAll: false,
          }
        : prev
    );
    useEditorStore.getState().setTextSelection(
      selEnd > selStart
        ? { layerId: editingText.layerId, start: selStart, end: selEnd }
        : null
    );
  };

  const hasSelection = editingText.selectionEnd > editingText.selectionStart;
  const curRangeStyle = hasSelection
    ? resolveRangeTextStyle(
        draftLayer,
        editingText.selectionStart,
        editingText.selectionEnd
      )
    : null;

  const syncDraftToLayer = () => {
    if (editingText.draft !== editingLayer.content) {
      updateLayers([editingLayer.id], { content: editingText.draft });
    }
  };

  const applyInlineSpan = (patch: TextSpanStylePatch) => {
    syncDraftToLayer();
    updateTextSpanStyle(
      editingLayer.id,
      editingText.selectionStart,
      editingText.selectionEnd,
      patch
    );
  };

  const resetInlineSpan = () => {
    syncDraftToLayer();
    clearTextSpanStyle(
      editingLayer.id,
      editingText.selectionStart,
      editingText.selectionEnd
    );
  };

  const curFillHexRaw = curRangeStyle
    ? getPrimaryColor(curRangeStyle.fill, '#1c1b1a')
    : '#1c1b1a';
  const curFillHex = /^#[0-9a-fA-F]{6}$/.test(curFillHexRaw)
    ? curFillHexRaw
    : '#1c1b1a';
  const curItalicAvailable = curRangeStyle
    ? hasItalicFont(curRangeStyle.fontFamily)
    : false;

  return (
    <>
      <textarea
        ref={textareaRef}
        value={editingText.draft}
        onChange={(e) => {
          const nextDraft = e.target.value;
          const nextCaret = e.target.selectionStart ?? nextDraft.length;
          const selEnd = e.target.selectionEnd ?? nextCaret;
          setEditingText((prev) =>
            prev
              ? {
                  ...prev,
                  draft: nextDraft,
                  selectAll: false,
                  caretIndex: nextCaret,
                  selectionStart: nextCaret,
                  selectionEnd: selEnd,
                }
              : prev
          );
          useEditorStore.getState().setTextSelection(
            selEnd > nextCaret
              ? {
                  layerId: editingText.layerId,
                  start: nextCaret,
                  end: selEnd,
                }
              : null
          );
        }}
        onKeyUp={(e) => syncCaretFromInput(e.currentTarget)}
        onMouseUp={(e) => syncCaretFromInput(e.currentTarget)}
        onSelect={(e) => syncCaretFromInput(e.currentTarget)}
        onBlur={commitTextEditing}
        onKeyDown={(e) => {
          if (
            e.key === 'Escape' ||
            (e.key === 'Enter' && (e.ctrlKey || e.metaKey || (isPathText && !e.shiftKey)))
          ) {
            e.preventDefault();
            e.stopPropagation();
            commitTextEditing();
          }
        }}
        spellCheck={false}
        style={
          isPathText
            ? {
                left: `${viewPt.x}px`,
                top: `${viewPt.y}px`,
                width: '2px',
                height: '20px',
                opacity: 0,
                pointerEvents: 'none',
              }
            : {
                left: `${viewPt.x + offsetX}px`,
                top: `${viewPt.y}px`,
                width: `${boxWidthPx}px`,
                height: `${boxHeightPx}px`,
                fontFamily: `"${editingLayer.fontFamily}", sans-serif`,
                fontWeight: editingLayer.fontWeight,
                fontStyle: resolveEffectiveFontStyle(editingLayer.fontFamily, editingLayer.fontStyle),
                fontSize: `${editingLayer.fontSize * zoom}px`,
                lineHeight: String(editingLayer.lineHeight),
                letterSpacing: `${(editingLayer.letterSpacing ?? 0) * zoom}px`,
                textAlign: editingLayer.align,
                textTransform: editingLayer.textTransform ?? 'none',
                whiteSpace: hasBox ? 'pre-wrap' : 'pre',
                wordBreak: hasBox ? 'break-word' : 'normal',
                color: getPrimaryColor(editingLayer.fill, '#1c1b1a'),
                transformOrigin: `${originX}px 0px`,
                transform: `rotate(${worldTransform.rotation}deg) scale(${worldTransform.scaleX}, ${worldTransform.scaleY})`,
                outline: '1px dashed var(--canvas-selection)',
                outlineOffset: '2px',
              }
        }
        className="absolute z-20 m-0 resize-none overflow-hidden whitespace-pre border-0 bg-transparent p-0"
      />
      {hasSelection && !isPathText && curRangeStyle && (
        <div
          style={{
            left: `${viewPt.x + offsetX}px`,
            top: `${Math.max(8, viewPt.y - 40)}px`,
          }}
          className="absolute z-30 flex items-center gap-1 rounded-lg border border-paper-border bg-paper-panel px-1.5 py-1 text-paper-ink ui-surface-shadow"
        >
          {INLINE_QUICK_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              title={color}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyInlineSpan({ fill: color })}
              style={{ background: color }}
              className={`h-4 w-4 shrink-0 rounded-full border ${
                curFillHex.toLowerCase() === color
                  ? 'border-paper-accent ring-1 ring-paper-accent'
                  : 'border-paper-border'
              }`}
            />
          ))}
          <input
            type="color"
            aria-label="Цвет фрагмента"
            value={curFillHex}
            onChange={(e) => applyInlineSpan({ fill: e.target.value })}
            className="h-5 w-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
          />
          <span className="mx-0.5 h-4 w-px bg-paper-border" />
          <button
            type="button"
            title="Меньше кегль"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) =>
              applyInlineSpan({
                fontSize: Math.max(
                  6,
                  curRangeStyle.fontSize - (e.shiftKey ? 8 : 2)
                ),
              })
            }
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[12px] text-paper-ink hover:bg-paper-hover"
          >
            −
          </button>
          <span className="min-w-[30px] text-center font-display text-[10px] tabular-nums text-paper-muted">
            {Math.round(curRangeStyle.fontSize)}px
          </span>
          <button
            type="button"
            title="Больше кегль"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) =>
              applyInlineSpan({
                fontSize: Math.min(
                  1000,
                  curRangeStyle.fontSize + (e.shiftKey ? 8 : 2)
                ),
              })
            }
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[12px] text-paper-ink hover:bg-paper-hover"
          >
            +
          </button>
          <span className="mx-0.5 h-4 w-px bg-paper-border" />
          <button
            type="button"
            title="Жирный"
            aria-pressed={curRangeStyle.fontWeight === 700}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              applyInlineSpan({
                fontWeight: curRangeStyle.fontWeight === 700 ? 400 : 700,
              })
            }
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] font-bold transition-colors ${
              curRangeStyle.fontWeight === 700
                ? 'ui-seg-active'
                : 'text-paper-ink hover:bg-paper-hover'
            }`}
          >
            B
          </button>
          <button
            type="button"
            title={
              curItalicAvailable
                ? 'Курсив'
                : 'Для этого шрифта нет курсивного начертания'
            }
            aria-pressed={curRangeStyle.fontStyle === 'italic'}
            disabled={!curItalicAvailable}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              applyInlineSpan({
                fontStyle:
                  curRangeStyle.fontStyle === 'italic' ? 'normal' : 'italic',
              })
            }
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] italic transition-colors disabled:cursor-default disabled:opacity-40 ${
              curRangeStyle.fontStyle === 'italic'
                ? 'ui-seg-active'
                : 'text-paper-ink hover:bg-paper-hover'
            }`}
          >
            I
          </button>
          {curRangeStyle.hasCustomStyle && (
            <button
              type="button"
              title="Сбросить стиль фрагмента"
              onMouseDown={(e) => e.preventDefault()}
              onClick={resetInlineSpan}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[11px] text-paper-muted hover:bg-paper-hover hover:text-paper-danger"
            >
              ×
            </button>
          )}
        </div>
      )}
    </>
  );
}
