import { computeLayerBBoxWithMatrix, IDENTITY_MATRIX } from './math';
import type {
  HorizontalConstraint,
  Layer,
  VerticalConstraint,
} from './types';

function computeAxisUpdate(
  pos: number,
  size: number,
  prevParentSize: number,
  nextParentSize: number,
  constraint: HorizontalConstraint | VerticalConstraint
): { pos: number; sizeScale: number } {
  const prevHalf = prevParentSize / 2;
  const nextHalf = nextParentSize / 2;
  const delta = nextParentSize - prevParentSize;

  switch (constraint) {
    case 'right':
    case 'bottom':
      // Pin to max edge (+half)
      return { pos: pos + delta / 2, sizeScale: 1 };
    case 'center':
      // Keep offset from parent center (0)
      return { pos, sizeScale: 1 };
    case 'scale': {
      const ratio = prevParentSize > 1e-4 ? nextParentSize / prevParentSize : 1;
      return { pos: pos * ratio, sizeScale: ratio };
    }
    case 'left-right':
    case 'top-bottom': {
      // Pin both min (-half) and max (+half) margins
      const minEdge = pos - size / 2;
      const maxEdge = pos + size / 2;
      const leftMargin = minEdge - -prevHalf;
      const rightMargin = prevHalf - maxEdge;
      const nextMin = -nextHalf + leftMargin;
      const nextMax = nextHalf - rightMargin;
      const nextSize = Math.max(1, nextMax - nextMin);
      const sizeScale = size > 1e-4 ? nextSize / size : 1;
      return { pos: (nextMin + nextMax) / 2, sizeScale };
    }
    case 'left':
    case 'top':
    default:
      // Pin to min edge (-half)
      return { pos: pos - delta / 2, sizeScale: 1 };
  }
}

export function applyConstraintsOnFrameResize(
  children: Layer[],
  prevWidth: number,
  prevHeight: number,
  nextWidth: number,
  nextHeight: number
): Layer[] {
  if (
    Math.abs(prevWidth - nextWidth) < 1e-6 &&
    Math.abs(prevHeight - nextHeight) < 1e-6
  ) {
    return children;
  }

  return children.map((child) => {
    const hConstraint = child.constraints?.horizontal ?? 'left';
    const vConstraint = child.constraints?.vertical ?? 'top';
    const box = computeLayerBBoxWithMatrix(child, IDENTITY_MATRIX, children);

    const hRes = computeAxisUpdate(
      child.x,
      Math.max(1, box.width),
      prevWidth,
      nextWidth,
      hConstraint
    );
    const vRes = computeAxisUpdate(
      child.y,
      Math.max(1, box.height),
      prevHeight,
      nextHeight,
      vConstraint
    );

    const next: Layer = {
      ...child,
      x: hRes.pos,
      y: vRes.pos,
    };

    if (Math.abs(hRes.sizeScale - 1) > 1e-4) {
      if (next.type === 'frame' || next.type === 'image' || next.type === 'instance') {
        next.width = Math.max(1, next.width * hRes.sizeScale);
      } else {
        next.scaleX = next.scaleX * hRes.sizeScale;
      }
    }
    if (Math.abs(vRes.sizeScale - 1) > 1e-4) {
      if (next.type === 'frame' || next.type === 'image' || next.type === 'instance') {
        next.height = Math.max(1, next.height * vRes.sizeScale);
      } else {
        next.scaleY = next.scaleY * vRes.sizeScale;
      }
    }

    return next;
  });
}
