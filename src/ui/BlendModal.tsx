import { useState } from 'react';
import { Blend } from 'lucide-react';
import { blendPathLayers } from '../core/commands/vectorBlend';
import { findLayerById } from '../core/layerTree';
import { useEditorStore } from '../core/store';
import { Button } from './primitives/Button';
import { Dialog } from './primitives/Dialog';
import { NumberField } from './InspectorControls';

interface BlendModalProps {
  open: boolean;
  selectedIds: string[];
  onClose: () => void;
  onApplied?: (message: string) => void;
}

export function BlendModal({ open, selectedIds, onClose, onApplied }: BlendModalProps) {
  const [steps, setSteps] = useState(5);
  const [error, setError] = useState<string | null>(null);
  const layers = useEditorStore((s) => s.scene.layers);

  const selectedLayers = selectedIds
    .map((id) => findLayerById(layers, id))
    .filter((l): l is NonNullable<typeof l> => l !== null);
  const validPair =
    selectedIds.length === 2 &&
    selectedLayers.length === 2 &&
    selectedLayers[0].type === 'path' &&
    selectedLayers[1].type === 'path';

  const handleApply = () => {
    if (!validPair) {
      setError('Выделите ровно две векторные фигуры (Path).');
      return;
    }
    const res = blendPathLayers(selectedIds, steps);
    if (res.stepCount > 0) {
      setError(null);
      onApplied?.(`Создан переход: ${res.stepCount} промежуточных шагов`);
      onClose();
    } else {
      setError(
        'Контуры несовместимы (должны быть оба открытыми или оба закрытыми с одинаковым числом подконтуров).'
      );
    }
  };

  const previewSteps = Math.min(12, Math.max(1, steps));

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Переход (Blend)"
      icon={<Blend className="h-4 w-4 text-paper-accent" strokeWidth={1.75} />}
      size="sm"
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
              disabled={!validPair}
              onClick={handleApply}
            >
              Создать переход
            </Button>
          </div>
        </>
      }
    >
      <svg
        viewBox="0 0 220 76"
        className="h-20 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-field)]"
      >
        {Array.from({ length: previewSteps + 2 }, (_, i) => {
          const t = i / (previewSteps + 1);
          const x = 30 + t * 160;
          const r = 16 - t * 6;
          const cr = Math.round(56 + (244 - 56) * t);
          const cg = Math.round(189 + (63 - 189) * t);
          const cb = Math.round(248 + (94 - 248) * t);
          return (
            <circle
              key={i}
              cx={x}
              cy={38}
              r={r}
              fill={`rgb(${cr}, ${cg}, ${cb})`}
              fillOpacity={i === 0 || i === previewSteps + 1 ? 0.95 : 0.7}
            />
          );
        })}
      </svg>

      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-[12.5px] font-medium text-paper-ink">
            Промежуточных шагов
          </div>
          <div className="text-[11px] text-paper-muted">
            Интерполяция формы, цвета, обводки и прозрачности (1 шаг Undo)
          </div>
        </div>
        <div className="w-20 shrink-0">
          <NumberField
            value={steps}
            min={1}
            max={64}
            step={1}
            onCommit={(v) => {
              setSteps(v);
              setError(null);
            }}
          />
        </div>
      </div>

      {!validPair && (
        <p className="text-[11.5px] text-paper-danger">
          Выделите ровно две векторные фигуры (Path), чтобы построить переход между ними.
        </p>
      )}
      {error && (
        <p className="text-[11.5px] text-paper-danger">{error}</p>
      )}
    </Dialog>
  );
}
