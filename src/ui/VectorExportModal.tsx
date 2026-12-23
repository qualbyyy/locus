import { textExportNotice } from '../engine/textLayout';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FileCode2, Lock, Save, X } from 'lucide-react';
import { getSceneArtboards } from '../core/artboards';
import {
  saveVectorAsDialog,
  type VectorSaveFormat,
} from '../core/documentFile';
import { useEditorStore } from '../core/store';
import type { Scene } from '../core/types';
import type { PdfColorSpace } from '../export/printInspect';
import { isTauri } from '../platform/io';
import { Checkbox, Select, Slider } from './controls';
import { SegmentedButton } from './InspectorControls';

interface VectorExportModalProps {
  isOpen: boolean;
  initialFormat?: VectorSaveFormat | null;
  scene: Scene;
  activeArtboardId: string;
  onClose: () => void;
  onSaved: (target: string, formatLabel: string) => void;
  onError: (message: string) => void;
  onLockedFeature?: (featureName: string) => void;
}

const FORMAT_OPTIONS: Array<{
  id: VectorSaveFormat;
  label: string;
  ext: string;
  desktopOnly?: boolean;
}> = [
  { id: 'locus', label: 'Locus', ext: '.locus' },
  { id: 'fig', label: 'Figma', ext: '.fig', desktopOnly: true },
  { id: 'ai', label: 'Illustrator', ext: '.ai', desktopOnly: true },
  { id: 'svg', label: 'SVG', ext: '.svg' },
];

