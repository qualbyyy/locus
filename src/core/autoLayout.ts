import { isContainerLayer } from './layerTree';
import { computeLayerBBoxWithMatrix, IDENTITY_MATRIX } from './math';
import type { AutoLayoutConfig, FrameLayer, Layer } from './types';

export const DEFAULT_AUTO_LAYOUT: AutoLayoutConfig = {
  enabled: true,
  direction: 'horizontal',
  gap: 12,
  paddingTop: 16,
  paddingRight: 16,
  paddingBottom: 16,
  paddingLeft: 16,
  alignItems: 'start',
  justifyContent: 'start',
  wrap: false,
};

function setChildMainSize(
  child: Layer,
  isHoriz: boolean,
  currentSize: number,
  targetSize: number
): Layer {
  const safeTarget = Math.max(1, targetSize);
  if (Math.abs(safeTarget - currentSize) < 1e-4) return child;
  if (child.type === 'frame' || child.type === 'image' || child.type === 'instance') {
    return isHoriz
      ? { ...child, width: safeTarget }
      : { ...child, height: safeTarget };
  }
  const factor = currentSize > 1e-4 ? safeTarget / currentSize : 1;
  return isHoriz
    ? { ...child, scaleX: child.scaleX * factor }
    : { ...child, scaleY: child.scaleY * factor };
}

