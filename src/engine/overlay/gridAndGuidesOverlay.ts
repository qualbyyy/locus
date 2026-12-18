import {
  computeArtboardFoldLinesPx,
  computeArtboardLayoutGrid,
  getSceneArtboards,
} from '../../core/artboards';
import { hexToRgb } from '../../core/themes';
import type { Scene } from '../../core/types';
import { mmToPx } from '../../core/units';
import type { SmartGuideLine } from '../snapping';
import type { OverlayRenderState } from './shared';

const MANUAL_GUIDE_HEX = '#0ea5e9';
const BLEED_MARK_HEX = '#ef4444';
const SAFE_MARGIN_HEX = '#0ea5e9';
const FOLD_LINE_HEX = '#f59e0b';

function getGridLineColor(
  scope: paper.PaperScope,
  backgroundHex: string,
  opacity: number
): paper.Color {
  const rgb = hexToRgb(backgroundHex);
  const lum = rgb ? 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b : 255;
  const channel = lum > 128 ? 28 / 255 : 1;
  return new scope.Color(channel, channel, channel, opacity);
}

export function renderGridOverlay(
  scope: paper.PaperScope,
  overlayLayer: paper.Layer,
  scene: Scene,
  grid: { show: boolean; size: number; opacity: number },
  zoom: number
): void {
  if (!grid.show) return;

  let step = Math.max(4, grid.size);
  while (step * zoom < 8) {
    step *= 2;
  }

  const vb = scope.view.bounds;
  for (const ab of getSceneArtboards(scene)) {
    if (ab.width <= 0 || ab.height <= 0) continue;
    if (
      vb &&
      (ab.x + ab.width < vb.left ||
        ab.x > vb.right ||
        ab.y + ab.height < vb.top ||
        ab.y > vb.bottom)
    ) {
      continue;
    }
    const minX = vb ? Math.max(step, Math.floor((vb.left - ab.x) / step) * step) : step;
    const maxX = vb ? Math.min(ab.width, Math.ceil((vb.right - ab.x) / step) * step) : ab.width;
    const minY = vb ? Math.max(step, Math.floor((vb.top - ab.y) / step) * step) : step;
    const maxY = vb ? Math.min(ab.height, Math.ceil((vb.bottom - ab.y) / step) * step) : ab.height;
    const drawTop = vb ? Math.max(ab.y, vb.top) : ab.y;
    const drawBottom = vb ? Math.min(ab.y + ab.height, vb.bottom) : ab.y + ab.height;
    const drawLeft = vb ? Math.max(ab.x, vb.left) : ab.x;
    const drawRight = vb ? Math.min(ab.x + ab.width, vb.right) : ab.x + ab.width;

    const children: paper.Path[] = [];
    for (let x = minX; x < maxX; x += step) {
      if (x <= 0 || x >= ab.width) continue;
      children.push(
        new scope.Path.Line(
          new scope.Point(ab.x + x, drawTop),
          new scope.Point(ab.x + x, drawBottom)
        )
      );
    }
    for (let y = minY; y < maxY; y += step) {
      if (y <= 0 || y >= ab.height) continue;
      children.push(
        new scope.Path.Line(
          new scope.Point(drawLeft, ab.y + y),
          new scope.Point(drawRight, ab.y + y)
        )
      );
    }
    if (children.length === 0) continue;

    const compound = new scope.CompoundPath({
      children,
      applyMatrix: false,
    });
    compound.strokeColor = getGridLineColor(scope, ab.background, grid.opacity);
    compound.strokeWidth = 1 / zoom;
    overlayLayer.addChild(compound);
  }
}

