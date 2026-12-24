import { useCallback, useEffect, useRef, useState } from 'react';
import { Pipette } from 'lucide-react';
import {
  clearTextSpanStyle,
  deleteLayers,
  updateLayers,
  updateTextSpanStyle,
} from '../../core/commands';
import {
  hasItalicFont,
} from '../../core/fonts';
import { findLayerById, getLayerWorldMatrix } from '../../core/layerTree';
import { applyMatrixToPoint, decomposeMatrix } from '../../core/math';
import { getPrimaryColor } from '../../core/paint';
import { useEditorStore } from '../../core/store';
import {
  adjustSpansForTextEdit,
  sourceOffset,
  reconcileTextareaEdit,
  resolveRangeTextStyle,
  type TextSpanStylePatch,
} from '../../core/textSpans';
import type { Scene, TextLayer } from '../../core/types';
import { runCommandBatch } from '../../core/commands/document';
import { subscribeTextFaces } from '../textFaces';
import { layoutTextLayer, underlineRect } from '../textLayout';
import { computeTextOnPathLocalBBox, resolveHostPathLayer } from '../textOnPath';
import { sampleColorAtWorldPoint } from '../tools/eyedropperTool';

export interface EditingTextState {
  layerId: string;
  draft: string;
  spans?: TextLayer['spans'];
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
          updateLayers([layer.id], { content: current.draft, spans: current.spans });
        }
        if (
          current.selectionEnd > current.selectionStart &&
          (current.selectionStart > 0 || current.selectionEnd < current.draft.length)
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
        spans: layer.spans,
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
  sceneLayer: paper.Layer | null;
  overlayLayer: paper.Layer | null;
  scene: Scene;
  editingText: EditingTextState | null;
  setEditingText: React.Dispatch<React.SetStateAction<EditingTextState | null>>;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  viewTick: number;
  commitTextEditing: () => void;
}