export function VectorExportModal({
  isOpen,
  initialFormat = 'locus',
  scene,
  activeArtboardId,
  onClose,
  onSaved,
  onError,
  onLockedFeature,
}: VectorExportModalProps) {
  const artboards = useMemo(() => getSceneArtboards(scene), [scene]);
  const hasMultipleArtboards = artboards.length > 1;
  const desktop = isTauri();

  const [format, setFormat] = useState<VectorSaveFormat>(initialFormat ?? 'locus');
  const [embedRoundTrip, setEmbedRoundTrip] = useState(true);

  // .fig
  const [figScope, setFigScope] = useState<'all' | string>('all');
  const [figThumbnail, setFigThumbnail] = useState(true);

  // .ai
  const [aiScope, setAiScope] = useState<'all' | string>('all');
  const [aiColorSpace, setAiColorSpace] = useState<PdfColorSpace>(
    scene.print?.colorMode ?? 'rgb'
  );
  const [aiIncludeLayers, setAiIncludeLayers] = useState(true);
  const [aiIncludeBleed, setAiIncludeBleed] = useState(
    (scene.print?.bleedMm ?? 0) > 0
  );
  const [aiCropMarks, setAiCropMarks] = useState(false);
  const [aiOutlineText, setAiOutlineText] = useState(false);

  // .svg
  const [svgScope, setSvgScope] = useState<string>(activeArtboardId);
  const [svgPrecision, setSvgPrecision] = useState(3);
  const [svgMinify, setSvgMinify] = useState(false);
  const [svgResponsive, setSvgResponsive] = useState(false);
  const [svgOutlineText, setSvgOutlineText] = useState(false);
  const [svgBackground, setSvgBackground] = useState(true);

  const [isSaving, setIsSaving] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    const st = useEditorStore.getState();
    const curArtboards = getSceneArtboards(st.scene);
    const curMulti = curArtboards.length > 1;
    setFormat(initialFormat ?? 'locus');
    setEmbedRoundTrip(true);
    setFigScope(curMulti ? 'all' : curArtboards[0].id);
    setAiScope(curMulti ? 'all' : curArtboards[0].id);
    setAiColorSpace(st.scene.print?.colorMode ?? 'rgb');
    setAiIncludeBleed((st.scene.print?.bleedMm ?? 0) > 0);
    setSvgScope(st.activeArtboardId);
  }, [initialFormat, isOpen]);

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

  if (!isOpen) return null;
  const textNotice = textExportNotice(scene.layers, format);

  const isLocked =
    !desktop && (format === 'fig' || format === 'ai');

  const artboardSelectOptions = [
    ...(hasMultipleArtboards
      ? [
          {
            value: 'all',
            label:
              format === 'svg'
                ? `Все экраны (${artboards.length}) → .zip`
                : `Все экраны (${artboards.length})`,
          },
        ]
      : []),
    ...artboards.map((ab) => ({
      value: ab.id,
      label: `${ab.name} (${ab.width}×${ab.height})`,
    })),
  ];

  const handleConfirm = async () => {
    if (isLocked) {
      onLockedFeature?.(`Сохранение в .${format}`);
      return;
    }
    setIsSaving(true);
    try {
      const target = await saveVectorAsDialog(format, {
        fig: {
          artboardId: hasMultipleArtboards ? figScope : undefined,
          includeThumbnail: figThumbnail,
          embedLocusProject: embedRoundTrip,
        },
        ai: {
          artboardId: hasMultipleArtboards ? aiScope : undefined,
          colorSpace: aiColorSpace,
          includeLayers: aiIncludeLayers,
          includeBleed: aiIncludeBleed,
          cropMarks: aiCropMarks,
          outlineText: aiOutlineText,
          embedLocusProject: embedRoundTrip,
        },
        svg: {
          artboardId: svgScope === 'all' ? undefined : svgScope,
          allArtboardsZip: svgScope === 'all',
          precision: svgPrecision,
          minify: svgMinify,
          responsive: svgResponsive,
          outlineText: svgOutlineText,
          includeBackground: svgBackground,
          embedLocusProject: embedRoundTrip,
        },
      });
      if (target !== null) {
        onSaved(target, format.toUpperCase());
        onClose();
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Не удалось сохранить файл');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Сохранить или экспортировать в вектор"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="animate-fade-in ui-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    >
      <div className="animate-modal-in flex h-[min(560px,86vh)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-ui-border-soft bg-paper-panel text-paper-ink ui-surface-shadow">
        <div className="flex shrink-0 items-center justify-between border-b border-paper-border px-4 py-2.5">
          <div className="flex items-center gap-2">
            <FileCode2 className="h-4 w-4 text-paper-accent" strokeWidth={1.75} />
            <h2 className="text-[13px] font-semibold">
              Сохранить / Экспорт в вектор
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="flex h-6 w-6 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 text-[12px]">
          <div>
            <div className="mb-1.5 text-[11px] font-medium text-paper-muted">
              Формат файла
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {FORMAT_OPTIONS.map((opt) => {
                const lockedOpt = Boolean(opt.desktopOnly && !desktop);
                const active = format === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      if (lockedOpt) {
                        onLockedFeature?.(`Сохранение в ${opt.ext}`);
                        return;
                      }
                      setFormat(opt.id);
                    }}
                    className={`flex h-9 items-center justify-center gap-1 rounded-lg border px-2 text-[11.5px] font-medium transition-colors ${
                      active
                        ? 'border-paper-accent bg-paper-accent/15 text-paper-ink'
                        : lockedOpt
                          ? 'border-paper-border/60 bg-paper-bg/40 text-paper-muted opacity-70'
                          : 'border-paper-border bg-paper-bg/60 text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
                    }`}
                  >
                    <span>{opt.ext}</span>
                    {lockedOpt && <Lock className="h-3 w-3 shrink-0" strokeWidth={1.75} />}
                  </button>
                );
              })}
            </div>
          </div>

          {format === 'locus' && (
            <div className="rounded-lg border border-paper-border bg-paper-bg/60 p-3 text-[11.5px] text-paper-muted">
              Нативный проект <strong className="text-paper-ink">.locus</strong> — сохраняет все слои, артборды, эффекты, шрифты и встроенные изображения без потерь.
            </div>
          )}

          {format === 'fig' && (
            <div className="flex flex-col gap-2.5">
              {hasMultipleArtboards && (
                <div>
                  <div className="mb-1 text-[11px] font-medium text-paper-muted">
                    Область экспорта
                  </div>
                  <Select
                    value={figScope}
                    options={artboardSelectOptions}
                    onChange={setFigScope}
                    ariaLabel="Область экспорта .fig"
                  />
                </div>
              )}
              <Checkbox
                checked={figThumbnail}
                onChange={setFigThumbnail}
                label="Встроить миниатюру (thumbnail.png)"
              />
            </div>
          )}

          {format === 'ai' && (
            <div className="flex flex-col gap-2.5">
              {hasMultipleArtboards && (
                <div>
                  <div className="mb-1 text-[11px] font-medium text-paper-muted">
                    Страницы
                  </div>
                  <Select
                    value={aiScope}
                    options={artboardSelectOptions}
                    onChange={setAiScope}
                    ariaLabel="Страницы .ai"
                  />
                </div>
              )}
              <div>
                <div className="mb-1 text-[11px] font-medium text-paper-muted">
                  Цветовая модель
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <SegmentedButton
                    active={aiColorSpace === 'rgb'}
                    label="RGB"
                    onClick={() => setAiColorSpace('rgb')}
                  />
                  <SegmentedButton
                    active={aiColorSpace === 'cmyk'}
                    label="CMYK"
                    onClick={() => setAiColorSpace('cmyk')}
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1.5 rounded-lg border border-paper-border bg-paper-bg/60 p-2.5">
                <Checkbox
                  checked={aiIncludeLayers}
                  onChange={setAiIncludeLayers}
                  label="Сохранять структуру слоёв (PDF OCG)"
                />
                <Checkbox
                  checked={aiIncludeBleed}
                  onChange={setAiIncludeBleed}
                  label="Вылеты под обрез (Bleed)"
                />
                <Checkbox
                  checked={aiCropMarks}
                  onChange={setAiCropMarks}
                  label="Метки реза (Crop Marks)"
                />
                <Checkbox
                  checked={aiOutlineText}
                  onChange={setAiOutlineText}
                  label="Перевести текст в кривые"
                />
              </div>
            </div>
          )}

          {format === 'svg' && (
            <div className="flex flex-col gap-2.5">
              {hasMultipleArtboards && (
                <div>
                  <div className="mb-1 text-[11px] font-medium text-paper-muted">
                    Артборд
                  </div>
                  <Select
                    value={svgScope}
                    options={artboardSelectOptions}
                    onChange={setSvgScope}
                    ariaLabel="Артборд для SVG"
                  />
                </div>
              )}
              <div className="flex flex-col gap-1.5 rounded-lg border border-paper-border bg-paper-bg/60 p-2.5">
                <div className="flex items-center justify-between text-[11px] text-paper-muted">
                  <span>Точность координат</span>
                  <span className="font-display text-paper-ink tabular-nums">
                    {svgPrecision} зн.
                  </span>
                </div>
                <Slider
                  size="sm"
                  min={0}
                  max={4}
                  step={1}
                  ticks={[0, 1, 2, 3, 4]}
                  value={svgPrecision}
                  ariaLabel="Точность координат SVG"
                  onChange={setSvgPrecision}
                />
              </div>
              <div className="flex flex-col gap-1.5 rounded-lg border border-paper-border bg-paper-bg/60 p-2.5">
                <Checkbox
                  checked={svgBackground}
                  onChange={setSvgBackground}
                  label="Включить фон артборда"
                />
                <Checkbox
                  checked={svgOutlineText}
                  onChange={setSvgOutlineText}
                  label="Перевести текст в кривые"
                />
                <Checkbox
                  checked={svgResponsive}
                  onChange={setSvgResponsive}
                  label="Адаптивный viewBox (без width / height)"
                />
                <Checkbox
                  checked={svgMinify}
                  onChange={setSvgMinify}
                  label="Минифицировать XML"
                />
              </div>
            </div>
          )}

          {format !== 'locus' && (
            <div className="rounded-lg border border-paper-border bg-paper-bg/60 p-2.5">
              <Checkbox
                checked={embedRoundTrip}
                onChange={setEmbedRoundTrip}
                label="Встроить данные проекта Locus (100% round-trip)"
              />
              <p className="mt-1 pl-5 text-[10.5px] text-paper-muted">
                Внешние редакторы откроют чистый вектор, а Locus восстановит все слои, эффекты и артборды без потерь.
              </p>
            </div>
          )}
        </div>

        {textNotice && <p role="status" className="px-4 pb-2 text-[11px] text-paper-danger">{textNotice}</p>}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-paper-border px-4 py-2.5">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg border border-paper-border bg-paper-bg px-3 text-[12px] text-paper-ink hover:bg-paper-hover"
          >
            Отмена
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void handleConfirm()}
            className="ui-cta flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-[12px] font-medium disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>{isSaving ? 'Сохранение…' : `Сохранить .${format === 'svg' && svgScope === 'all' && hasMultipleArtboards ? 'zip' : format}`}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
