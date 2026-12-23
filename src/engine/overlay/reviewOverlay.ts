import { collectImageDpiBadges, type DpiBadgeStatus } from '../../core/preflight';
import type { Point2D, ReviewPin, Scene } from '../../core/types';
import type { ReviewPinNote } from '../../education/taskTypes';

type AnyReviewPin = ReviewPin | ReviewPinNote;

const STATUS_HEX: Record<DpiBadgeStatus, string> = {
  good: '#10b981',
  warn: '#f59e0b',
  low: '#ef4444',
};

export function hitTestReviewPin(
  point: Point2D,
  notes: AnyReviewPin[] | undefined,
  zoom: number,
  showResolved = true
): AnyReviewPin | null {
  if (!notes || notes.length === 0) return null;
  const hitRadius = 14 / Math.max(0.05, zoom);
  for (let i = notes.length - 1; i >= 0; i -= 1) {
    const note = notes[i];
    if (!showResolved && 'resolved' in note && note.resolved) continue;
    if (Math.hypot(point.x - note.x, point.y - note.y) <= hitRadius) {
      return note;
    }
  }
  return null;
}

export function renderReviewPinsOverlay(
  scope: paper.PaperScope,
  overlayLayer: paper.Layer,
  notes: AnyReviewPin[] | undefined,
  activePinId: string | null | undefined,
  zoom: number,
  showResolved = true
): void {
  if (!notes || notes.length === 0) return;

  const fontSize = 10.5 / zoom;
  const strokeW = 2 / zoom;

  notes.forEach((note, idx) => {
    const isResolved = Boolean('resolved' in note && note.resolved);
    if (!showResolved && isResolved) return;
    const isActive = note.id === activePinId;
    const radius = (isActive ? 12 : 10) / zoom;
    const pinColor = isActive ? '#0ea5e9' : isResolved ? '#10b981' : '#ef4444';

    const circle = new scope.Path.Circle({
      center: new scope.Point(note.x, note.y),
      radius,
      applyMatrix: false,
    });
    circle.fillColor = new scope.Color(pinColor);
    circle.strokeColor = new scope.Color('#ffffff');
    circle.strokeWidth = strokeW;
    if (isResolved && !isActive) {
      circle.opacity = 0.62;
    }
    overlayLayer.addChild(circle);

    const num = new scope.PointText({
      point: new scope.Point(note.x, note.y + 3.8 / zoom),
      content: isResolved ? '✓' : String(idx + 1),
      justification: 'center',
      fontFamily: 'Inter',
      fontWeight: 'bold',
      fontSize,
      fillColor: new scope.Color('#ffffff'),
      applyMatrix: false,
    });
    if (isResolved && !isActive) {
      num.opacity = 0.85;
    }
    overlayLayer.addChild(num);

    const trimmed = note.text.replace(/\s+/g, ' ').trim();
    if (isActive && trimmed.length > 0) {
      const snippet =
        trimmed.length > 36 ? `${trimmed.slice(0, 35).trimEnd()}…` : trimmed;
      const boxW = Math.max(54 / zoom, (snippet.length * 6.2 + 16) / zoom);
      const boxH = 22 / zoom;
      const rightEdge = scope.view.bounds.right - 8 / zoom;
      const defaultBoxX = note.x + radius + 6 / zoom;
      const boxX =
        defaultBoxX + boxW > rightEdge
          ? note.x - radius - 6 / zoom - boxW
          : defaultBoxX;
      const boxY = note.y - boxH / 2;

      const callout = new scope.Path.Rectangle(
        new scope.Rectangle(boxX, boxY, boxW, boxH),
        new scope.Size(6 / zoom, 6 / zoom)
      );
      callout.applyMatrix = false;
      callout.fillColor = new scope.Color('#18181b');
      callout.strokeColor = new scope.Color('#0ea5e9');
      callout.strokeWidth = 1 / zoom;
      callout.opacity = 0.94;
      overlayLayer.addChild(callout);

      const textItem = new scope.PointText({
        point: new scope.Point(boxX + 8 / zoom, boxY + boxH * 0.68),
        content: snippet,
        justification: 'left',
        fontFamily: 'Inter',
        fontSize,
        fillColor: new scope.Color('#ffffff'),
        applyMatrix: false,
      });
      overlayLayer.addChild(textItem);
    }
  });
}

export function renderReviewDpiBadgesOverlay(
  scope: paper.PaperScope,
  overlayLayer: paper.Layer,
  scene: Scene,
  zoom: number
): void {
  const badges = collectImageDpiBadges(scene);
  if (badges.length === 0) return;

  const strokeW = 1.5 / zoom;
  const padX = 6 / zoom;
  const padY = 6 / zoom;
  const fontSize = 11 / zoom;

  for (const badge of badges) {
    const colorHex = STATUS_HEX[badge.status];

    const frame = new scope.Path.Rectangle(
      new scope.Rectangle(badge.x, badge.y, badge.width, badge.height)
    );
    frame.applyMatrix = false;
    frame.strokeColor = new scope.Color(colorHex);
    frame.strokeWidth = strokeW;
    frame.opacity = 0.85;
    overlayLayer.addChild(frame);

    const textStr = `${badge.effectiveDpi} DPI`;
    const pillW = (textStr.length * 6.8 + 12) / zoom;
    const pillH = 18 / zoom;
    const pillX = badge.x + padX;
    const pillY = badge.y + padY;

    const pill = new scope.Path.Rectangle(
      new scope.Rectangle(pillX, pillY, pillW, pillH),
      new scope.Size(5 / zoom, 5 / zoom)
    );
    pill.applyMatrix = false;
    pill.fillColor = new scope.Color(colorHex);
    pill.opacity = 0.94;
    overlayLayer.addChild(pill);

    const label = new scope.PointText({
      point: new scope.Point(pillX + pillW / 2, pillY + pillH * 0.72),
      content: textStr,
      justification: 'center',
      fontFamily: 'Inter',
      fontWeight: 'bold',
      fontSize,
      fillColor: new scope.Color('#ffffff'),
      applyMatrix: false,
    });
    overlayLayer.addChild(label);
  }
}