export function computeAutoLayout(frame: FrameLayer): FrameLayer {
  const cfg = frame.autoLayout;
  if (!cfg || !cfg.enabled) return frame;

  const isHoriz = cfg.direction === 'horizontal';
  const padL = Math.max(0, cfg.paddingLeft);
  const padR = Math.max(0, cfg.paddingRight);
  const padT = Math.max(0, cfg.paddingTop);
  const padB = Math.max(0, cfg.paddingBottom);
  const gap = Math.max(0, cfg.gap);

  const visibleIndices: number[] = [];
  const childSizes: Array<{ w: number; h: number }> = [];
  for (let i = 0; i < frame.children.length; i += 1) {
    const child = frame.children[i];
    if (!child.visible) continue;
    const box = computeLayerBBoxWithMatrix(child, IDENTITY_MATRIX, frame.children);
    visibleIndices.push(i);
    childSizes.push({ w: Math.max(1, box.width), h: Math.max(1, box.height) });
  }

  if (visibleIndices.length === 0) {
    const nextW = frame.sizingX === 'hug' ? Math.max(1, padL + padR) : frame.width;
    const nextH = frame.sizingY === 'hug' ? Math.max(1, padT + padB) : frame.height;
    if (Math.abs(nextW - frame.width) < 1e-4 && Math.abs(nextH - frame.height) < 1e-4) {
      return frame;
    }
    return { ...frame, width: nextW, height: nextH };
  }

  // Group items into lines (single line unless wrap is enabled and frame main sizing is fixed)
  const mainPadStart = isHoriz ? padL : padT;
  const mainPadEnd = isHoriz ? padR : padB;
  const crossPadStart = isHoriz ? padT : padL;
  const crossPadEnd = isHoriz ? padB : padR;
  const fixedMainAvail = Math.max(
    1,
    (isHoriz ? frame.width : frame.height) - mainPadStart - mainPadEnd
  );
  const canWrap =
    Boolean(cfg.wrap) && (isHoriz ? frame.sizingX !== 'hug' : frame.sizingY !== 'hug');

  const lines: number[][] = [[]];
  let lineMainUsed = 0;
  for (let k = 0; k < visibleIndices.length; k += 1) {
    const sz = isHoriz ? childSizes[k].w : childSizes[k].h;
    const needed = lines[lines.length - 1].length === 0 ? sz : gap + sz;
    if (canWrap && lines[lines.length - 1].length > 0 && lineMainUsed + needed > fixedMainAvail) {
      lines.push([k]);
      lineMainUsed = sz;
    } else {
      lines[lines.length - 1].push(k);
      lineMainUsed += needed;
    }
  }

  // Compute hug dimensions if requested
  let maxLineMain = 0;
  let totalCross = 0;
  for (let li = 0; li < lines.length; li += 1) {
    const line = lines[li];
    let sumMain = 0;
    let maxCross = 0;
    for (let j = 0; j < line.length; j += 1) {
      const sz = childSizes[line[j]];
      sumMain += (isHoriz ? sz.w : sz.h) + (j > 0 ? gap : 0);
      maxCross = Math.max(maxCross, isHoriz ? sz.h : sz.w);
    }
    maxLineMain = Math.max(maxLineMain, sumMain);
    totalCross += maxCross + (li > 0 ? gap : 0);
  }

  const nextWidth =
    frame.sizingX === 'hug'
      ? Math.max(1, (isHoriz ? maxLineMain : totalCross) + padL + padR)
      : frame.width;
  const nextHeight =
    frame.sizingY === 'hug'
      ? Math.max(1, (isHoriz ? totalCross : maxLineMain) + padT + padB)
      : frame.height;

  const innerMain = Math.max(
    1,
    (isHoriz ? nextWidth : nextHeight) - mainPadStart - mainPadEnd
  );
  const innerCross = Math.max(
    1,
    (isHoriz ? nextHeight : nextWidth) - crossPadStart - crossPadEnd
  );

  const nextChildren = [...frame.children];
  let childrenChanged = false;
  let crossCursor = -(isHoriz ? nextHeight : nextWidth) / 2 + crossPadStart;

  for (let li = 0; li < lines.length; li += 1) {
    const line = lines[li];
    let fixedSum = 0;
    let fillCount = 0;
    let lineCross = 0;

    for (const k of line) {
      const child = frame.children[visibleIndices[k]];
      const sz = childSizes[k];
      const mainSizing = isHoriz ? child.sizingX : child.sizingY;
      if (mainSizing === 'fill') {
        fillCount += 1;
      } else {
        fixedSum += isHoriz ? sz.w : sz.h;
      }
      lineCross = Math.max(lineCross, isHoriz ? sz.h : sz.w);
    }

    const totalGaps = Math.max(0, line.length - 1) * gap;
    const remainingMain = Math.max(0, innerMain - fixedSum - totalGaps);
    const fillUnit = fillCount > 0 ? Math.max(1, remainingMain / fillCount) : 0;

    // Effective main sizes for each item on this line
    const resolvedMainSizes = line.map((k) => {
      const child = frame.children[visibleIndices[k]];
      const mainSizing = isHoriz ? child.sizingX : child.sizingY;
      return mainSizing === 'fill' ? fillUnit : isHoriz ? childSizes[k].w : childSizes[k].h;
    });
    const contentMain =
      resolvedMainSizes.reduce((a, b) => a + b, 0) + totalGaps;

    let effectiveGap = gap;
    let mainOffset = 0;
    if (fillCount === 0) {
      if (cfg.justifyContent === 'center') {
        mainOffset = (innerMain - contentMain) / 2;
      } else if (cfg.justifyContent === 'end') {
        mainOffset = innerMain - contentMain;
      } else if (cfg.justifyContent === 'space-between' && line.length > 1) {
        const sumItems = resolvedMainSizes.reduce((a, b) => a + b, 0);
        effectiveGap = Math.max(0, (innerMain - sumItems) / (line.length - 1));
      }
    }

    const effectiveLineCross = lines.length === 1 ? innerCross : lineCross;
    let mainCursor = -(isHoriz ? nextWidth : nextHeight) / 2 + mainPadStart + mainOffset;

    for (let j = 0; j < line.length; j += 1) {
      const k = line[j];
      const childIdx = visibleIndices[k];
      let child = nextChildren[childIdx];
      const origBox = computeLayerBBoxWithMatrix(child, IDENTITY_MATRIX, frame.children);
      const origMain = isHoriz ? Math.max(1, origBox.width) : Math.max(1, origBox.height);
      const origCross = isHoriz ? Math.max(1, origBox.height) : Math.max(1, origBox.width);
      const targetMain = resolvedMainSizes[j];
      const crossSizing = isHoriz ? child.sizingY : child.sizingX;
      const targetCross = crossSizing === 'fill' ? effectiveLineCross : origCross;

      child = setChildMainSize(child, isHoriz, origMain, targetMain);
      child = setChildMainSize(child, !isHoriz, origCross, targetCross);

      let boxOffsetX = 0;
      let boxOffsetY = 0;
      if (child.type === 'text' || (child.type === 'image' && child.crop)) {
        const sizedBox = computeLayerBBoxWithMatrix(child, IDENTITY_MATRIX, frame.children);
        boxOffsetX = sizedBox.x + sizedBox.width / 2 - child.x;
        boxOffsetY = sizedBox.y + sizedBox.height / 2 - child.y;
      }

      const childMainCenter = mainCursor + targetMain / 2;
      let childCrossCenter = crossCursor + targetCross / 2;
      if (crossSizing !== 'fill') {
        if (cfg.alignItems === 'center') {
          childCrossCenter = crossCursor + (effectiveLineCross - targetCross) / 2 + targetCross / 2;
        } else if (cfg.alignItems === 'end') {
          childCrossCenter = crossCursor + effectiveLineCross - targetCross / 2;
        }
      }

      const nextX = (isHoriz ? childMainCenter : childCrossCenter) - boxOffsetX;
      const nextY = (isHoriz ? childCrossCenter : childMainCenter) - boxOffsetY;
      if (
        Math.abs(child.x - nextX) > 1e-4 ||
        Math.abs(child.y - nextY) > 1e-4 ||
        child !== nextChildren[childIdx]
      ) {
        nextChildren[childIdx] = { ...child, x: nextX, y: nextY };
        childrenChanged = true;
      }

      mainCursor += targetMain + effectiveGap;
    }

    crossCursor += lineCross + gap;
  }

  const widthChanged = Math.abs(nextWidth - frame.width) > 1e-4;
  const heightChanged = Math.abs(nextHeight - frame.height) > 1e-4;
  if (!widthChanged && !heightChanged && !childrenChanged) {
    return frame;
  }
  return {
    ...frame,
    width: widthChanged ? nextWidth : frame.width,
    height: heightChanged ? nextHeight : frame.height,
    children: childrenChanged ? nextChildren : frame.children,
  };
}

export function recomputeSceneAutoLayouts(layers: Layer[]): Layer[] {
  let changed = false;
  const next = layers.map((layer) => {
    let cur = layer;
    if (isContainerLayer(cur)) {
      const nextChildren = recomputeSceneAutoLayouts(cur.children);
      if (nextChildren !== cur.children) {
        cur = { ...cur, children: nextChildren };
        changed = true;
      }
    }
    if (cur.type === 'frame' && cur.autoLayout?.enabled) {
      const laidOut = computeAutoLayout(cur);
      if (laidOut !== cur) {
        cur = laidOut;
        changed = true;
      }
    }
    return cur;
  });
  return changed ? next : layers;
}