export function renderLayoutGridOverlay(
  scope: paper.PaperScope,
  overlayLayer: paper.Layer,
  scene: Scene,
  zoom: number
): void {
  const strokeW = 1 / zoom;
  for (const ab of getSceneArtboards(scene)) {
    const computed = computeArtboardLayoutGrid(ab);
    if (!computed || !ab.layoutGrid) continue;
    const gridColor = ab.layoutGrid.color || '#ef4444';

    for (const col of computed.columns) {
      const rect = new scope.Path.Rectangle(
        new scope.Rectangle(col.x, col.y, col.width, col.height)
      );
      rect.applyMatrix = false;
      const fill = new scope.Color(gridColor);
      fill.alpha = 0.08;
      rect.fillColor = fill;
      const stroke = new scope.Color(gridColor);
      stroke.alpha = 0.25;
      rect.strokeColor = stroke;
      rect.strokeWidth = strokeW;
      overlayLayer.addChild(rect);
    }

    for (const y of computed.horizontalSnapLines) {
      const line = new scope.Path.Line(
        new scope.Point(ab.x, y),
        new scope.Point(ab.x + ab.width, y)
      );
      line.applyMatrix = false;
      const stroke = new scope.Color(gridColor);
      stroke.alpha = 0.3;
      line.strokeColor = stroke;
      line.strokeWidth = strokeW;
      line.dashArray = [4 / zoom, 3 / zoom];
      overlayLayer.addChild(line);
    }
  }
}

const COMPOSITION_OVERLAY_HEX = '#6366f1';

export function renderCompositionOverlay(
  scope: paper.PaperScope,
  overlayLayer: paper.Layer,
  scene: Scene,
  zoom: number
): void {
  const strokeW = 1 / zoom;
  const dash = [5 / zoom, 4 / zoom];

  for (const ab of getSceneArtboards(scene)) {
    const mode = ab.compositionOverlay;
    if (!mode || mode === 'none' || ab.width <= 0 || ab.height <= 0) continue;

    const addLine = (x1: number, y1: number, x2: number, y2: number, dashed = false) => {
      const line = new scope.Path.Line(
        new scope.Point(x1, y1),
        new scope.Point(x2, y2)
      );
      line.applyMatrix = false;
      const stroke = new scope.Color(COMPOSITION_OVERLAY_HEX);
      stroke.alpha = dashed ? 0.32 : 0.45;
      line.strokeColor = stroke;
      line.strokeWidth = strokeW;
      if (dashed) {
        line.dashArray = dash;
      }
      overlayLayer.addChild(line);
    };

    if (mode === 'thirds' || mode === 'golden') {
      const ratios = mode === 'thirds' ? [1 / 3, 2 / 3] : [0.382, 0.618];
      for (const r of ratios) {
        const vx = ab.x + ab.width * r;
        const hy = ab.y + ab.height * r;
        addLine(vx, ab.y, vx, ab.y + ab.height);
        addLine(ab.x, hy, ab.x + ab.width, hy);
      }
    } else if (mode === 'diagonals') {
      addLine(ab.x, ab.y, ab.x + ab.width, ab.y + ab.height);
      addLine(ab.x + ab.width, ab.y, ab.x, ab.y + ab.height);
      addLine(ab.x + ab.width / 2, ab.y, ab.x + ab.width / 2, ab.y + ab.height, true);
      addLine(ab.x, ab.y + ab.height / 2, ab.x + ab.width, ab.y + ab.height / 2, true);
    }
  }
}

export function renderSmartGuidesOverlay(
  scope: paper.PaperScope,
  overlayLayer: paper.Layer,
  guides: SmartGuideLine[],
  accentHex: string,
  zoom: number
): void {
  const strokeW = 1 / zoom;
  for (const guide of guides) {
    const p1 =
      guide.orientation === 'vertical'
        ? new scope.Point(guide.pos, guide.start)
        : new scope.Point(guide.start, guide.pos);
    const p2 =
      guide.orientation === 'vertical'
        ? new scope.Point(guide.pos, guide.end)
        : new scope.Point(guide.end, guide.pos);
    const line = new scope.Path.Line(p1, p2);
    line.strokeColor = new scope.Color(accentHex);
    line.strokeWidth = strokeW;
    overlayLayer.addChild(line);
  }
}

