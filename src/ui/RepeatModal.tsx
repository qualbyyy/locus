import { useState } from 'react';
import { FlipHorizontal2, FlipVertical2, Grid3x3, Repeat, Rows3, Columns3, CircleDot } from 'lucide-react';
import { mirrorDuplicateLayers, repeatLayers } from '../core/commands';
import { Button } from './primitives/Button';
import { Dialog } from './primitives/Dialog';
import { NumberField } from './InspectorControls';

type RepeatDialogMode = 'grid' | 'row' | 'column' | 'ring' | 'mirror-h' | 'mirror-v';

interface RepeatModalProps {
  open: boolean;
  selectedIds: string[];
  onClose: () => void;
  onApplied?: (message: string) => void;
}

const MODES: Array<{
  id: RepeatDialogMode;
  label: string;
  Icon: typeof Grid3x3;
}> = [
  { id: 'grid', label: 'Сетка', Icon: Grid3x3 },
  { id: 'row', label: 'Ряд', Icon: Columns3 },
  { id: 'column', label: 'Колонка', Icon: Rows3 },
  { id: 'ring', label: 'По кругу', Icon: CircleDot },
  { id: 'mirror-h', label: 'Зеркало ↔', Icon: FlipHorizontal2 },
  { id: 'mirror-v', label: 'Зеркало ↕', Icon: FlipVertical2 },
];

function RepeatPreview({
  mode,
  count,
  columns,
  radius,
  sweep,
}: {
  mode: RepeatDialogMode;
  count: number;
  columns: number;
  radius: number;
  sweep: number;
}) {
  const safeCount = Math.min(24, Math.max(2, count));

  if (mode === 'mirror-h' || mode === 'mirror-v') {
    return (
      <svg viewBox="0 0 180 96" className="h-24 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-field)]">
        {mode === 'mirror-h' ? (
          <>
            <line x1="90" y1="10" x2="90" y2="86" stroke="currentColor" strokeOpacity="0.25" strokeDasharray="3 3" />
            <path d="M 38 68 L 72 28 L 72 68 Z" fill="var(--accent-primary)" fillOpacity="0.85" />
            <path d="M 142 68 L 108 28 L 108 68 Z" fill="var(--accent-primary)" fillOpacity="0.35" stroke="var(--accent-primary)" strokeDasharray="2 2" />
          </>
        ) : (
          <>
            <line x1="16" y1="48" x2="164" y2="48" stroke="currentColor" strokeOpacity="0.25" strokeDasharray="3 3" />
            <path d="M 62 40 L 90 16 L 118 40 Z" fill="var(--accent-primary)" fillOpacity="0.85" />
            <path d="M 62 56 L 90 80 L 118 56 Z" fill="var(--accent-primary)" fillOpacity="0.35" stroke="var(--accent-primary)" strokeDasharray="2 2" />
          </>
        )}
      </svg>
    );
  }

  if (mode === 'ring') {
    const r = Math.min(34, Math.max(16, radius / 6));
    const cx = 90;
    const cy = 48;
    const items = Array.from({ length: safeCount }, (_, i) => {
      const angle = ((sweep * i) / safeCount - 90) * (Math.PI / 180);
      return {
        x: cx + Math.cos(angle) * r,
        y: cy + Math.sin(angle) * r,
        original: i === 0,
      };
    });
    return (
      <svg viewBox="0 0 180 96" className="h-24 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-field)]">
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="currentColor" strokeOpacity="0.2" strokeDasharray="3 3" />
        {items.map((pt, idx) => (
          <circle
            key={idx}
            cx={pt.x}
            cy={pt.y}
            r={pt.original ? 5.5 : 4.5}
            fill="var(--accent-primary)"
            fillOpacity={pt.original ? 0.95 : 0.45}
          />
        ))}
      </svg>
    );
  }

  const cols =
    mode === 'row'
      ? Math.min(8, safeCount)
      : mode === 'column'
        ? 1
        : Math.max(2, Math.min(columns, 6));
  const rows = Math.min(4, Math.ceil(safeCount / cols));
  const shown = Math.min(safeCount, cols * rows);
  const cellW = Math.min(20, (140 - (cols - 1) * 6) / cols);
  const cellH = Math.min(18, (72 - (rows - 1) * 6) / rows);
  const totalW = cols * cellW + (cols - 1) * 6;
  const totalH = rows * cellH + (rows - 1) * 6;
  const startX = (180 - totalW) / 2;
  const startY = (96 - totalH) / 2;

  return (
    <svg viewBox="0 0 180 96" className="h-24 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-field)]">
      {Array.from({ length: shown }, (_, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        return (
          <rect
            key={i}
            x={startX + col * (cellW + 6)}
            y={startY + row * (cellH + 6)}
            width={cellW}
            height={cellH}
            rx={3}
            fill="var(--accent-primary)"
            fillOpacity={i === 0 ? 0.95 : 0.42}
          />
        );
      })}
    </svg>
  );
}

