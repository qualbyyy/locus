import { useEffect, useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { simplifyPathLayers } from '../core/commands/vectorPathOps';
import { findLayerById } from '../core/layerTree';
import { useEditorStore } from '../core/store';
import type { PathLayer, SubPath } from '../core/types';
import { computeSimplifiedPath } from '../engine/booleans';
import { Slider } from './controls';
import { Button, Dialog } from './primitives';

export interface SimplifyModalProps {
  open: boolean;
  onClose: () => void;
  onNotice?: (message: string) => void;
}

function countAnchors(subpaths: SubPath[]): number {
  let total = 0;
  for (const sp of subpaths) total += sp.anchors.length;
  return total;
}

export function SimplifyModal({ open, onClose, onNotice }: SimplifyModalProps) {
  const [strength, setStrength] = useState(50);

  const selectedPaths = useMemo(() => {
    if (!open) return [] as PathLayer[];
    const st = useEditorStore.getState();
    return st.selectedIds
      .map((id) => findLayerById(st.scene.layers, id))
      .filter((l): l is PathLayer => l !== null && l.type === 'path' && !l.locked);
  }, [open]);

  const tolerance = Number(((strength / 100) * 5).toFixed(2));

  const counts = useMemo(() => {
    let before = 0;
    let after = 0;
    for (const layer of selectedPaths) {
      before += countAnchors(layer.subpaths);
      if (tolerance <= 0) {
        after += countAnchors(layer.subpaths);
      } else {
        const simplified = computeSimplifiedPath(layer, tolerance);
        after += countAnchors(simplified?.subpaths ?? layer.subpaths);
      }
    }
    return { before, after };
  }, [selectedPaths, tolerance]);

  useEffect(() => {
    if (!open) return;
    setStrength(50);
  }, [open]);

  useEffect(() => {
    if (!open || selectedPaths.length !== 1) return;
    const layer = selectedPaths[0];
    if (tolerance <= 0) {
      useEditorStore.getState().setLivePreview(null);
      return;
    }
    const simplified = computeSimplifiedPath(layer, tolerance);
    if (simplified) {
      useEditorStore.getState().setLivePreview({
        layerIds: [layer.id],
        patch: {
          x: simplified.x,
          y: simplified.y,
          rotation: 0,
          scaleX: 1,
          scaleY: 1,
          subpaths: simplified.subpaths,
          fillRule: simplified.fillRule,
        },
      });
    }
    return () => {
      useEditorStore.getState().setLivePreview(null);
    };
  }, [open, selectedPaths, tolerance]);

  const handleClose = () => {
    useEditorStore.getState().setLivePreview(null);
    onClose();
  };

  const handleApply = () => {
    useEditorStore.getState().setLivePreview(null);
    if (selectedPaths.length > 0 && tolerance > 0) {
      simplifyPathLayers(
        selectedPaths.map((l) => l.id),
        tolerance
      );
      onNotice?.(`Упрощение готово: ${counts.before} → ${counts.after} точек`);
    }
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title="Упростить контур"
      icon={<Sparkles className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />}
      size="sm"
      footer={
        <>
          <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
            {counts.before} → <strong className="text-[var(--text-primary)]">{counts.after}</strong> точек
          </span>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={handleClose}>
              Отмена
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={selectedPaths.length === 0 || strength <= 0}
              onClick={handleApply}
            >
              Применить
            </Button>
          </div>
        </>
      }
    >
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
          <span>Сила упрощения</span>
          <span className="tabular-nums text-[var(--text-primary)]">
            {strength}% ({tolerance} px)
          </span>
        </div>
        <Slider
          value={strength}
          min={0}
          max={100}
          step={1}
          ariaLabel="Сила упрощения контура"
          formatValue={(v) => `${Math.round(v)}%`}
          onPreviewChange={(v) => setStrength(v)}
          onChange={(v) => setStrength(v)}
        />
        <p className="text-[11px] leading-[15px] text-[var(--text-muted)]">
          0% оставляет исходный контур без изменений. Повышайте силу, чтобы убрать лишние опорные точки.
        </p>
      </div>
    </Dialog>
  );
}