export function renderManualGuidesOverlay(
  scope: paper.PaperScope,
  overlayLayer: paper.Layer,
  state: OverlayRenderState,
  zoom: number
): void {
  if (state.showGuides === false) return;
  const saved = state.scene.guides ?? [];
  const dragging = state.draggingGuide ?? null;
  if (saved.length === 0 && !dragging) return;

  const pad = 4000 / zoom;
  const vb = scope.view.bounds;
  const left = (vb?.left ?? -2000) - pad;
  const right = (vb?.right ?? 2000) + pad;
  const top = (vb?.top ?? -2000) - pad;
  const bottom = (vb?.bottom ?? 2000) + pad;
  const artboards = getSceneArtboards(state.scene);
  const artboardOverhang = 18 / zoom;

  const drawGuide = (
    orientation: 'horizontal' | 'vertical',
    position: number,
    isPreview: boolean,
    artboardId?: string
  ) => {
    const owner =
      artboards.length > 1 && artboardId
        ? artboards.find((ab) => ab.id === artboardId)
        : undefined;
    const x1 = owner ? owner.x - artboardOverhang : left;
    const x2 = owner ? owner.x + owner.width + artboardOverhang : right;
    const y1 = owner ? owner.y - artboardOverhang : top;
    const y2 = owner ? owner.y + owner.height + artboardOverhang : bottom;
    const p1 =
      orientation === 'vertical'
        ? new scope.Point(position, y1)
        : new scope.Point(x1, position);
    const p2 =
      orientation === 'vertical'
        ? new scope.Point(position, y2)
        : new scope.Point(x2, position);
    const line = new scope.Path.Line(p1, p2);
    line.strokeColor = new scope.Color(MANUAL_GUIDE_HEX);
    line.strokeWidth = (isPreview ? 1.5 : 1) / zoom;
    line.opacity = isPreview ? 0.95 : 0.85;
    if (isPreview) {
      line.dashArray = [4 / zoom, 3 / zoom];
    }
    overlayLayer.addChild(line);
  };

  for (const guide of saved) {
    if (dragging?.id && dragging.id === guide.id) continue;
    drawGuide(guide.orientation, guide.position, false, guide.artboardId);
  }
  if (dragging) {
    drawGuide(dragging.orientation, dragging.position, true);
  }
}

export function renderPrintMarksOverlay(
  scope: paper.PaperScope,
  overlayLayer: paper.Layer,
  scene: Scene,
  showPrintMarks: boolean | undefined,
  zoom: number,
  forceShow?: boolean
): void {
  if (!forceShow && showPrintMarks === false) return;
  if (!scene.print) return;
  const bleedPx = mmToPx(Math.max(0, scene.print.bleedMm), scene.dpi);
  const safePx = mmToPx(Math.max(0, scene.print.safeMarginMm), scene.dpi);
  if (bleedPx <= 0.5 && safePx <= 0.5) return;

  const strokeW = (forceShow ? 1.6 : 1) / zoom;
  const bleedOpacity = forceShow ? 0.95 : 0.85;
  const safeOpacity = forceShow ? 0.95 : 0.8;
  for (const ab of getSceneArtboards(scene)) {
    if (bleedPx > 0.5) {
      const bleedRect = new scope.Path.Rectangle(
        new scope.Rectangle(
          ab.x - bleedPx,
          ab.y - bleedPx,
          ab.width + bleedPx * 2,
          ab.height + bleedPx * 2
        )
      );
      bleedRect.applyMatrix = false;
      bleedRect.strokeColor = new scope.Color(BLEED_MARK_HEX);
      bleedRect.strokeWidth = strokeW;
      bleedRect.dashArray = [5 / zoom, 3 / zoom];
      bleedRect.opacity = bleedOpacity;
      overlayLayer.addChild(bleedRect);

      if (forceShow) {
        const bleedLabel = new scope.PointText({
          point: new scope.Point(ab.x - bleedPx, ab.y - bleedPx - 4 / zoom),
          content: `Вылет ${scene.print.bleedMm} мм`,
          fontFamily: 'Inter',
          fontWeight: 'bold',
          fontSize: 9.5 / zoom,
          fillColor: new scope.Color(BLEED_MARK_HEX),
          applyMatrix: false,
        });
        overlayLayer.addChild(bleedLabel);
      }
    }

    if (safePx > 0.5 && ab.width > safePx * 2 && ab.height > safePx * 2) {
      const safeRect = new scope.Path.Rectangle(
        new scope.Rectangle(
          ab.x + safePx,
          ab.y + safePx,
          ab.width - safePx * 2,
          ab.height - safePx * 2
        )
      );
      safeRect.applyMatrix = false;
      safeRect.strokeColor = new scope.Color(SAFE_MARGIN_HEX);
      safeRect.strokeWidth = strokeW;
      safeRect.dashArray = [4 / zoom, 3 / zoom];
      safeRect.opacity = safeOpacity;
      overlayLayer.addChild(safeRect);

      if (forceShow) {
        const safeLabel = new scope.PointText({
          point: new scope.Point(ab.x + safePx + 4 / zoom, ab.y + safePx + 11 / zoom),
          content: `Поле ${scene.print.safeMarginMm} мм`,
          fontFamily: 'Inter',
          fontWeight: 'bold',
          fontSize: 9.5 / zoom,
          fillColor: new scope.Color(SAFE_MARGIN_HEX),
          applyMatrix: false,
        });
        overlayLayer.addChild(safeLabel);
      }
    }
  }
}

