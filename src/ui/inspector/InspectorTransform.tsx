import { useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpToLine,
  ChevronDown,
  ChevronUp,
  Link2,
  Link2Off,
} from 'lucide-react';
import { resizeFrameLayer, type AlignMode } from '../../core/commands';
import { useEditorStore } from '../../core/store';
import {
  applyPathCornerRadius,
  getPathCornerRadius,
} from '../../core/cornerRadius';
import { clamp, computeLayerLocalBBox } from '../../core/math';
import { BLEND_MODE_OPTIONS } from '../../core/paint';
import type { BlendMode, Layer } from '../../core/types';
import { getUnitLabel, pxToUnit, unitToPx } from '../../core/units';
import { ScrubPill, Select } from '../controls';
import { AlignSection, NumberField } from '../InspectorControls';

interface InspectorTransformProps {
  layer: Layer;
  layerIndex: number;
  totalLayers: number;
  onUpdateLayers: (
    layerIds: string[],
    patch: Partial<Layer> | ((layer: Layer) => Layer)
  ) => void;
  onAlignLayers: (layerIds: string[], mode: AlignMode) => void;
  onFlipLayers: (layerIds: string[], axis: 'horizontal' | 'vertical') => void;
  onReorderLayer: (
    layerId: string,
    mode: 'front' | 'back' | 'forward' | 'backward'
  ) => void;
}