export function InlineTextEditor({
  scope,
  sceneLayer,
  overlayLayer,
  scene,
  editingText,
  setEditingText,
  textareaRef,
  viewTick,
  commitTextEditing,
}: InlineTextEditorProps) {
  void viewTick;
  const anchor = useRef<number | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const [isPickingColor, setIsPickingColor] = useState(false);
  const [sizeInput, setSizeInput] = useState<string | null>(null);
  const [, setFaceRevision] = useState(0);
  useEffect(() => {
    const unsubscribe = subscribeTextFaces(() => setFaceRevision(n => n + 1));
    return () => { unsubscribe(); };
  }, []);

  const hasTextSelection = Boolean(
    editingText && editingText.selectionEnd > editingText.selectionStart
  );

  useEffect(() => {
    if (!hasTextSelection && isPickingColor) {
      setIsPickingColor(false);
    }
  }, [hasTextSelection, isPickingColor]);

  useEffect(() => {
    setIsPickingColor(false);
    setSizeInput(null);
  }, [editingText?.layerId]);

  useEffect(() => {
    if (!isPickingColor || !scope || !editingText) return;
    const prevCursor = document.body.style.cursor;
    document.body.style.cursor = 'crosshair';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setIsPickingColor(false);
        textareaRef.current?.focus({ preventScroll: true });
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && toolbarRef.current?.contains(target)) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();

      if (e.button !== 0) {
        setIsPickingColor(false);
        textareaRef.current?.focus({ preventScroll: true });
        return;
      }

      const canvas = scope.view.element as HTMLCanvasElement | null | undefined;
      if (!canvas) {
        setIsPickingColor(false);
        return;
      }
      const rect = canvas.getBoundingClientRect();
      if (
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom &&
        sceneLayer
      ) {
        const viewPt = new scope.Point(e.clientX - rect.left, e.clientY - rect.top);
        const worldPt = scope.view.viewToProject(viewPt);
        const sampled = sampleColorAtWorldPoint(
          { scope, sceneLayer, overlayLayer },
          { x: worldPt.x, y: worldPt.y },
          { preferStroke: e.altKey || e.shiftKey }
        );
        if (sampled) {
          const storeState = useEditorStore.getState();
          const found = findLayerById(storeState.scene.layers, editingText.layerId);
          const layer = found?.type === 'text' ? found : null;
          if (layer) {
            runCommandBatch(() => {
              if (editingText.draft !== layer.content) {
                updateLayers([layer.id], {
                  content: editingText.draft,
                  spans: editingText.spans,
                });
              }
              updateTextSpanStyle(
                layer.id,
                editingText.selectionStart,
                editingText.selectionEnd,
                { fill: sampled }
              );
            });
          }
        }
      }

      setIsPickingColor(false);
      textareaRef.current?.focus({ preventScroll: true });
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('pointerdown', handlePointerDown, true);
    return () => {
      document.body.style.cursor = prevCursor;
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('pointerdown', handlePointerDown, true);
    };
  }, [isPickingColor, scope, sceneLayer, overlayLayer, editingText, textareaRef]);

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
  const draftLayer: TextLayer = {
    ...editingLayer, content: editingText.draft, boxHeight: undefined,
    spans: editingText.draft === editingLayer.content ? editingLayer.spans : editingText.spans,
  };
  const layout = layoutTextLayer(draftLayer);
  const boxWidthPx = Math.max(1, layout.width * zoom);
  const lineStepPx = editingLayer.fontSize * editingLayer.lineHeight * zoom;
  const boxHeightPx = Math.max(layout.height, editingLayer.boxHeight ?? 0) * zoom;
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

  const isPathText = Boolean(hostPath);
  const syncCaretFromInput = (el: HTMLTextAreaElement) => {
    const selStart = sourceOffset(editingText.draft, el.selectionStart);
    const selEnd = sourceOffset(editingText.draft, el.selectionEnd);
    const caret = el.selectionDirection === 'backward' ? selStart : selEnd;
    setEditingText((prev) =>
      prev &&
      (prev.caretIndex !== caret ||
        prev.selectionStart !== selStart ||
        prev.selectionEnd !== selEnd ||
        prev.selectAll)
        ? {
            ...prev,
            caretIndex: caret,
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

  const applyInlineSpan = (patch?: TextSpanStylePatch) => {
    runCommandBatch(() => {
      if (editingText.draft !== editingLayer.content) {
        updateLayers([editingLayer.id], { content: editingText.draft, spans: draftLayer.spans });
      }
      const { selectionStart, selectionEnd } = editingText;
      if (patch) updateTextSpanStyle(editingLayer.id, selectionStart, selectionEnd, patch);
      else clearTextSpanStyle(editingLayer.id, selectionStart, selectionEnd);
    });
  };

  const setRange = (from: number, to: number) => {
    const input = textareaRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    const dom = (offset: number) => editingText.draft.slice(0, offset).replace(/\r\n?/g, '\n').length;
    input.setSelectionRange(dom(Math.min(from, to)), dom(Math.max(from, to)), from > to ? 'backward' : 'forward');
    syncCaretFromInput(input);
  };
  const lineIndex = Math.max(0, layout.lines.findLastIndex(l => l.startOffset <= editingText.caretIndex));
  const activeLine = layout.lines[lineIndex];
  const caretX = activeLine?.carets.findLast(c => c.offset <= editingText.caretIndex)?.x ?? 0;
  const nearest = (line: typeof activeLine, x: number) => line.carets.reduce((a, b) =>
    Math.abs(a.x - x) <= Math.abs(b.x - x) ? a : b).offset;
  const hitOffset = (event: React.PointerEvent<SVGSVGElement>) => {
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix) return 0;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const line = layout.lines.find(l => point.y < l.y + l.height) ?? layout.lines.at(-1)!;
    return nearest(line, point.x);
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
      {!isPathText && (
        <svg
          aria-hidden="true"
          className="absolute z-20 cursor-text select-none overflow-visible"
          width={boxWidthPx} height={boxHeightPx}
          viewBox={[layout.boxX, 0, layout.width, boxHeightPx / zoom].join(' ')}
          style={{
            left: viewPt.x + offsetX, top: viewPt.y, transformOrigin: String(-offsetX) + 'px 0',
            transform: 'matrix(' + [worldM.a, worldM.b, worldM.c, worldM.d, 0, 0].join(',') + ')',
            outline: '1px dashed var(--canvas-selection)', outlineOffset: 2, touchAction: 'none',
          }}
          onPointerDown={e => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            const hit = hitOffset(e);
            anchor.current = e.shiftKey ? editingText.selectionStart : hit;
            setRange(anchor.current, hit);
          }}
          onPointerMove={e => {
            if (anchor.current !== null && e.currentTarget.hasPointerCapture(e.pointerId)) {
              setRange(anchor.current, hitOffset(e));
            }
          }}
          onLostPointerCapture={() => { anchor.current = null; }}
        >
          {layout.lines.map(line => (
            <g key={line.startOffset}>
              {line.runs.map(run => (
                <g key={run.start} fill={getPrimaryColor(run.fill, '#1c1b1a')}>
                  {hasSelection && run.clusters.filter(c =>
                    c.start < editingText.selectionEnd && c.end > editingText.selectionStart
                  ).map(c => <rect key={c.start} x={c.x} y={line.y} width={Math.max(0, c.advance)}
                    height={line.height} fill="var(--canvas-selection)" opacity={0.3} />)}
                  {(run.letterSpacing ? run.clusters : [run]).map(part => (
                    <text key={part.start} x={part.x} y={run.baselineY} fontFamily={run.fontFamily}
                      fontSize={run.fontSize} fontWeight={run.fontWeight} fontStyle={run.fontStyle}
                      xmlSpace="preserve">{part.text}</text>
                  ))}
                  {run.underline && <rect {...underlineRect(run)} />}
                </g>
              ))}
            </g>
          ))}
          {!hasSelection && activeLine && <rect x={caretX} y={activeLine.y} width={1.5 / zoom}
            height={activeLine.height} fill="var(--canvas-selection)" />}
        </svg>
      )}
      <textarea
        ref={textareaRef}
        aria-label="Редактирование текста"
        value={editingText.draft.replace(/\r\n?/g, '\n')}
        onChange={(e) => {
          const input = e.target;
          const nextDraft = reconcileTextareaEdit(editingText.draft, input.value, input.selectionStart);
          const nextCaret = sourceOffset(nextDraft, input.selectionStart);
          const selEnd = sourceOffset(nextDraft, input.selectionEnd);
          const spans = adjustSpansForTextEdit(draftLayer.spans, editingText.draft, nextDraft, nextCaret);
          setEditingText((prev) =>
            prev
              ? {
                  ...prev,
                  draft: nextDraft,
                  spans,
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
        onBlur={(e) => {
          const next = e.relatedTarget as Node | null;
          if (next && toolbarRef.current?.contains(next)) return;
          if (isPickingColor) return;
          commitTextEditing();
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            useEditorStore.getState().setTextSelection(null);
            setEditingText(null);
            return;
          }
          if (!isPathText && !e.ctrlKey && !e.metaKey && activeLine &&
              ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
            e.preventDefault();
            const target = e.key === 'Home' ? activeLine.startOffset : e.key === 'End' ? activeLine.endOffset
              : nearest(layout.lines[lineIndex + (e.key === 'ArrowUp' ? -1 : 1)] ?? activeLine, caretX);
            const fixed = editingText.caretIndex === editingText.selectionStart
              ? editingText.selectionEnd : editingText.selectionStart;
            setRange(e.shiftKey ? fixed : target, target);
            return;
          }
          if (
            (e.key === 'Enter' && (e.ctrlKey || e.metaKey || (isPathText && !e.shiftKey)))
          ) {
            e.preventDefault();
            e.stopPropagation();
            commitTextEditing();
          }
        }}
        spellCheck={false}
        style={{
          left: viewPt.x + (isPathText ? 0 : caretX * zoom),
          top: viewPt.y + (isPathText ? 0 : (activeLine?.y ?? 0) * zoom),
          width: 2, height: 20, opacity: 0, pointerEvents: 'none',
        }}
        className="absolute z-20 m-0 resize-none overflow-hidden whitespace-pre border-0 bg-transparent p-0"
      />
      {hasSelection && !isPathText && curRangeStyle && (
        <div
          ref={toolbarRef}
          style={{
            left: `${viewPt.x + offsetX}px`,
            top: `${Math.max(8, viewPt.y - 40)}px`,
          }}
          className="absolute z-30 flex items-center gap-1 rounded-lg border border-paper-border bg-paper-panel px-1.5 py-1 text-paper-ink ui-surface-shadow"
        >
          <button
            type="button"
            title={isPickingColor ? 'Отменить пипетку (Esc)' : 'Взять цвет с холста'}
            aria-label="Взять цвет с холста"
            aria-pressed={isPickingColor}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setIsPickingColor((v) => !v)}
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded transition-colors ${
              isPickingColor
                ? 'ui-seg-active text-paper-ink'
                : 'text-paper-ink hover:bg-paper-hover'
            }`}
          >
            <Pipette className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
          <input
            type="color"
            aria-label="Цвет фрагмента"
            value={curFillHex}
            onChange={(e) => applyInlineSpan({ fill: e.target.value })}
            className="h-5 w-5 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
          />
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
          <span className="mx-0.5 h-4 w-px bg-paper-border" />
          <button
            type="button"
            title="Меньше кегль"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              const next = Math.max(
                6,
                curRangeStyle.fontSize - (e.shiftKey ? 8 : 2)
              );
              setSizeInput(null);
              applyInlineSpan({ fontSize: next });
            }}
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[12px] text-paper-ink hover:bg-paper-hover"
          >
            −
          </button>
          <input
            type="text"
            inputMode="decimal"
            aria-label="Размер шрифта фрагмента"
            title="Размер выделенных символов (px)"
            value={sizeInput ?? `${Math.round(curRangeStyle.fontSize)}`}
            onFocus={(e) => {
              setSizeInput(`${Math.round(curRangeStyle.fontSize)}`);
              e.currentTarget.select();
            }}
            onChange={(e) => setSizeInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                const parsed = Number.parseFloat((sizeInput ?? '').replace(',', '.'));
                if (Number.isFinite(parsed)) {
                  applyInlineSpan({ fontSize: Math.min(1000, Math.max(6, parsed)) });
                }
                setSizeInput(null);
                setRange(editingText.selectionStart, editingText.selectionEnd);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setSizeInput(null);
                setRange(editingText.selectionStart, editingText.selectionEnd);
              } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                const step = e.shiftKey ? 8 : 1;
                const base = Number.parseFloat((sizeInput ?? '').replace(',', '.'));
                const current = Number.isFinite(base) ? base : curRangeStyle.fontSize;
                const next = Math.min(
                  1000,
                  Math.max(6, current + (e.key === 'ArrowUp' ? step : -step))
                );
                setSizeInput(`${Math.round(next)}`);
                applyInlineSpan({ fontSize: next });
              }
            }}
            onBlur={(e) => {
              const parsed = Number.parseFloat((sizeInput ?? '').replace(',', '.'));
              if (sizeInput !== null && Number.isFinite(parsed)) {
                applyInlineSpan({ fontSize: Math.min(1000, Math.max(6, parsed)) });
              }
              setSizeInput(null);
              const next = e.relatedTarget as Node | null;
              if (
                next !== textareaRef.current &&
                !(next && toolbarRef.current?.contains(next))
              ) {
                commitTextEditing();
              }
            }}
            className="h-5 w-[34px] rounded border border-transparent bg-transparent px-0.5 text-center font-display text-[10px] tabular-nums text-paper-ink outline-none hover:border-paper-border focus:border-paper-accent focus:bg-paper-bg"
          />
          <button
            type="button"
            title="Больше кегль"
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              const next = Math.min(
                1000,
                curRangeStyle.fontSize + (e.shiftKey ? 8 : 2)
              );
              setSizeInput(null);
              applyInlineSpan({ fontSize: next });
            }}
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
              onClick={() => applyInlineSpan()}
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