export function renderFoldLinesOverlay(
  scope: paper.PaperScope,
  overlayLayer: paper.Layer,
  scene: Scene,
  showPrintMarks: boolean | undefined,
  zoom: number,
  forceShow?: boolean
): void {
  if (!forceShow && showPrintMarks === false) return;

  const strokeW = 1.2 / zoom;
  const ext = 8 / zoom;
  const dash = [6 / zoom, 4 / zoom];

  for (const ab of getSceneArtboards(scene)) {
    const folds = computeArtboardFoldLinesPx(ab, scene.dpi);
    if (folds.vertical.length === 0 && folds.horizontal.length === 0) continue;

    for (const { pos, offsetMm } of folds.vertical) {
      const line = new scope.Path.Line(
        new scope.Point(pos, ab.y - ext),
        new scope.Point(pos, ab.y + ab.height + ext)
      );
      line.applyMatrix = false;
      line.strokeColor = new scope.Color(FOLD_LINE_HEX);
      line.strokeWidth = strokeW;
      line.dashArray = dash;
      line.opacity = 0.9;
      overlayLayer.addChild(line);

      const label = new scope.PointText({
        point: new scope.Point(pos, ab.y - ext - 3 / zoom),
        content: `${offsetMm} мм`,
        justification: 'center',
        fontFamily: 'Inter',
        fontSize: 9 / zoom,
        fillColor: new scope.Color(FOLD_LINE_HEX),
        applyMatrix: false,
      });
      overlayLayer.addChild(label);
    }

    for (const { pos, offsetMm } of folds.horizontal) {
      const line = new scope.Path.Line(
        new scope.Point(ab.x - ext, pos),
        new scope.Point(ab.x + ab.width + ext, pos)
      );
      line.applyMatrix = false;
      line.strokeColor = new scope.Color(FOLD_LINE_HEX);
      line.strokeWidth = strokeW;
      line.dashArray = dash;
      line.opacity = 0.9;
      overlayLayer.addChild(line);

      const label = new scope.PointText({
        point: new scope.Point(ab.x - ext - 4 / zoom, pos + 3 / zoom),
        content: `${offsetMm} мм`,
        justification: 'right',
        fontFamily: 'Inter',
        fontSize: 9 / zoom,
        fillColor: new scope.Color(FOLD_LINE_HEX),
        applyMatrix: false,
      });
      overlayLayer.addChild(label);
    }
  }
}
