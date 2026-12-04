import { getUnitLabel, pxToUnit } from '../../core/units';
import type { BBox, Scene } from '../../core/types';

export interface RedlineSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  distancePx: number;
}

export function computeRedlineMeasurements(
  sel: BBox,
  target: BBox
): RedlineSegment[] {
  const segments: RedlineSegment[] = [];
  const selCx = sel.x + sel.width / 2;
  const selCy = sel.y + sel.height / 2;
  const selR = sel.x + sel.width;
  const selB = sel.y + sel.height;
  const tgtR = target.x + target.width;
  const tgtB = target.y + target.height;

  // Target contains selection -> measure 4 inner distances to target edges
  const contains =
    sel.x >= target.x - 0.5 &&
    sel.y >= target.y - 0.5 &&
    selR <= tgtR + 0.5 &&
    selB <= tgtB + 0.5;

  if (contains) {
    if (sel.x - target.x > 0.5) {
      segments.push({
        x1: target.x,
        y1: selCy,
        x2: sel.x,
        y2: selCy,
        distancePx: sel.x - target.x,
      });
    }
    if (tgtR - selR > 0.5) {
      segments.push({
        x1: selR,
        y1: selCy,
        x2: tgtR,
        y2: selCy,
        distancePx: tgtR - selR,
      });
    }
    if (sel.y - target.y > 0.5) {
      segments.push({
        x1: selCx,
        y1: target.y,
        x2: selCx,
        y2: sel.y,
        distancePx: sel.y - target.y,
      });
    }
    if (tgtB - selB > 0.5) {
      segments.push({
        x1: selCx,
        y1: selB,
        x2: selCx,
        y2: tgtB,
        distancePx: tgtB - selB,
      });
    }
    return segments;
  }

  // Horizontal gap between non-overlapping boxes
  if (selR < target.x) {
    segments.push({
      x1: selR,
      y1: selCy,
      x2: target.x,
      y2: selCy,
      distancePx: target.x - selR,
    });
  } else if (tgtR < sel.x) {
    segments.push({
      x1: tgtR,
      y1: selCy,
      x2: sel.x,
      y2: selCy,
      distancePx: sel.x - tgtR,
    });
  }

  // Vertical gap between non-overlapping boxes
  if (selB < target.y) {
    segments.push({
      x1: selCx,
      y1: selB,
      x2: selCx,
      y2: target.y,
      distancePx: target.y - selB,
    });
  } else if (tgtB < sel.y) {
    segments.push({
      x1: selCx,
      y1: tgtB,
      x2: selCx,
      y2: sel.y,
      distancePx: sel.y - tgtB,
    });
  }

  return segments;
}

export function renderRedlinesOverlay(
  scope: paper.PaperScope,
  overlayLayer: paper.Layer,
  scene: Scene,
  selBox: BBox,
  targetBox: BBox,
  zoom: number
): void {
  const segments = computeRedlineMeasurements(selBox, targetBox);
  if (segments.length === 0) return;

  const unit = scene.unit ?? 'px';
  const unitLabel = getUnitLabel(unit);
  const red = new scope.Color('#ff3b5c');
  const strokeW = 1 / zoom;

  for (const seg of segments) {
    const line = new scope.Path.Line(
      new scope.Point(seg.x1, seg.y1),
      new scope.Point(seg.x2, seg.y2)
    );
    line.strokeColor = red;
    line.strokeWidth = strokeW;
    overlayLayer.addChild(line);

    const val = pxToUnit(seg.distancePx, unit, scene.dpi);
    const labelStr =
      unit === 'px'
        ? `${Math.round(val)}`
        : `${Number(val.toFixed(1))} ${unitLabel}`;
    const midX = (seg.x1 + seg.x2) / 2;
    const midY = (seg.y1 + seg.y2) / 2;
    const fontSize = 10 / zoom;
    const padX = 4 / zoom;
    const padY = 2 / zoom;

    const text = new scope.PointText({
      point: new scope.Point(midX, midY + fontSize * 0.35),
      content: labelStr,
      fillColor: new scope.Color('#ffffff'),
      fontFamily: 'Inter, system-ui, sans-serif',
      fontSize,
      justification: 'center',
    });
    const tb = text.bounds;
    const pill = new scope.Path.Rectangle(
      new scope.Rectangle(
        tb.x - padX,
        tb.y - padY,
        tb.width + padX * 2,
        tb.height + padY * 2
      ),
      new scope.Size(3 / zoom, 3 / zoom)
    );
    pill.fillColor = red;
    overlayLayer.addChild(pill);
    overlayLayer.addChild(text);
  }
}
