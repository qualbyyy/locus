import { useEffect, useRef, useState } from 'react';
import { Check, Crop, ImagePlus, Palette, RotateCcw, Wand2 } from 'lucide-react';
import {
  addColorSwatch,
  applyImageCropAspect,
  commitImageCrop,
  createPaletteCardOnArtboard,
  resetImageCrop,
  startImageCrop,
} from '../../core/commands';
import { extractPaletteFromAsset } from '../../core/imagePalette';
import { isFullImageCrop } from '../../core/math';
import { useEditorStore } from '../../core/store';
import type { ImageLayer } from '../../core/types';
import type { ImageTraceOptions, ImageTraceQuality } from '../../engine/imageTrace';
import { SegmentedButton } from '../InspectorControls';
import { Checkbox, Slider } from '../controls';

const CROP_ASPECT_PRESETS: Array<{ id: string; label: string; ratio: number | null }> = [
  { id: 'free', label: 'Свободно', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
];

export interface InspectorImageTraceProps {
  layer: ImageLayer;
  onReplaceImage: (layerId: string) => void;
  onTraceImage: (layerId: string, options: Partial<ImageTraceOptions>) => void;
}

export function InspectorImageTrace({
  layer,
  onReplaceImage,
  onTraceImage,
}: InspectorImageTraceProps) {
  const [traceMode, setTraceMode] = useState<'bw' | 'color'>('bw');
  const [traceQuality, setTraceQuality] = useState<ImageTraceQuality>('fast');
  const [traceThreshold, setTraceThreshold] = useState(140);
  const [traceColors, setTraceColors] = useState(4);
  const [traceInvert, setTraceInvert] = useState(false);
  const [traceSimplify, setTraceSimplify] = useState(1.8);
  const [palette, setPalette] = useState<string[]>([]);
  const [paletteBusy, setPaletteBusy] = useState(false);
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [swatchesFeedback, setSwatchesFeedback] = useState<'added' | 'already' | null>(null);
  const [canvasAdded, setCanvasAdded] = useState(false);
  const swatchesTimerRef = useRef<number | null>(null);
  const canvasTimerRef = useRef<number | null>(null);
  const copiedTimerRef = useRef<number | null>(null);
  const croppingImageId = useEditorStore((s) => s.croppingImageId);
  const cropAspectRatio = useEditorStore((s) => s.cropAspectRatio);
  const isCropping = croppingImageId === layer.id;
  const hasCrop = Boolean(layer.crop && !isFullImageCrop(layer.crop));

  const clearFeedbackTimers = () => {
    if (swatchesTimerRef.current !== null) {
      window.clearTimeout(swatchesTimerRef.current);
      swatchesTimerRef.current = null;
    }
    if (canvasTimerRef.current !== null) {
      window.clearTimeout(canvasTimerRef.current);
      canvasTimerRef.current = null;
    }
    if (copiedTimerRef.current !== null) {
      window.clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = null;
    }
  };

  const paletteGenRef = useRef(0);

  useEffect(() => {
    paletteGenRef.current += 1;
    clearFeedbackTimers();
    setPalette([]);
    setPaletteBusy(false);
    setCopiedHex(null);
    setSwatchesFeedback(null);
    setCanvasAdded(false);
  }, [layer.id, layer.assetId]);

  useEffect(() => clearFeedbackTimers, []);

  const handleExtractPalette = async () => {
    if (paletteBusy) return;
    const gen = ++paletteGenRef.current;
    setPaletteBusy(true);
    try {
      const colors = await extractPaletteFromAsset(layer.assetId, 6);
      if (paletteGenRef.current !== gen) return;
      setPalette(colors);
    } finally {
      if (paletteGenRef.current === gen) {
        setPaletteBusy(false);
      }
    }
  };

  const handleAddAllToSwatches = () => {
    const existing = new Set(
      (useEditorStore.getState().scene.swatches ?? []).map((s) => s.color.toLowerCase())
    );
    let addedCount = 0;
    palette.forEach((hex, idx) => {
      if (!existing.has(hex.toLowerCase())) {
        addColorSwatch({ name: `Фото ${idx + 1}`, color: hex, global: false });
        existing.add(hex.toLowerCase());
        addedCount += 1;
      }
    });
    if (swatchesTimerRef.current !== null) {
      window.clearTimeout(swatchesTimerRef.current);
    }
    setSwatchesFeedback(addedCount > 0 ? 'added' : 'already');
    swatchesTimerRef.current = window.setTimeout(() => {
      setSwatchesFeedback(null);
      swatchesTimerRef.current = null;
    }, 2000);
  };

  const handleAddToCanvas = () => {
    createPaletteCardOnArtboard(palette);
    if (canvasTimerRef.current !== null) {
      window.clearTimeout(canvasTimerRef.current);
    }
    setCanvasAdded(true);
    canvasTimerRef.current = window.setTimeout(() => {
      setCanvasAdded(false);
      canvasTimerRef.current = null;
    }, 2000);
  };

  return (
    <div className="flex flex-col gap-2 border-t border-paper-border pt-2.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-paper-muted">Исходный размер</span>
        <span className="font-display text-paper-ink">
          {layer.width} × {layer.height} px
        </span>
      </div>
      <button
        type="button"
        onClick={() => onReplaceImage(layer.id)}
        className="flex h-7 items-center justify-center gap-1.5 rounded-lg border border-paper-border bg-paper-bg text-[12px] text-paper-ink hover:bg-paper-hover"
      >
        <ImagePlus className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
        <span>Заменить изображение</span>
      </button>

      <div className="mt-1 flex flex-col gap-2 border-t border-paper-border pt-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-paper-muted">
            Обрезка (Crop)
          </span>
          {hasCrop && (
            <button
              type="button"
              onClick={() => resetImageCrop(layer.id)}
              className="flex items-center gap-1 text-[10.5px] text-paper-muted hover:text-paper-ink"
            >
              <RotateCcw className="h-3 w-3" strokeWidth={1.75} />
              <span>Сбросить</span>
            </button>
          )}
        </div>
        <button
          type="button"
          disabled={layer.locked}
          onClick={() => (isCropping ? commitImageCrop() : startImageCrop(layer.id))}
          className={`flex h-7 items-center justify-center gap-1.5 rounded-lg border text-[12px] font-medium transition-colors disabled:opacity-50 ${
            isCropping
              ? 'border-transparent ui-cta hover:opacity-90'
              : 'border-paper-border bg-paper-bg text-paper-ink hover:bg-paper-hover'
          }`}
        >
          {isCropping ? (
            <>
              <Check className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Готово</span>
            </>
          ) : (
            <>
              <Crop className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
              <span>Обрезать на холсте</span>
            </>
          )}
        </button>
        <div className="flex flex-wrap gap-1">
          {CROP_ASPECT_PRESETS.map((preset) => {
            const active =
              preset.ratio === null
                ? cropAspectRatio === null
                : cropAspectRatio !== null && Math.abs(cropAspectRatio - preset.ratio) < 1e-3;
            return (
              <SegmentedButton
                key={preset.id}
                active={isCropping && active}
                label={preset.label}
                onClick={() => applyImageCropAspect(layer.id, preset.ratio)}
              />
            );
          })}
        </div>
      </div>

      <div className="mt-1 flex flex-col gap-2 border-t border-paper-border pt-2.5">
        <span className="text-[11px] font-medium text-paper-muted">
          Векторизация (Image Trace)
        </span>
        <div className="flex gap-1">
          <SegmentedButton
            active={traceMode === 'bw'}
            label="Силуэт (Ч/Б)"
            onClick={() => setTraceMode('bw')}
          />
          <SegmentedButton
            active={traceMode === 'color'}
            label="Цвета"
            onClick={() => setTraceMode('color')}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-paper-muted">Качество</span>
          <div className="flex gap-1">
            <SegmentedButton
              active={traceQuality === 'fast'}
              label="Быстро"
              onClick={() => {
                setTraceQuality('fast');
                setTraceColors((c) => Math.min(8, c));
              }}
            />
            <SegmentedButton
              active={traceQuality === 'high'}
              label="Высокое"
              onClick={() => setTraceQuality('high')}
            />
          </div>
        </div>
        {traceMode === 'bw' ? (
          <>
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px] text-paper-muted">
                <span>Порог яркости</span>
                <span className="font-display text-paper-ink">{traceThreshold}</span>
              </div>
              <Slider
                value={traceThreshold}
                min={20}
                max={235}
                step={5}
                ariaLabel="Порог яркости"
                onPreviewChange={setTraceThreshold}
                onChange={setTraceThreshold}
              />
            </div>
            <Checkbox
              checked={traceInvert}
              onChange={setTraceInvert}
              label="Инвертировать (светлое на тёмном)"
            />
          </>
        ) : (
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[11px] text-paper-muted">
              <span>Палитра цветов</span>
              <span className="font-display text-paper-ink">{traceColors}</span>
            </div>
            <Slider
              value={traceColors}
              min={2}
              max={traceQuality === 'high' ? 12 : 8}
              step={1}
              ariaLabel="Количество цветов трассировки"
              onPreviewChange={setTraceColors}
              onChange={setTraceColors}
            />
          </div>
        )}
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[11px] text-paper-muted">
            <span>Сглаживание</span>
            <span className="font-display text-paper-ink">
              {traceSimplify.toFixed(1)}
            </span>
          </div>
          <Slider
            value={traceSimplify}
            min={0.5}
            max={6}
            step={0.1}
            ariaLabel="Сглаживание трассировки"
            formatValue={(v) => v.toFixed(1)}
            onPreviewChange={setTraceSimplify}
            onChange={setTraceSimplify}
          />
        </div>
        <button
          type="button"
          onClick={() =>
            onTraceImage(layer.id, {
              mode: traceMode,
              quality: traceQuality,
              threshold: traceThreshold,
              colors: traceColors,
              invert: traceInvert,
              simplify: traceSimplify,
            })
          }
          className="flex h-7 items-center justify-center gap-1.5 rounded-lg border border-paper-accent/40 bg-paper-accent/10 text-[12px] font-medium text-paper-ink hover:bg-paper-accent/20"
        >
          <Wand2 className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
          <span>Векторизовать</span>
        </button>
      </div>

      <div className="mt-1 flex flex-col gap-2 border-t border-paper-border pt-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-paper-muted">
            Палитра из фото
          </span>
          {palette.length > 0 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleAddAllToSwatches}
                className={`inline-flex items-center gap-1 text-[10.5px] transition-colors ${
                  swatchesFeedback
                    ? 'font-medium text-emerald-600 dark:text-emerald-400'
                    : 'text-paper-accent hover:underline'
                }`}
              >
                {swatchesFeedback ? (
                  <>
                    <Check className="h-3 w-3" strokeWidth={2.25} />
                    <span>{swatchesFeedback === 'added' ? 'Добавлено' : 'Уже добавлено'}</span>
                  </>
                ) : (
                  'В свотчи'
                )}
              </button>
              <button
                type="button"
                onClick={handleAddToCanvas}
                className={`inline-flex items-center gap-1 text-[10.5px] transition-colors ${
                  canvasAdded
                    ? 'font-medium text-emerald-600 dark:text-emerald-400'
                    : 'text-paper-accent hover:underline'
                }`}
              >
                {canvasAdded ? (
                  <>
                    <Check className="h-3 w-3" strokeWidth={2.25} />
                    <span>На холсте</span>
                  </>
                ) : (
                  'На холст'
                )}
              </button>
            </div>
          )}
        </div>
        <button
          type="button"
          disabled={paletteBusy}
          onClick={() => void handleExtractPalette()}
          className="flex h-7 items-center justify-center gap-1.5 rounded-lg border border-paper-border bg-paper-bg text-[12px] text-paper-ink hover:bg-paper-hover disabled:opacity-50"
        >
          <Palette className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
          <span>{paletteBusy ? 'Анализ цветов…' : 'Извлечь палитру'}</span>
        </button>
        {palette.length > 0 && (
          <div className="flex flex-col gap-1">
            <div className="grid grid-cols-6 gap-1.5">
              {palette.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  title={`${hex} (копировать)`}
                  onClick={() => {
                    void navigator.clipboard?.writeText(hex);
                    setCopiedHex(hex);
                    if (copiedTimerRef.current !== null) {
                      window.clearTimeout(copiedTimerRef.current);
                    }
                    copiedTimerRef.current = window.setTimeout(() => {
                      setCopiedHex(null);
                      copiedTimerRef.current = null;
                    }, 2000);
                  }}
                  className="h-6 rounded-md border border-black/15 transition-transform hover:scale-105"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
            {copiedHex && (
              <span className="inline-flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400">
                <Check className="h-3 w-3" strokeWidth={2.25} />
                <span>Скопировано: {copiedHex}</span>
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
