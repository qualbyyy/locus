import { useMemo, useState } from 'react';
import { Calculator, Grid3x3, Image as ImageIcon, Plus, Ruler } from 'lucide-react';
import {
  calculateImposition,
  evaluateImageDpi,
  mmToPx,
  PRINT_FORMAT_PRESETS,
  SHEET_PRESETS,
} from '../core/printCalculator';
import { Button } from './primitives/Button';
import { Dialog } from './primitives/Dialog';
import { NumberField } from './InspectorControls';

type CalcTab = 'formats' | 'imposition' | 'dpi';

interface PrintCalculatorModalProps {
  open: boolean;
  onClose: () => void;
  documentDpi?: number;
  onCreateArtboard?: (opts: {
    name: string;
    widthMm: number;
    heightMm: number;
    bleedMm: number;
  }) => void;
}

export function PrintCalculatorModal({
  open,
  onClose,
  documentDpi = 300,
  onCreateArtboard,
}: PrintCalculatorModalProps) {
  const [tab, setTab] = useState<CalcTab>('formats');
  const [widthMm, setWidthMm] = useState(90);
  const [heightMm, setHeightMm] = useState(50);
  const [bleedMm, setBleedMm] = useState(3);
  const [dpi, setDpi] = useState(documentDpi);

  const [sheetIdx, setSheetIdx] = useState(0);
  const [gapMm, setGapMm] = useState(2);
  const [marginMm, setMarginMm] = useState(5);

  const [imgW, setImgW] = useState(2400);
  const [imgH, setImgH] = useState(1600);
  const [error, setError] = useState<string | null>(null);

  const sheet = SHEET_PRESETS[sheetIdx] ?? SHEET_PRESETS[0];

  const imposition = useMemo(
    () =>
      calculateImposition({
        sheetWidthMm: sheet.widthMm,
        sheetHeightMm: sheet.heightMm,
        itemWidthMm: widthMm,
        itemHeightMm: heightMm,
        bleedMm,
        gapMm,
        sheetMarginMm: marginMm,
      }),
    [bleedMm, gapMm, heightMm, marginMm, sheet.heightMm, sheet.widthMm, widthMm]
  );

  const dpiCheck = useMemo(
    () => evaluateImageDpi(imgW, imgH, widthMm, heightMm),
    [heightMm, imgH, imgW, widthMm]
  );

  const widthPx = mmToPx(widthMm, dpi);
  const heightPx = mmToPx(heightMm, dpi);
  const fullWPx = mmToPx(widthMm + bleedMm * 2, dpi);
  const fullHPx = mmToPx(heightMm + bleedMm * 2, dpi);

  const handleCreate = () => {
    const docW = mmToPx(widthMm, documentDpi);
    const docH = mmToPx(heightMm, documentDpi);
    if (docW > 16000 || docH > 16000) {
      setError(
        `Размер ${widthMm}×${heightMm} мм при ${documentDpi} DPI превышает лимит 16000 px (${docW}×${docH} px).`
      );
      return;
    }
    setError(null);
    onCreateArtboard?.({
      name: `Печать ${widthMm}×${heightMm} мм`,
      widthMm,
      heightMm,
      bleedMm,
    });
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Калькулятор полиграфиста"
      icon={<Calculator className="h-4 w-4 text-paper-accent" strokeWidth={1.75} />}
      size="lg"
      footer={
        <>
          <span />
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              Закрыть
            </Button>
            {onCreateArtboard && (
              <Button variant="primary" size="sm" onClick={handleCreate}>
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                Создать артборд ({widthMm}×{heightMm} мм)
              </Button>
            )}
          </div>
        </>
      }
    >
      <div className="ui-seg-track flex shrink-0 gap-1 rounded-xl p-1">
        {[
          { id: 'formats' as const, label: 'Форматы и вылеты', Icon: Ruler },
          { id: 'imposition' as const, label: 'Раскладка на листе', Icon: Grid3x3 },
          { id: 'dpi' as const, label: 'Проверка DPI', Icon: ImageIcon },
        ].map(({ id, label, Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => setTab(id)}
              className={`ui-focus-ring flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-[12px] font-medium transition-colors ${
                active ? 'ui-seg-active text-paper-ink' : 'text-paper-muted hover:text-paper-ink'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <p className="rounded-lg border border-paper-danger/40 bg-paper-danger/10 px-3 py-2 text-[11.5px] text-paper-danger">
          {error}
        </p>
      )}

      {tab === 'formats' && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-1.5">
            {PRINT_FORMAT_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setWidthMm(p.widthMm);
                  setHeightMm(p.heightMm);
                  setBleedMm(p.defaultBleedMm);
                  setError(null);
                }}
                className="ui-focus-ring rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-chrome)]/60 px-2.5 py-1 text-[11.5px] text-paper-ink transition-colors hover:bg-ui-control"
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-paper-muted">Ширина (мм)</span>
              <NumberField value={widthMm} min={1} max={3000} step={1} decimals={1} onCommit={(v) => { setWidthMm(v); setError(null); }} />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-paper-muted">Высота (мм)</span>
              <NumberField value={heightMm} min={1} max={3000} step={1} decimals={1} onCommit={(v) => { setHeightMm(v); setError(null); }} />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-paper-muted">Вылеты (мм)</span>
              <NumberField value={bleedMm} min={0} max={20} step={0.5} decimals={1} onCommit={setBleedMm} />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-paper-muted">Разрешение (DPI)</span>
              <NumberField value={dpi} min={72} max={600} step={12} onCommit={setDpi} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-field)] p-3 text-[12px]">
            <div>
              <div className="text-[11px] text-paper-muted">Обрезной формат</div>
              <div className="font-semibold text-paper-ink tabular-nums">
                {widthMm} × {heightMm} мм ({widthPx} × {heightPx} px)
              </div>
            </div>
            <div>
              <div className="text-[11px] text-paper-muted">С вылетами под обрез</div>
              <div className="font-semibold text-paper-ink tabular-nums">
                {widthMm + bleedMm * 2} × {heightMm + bleedMm * 2} мм ({fullWPx} × {fullHPx} px)
              </div>
            </div>
          </div>
          <p className="text-[11px] text-paper-muted">
            Артборд будет создан с точным физическим размером под DPI документа ({documentDpi} DPI).
          </p>
        </div>
      )}

      {tab === 'imposition' && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-1.5">
            {SHEET_PRESETS.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={idx === sheetIdx}
                onClick={() => setSheetIdx(idx)}
                className={`ui-focus-ring rounded-lg border px-2.5 py-1 text-[11.5px] transition-colors ${
                  idx === sheetIdx
                    ? 'border-paper-accent/60 bg-paper-accent/15 font-medium text-paper-ink'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-chrome)]/60 text-paper-muted hover:text-paper-ink'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-paper-muted">Изделие Ш (мм)</span>
              <NumberField value={widthMm} min={1} max={1000} step={1} decimals={1} onCommit={setWidthMm} />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-paper-muted">Изделие В (мм)</span>
              <NumberField value={heightMm} min={1} max={1000} step={1} decimals={1} onCommit={setHeightMm} />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-paper-muted">Вылеты (мм)</span>
              <NumberField value={bleedMm} min={0} max={20} step={0.5} decimals={1} onCommit={setBleedMm} />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-paper-muted">Зазор (мм)</span>
              <NumberField value={gapMm} min={0} max={30} step={0.5} decimals={1} onCommit={setGapMm} />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-paper-muted">Поля листа (мм)</span>
              <NumberField value={marginMm} min={0} max={40} step={1} decimals={1} onCommit={setMarginMm} />
            </div>
          </div>

          <div className="flex flex-col gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-field)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <span className="font-semibold text-paper-ink tabular-nums">
                {imposition.count > 0
                  ? `На лист помещается: ${imposition.count} шт. (${imposition.cols} × ${imposition.rows})${imposition.rotated ? ' · повёрнуты на 90°' : ''}`
                  : 'Изделие не помещается на лист'}
              </span>
              <span className="text-[11px] text-paper-muted tabular-nums">
                Заполнение листа: {imposition.efficiencyPercent}%
              </span>
            </div>
            <svg
              viewBox={`0 0 ${sheet.widthMm} ${sheet.heightMm}`}
              className="mx-auto max-h-48 w-full"
            >
              <rect
                x={0}
                y={0}
                width={sheet.widthMm}
                height={sheet.heightMm}
                fill="#ffffff"
                stroke="#94a3b8"
                strokeWidth={Math.max(1, sheet.widthMm / 260)}
              />
              {Array.from({ length: imposition.count }, (_, i) => {
                const col = i % imposition.cols;
                const row = Math.floor(i / imposition.cols);
                const x = imposition.offsetXMm + col * (imposition.cellWidthMm + gapMm);
                const y = imposition.offsetYMm + row * (imposition.cellHeightMm + gapMm);
                return (
                  <rect
                    key={i}
                    x={x}
                    y={y}
                    width={imposition.cellWidthMm}
                    height={imposition.cellHeightMm}
                    fill="#0284c7"
                    fillOpacity={0.16}
                    stroke="#0284c7"
                    strokeWidth={Math.max(0.6, sheet.widthMm / 400)}
                  />
                );
              })}
            </svg>
          </div>
        </div>
      )}

      {tab === 'dpi' && (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-paper-muted">Фото Ш (px)</span>
              <NumberField value={imgW} min={1} max={30000} step={100} onCommit={setImgW} />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-paper-muted">Фото В (px)</span>
              <NumberField value={imgH} min={1} max={30000} step={100} onCommit={setImgH} />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-paper-muted">Печать Ш (мм)</span>
              <NumberField value={widthMm} min={1} max={3000} step={5} decimals={1} onCommit={setWidthMm} />
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-paper-muted">Печать В (мм)</span>
              <NumberField value={heightMm} min={1} max={3000} step={5} decimals={1} onCommit={setHeightMm} />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-field)] p-4">
            <div>
              <div className="text-[11px] text-paper-muted">Фактическое качество при печати</div>
              <div className="text-[18px] font-bold text-paper-ink tabular-nums">
                {dpiCheck.effectiveDpi} DPI
              </div>
              <div className="text-[11px] text-paper-muted tabular-nums">
                По горизонтали: {dpiCheck.dpiX} · По вертикали: {dpiCheck.dpiY}
              </div>
            </div>
            <span
              className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium text-paper-ink"
              style={{
                borderColor:
                  dpiCheck.verdict === 'excellent'
                    ? '#10b981'
                    : dpiCheck.verdict === 'acceptable'
                      ? '#f59e0b'
                      : '#f43f5e',
                backgroundColor:
                  dpiCheck.verdict === 'excellent'
                    ? 'rgba(16,185,129,0.14)'
                    : dpiCheck.verdict === 'acceptable'
                      ? 'rgba(245,158,11,0.14)'
                      : 'rgba(244,63,94,0.14)',
              }}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor:
                    dpiCheck.verdict === 'excellent'
                      ? '#10b981'
                      : dpiCheck.verdict === 'acceptable'
                        ? '#f59e0b'
                        : '#f43f5e',
                }}
              />
              {dpiCheck.label}
            </span>
          </div>
        </div>
      )}
    </Dialog>
  );
}
