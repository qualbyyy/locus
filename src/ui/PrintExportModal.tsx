import { textExportNotice } from '../engine/textLayout';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Printer, X } from 'lucide-react';
import { getActiveArtboard, getSceneArtboards } from '../core/artboards';
import { exportPrintPdfDialog } from '../core/documentFile';
import { useEditorStore } from '../core/store';
import type { Scene } from '../core/types';
import { pxToMm } from '../core/units';
import { inspectSceneForPrintExport, type PdfColorSpace } from '../export/printInspect';
import { Checkbox, Select } from './controls';
import { SegmentedButton } from './InspectorControls';

interface PrintExportModalProps {
  isOpen: boolean;
  scene: Scene;
  activeArtboardId: string;
  onClose: () => void;
  onExported: (target: string) => void;
  onError: (message: string) => void;
}

export function PrintExportModal({
  isOpen,
  scene,
  activeArtboardId,
  onClose,
  onExported,
  onError,
}: PrintExportModalProps) {
  const artboards = useMemo(() => getSceneArtboards(scene), [scene]);

  const [artboardChoice, setArtboardChoice] = useState<string>(activeArtboardId);
  const [colorSpace, setColorSpace] = useState<PdfColorSpace>(
    scene.print?.colorMode ?? 'cmyk'
  );
  const inspection = useMemo(
    () => inspectSceneForPrintExport(scene, colorSpace),
    [scene, colorSpace]
  );
  const [includeBleed, setIncludeBleed] = useState<boolean>(
    (scene.print?.bleedMm ?? 0) > 0
  );
  const [cropMarks, setCropMarks] = useState<boolean>(true);
  const [outlineText, setOutlineText] = useState<boolean>(true);
  const [isExporting, setIsExporting] = useState(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    const st = useEditorStore.getState();
    const curArtboards = getSceneArtboards(st.scene);
    setArtboardChoice(curArtboards.length > 1 ? st.activeArtboardId : curArtboards[0].id);
    setColorSpace(st.scene.print?.colorMode ?? 'cmyk');
    setIncludeBleed((st.scene.print?.bleedMm ?? 0) > 0);
    setCropMarks(true);
    setOutlineText(true);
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

  if (!isOpen) return null;
  const textNotice = textExportNotice(scene.layers, 'pdf');

  const targetAb =
    artboardChoice === 'all'
      ? getActiveArtboard(scene, activeArtboardId)
      : getActiveArtboard(scene, artboardChoice);
  const trimWmm = pxToMm(targetAb.width, scene.dpi);
  const trimHmm = pxToMm(targetAb.height, scene.dpi);
  const bleedMm = includeBleed ? inspection.bleedMm : 0;
  const pageWmm = trimWmm + bleedMm * 2;
  const pageHmm = trimHmm + bleedMm * 2;

  const showPrintNotice =
    inspection.warnings.length > 0 || (colorSpace === 'cmyk' && inspection.hasRasterImages);

  const handleConfirm = async () => {
    setIsExporting(true);
    try {
      const target = await exportPrintPdfDialog({
        includeBackground: true,
        artboardId: artboards.length > 1 ? artboardChoice : undefined,
        colorSpace,
        includeBleed,
        cropMarks,
        outlineText,
      });
      if (target !== null) {
        onExported(target);
        onClose();
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Не удалось сохранить печатный PDF');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Печатный PDF"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="animate-fade-in ui-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    >
      <div className="animate-modal-in flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-ui-border-soft bg-paper-panel text-paper-ink ui-surface-shadow">
        <div className="flex shrink-0 items-center justify-between border-b border-paper-border px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Printer className="h-4 w-4 text-paper-accent" strokeWidth={1.75} />
            <h2 className="text-[13px] font-semibold">
              Печатный PDF (для типографии)
            </h2>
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

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          <div className="rounded-lg border border-paper-border bg-paper-bg px-3 py-2 text-[11px] text-paper-muted">
            Обрезной формат: <span className="font-medium text-paper-ink">{trimWmm.toFixed(1)} × {trimHmm.toFixed(1)} мм</span>
            {bleedMm > 0 && (
              <> · с вылетами {bleedMm} мм: <span className="font-medium text-paper-ink">{pageWmm.toFixed(1)} × {pageHmm.toFixed(1)} мм</span></>
            )}
          </div>

          {artboards.length > 1 && (
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-paper-muted">Страницы</span>
              <Select
                ariaLabel="Страницы PDF"
                value={artboardChoice}
                options={[
                  { value: 'all', label: `Все артборды (${artboards.length})` },
                  ...artboards.map((ab) => ({ value: ab.id, label: ab.name })),
                ]}
                onChange={setArtboardChoice}
              />
            </div>
          )}

          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-medium text-paper-muted">
              Цветовой профиль вектора и текста
            </span>
            <div className="flex gap-1">
              <SegmentedButton
                active={colorSpace === 'cmyk'}
                label="CMYK (типография)"
                onClick={() => setColorSpace('cmyk')}
              />
              <SegmentedButton
                active={colorSpace === 'rgb'}
                label="RGB (цифровой)"
                onClick={() => setColorSpace('rgb')}
              />
            </div>
            <span className="text-[10px] text-paper-muted">
              {colorSpace === 'cmyk'
                ? 'Сплошные заливки, обводки и текст записываются в CMYK (чёрный #000000 = 0/0/0/100)'
                : 'Цвета сохраняются в DeviceRGB для экранов и цифровой печати'}
            </span>
          </div>

          <div className="flex flex-col gap-2 rounded-lg border border-paper-border bg-paper-bg/60 p-3">
            <div className="flex flex-col gap-0.5">
              <Checkbox
                checked={includeBleed}
                disabled={inspection.bleedMm <= 0}
                onChange={setIncludeBleed}
                label={`Добавить вылеты под обрез (${inspection.bleedMm} мм)`}
              />
              <span className="pl-5 text-[10px] text-paper-muted">
                {inspection.bleedMm > 0
                  ? 'Расширяет PDF на BleedBox, чтобы фон заходил за линию реза'
                  : 'Вылеты не заданы (настраиваются в Инспекторе артборда)'}
              </span>
            </div>

            <div className="flex flex-col gap-0.5">
              <Checkbox
                checked={cropMarks}
                onChange={setCropMarks}
                label="Векторные метки реза (0.25 pt)"
              />
              <span className="pl-5 text-[10px] text-paper-muted">
                Показывают печатнику точные углы обрезки листа
              </span>
            </div>

            <div className="flex flex-col gap-0.5">
              <Checkbox
                checked={outlineText}
                onChange={setOutlineText}
                label="Перевести текст в кривые при экспорте"
              />
              <span className="pl-5 text-[10px] text-paper-muted">
                Шрифты не «слетят» в типографии; в самом макете текст останется редактируемым
              </span>
            </div>
          </div>

          {showPrintNotice && (
            <div className="flex items-start gap-2 rounded-lg border border-paper-accent/40 bg-paper-accent/10 px-3 py-2 text-[11px] text-paper-ink">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-paper-accent" strokeWidth={1.75} />
              <div className="flex flex-col gap-1">
                <span>
                  Профиль: <strong>{inspection.colorProfileLabel}</strong> · {inspection.targetDpi} DPI
                  {inspection.hasGradients && colorSpace === 'cmyk'
                    ? ' (вектор, текст и градиенты выводятся в нативном DeviceCMYK)'
                    : ''}
                </span>
                {inspection.warnings.map((w, i) => (
                  <span key={i} className="text-paper-muted">
                    {w}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        {textNotice && <p role="status" className="px-4 pb-2 text-[11px] text-paper-danger">{textNotice}</p>}
        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-paper-border px-4 py-2.5">
          <button
            type="button"
            onClick={onClose}
            className="h-7 rounded-lg border border-paper-border bg-paper-bg px-3 text-[12px] text-paper-ink hover:bg-paper-hover"
          >
            Отмена
          </button>
          <button
            type="button"
            disabled={isExporting}
            onClick={() => void handleConfirm()}
            className="flex h-7 items-center gap-1.5 rounded-lg ui-cta px-3 text-[12px] font-medium  hover:opacity-90 disabled:opacity-50"
          >
            <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>{isExporting ? 'Сборка PDF…' : 'Сохранить печатный PDF…'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
