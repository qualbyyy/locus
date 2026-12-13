import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Contrast, Palette, RotateCcw, SwatchBook, X } from 'lucide-react';
import { normalizeHexColor } from '../core/colorCmyk';
import {
  applyRecolorMap,
  collectUniqueColors,
  invertHexLightness,
  type CollectedColor,
  type RecolorScope,
} from '../core/recolor';
import { useEditorStore } from '../core/store';
import type { ColorSwatch } from '../core/types';

const EMPTY_SWATCHES: ColorSwatch[] = [];

interface RecolorModalProps {
  open: boolean;
  onClose: () => void;
  onNotice?: (message: string) => void;
}

export function RecolorModal({ open, onClose, onNotice }: RecolorModalProps) {
  const swatches = useEditorStore((s) => s.scene.swatches) ?? EMPTY_SWATCHES;
  const [scope, setScope] = useState<RecolorScope>('artboard');
  const [colors, setColors] = useState<CollectedColor[]>([]);
  const [draftMap, setDraftMap] = useState<Record<string, string>>({});
  const [hexInputs, setHexInputs] = useState<Record<string, string>>({});
  const [hasSelection, setHasSelection] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const refreshColors = (nextScope: RecolorScope) => {
    const st = useEditorStore.getState();
    const collected = collectUniqueColors(
      st.scene,
      nextScope,
      st.selectedIds,
      st.activeArtboardId
    );
    const nextDraft: Record<string, string> = {};
    const nextInputs: Record<string, string> = {};
    for (const c of collected) {
      nextDraft[c.hex] = c.hex;
      nextInputs[c.hex] = c.hex.toUpperCase();
    }
    setColors(collected);
    setDraftMap(nextDraft);
    setHexInputs(nextInputs);
  };

  useEffect(() => {
    if (!open) return;
    const st = useEditorStore.getState();
    const selAvail = st.selectedIds.length > 0;
    setHasSelection(selAvail);
    const initialScope: RecolorScope = selAvail ? 'selection' : 'artboard';
    setScope(initialScope);
    refreshColors(initialScope);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const changedCount = useMemo(() => {
    let count = 0;
    for (const c of colors) {
      const target = normalizeHexColor(draftMap[c.hex] ?? c.hex);
      if (target && target !== c.hex) count += 1;
    }
    return count;
  }, [colors, draftMap]);

  if (!open) return null;

  const handleScopeChange = (nextScope: RecolorScope) => {
    if (nextScope === 'selection' && !hasSelection) return;
    setScope(nextScope);
    refreshColors(nextScope);
  };

  const setMappedColor = (sourceHex: string, nextHex: string) => {
    const norm = normalizeHexColor(nextHex);
    if (!norm) return;
    setDraftMap((prev) => ({ ...prev, [sourceHex]: norm }));
    setHexInputs((prev) => ({ ...prev, [sourceHex]: norm.toUpperCase() }));
  };

  const handleApplySwatches = () => {
    if (swatches.length === 0 || colors.length === 0) return;
    const nextDraft: Record<string, string> = { ...draftMap };
    const nextInputs: Record<string, string> = { ...hexInputs };
    colors.forEach((c, idx) => {
      const sw = swatches[idx % swatches.length];
      const norm = normalizeHexColor(sw.color);
      if (norm) {
        nextDraft[c.hex] = norm;
        nextInputs[c.hex] = norm.toUpperCase();
      }
    });
    setDraftMap(nextDraft);
    setHexInputs(nextInputs);
  };

  const handleInvertLightness = () => {
    const nextDraft: Record<string, string> = {};
    const nextInputs: Record<string, string> = {};
    for (const c of colors) {
      const current = draftMap[c.hex] ?? c.hex;
      const inverted = invertHexLightness(current);
      nextDraft[c.hex] = inverted;
      nextInputs[c.hex] = inverted.toUpperCase();
    }
    setDraftMap(nextDraft);
    setHexInputs(nextInputs);
  };

  const handleReset = () => {
    const nextDraft: Record<string, string> = {};
    const nextInputs: Record<string, string> = {};
    for (const c of colors) {
      nextDraft[c.hex] = c.hex;
      nextInputs[c.hex] = c.hex.toUpperCase();
    }
    setDraftMap(nextDraft);
    setHexInputs(nextInputs);
  };

  const handleApply = () => {
    const replaced = applyRecolorMap(draftMap, scope);
    if (replaced > 0) {
      onNotice?.(`Перекрашено элементов: ${replaced} (можно отменить Ctrl+Z)`);
      onClose();
    } else {
      onClose();
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="animate-fade-in ui-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Перекрасить макет"
        className="animate-modal-in flex w-full max-w-md flex-col overflow-hidden rounded-2xl border border-ui-border-soft bg-paper-panel ui-surface-shadow"
      >
        <div className="flex h-10 shrink-0 items-center justify-between border-b border-paper-border px-3.5">
          <div className="flex items-center gap-2">
            <Palette className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
            <span className="text-[13px] font-semibold text-paper-ink">
              Перекрасить макет
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="flex h-6 w-6 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex flex-col gap-3 p-4">
          <div className="ui-seg-track grid grid-cols-2 gap-1 rounded-lg p-0.5">
            <button
              type="button"
              disabled={!hasSelection}
              onClick={() => handleScopeChange('selection')}
              className={`flex min-h-6 items-center justify-center rounded-md text-[11.5px] font-medium transition-colors disabled:opacity-40 ${
                scope === 'selection'
                  ? 'ui-seg-active'
                  : 'text-paper-muted hover:text-paper-ink'
              }`}
            >
              Выделение
            </button>
            <button
              type="button"
              onClick={() => handleScopeChange('artboard')}
              className={`flex min-h-6 items-center justify-center rounded-md text-[11.5px] font-medium transition-colors ${
                scope === 'artboard'
                  ? 'ui-seg-active'
                  : 'text-paper-muted hover:text-paper-ink'
              }`}
            >
              Текущий артборд
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={swatches.length === 0 || colors.length === 0}
              onClick={handleApplySwatches}
              className="flex h-7 items-center gap-1.5 rounded-lg border border-paper-border bg-paper-bg px-2 text-[11px] text-paper-ink hover:bg-paper-hover disabled:opacity-40"
            >
              <SwatchBook className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
              <span>Из свотчей</span>
            </button>
            <button
              type="button"
              disabled={colors.length === 0}
              onClick={handleInvertLightness}
              className="flex h-7 items-center gap-1.5 rounded-lg border border-paper-border bg-paper-bg px-2 text-[11px] text-paper-ink hover:bg-paper-hover disabled:opacity-40"
            >
              <Contrast className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
              <span>Инвертировать светлоту</span>
            </button>
            <button
              type="button"
              disabled={changedCount === 0}
              onClick={handleReset}
              className="ml-auto flex h-7 items-center gap-1 rounded-lg border border-paper-border bg-paper-bg px-2 text-[11px] text-paper-muted hover:bg-paper-hover hover:text-paper-ink disabled:opacity-40"
            >
              <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
              <span>Сбросить</span>
            </button>
          </div>

          <div className="h-72 overflow-y-auto rounded-xl border border-paper-border bg-paper-bg/60">
            {colors.length === 0 ? (
              <div className="flex h-full items-center justify-center px-4 text-center text-[12px] text-paper-muted">
                В выбранной области нет векторных или текстовых цветов для замены.
              </div>
            ) : (
              <div className="divide-y divide-paper-border">
                {colors.map((item) => {
                  const currentTarget = draftMap[item.hex] ?? item.hex;
                  const isModified = currentTarget !== item.hex;
                  return (
                    <div
                      key={item.hex}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-[11.5px]"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="h-5 w-5 shrink-0 rounded-md border border-black/15"
                          style={{ backgroundColor: item.hex }}
                        />
                        <span className="font-mono text-[11px] text-paper-ink">
                          {item.hex.toUpperCase()}
                        </span>
                        <span className="rounded bg-ui-control px-1.5 py-0.5 text-[10px] text-paper-muted tabular-nums">
                          ×{item.count}
                        </span>
                      </div>

                      <ArrowRight
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isModified ? 'text-paper-accent' : 'text-paper-muted/50'
                        }`}
                        strokeWidth={1.75}
                      />

                      <div className="flex items-center gap-1.5">
                        <label className="relative flex h-6 w-6 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-black/15">
                          <span
                            className="h-full w-full"
                            style={{ backgroundColor: currentTarget }}
                          />
                          <input
                            type="color"
                            aria-label={`Новый цвет для ${item.hex}`}
                            value={currentTarget}
                            onChange={(e) => setMappedColor(item.hex, e.target.value)}
                            className="absolute inset-0 cursor-pointer opacity-0"
                          />
                        </label>
                        <input
                          type="text"
                          value={hexInputs[item.hex] ?? currentTarget.toUpperCase()}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setHexInputs((prev) => ({ ...prev, [item.hex]: raw }));
                            const norm = normalizeHexColor(raw);
                            if (norm) {
                              setDraftMap((prev) => ({ ...prev, [item.hex]: norm }));
                            }
                          }}
                          onBlur={() => {
                            setHexInputs((prev) => ({
                              ...prev,
                              [item.hex]: (draftMap[item.hex] ?? item.hex).toUpperCase(),
                            }));
                          }}
                          className="h-6 w-20 rounded-md border border-paper-border bg-paper-panel px-1.5 font-mono text-[11px] text-paper-ink outline-none focus:border-paper-accent"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-paper-border px-4 py-2.5">
          <button
            type="button"
            onClick={onClose}
            className="h-7 rounded-lg border border-paper-border bg-paper-bg px-3 text-[12px] text-paper-ink hover:bg-paper-hover"
          >
            Отмена
          </button>
          <button
            type="button"
            disabled={changedCount === 0}
            onClick={handleApply}
            className="h-7 rounded-lg ui-cta px-3.5 text-[12px] font-medium hover:opacity-90 disabled:opacity-40"
          >
            Применить{changedCount > 0 ? ` (${changedCount})` : ''}
          </button>
        </div>
      </div>
    </div>
  );
}
