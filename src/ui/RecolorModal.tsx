import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Contrast, Palette, RotateCcw, SwatchBook } from 'lucide-react';
import { normalizeHexColor } from '../core/colorCmyk';
import {
  applyRecolorMap,
  collectUniqueColors,
  invertHexLightness,
  shiftHexHsl,
  type CollectedColor,
  type RecolorScope,
} from '../core/recolor';
import { useEditorStore } from '../core/store';
import type { ColorSwatch } from '../core/types';
import { Button, Dialog } from './primitives';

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
  const [hslShift, setHslShift] = useState({ h: 0, s: 0, l: 0 });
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
    setHslShift({ h: 0, s: 0, l: 0 });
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

  const effectiveMap = useMemo(() => {
    const out: Record<string, string> = {};
    for (const c of colors) {
      const base = draftMap[c.hex] ?? c.hex;
      out[c.hex] = shiftHexHsl(base, hslShift.h, hslShift.s, hslShift.l);
    }
    return out;
  }, [colors, draftMap, hslShift]);

  const changedCount = useMemo(() => {
    let count = 0;
    for (const c of colors) {
      const target = normalizeHexColor(effectiveMap[c.hex] ?? c.hex);
      if (target && target !== c.hex) count += 1;
    }
    return count;
  }, [colors, effectiveMap]);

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
    setHslShift({ h: 0, s: 0, l: 0 });
  };

  const handleApply = () => {
    const replaced = applyRecolorMap(effectiveMap, scope);
    if (replaced > 0) {
      onNotice?.(`Перекрашено элементов: ${replaced} (можно отменить Ctrl+Z)`);
      onClose();
    } else {
      onClose();
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Перекрасить макет"
      ariaLabel="Перекрасить макет"
      icon={<Palette className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />}
      size="md"
      footer={
        <>
          <span />
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Отмена
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={changedCount === 0}
              onClick={handleApply}
            >
              Применить{changedCount > 0 ? ` (${changedCount})` : ''}
            </Button>
          </div>
        </>
      }
    >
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

          {colors.length > 0 && (
            <div className="mt-2.5 flex flex-col gap-1.5 rounded-xl border border-paper-border bg-paper-bg/60 p-2.5">
              <div className="flex items-center justify-between text-[11px] font-medium text-paper-muted">
                <span>Глобальная коррекция HSL</span>
                {(hslShift.h !== 0 || hslShift.s !== 0 || hslShift.l !== 0) && (
                  <button
                    type="button"
                    onClick={() => setHslShift({ h: 0, s: 0, l: 0 })}
                    className="text-[10.5px] text-paper-accent hover:underline"
                  >
                    Сбросить HSL
                  </button>
                )}
              </div>
              {(
                [
                  { key: 'h', label: 'Тон (H)', min: -180, max: 180, unit: '°' },
                  { key: 's', label: 'Насыщенность (S)', min: -100, max: 100, unit: '%' },
                  { key: 'l', label: 'Яркость (L)', min: -100, max: 100, unit: '%' },
                ] as const
              ).map(({ key, label, min, max, unit }) => (
                <label
                  key={key}
                  className="grid grid-cols-[118px_1fr_42px] items-center gap-2 text-[11px]"
                >
                  <span className="text-paper-muted">{label}</span>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    step={1}
                    value={hslShift[key]}
                    onChange={(e) =>
                      setHslShift((prev) => ({
                        ...prev,
                        [key]: Number(e.target.value),
                      }))
                    }
                    className="h-1.5 w-full cursor-pointer accent-sky-400"
                  />
                  <span className="text-right font-mono text-[10.5px] text-paper-ink tabular-nums">
                    {hslShift[key] > 0 ? `+${hslShift[key]}` : hslShift[key]}
                    {unit}
                  </span>
                </label>
              ))}
            </div>
          )}

          <div className="mt-2.5 h-60 overflow-y-auto rounded-xl border border-paper-border bg-paper-bg/60">
            {colors.length === 0 ? (
              <div className="flex h-full items-center justify-center px-4 text-center text-[12px] text-paper-muted">
                В выбранной области нет векторных или текстовых цветов для замены.
              </div>
            ) : (
              <div className="divide-y divide-paper-border">
                {colors.map((item) => {
                  const currentTarget = effectiveMap[item.hex] ?? item.hex;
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
    </Dialog>
  );
}