export function RepeatModal({ open, selectedIds, onClose, onApplied }: RepeatModalProps) {
  const [mode, setMode] = useState<RepeatDialogMode>('grid');
  const [count, setCount] = useState(6);
  const [columns, setColumns] = useState(3);
  const [gap, setGap] = useState(20);
  const [radius, setRadius] = useState(140);
  const [sweep, setSweep] = useState(360);

  const handleApply = () => {
    if (selectedIds.length === 0) return;
    if (mode === 'mirror-h' || mode === 'mirror-v') {
      const created = mirrorDuplicateLayers(
        selectedIds,
        mode === 'mirror-h' ? 'horizontal' : 'vertical'
      );
      onApplied?.(`Создано зеркальных копий: ${created.length}`);
    } else {
      const created = repeatLayers(selectedIds, {
        mode,
        count,
        columns,
        gap,
        radius,
        sweep,
      });
      onApplied?.(`Создано копий: ${created.length}`);
    }
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Повтор и зеркало"
      icon={<Repeat className="h-4 w-4 text-paper-accent" strokeWidth={1.75} />}
      size="md"
      footer={
        <>
          <span />
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              Отмена
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={selectedIds.length === 0}
              onClick={handleApply}
            >
              Применить
            </Button>
          </div>
        </>
      }
    >
      <div className="grid grid-cols-3 gap-1.5">
        {MODES.map(({ id, label, Icon }) => {
          const active = mode === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => setMode(id)}
              className={`ui-focus-ring flex h-9 items-center justify-center gap-1.5 rounded-lg border px-2 text-[12px] font-medium transition-colors ${
                active
                  ? 'border-paper-accent/60 bg-paper-accent/15 text-paper-ink'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-chrome)]/60 text-paper-muted hover:text-paper-ink'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>

      <RepeatPreview
        mode={mode}
        count={count}
        columns={columns}
        radius={radius}
        sweep={sweep}
      />

      {mode === 'mirror-h' || mode === 'mirror-v' ? (
        <p className="text-[12px] leading-relaxed text-paper-muted">
          Создаёт зеркальную копию выделенного объекта относительно центральной оси активного артборда за 1 шаг Undo.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-paper-muted">Всего объектов</span>
            <NumberField value={count} min={2} max={40} step={1} onCommit={setCount} />
          </div>

          {mode === 'grid' && (
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-paper-muted">Колонок</span>
              <NumberField value={columns} min={2} max={10} step={1} onCommit={setColumns} />
            </div>
          )}

          {mode !== 'ring' ? (
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-paper-muted">Интервал (px)</span>
              <NumberField value={gap} min={0} max={500} step={2} onCommit={setGap} />
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-1">
                <span className="text-[11px] text-paper-muted">Радиус (px)</span>
                <NumberField value={radius} min={20} max={2000} step={10} onCommit={setRadius} />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[11px] text-paper-muted">Угол дуги (°)</span>
                <NumberField value={sweep} min={-360} max={360} step={15} onCommit={setSweep} />
              </div>
            </>
          )}
        </div>
      )}
    </Dialog>
  );
}
