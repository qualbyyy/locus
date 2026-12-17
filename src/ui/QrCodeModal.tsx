import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { QrCode, X } from 'lucide-react';
import { getActiveArtboard } from '../core/artboards';
import { createQrCodeLayer } from '../core/commands';
import { clamp } from '../core/math';
import {
  encodeQrMatrix,
  qrMatrixToSvgPathD,
  type QrEccLevel,
} from '../core/qrCode';
import type { Scene } from '../core/types';
import { mmToPx, pxToMm } from '../core/units';
import { useReviewStore } from '../education/reviewStore';
import { Checkbox } from './controls';
import { HexColorRow, NumberField, SegmentedButton } from './InspectorControls';

interface QrCodeModalProps {
  isOpen: boolean;
  scene: Scene;
  activeArtboardId: string;
  onClose: () => void;
  onInserted: (message: string) => void;
}

const ECC_OPTIONS: Array<{ id: QrEccLevel; label: string }> = [
  { id: 'L', label: 'L (7%)' },
  { id: 'M', label: 'M (15%)' },
  { id: 'Q', label: 'Q (25%)' },
  { id: 'H', label: 'H (30%)' },
];

const QUICK_PREFIXES = ['https://', 'tel:', 'mailto:'];

export function QrCodeModal({
  isOpen,
  scene,
  activeArtboardId,
  onClose,
  onInserted,
}: QrCodeModalProps) {
  const isReadOnly = useReviewStore((s) => s.isReviewReadOnly);
  const unit = scene.unit ?? 'px';
  const dpi = scene.dpi || 300;
  const activeAb = useMemo(
    () => getActiveArtboard(scene, activeArtboardId),
    [activeArtboardId, scene]
  );
  const defaultSizePx = Math.round(
    clamp(Math.min(activeAb.width, activeAb.height) * 0.28, 60, 800)
  );

  const [content, setContent] = useState('https://mipkif.mskobr.ru');
  const [ecc, setEcc] = useState<QrEccLevel>('M');
  const [sizePx, setSizePx] = useState<number>(defaultSizePx);
  const [fillColor, setFillColor] = useState('#000000');
  const [includeBackground, setIncludeBackground] = useState(true);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    setSizePx(defaultSizePx);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    // Инициализируем размер только при открытии (isOpen false → true),
    // а не на каждое изменение сцены.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen]);

  const qrPreview = useMemo(() => {
    try {
      const matrix = encodeQrMatrix(content, ecc);
      const svg = qrMatrixToSvgPathD(matrix.modules, 2);
      return { matrix, svg, error: null as string | null };
    } catch (err) {
      return {
        matrix: null,
        svg: null,
        error: err instanceof Error ? err.message : 'Не удалось построить QR-код',
      };
    }
  }, [content, ecc]);

  if (!isOpen) return null;

  const displaySize = unit === 'mm' ? pxToMm(sizePx, dpi) : sizePx;

  const handleSizeCommit = (val: number) => {
    const nextPx = unit === 'mm' ? mmToPx(val, dpi) : val;
    setSizePx(clamp(Math.round(nextPx), 48, 2000));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (isReadOnly || !qrPreview.matrix) return;
    createQrCodeLayer({
      content,
      ecc,
      sizePx,
      fill: fillColor,
      includeBackground,
    });
    onInserted('Векторный QR-код добавлен на холст');
    onClose();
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
        aria-label="Векторный QR-код"
        className="animate-modal-in flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-ui-border-soft bg-paper-panel text-paper-ink ui-surface-shadow"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-paper-border px-4 py-2.5">
          <div className="flex items-center gap-2">
            <QrCode className="h-4 w-4 text-paper-accent" strokeWidth={1.75} />
            <h2 className="text-[13px] font-semibold">Векторный QR-код</h2>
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

        <form onSubmit={handleSubmit} className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 sm:grid-cols-[200px_1fr]">
          {/* Preview */}
          <div className="flex flex-col items-center justify-center gap-2">
            <div
              className="flex h-48 w-48 items-center justify-center rounded-xl border border-paper-border p-3"
              style={{
                backgroundColor: includeBackground ? '#ffffff' : 'var(--bg-canvas)',
              }}
            >
              {qrPreview.svg ? (
                <svg
                  viewBox={`0 0 ${qrPreview.svg.viewBoxSize} ${qrPreview.svg.viewBoxSize}`}
                  className="h-full w-full"
                  shapeRendering="crispEdges"
                >
                  <path d={qrPreview.svg.d} fill={fillColor} />
                </svg>
              ) : (
                <span className="px-2 text-center text-[11px] text-paper-danger">
                  {qrPreview.error}
                </span>
              )}
            </div>
            <span className="font-display text-[10.5px] text-paper-muted">
              {qrPreview.matrix
                ? `Версия ${qrPreview.matrix.version} · ${qrPreview.matrix.size}×${qrPreview.matrix.size} модулей`
                : 'Ожидание корректного текста'}
            </span>
          </div>

          {/* Options */}
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-paper-muted">
                  Ссылка или текст
                </span>
                <div className="flex items-center gap-1">
                  {QUICK_PREFIXES.map((prefix) => (
                    <button
                      key={prefix}
                      type="button"
                      onClick={() => {
                        setContent((prev) =>
                          prev.startsWith(prefix) ? prev : `${prefix}`
                        );
                        inputRef.current?.focus();
                      }}
                      className="rounded px-1.5 py-0.5 font-display text-[10px] text-paper-muted hover:bg-ui-control hover:text-paper-ink"
                    >
                      {prefix}
                    </button>
                  ))}
                </div>
              </div>
              <input
                ref={inputRef}
                type="text"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="https://example.ru или любой текст"
                className="ui-field h-8 rounded-lg px-2.5 text-[12px] text-paper-ink outline-none"
              />
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-paper-muted">
                Уровень коррекции ошибок
              </span>
              <div className="grid grid-cols-4 gap-1">
                {ECC_OPTIONS.map((item) => (
                  <SegmentedButton
                    key={item.id}
                    active={ecc === item.id}
                    label={item.label}
                    onClick={() => setEcc(item.id)}
                  />
                ))}
              </div>
            </div>

            <NumberField
              label={`Размер (${unit === 'mm' ? 'мм' : 'px'})`}
              value={displaySize}
              min={unit === 'mm' ? 5 : 48}
              max={unit === 'mm' ? 500 : 2000}
              step={unit === 'mm' ? 1 : 8}
              decimals={unit === 'mm' ? 1 : 0}
              onCommit={handleSizeCommit}
            />

            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-paper-muted">
                Цвет модулей (для печати #000000 = 100% K)
              </span>
              <HexColorRow value={fillColor} onChange={setFillColor} />
            </div>

            <Checkbox
              checked={includeBackground}
              onChange={setIncludeBackground}
              label="Белая защитная зона (подложка под QR)"
            />
          </div>

          <div className="col-span-full flex items-center justify-between gap-2 border-t border-paper-border pt-3">
            <span className="text-[11px] text-paper-muted">
              Вставляется как чистый вектор без растра (готов к CMYK).
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-7 rounded-lg border border-paper-border px-3 text-[12px] text-paper-ink hover:bg-paper-hover"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={isReadOnly || !qrPreview.matrix}
                className="ui-cta h-7 rounded-lg px-3.5 text-[12px] font-medium hover:opacity-90 disabled:opacity-45"
              >
                Вставить QR-код
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
