import { textExportNotice } from '../engine/textLayout';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import { getActiveArtboard, getSceneArtboards } from '../core/artboards';
import { exportRasterDialog, type RasterExportOptions } from '../core/documentFile';
import { flattenLayers, getParentWorldMatrix } from '../core/layerTree';
import { clamp, computeLayerBBoxWithMatrix } from '../core/math';
import type { Scene } from '../core/types';
import { rasterizeSceneToBytes } from '../export/rasterize';
import { HexColorRow, NumberField, SegmentedButton } from './InspectorControls';
import { Checkbox, Select, Slider } from './controls';

interface RasterExportModalProps {
  isOpen: boolean;
  scene: Scene;
  selectedIds: string[];
  activeArtboardId: string;
  initialFormat?: 'png' | 'jpg' | 'webp';
  initialScope?: 'artboard' | 'selection';
  onClose: () => void;
  onExported: (target: string) => void;
  onError: (message: string) => void;
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

export function RasterExportModal({
  isOpen,
  scene,
  selectedIds,
  activeArtboardId,
  initialFormat = 'png',
  initialScope = 'artboard',
  onClose,
  onExported,
  onError,
}: RasterExportModalProps) {
  const artboards = useMemo(() => getSceneArtboards(scene), [scene]);
  const [selectedArtboardId, setSelectedArtboardId] = useState(activeArtboardId);
  const selectedArtboard = useMemo(
    () => getActiveArtboard(scene, selectedArtboardId),
    [scene, selectedArtboardId]
  );

  const [format, setFormat] = useState<'png' | 'jpg' | 'webp'>(initialFormat);
  const [scale, setScale] = useState(2);
  const [quality, setQuality] = useState(90);
  const [transparent, setTransparent] = useState(false);
  const [backgroundColor, setBackgroundColor] = useState(
    selectedArtboard.background || '#ffffff'
  );
  const [scope, setScope] = useState<'artboard' | 'selection'>('artboard');

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [outputDims, setOutputDims] = useState<{ w: number; h: number }>({
    w: selectedArtboard.width * 2,
    h: selectedArtboard.height * 2,
  });
  const [estimatedBytes, setEstimatedBytes] = useState<number | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const initArgsRef = useRef({ activeArtboardId, initialFormat, initialScope, selectedCount: selectedIds.length });
  initArgsRef.current = { activeArtboardId, initialFormat, initialScope, selectedCount: selectedIds.length };

  useEffect(() => {
    if (!isOpen) return;
    const init = initArgsRef.current;
    setFormat(init.initialFormat);
    setSelectedArtboardId(init.activeArtboardId);
    setBackgroundColor(getActiveArtboard(sceneRef.current, init.activeArtboardId).background || '#ffffff');
    setScope(init.selectedCount > 0 ? init.initialScope : 'artboard');
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  const baseSize = useMemo(() => {
    if (scope === 'selection' && selectedIds.length > 0) {
      const idSet = new Set(selectedIds);
      const layers = flattenLayers(scene.layers).filter((l) => idSet.has(l.id) && l.visible);
      if (layers.length > 0) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const layer of layers) {
          const box = computeLayerBBoxWithMatrix(
            layer,
            getParentWorldMatrix(scene.layers, layer.id)
          );
          if (box.x < minX) minX = box.x;
          if (box.y < minY) minY = box.y;
          if (box.x + box.width > maxX) maxX = box.x + box.width;
          if (box.y + box.height > maxY) maxY = box.y + box.height;
        }
        return {
          w: Math.max(1, Math.round(maxX - minX)),
          h: Math.max(1, Math.round(maxY - minY)),
        };
      }
    }
    return {
      w: Math.max(1, selectedArtboard.width),
      h: Math.max(1, selectedArtboard.height),
    };
  }, [scene.layers, scope, selectedArtboard.height, selectedArtboard.width, selectedIds]);

  const exportOptions: RasterExportOptions = useMemo(
    () => ({
      format,
      scale,
      quality: quality / 100,
      transparent: format === 'jpg' ? false : transparent,
      backgroundColor,
      scope: selectedIds.length > 0 ? scope : 'artboard',
      selectedIds,
      artboardId: artboards.length > 1 ? selectedArtboard.id : undefined,
    }),
    [
      artboards.length,
      backgroundColor,
      format,
      quality,
      scale,
      scope,
      selectedArtboard.id,
      selectedIds,
      transparent,
    ]
  );

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    let createdUrl: string | null = null;
    setPreviewError(null);

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const { bytes, width, height } = await rasterizeSceneToBytes(
            scene,
            exportOptions
          );
          if (cancelled) return;
          const mime =
            exportOptions.format === 'jpg'
              ? 'image/jpeg'
              : exportOptions.format === 'webp'
                ? 'image/webp'
                : 'image/png';
          const copy = new Uint8Array(bytes.byteLength);
          copy.set(bytes);
          createdUrl = URL.createObjectURL(new Blob([copy], { type: mime }));
          setOutputDims({ w: width, h: height });
          setEstimatedBytes(bytes.byteLength);
          setPreviewError(null);
          setPreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return createdUrl;
          });
        } catch (err) {
          if (!cancelled) {
            setEstimatedBytes(null);
            setPreviewUrl((prev) => {
              if (prev) URL.revokeObjectURL(prev);
              return null;
            });
            setPreviewError(
              err instanceof Error && err.message
                ? err.message
                : 'Не удалось построить превью экспорта'
            );
          }
        }
      })();
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [exportOptions, isOpen, scene]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  if (!isOpen) return null;
  const textNotice = textExportNotice(scene.layers, format, scope === 'selection' ? selectedIds : undefined);

  const handleConfirm = async () => {
    setIsExporting(true);
    try {
      const target = await exportRasterDialog(exportOptions);
      if (target !== null) {
        onExported(target);
        onClose();
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Не удалось экспортировать изображение');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Экспорт в растр"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="animate-fade-in ui-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    >
      <div className="animate-modal-in flex h-[min(580px,88vh)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-ui-border-soft bg-paper-panel text-paper-ink ui-surface-shadow">
        <div className="flex shrink-0 items-center justify-between border-b border-paper-border px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Download className="h-4 w-4 text-paper-accent" strokeWidth={1.75} />
            <h2 className="text-[13px] font-semibold">Экспорт в растр (PNG / JPG / WebP)</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            title="Закрыть (Esc)"
            className="flex h-6 w-6 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 sm:grid-cols-2">
          {/* Превью */}
          <div className="flex flex-col gap-2">
            <div
              style={{
                backgroundImage:
                  'linear-gradient(45deg, rgba(128,128,128,0.14) 25%, transparent 25%), linear-gradient(-45deg, rgba(128,128,128,0.14) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(128,128,128,0.14) 75%), linear-gradient(-45deg, transparent 75%, rgba(128,128,128,0.14) 75%)',
                backgroundSize: '16px 16px',
                backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
              }}
              className="flex h-64 items-center justify-center overflow-hidden rounded-lg border border-paper-border bg-paper-bg p-3"
            >
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Предпросмотр экспорта"
                  className="max-h-full max-w-full object-contain shadow"
                />
              ) : previewError ? (
                <div className="flex flex-col items-center gap-1 px-3 text-center">
                  <span className="text-[12px] font-medium text-paper-danger">
                    Не удалось построить превью
                  </span>
                  <span className="text-[10.5px] text-paper-muted">{previewError}</span>
                </div>
              ) : (
                <span className="text-[12px] text-paper-muted">Рендер превью…</span>
              )}
            </div>
            <div className="flex items-center justify-between font-display text-[11px] text-paper-muted">
              <span>
                {outputDims.w} × {outputDims.h} px
              </span>
              <span>
                {estimatedBytes !== null ? `~${formatByteSize(estimatedBytes)}` : '—'}
              </span>
            </div>
          </div>

          {/* Настройки */}
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-paper-muted">Формат</span>
              <div className="flex gap-1">
                <SegmentedButton
                  active={format === 'png'}
                  label="PNG"
                  onClick={() => setFormat('png')}
                />
                <SegmentedButton
                  active={format === 'jpg'}
                  label="JPG"
                  onClick={() => setFormat('jpg')}
                />
                <SegmentedButton
                  active={format === 'webp'}
                  label="WebP"
                  onClick={() => setFormat('webp')}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-paper-muted">Область</span>
              <div className="flex gap-1">
                <SegmentedButton
                  active={scope === 'artboard'}
                  label="Весь артборд"
                  onClick={() => setScope('artboard')}
                />
                <SegmentedButton
                  active={scope === 'selection'}
                  disabled={selectedIds.length === 0}
                  label={`Выделение (${selectedIds.length})`}
                  onClick={() => {
                    if (selectedIds.length > 0) setScope('selection');
                  }}
                />
              </div>
            </div>

            {artboards.length > 1 && scope === 'artboard' && (
              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-paper-muted">Артборд</span>
                <Select
                  ariaLabel="Артборд"
                  value={selectedArtboard.id}
                  options={artboards.map((ab) => ({
                    value: ab.id,
                    label: `${ab.name} (${ab.width}×${ab.height})`,
                  }))}
                  onChange={(nextId) => {
                    setSelectedArtboardId(nextId);
                    const nextAb = getActiveArtboard(scene, nextId);
                    setBackgroundColor(nextAb.background || '#ffffff');
                  }}
                />
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-medium text-paper-muted">Масштаб и размер</span>
              <div className="flex gap-1">
                {[1, 2, 3, 4].map((s) => (
                  <SegmentedButton
                    key={s}
                    active={Math.abs(scale - s) < 0.01}
                    label={`${s}x`}
                    onClick={() => setScale(s)}
                  />
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <NumberField
                  label="Ширина px"
                  value={Math.round(baseSize.w * scale)}
                  min={16}
                  max={16000}
                  step={10}
                  decimals={0}
                  onCommit={(w) => setScale(clamp(w / baseSize.w, 0.1, 8))}
                />
                <NumberField
                  label="Высота px"
                  value={Math.round(baseSize.h * scale)}
                  min={16}
                  max={16000}
                  step={10}
                  decimals={0}
                  onCommit={(h) => setScale(clamp(h / baseSize.h, 0.1, 8))}
                />
              </div>
            </div>

            {(format === 'jpg' || format === 'webp') && (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-paper-muted">
                    Качество {format === 'webp' ? 'WebP' : 'JPEG'}
                  </span>
                  <span className="font-display text-paper-ink">{quality}%</span>
                </div>
                <Slider
                  value={quality}
                  min={10}
                  max={100}
                  step={1}
                  ariaLabel={format === 'webp' ? 'Качество WebP' : 'Качество JPEG'}
                  onChange={setQuality}
                />
              </div>
            )}

            {(format === 'png' || format === 'webp') && (
              <Checkbox
                checked={transparent}
                onChange={setTransparent}
                label="Прозрачный фон"
              />
            )}

            {(format === 'jpg' || !transparent) && (
              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-medium text-paper-muted">Цвет фона</span>
                <HexColorRow value={backgroundColor} onChange={setBackgroundColor} />
              </div>
            )}
          </div>
        </div>

        {textNotice && <p role="status" className="px-4 pb-2 text-[11px] text-paper-danger">{textNotice}</p>}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-paper-border px-4 py-2.5">
          <button
            type="button"
            onClick={onClose}
            className="h-7 rounded-lg border border-paper-border px-3 text-[12px] text-paper-ink hover:bg-paper-hover"
          >
            Отмена
          </button>
          <button
            type="button"
            disabled={isExporting}
            onClick={() => void handleConfirm()}
            className="h-7 rounded-lg ui-cta px-3.5 text-[12px] font-medium  hover:opacity-90 disabled:opacity-50"
          >
            {isExporting ? 'Сохранение…' : `Экспортировать ${format.toUpperCase()}`}
          </button>
        </div>
      </div>
    </div>
  );
}
