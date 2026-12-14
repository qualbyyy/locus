import { getActiveArtboard, getSceneArtboards } from '../core/artboards';
import { flattenLayers } from '../core/layerTree';
import {
  PERFORMANCE_TIER_LABELS,
  resolvePerformanceConfig,
  type PerformanceMode,
} from '../core/performance';
import type { Scene, SmartShapePreset, ToolType } from '../core/types';
import { formatDimensions } from '../core/units';
import { getRasterEffectCacheStats } from '../engine/effects/rasterEffectCache';
import { CanvasHintBar } from './CanvasHintBar';

export interface StatusBarProps {
  scene: Scene;
  activeArtboardId: string;
  showPerfStats: boolean;
  performanceMode: PerformanceMode;
  trimView: boolean;
  onToggleTrimView: () => void;
  activeTool: ToolType;
  smartShapePreset: SmartShapePreset;
  selectedCount: number;
}

export function StatusBar({
  scene,
  activeArtboardId,
  showPerfStats,
  performanceMode,
  trimView,
  onToggleTrimView,
  activeTool,
  smartShapePreset,
  selectedCount,
}: StatusBarProps) {
  const statusArtboards = getSceneArtboards(scene);
  const statusActiveAb = getActiveArtboard(scene, activeArtboardId);
  const statusLayers = showPerfStats ? flattenLayers(scene.layers) : [];
  const statusAnchors = showPerfStats
    ? statusLayers.reduce(
        (sum, layer) =>
          sum +
          (layer.type === 'path'
            ? layer.subpaths.reduce((s, sp) => s + sp.anchors.length, 0)
            : 0),
        0
      )
    : 0;
  const cacheStats = showPerfStats ? getRasterEffectCacheStats() : null;

  return (
    <footer className="pointer-events-none flex h-6 shrink-0 items-center justify-between bg-[var(--bg-shell)] px-3 font-display text-[11px] tabular-nums text-paper-muted/85">
      <div className="flex min-w-0 items-center gap-1.5">
        {statusArtboards.length > 1 && (
          <>
            <span className="max-w-44 truncate font-medium text-paper-ink/85">
              {statusActiveAb.name}
            </span>
            <span className="opacity-45">·</span>
          </>
        )}
        <span>
          {formatDimensions(
            statusActiveAb.width,
            statusActiveAb.height,
            scene.unit ?? 'px',
            scene.dpi
          )}
        </span>
        <span className="opacity-45">·</span>
        <span>{scene.dpi} DPI</span>
        {scene.print && (
          <>
            <span className="opacity-45">·</span>
            <span>{scene.print.colorMode.toUpperCase()}</span>
            {scene.print.bleedMm > 0 && (
              <>
                <span className="opacity-45">·</span>
                <span>вылеты {scene.print.bleedMm} мм</span>
              </>
            )}
          </>
        )}
        {showPerfStats && (
          <>
            <span className="opacity-45">·</span>
            <span>{statusLayers.length} сл.</span>
            <span className="opacity-45">·</span>
            <span>{statusAnchors} узл.</span>
            <span className="opacity-45">·</span>
            <span>
              {PERFORMANCE_TIER_LABELS[resolvePerformanceConfig(performanceMode).tier]}
            </span>
            {cacheStats && cacheStats.bytes > 0 && (
              <>
                <span className="opacity-45">·</span>
                <span>кэш {(cacheStats.bytes / (1024 * 1024)).toFixed(1)} МБ</span>
              </>
            )}
          </>
        )}
        <button
          type="button"
          aria-pressed={trimView}
          onClick={onToggleTrimView}
          title="Режим обрезки (Trim View · Shift+W)"
          className={`ml-1.5 inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium leading-none transition-colors ${
            trimView
              ? 'border-[var(--tool-active-bg)] bg-[var(--tool-active-bg)] text-[var(--tool-active-fg)]'
              : 'border-paper-border bg-paper-bg/80 text-paper-ink/80 hover:border-paper-accent/50 hover:bg-paper-hover hover:text-paper-ink'
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 rounded-full transition-colors ${
              trimView ? 'bg-[var(--tool-active-fg)]' : 'bg-paper-muted/60'
            }`}
          />
          <span>Trim</span>
        </button>
      </div>
      <CanvasHintBar
        activeTool={activeTool}
        smartShapePreset={smartShapePreset}
        selectedCount={selectedCount}
      />
    </footer>
  );
}
