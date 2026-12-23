import type {
  HorizontalConstraint,
  LayerConstraints,
  VerticalConstraint,
} from '../../core/types';

interface ConstraintsControlProps {
  value: LayerConstraints | undefined;
  disabledByAutoLayout?: boolean;
  onChange: (next: LayerConstraints) => void;
}

const HORIZONTAL_OPTIONS: Array<{ value: HorizontalConstraint; label: string }> = [
  { value: 'left', label: 'Слева' },
  { value: 'right', label: 'Справа' },
  { value: 'left-right', label: 'Слева и справа' },
  { value: 'center', label: 'По центру' },
  { value: 'scale', label: 'Масштаб' },
];

const VERTICAL_OPTIONS: Array<{ value: VerticalConstraint; label: string }> = [
  { value: 'top', label: 'Сверху' },
  { value: 'bottom', label: 'Снизу' },
  { value: 'top-bottom', label: 'Сверху и снизу' },
  { value: 'center', label: 'По центру' },
  { value: 'scale', label: 'Масштаб' },
];

export function ConstraintsControl({
  value,
  disabledByAutoLayout = false,
  onChange,
}: ConstraintsControlProps) {
  const horizontal: HorizontalConstraint = value?.horizontal ?? 'left';
  const vertical: VerticalConstraint = value?.vertical ?? 'top';

  const pinLeft = horizontal === 'left' || horizontal === 'left-right';
  const pinRight = horizontal === 'right' || horizontal === 'left-right';
  const pinTop = vertical === 'top' || vertical === 'top-bottom';
  const pinBottom = vertical === 'bottom' || vertical === 'top-bottom';

  const toggleLeft = () => {
    if (disabledByAutoLayout) return;
    if (horizontal === 'left-right') onChange({ horizontal: 'right', vertical });
    else if (horizontal === 'right') onChange({ horizontal: 'left-right', vertical });
    else onChange({ horizontal: 'left', vertical });
  };

  const toggleRight = () => {
    if (disabledByAutoLayout) return;
    if (horizontal === 'left-right') onChange({ horizontal: 'left', vertical });
    else if (horizontal === 'left') onChange({ horizontal: 'left-right', vertical });
    else onChange({ horizontal: 'right', vertical });
  };

  const toggleTop = () => {
    if (disabledByAutoLayout) return;
    if (vertical === 'top-bottom') onChange({ horizontal, vertical: 'bottom' });
    else if (vertical === 'bottom') onChange({ horizontal, vertical: 'top-bottom' });
    else onChange({ horizontal, vertical: 'top' });
  };

  const toggleBottom = () => {
    if (disabledByAutoLayout) return;
    if (vertical === 'top-bottom') onChange({ horizontal, vertical: 'top' });
    else if (vertical === 'top') onChange({ horizontal, vertical: 'top-bottom' });
    else onChange({ horizontal, vertical: 'bottom' });
  };

  return (
    <div className="flex flex-col gap-2 border-t border-ui-border-soft pt-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-paper-muted">Привязки</span>
        {disabledByAutoLayout && (
          <span className="text-[10px] text-paper-muted/80">Auto Layout</span>
        )}
      </div>

      {disabledByAutoLayout ? (
        <p className="rounded-lg bg-ui-control/50 px-2.5 py-2 text-[11px] leading-4 text-paper-muted">
          Родительский фрейм использует Auto Layout — положение и растяжение управляются сеткой раскладки.
        </p>
      ) : (
        <div className="flex items-center gap-2.5">
          {/* Интерактивная мини-схема 4 сторон */}
          <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-ui-border bg-ui-control/60">
            <div className="h-5 w-5 rounded-[3px] border border-paper-muted/60 bg-ui-panel" />
            <button
              type="button"
              title="Привязка сверху"
              aria-label="Привязка сверху"
              onClick={toggleTop}
              className="absolute top-1 left-1/2 flex h-3 w-4 -translate-x-1/2 items-center justify-center"
            >
              <span
                className={`block h-2.5 w-[2px] rounded-full ${
                  pinTop ? 'bg-sky-400' : 'bg-paper-muted/40'
                }`}
              />
            </button>
            <button
              type="button"
              title="Привязка снизу"
              aria-label="Привязка снизу"
              onClick={toggleBottom}
              className="absolute bottom-1 left-1/2 flex h-3 w-4 -translate-x-1/2 items-center justify-center"
            >
              <span
                className={`block h-2.5 w-[2px] rounded-full ${
                  pinBottom ? 'bg-sky-400' : 'bg-paper-muted/40'
                }`}
              />
            </button>
            <button
              type="button"
              title="Привязка слева"
              aria-label="Привязка слева"
              onClick={toggleLeft}
              className="absolute top-1/2 left-1 flex h-4 w-3 -translate-y-1/2 items-center justify-center"
            >
              <span
                className={`block h-[2px] w-2.5 rounded-full ${
                  pinLeft ? 'bg-sky-400' : 'bg-paper-muted/40'
                }`}
              />
            </button>
            <button
              type="button"
              title="Привязка справа"
              aria-label="Привязка справа"
              onClick={toggleRight}
              className="absolute top-1/2 right-1 flex h-4 w-3 -translate-y-1/2 items-center justify-center"
            >
              <span
                className={`block h-[2px] w-2.5 rounded-full ${
                  pinRight ? 'bg-sky-400' : 'bg-paper-muted/40'
                }`}
              />
            </button>
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <select
              aria-label="Горизонтальная привязка"
              value={horizontal}
              onChange={(e) =>
                onChange({
                  horizontal: e.target.value as HorizontalConstraint,
                  vertical,
                })
              }
              className="h-7 w-full rounded-md border border-ui-border bg-ui-control px-2 text-[11px] text-paper-ink outline-none focus:border-sky-400"
            >
              {HORIZONTAL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  ↔ {opt.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Вертикальная привязка"
              value={vertical}
              onChange={(e) =>
                onChange({
                  horizontal,
                  vertical: e.target.value as VerticalConstraint,
                })
              }
              className="h-7 w-full rounded-md border border-ui-border bg-ui-control px-2 text-[11px] text-paper-ink outline-none focus:border-sky-400"
            >
              {VERTICAL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  ↕ {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
    </div>
  );
}