export function InspectorTransform({
  layer,
  layerIndex,
  totalLayers,
  onUpdateLayers,
  onAlignLayers,
  onFlipLayers,
  onReorderLayer,
}: InspectorTransformProps) {
  const [lockAspect, setLockAspect] = useState(false);
  const sceneUnit = useEditorStore((s) => s.scene.unit ?? 'px');
  const sceneDpi = useEditorStore((s) => s.scene.dpi);
  const sceneLayers = useEditorStore((s) => s.scene.layers);
  const unitLabel = getUnitLabel(sceneUnit);
  const dimDecimals = sceneUnit === 'cm' ? 2 : 1;
  const dimStep = sceneUnit === 'px' ? 1 : 0.5;
  const localBox = computeLayerLocalBBox(layer, sceneLayers);
  const canEditW = localBox.width > 1e-4;
  const canEditH = localBox.height > 1e-4;
  const baseW = canEditW ? localBox.width : 1;
  const baseH = canEditH ? localBox.height : 1;
  const curW = canEditW ? Math.abs(layer.scaleX) * baseW : 0;
  const curH = canEditH ? Math.abs(layer.scaleY) * baseH : 0;
  const pathCornerState = layer.type === 'path' ? getPathCornerRadius(layer) : null;
  const maxPathCornerRadius = Math.max(1, Math.floor(Math.min(curW, curH) / 2));

  const aspectRatioRef = useRef<number>(curH > 1e-4 ? curW / curH : 1);
  const prevLayerIdRef = useRef<string>(layer.id);

  useEffect(() => {
    const layerChanged = prevLayerIdRef.current !== layer.id;
    prevLayerIdRef.current = layer.id;
    if ((layerChanged || !lockAspect) && curW > 1e-4 && curH > 1e-4) {
      aspectRatioRef.current = curW / curH;
    }
  }, [layer.id, lockAspect, curW, curH]);

  const toggleLockAspect = () => {
    if (!lockAspect && curW > 1e-4 && curH > 1e-4) {
      aspectRatioRef.current = curW / curH;
    }
    setLockAspect((prev) => !prev);
  };

  const commitDimension = (axis: 'w' | 'h', nextValue: number) => {
    const signX = layer.scaleX < 0 ? -1 : 1;
    const signY = layer.scaleY < 0 ? -1 : 1;
    const ratio = Math.max(1e-4, aspectRatioRef.current);

    if (layer.type === 'frame') {
      const scaleX = Math.max(1e-4, Math.abs(layer.scaleX));
      const scaleY = Math.max(1e-4, Math.abs(layer.scaleY));
      if (axis === 'w') {
        const safeW = Math.max(1, nextValue);
        const visualH = lockAspect ? Math.max(1, safeW / ratio) : curH;
        resizeFrameLayer(layer.id, safeW / scaleX, visualH / scaleY);
      } else {
        const safeH = Math.max(1, nextValue);
        const visualW = lockAspect ? Math.max(1, safeH * ratio) : curW;
        resizeFrameLayer(layer.id, visualW / scaleX, safeH / scaleY);
      }
      return;
    }

    if (layer.type === 'text' && !layer.pathId) {
      if (layer.boxWidth) {
        const local = nextValue / Math.max(0.05, Math.abs(axis === 'w' ? layer.scaleX : layer.scaleY));
        onUpdateLayers([layer.id], axis === 'w'
          ? { boxWidth: Math.min(10000, Math.max(20, local)) }
          : { boxHeight: Math.min(10000, Math.max(1, local)) });
        return;
      }
      if (axis === 'w') {
        const absSx = Math.max(0.05, Math.abs(layer.scaleX));
        if (lockAspect && curW > 1e-4) {
          const factor = Math.max(0.1, Math.min(20, nextValue / curW));
          const nextFontSize = Math.max(6, Math.min(1000, Math.round(layer.fontSize * factor * 10) / 10));
          const appliedRatio = nextFontSize / Math.max(1, layer.fontSize);
          onUpdateLayers([layer.id], {
            fontSize: nextFontSize,
            ...(layer.boxWidth && layer.boxWidth > 0
              ? { boxWidth: Math.max(24, Math.round(layer.boxWidth * appliedRatio)) }
              : {}),
            ...(layer.spans
              ? {
                  spans: layer.spans.map((sp) =>
                    sp.fontSize !== undefined
                      ? {
                          ...sp,
                          fontSize: Math.max(
                            6,
                            Math.min(1000, Math.round(sp.fontSize * appliedRatio * 10) / 10)
                          ),
                        }
                      : sp
                  ),
                }
              : {}),
          });
        } else {
          onUpdateLayers([layer.id], {
            boxWidth: Math.max(24, Math.round(nextValue / absSx)),
          });
        }
        return;
      }
      if (curH > 1e-4) {
        const factor = Math.max(0.1, Math.min(20, nextValue / curH));
        const nextFontSize = Math.max(6, Math.min(1000, Math.round(layer.fontSize * factor * 10) / 10));
        const appliedRatio = nextFontSize / Math.max(1, layer.fontSize);
        onUpdateLayers([layer.id], {
          fontSize: nextFontSize,
          ...(layer.boxWidth && layer.boxWidth > 0
            ? { boxWidth: Math.max(24, Math.round(layer.boxWidth * appliedRatio)) }
            : {}),
          ...(layer.spans
            ? {
                spans: layer.spans.map((sp) =>
                  sp.fontSize !== undefined
                    ? {
                        ...sp,
                        fontSize: Math.max(
                          6,
                          Math.min(1000, Math.round(sp.fontSize * appliedRatio * 10) / 10)
                        ),
                      }
                    : sp
                ),
              }
            : {}),
        });
      }
      return;
    }

    if (axis === 'w') {
      if (!canEditW) return;
      const safeW = Math.max(0.02 * baseW, nextValue);
      const nextScaleX = signX * Math.max(0.02, safeW / baseW);
      if (lockAspect && canEditH) {
        const nextScaleY = signY * Math.max(0.02, safeW / ratio / baseH);
        onUpdateLayers([layer.id], { scaleX: nextScaleX, scaleY: nextScaleY });
      } else {
        onUpdateLayers([layer.id], { scaleX: nextScaleX });
      }
      return;
    }

    if (!canEditH) return;
    const safeH = Math.max(0.02 * baseH, nextValue);
    const nextScaleY = signY * Math.max(0.02, safeH / baseH);
    if (lockAspect && canEditW) {
      const nextScaleX = signX * Math.max(0.02, (safeH * ratio) / baseW);
      onUpdateLayers([layer.id], { scaleX: nextScaleX, scaleY: nextScaleY });
    } else {
      onUpdateLayers([layer.id], { scaleY: nextScaleY });
    }
  };

  return (
    <div data-tour="inspector.transform" className="flex flex-col gap-3">
      <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-1.5">
        <NumberField
          label={`W (${unitLabel})`}
          value={pxToUnit(curW, sceneUnit, sceneDpi)}
          min={canEditW ? pxToUnit(1, sceneUnit, sceneDpi) : 0}
          step={dimStep}
          decimals={dimDecimals}
          onCommit={(w) => commitDimension('w', unitToPx(w, sceneUnit, sceneDpi))}
        />
        <button
          type="button"
          onClick={toggleLockAspect}
          aria-label={lockAspect ? 'Отвязать пропорции' : 'Связать пропорции'}
          aria-pressed={lockAspect}
          title={lockAspect ? 'Пропорции связаны' : 'Связать пропорции W / H'}
          className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${
            lockAspect
              ? 'bg-paper-accent/18 text-paper-accent'
              : 'bg-ui-control text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
          }`}
        >
          {lockAspect ? (
            <Link2 className="h-3.5 w-3.5" strokeWidth={1.75} />
          ) : (
            <Link2Off className="h-3.5 w-3.5" strokeWidth={1.75} />
          )}
        </button>
        <NumberField
          label={`H (${unitLabel})`}
          value={pxToUnit(curH, sceneUnit, sceneDpi)}
          min={canEditH ? pxToUnit(1, sceneUnit, sceneDpi) : 0}
          step={dimStep}
          decimals={dimDecimals}
          onCommit={(h) => commitDimension('h', unitToPx(h, sceneUnit, sceneDpi))}
        />
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <NumberField
          label={`X (${unitLabel})`}
          value={pxToUnit(layer.x, sceneUnit, sceneDpi)}
          step={dimStep}
          decimals={dimDecimals}
          onCommit={(x) =>
            onUpdateLayers([layer.id], {
              x: unitToPx(x, sceneUnit, sceneDpi),
            })
          }
        />
        <NumberField
          label={`Y (${unitLabel})`}
          value={pxToUnit(layer.y, sceneUnit, sceneDpi)}
          step={dimStep}
          decimals={dimDecimals}
          onCommit={(y) =>
            onUpdateLayers([layer.id], {
              y: unitToPx(y, sceneUnit, sceneDpi),
            })
          }
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <ScrubPill
          label="Угол"
          value={layer.rotation}
          min={-3600}
          max={3600}
          step={1}
          decimals={1}
          unit="°"
          defaultValue={0}
          onChange={(rotation) => onUpdateLayers([layer.id], { rotation })}
        />
        <ScrubPill
          label="Непрозрачность"
          value={Math.round(layer.opacity * 100)}
          min={0}
          max={100}
          step={1}
          unit="%"
          defaultValue={100}
          onChange={(pct) =>
            onUpdateLayers([layer.id], { opacity: clamp(pct / 100, 0, 1) })
          }
        />
      </div>

      {layer.type === 'path' && pathCornerState && (
        pathCornerState.blockedBy ? (
          <div className="rounded-lg bg-ui-control px-2.5 py-1.5 text-[11px] text-paper-muted">
            Скругление недоступно, пока активен другой эффект искажения
          </div>
        ) : (
          <ScrubPill
            label="Скругление"
            value={pathCornerState.radius}
            min={0}
            max={maxPathCornerRadius}
            step={1}
            unit="px"
            defaultValue={0}
            onChange={(radius) =>
              onUpdateLayers([layer.id], (current) =>
                current.type === 'path'
                  ? { ...current, ...applyPathCornerRadius(current, radius) }
                  : current
              )
            }
          />
        )
      )}

      <div className="flex flex-col gap-1">
        <span className="text-[11px] text-paper-muted">Режим наложения</span>
        <Select
          ariaLabel="Режим наложения"
          value={layer.blendMode ?? 'normal'}
          options={BLEND_MODE_OPTIONS}
          onHoverOption={(mode) =>
            useEditorStore
              .getState()
              .setLivePreview(
                mode
                  ? { layerIds: [layer.id], patch: { blendMode: mode as BlendMode } }
                  : null
              )
          }
          onChange={(mode) => {
            useEditorStore.getState().setLivePreview(null);
            onUpdateLayers([layer.id], { blendMode: mode as BlendMode });
          }}
        />
      </div>

      <AlignSection
        layerIds={[layer.id]}
        canDistribute={false}
        onAlign={onAlignLayers}
        onFlip={onFlipLayers}
      />

      <div className="flex flex-col gap-1.5 border-t border-ui-border-soft pt-2.5">
        <span className="text-[11px] font-medium text-paper-muted">
          Порядок слоёв
        </span>
        <div className="grid grid-cols-4 gap-1">
          <button
            type="button"
            disabled={layerIndex >= totalLayers - 1}
            title="На передний план"
            onClick={() => onReorderLayer(layer.id, 'front')}
            className="flex h-7 items-center justify-center rounded-lg bg-ui-control text-paper-ink transition-colors hover:bg-paper-hover disabled:opacity-40"
          >
            <ArrowUpToLine className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            disabled={layerIndex >= totalLayers - 1}
            title="Выше (])"
            onClick={() => onReorderLayer(layer.id, 'forward')}
            className="flex h-7 items-center justify-center rounded-lg bg-ui-control text-paper-ink transition-colors hover:bg-paper-hover disabled:opacity-40"
          >
            <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            disabled={layerIndex <= 0}
            title="Ниже ([)"
            onClick={() => onReorderLayer(layer.id, 'backward')}
            className="flex h-7 items-center justify-center rounded-lg bg-ui-control text-paper-ink transition-colors hover:bg-paper-hover disabled:opacity-40"
          >
            <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            disabled={layerIndex <= 0}
            title="На задний план"
            onClick={() => onReorderLayer(layer.id, 'back')}
            className="flex h-7 items-center justify-center rounded-lg bg-ui-control text-paper-ink transition-colors hover:bg-paper-hover disabled:opacity-40"
          >
            <ArrowDownToLine className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </div>
  );
}
