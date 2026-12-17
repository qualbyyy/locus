import { beforeEach, describe, expect, it } from 'vitest';
import { computeAutoLayout } from '../src/core/autoLayout';
import {
  createFrameLayer,
  resetDocument,
  toggleAutoLayout,
  updateLayers,
} from '../src/core/commands';
import { findLayerById } from '../src/core/layerTree';
import { computeLayerBBoxWithMatrix, IDENTITY_MATRIX } from '../src/core/math';
import { useEditorStore } from '../src/core/store';
import type { FrameLayer, ImageLayer, PathLayer, TextLayer } from '../src/core/types';
import { createRectSubPaths } from '../src/engine/geometry';

function makeRect(id: string, w = 40, h = 20, x = 0, y = 0): PathLayer {
  return {
    id,
    name: id,
    type: 'path',
    visible: true,
    locked: false,
    x,
    y,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    opacity: 1,
    fillRule: 'nonzero',
    fill: '#0070e7',
    stroke: null,
    subpaths: createRectSubPaths(w, h, 0),
  };
}

describe('Auto Layout', () => {
  beforeEach(() => {
    resetDocument({ name: 'Auto Layout Test', width: 800, height: 600 });
  });

  it('computes horizontal hug layout with gap and padding', () => {
    const frame: FrameLayer = {
      id: 'f1',
      name: 'Row',
      type: 'frame',
      visible: true,
      locked: false,
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      width: 100,
      height: 100,
      fill: '#ffffff',
      stroke: null,
      clipContent: true,
      sizingX: 'hug',
      sizingY: 'hug',
      autoLayout: {
        enabled: true,
        direction: 'horizontal',
        gap: 10,
        paddingTop: 12,
        paddingRight: 16,
        paddingBottom: 12,
        paddingLeft: 16,
        alignItems: 'center',
        justifyContent: 'start',
      },
      children: [makeRect('a', 40, 20), makeRect('b', 60, 40)],
    };

    const laidOut = computeAutoLayout(frame);
    // width = 16 + 40 + 10 + 60 + 16 = 142
    // height = 12 + 40 + 12 = 64
    expect(laidOut.width).toBeCloseTo(142, 3);
    expect(laidOut.height).toBeCloseTo(64, 3);
    // first child center: -142/2 + 16 + 20 = -35
    expect(laidOut.children[0].x).toBeCloseTo(-35, 3);
    // second child center: -35 + 20 + 10 + 30 = +25
    expect(laidOut.children[1].x).toBeCloseTo(25, 3);
  });

  it('distributes fill children in fixed-width frame and supports space-between', () => {
    const frame: FrameLayer = {
      id: 'f2',
      name: 'FillRow',
      type: 'frame',
      visible: true,
      locked: false,
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      width: 220,
      height: 80,
      fill: null,
      stroke: null,
      clipContent: true,
      sizingX: 'fixed',
      sizingY: 'fixed',
      autoLayout: {
        enabled: true,
        direction: 'horizontal',
        gap: 10,
        paddingTop: 10,
        paddingRight: 10,
        paddingBottom: 10,
        paddingLeft: 10,
        alignItems: 'start',
        justifyContent: 'start',
      },
      children: [
        makeRect('fixed', 40, 20),
        { ...makeRect('fill_1', 40, 20), sizingX: 'fill' },
      ],
    };

    const laidOut = computeAutoLayout(frame);
    // innerMain = 200; fixed=40, gap=10 => fill gets 150px => scaleX = 150/40 = 3.75
    expect(laidOut.children[1].scaleX).toBeCloseTo(3.75, 3);
  });

  it('accounts for off-center text and cropped image bboxes and returns the same frame when unchanged', () => {
    const croppedImage: ImageLayer = {
      id: 'img',
      name: 'img',
      type: 'image',
      visible: true,
      locked: false,
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      assetId: 'asset',
      width: 100,
      height: 100,
      crop: { x: 0.5, y: 0, width: 0.5, height: 1 },
    };
    const label: TextLayer = {
      id: 'txt',
      name: 'txt',
      type: 'text',
      visible: true,
      locked: false,
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      content: 'Hi',
      fontSize: 16,
      fontFamily: 'Inter',
      fontWeight: 400,
      lineHeight: 1.2,
      fill: '#000000',
      align: 'left',
    };
    const frame: FrameLayer = {
      id: 'f3',
      name: 'CenteredRow',
      type: 'frame',
      visible: true,
      locked: false,
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      width: 10,
      height: 10,
      fill: null,
      stroke: null,
      clipContent: true,
      sizingX: 'hug',
      sizingY: 'hug',
      autoLayout: {
        enabled: true,
        direction: 'horizontal',
        gap: 0,
        paddingTop: 0,
        paddingRight: 0,
        paddingBottom: 0,
        paddingLeft: 0,
        alignItems: 'center',
        justifyContent: 'start',
      },
      children: [croppedImage, label],
    };

    const laidOut = computeAutoLayout(frame);
    const imgBox = computeLayerBBoxWithMatrix(laidOut.children[0], IDENTITY_MATRIX, laidOut.children);
    const textBox = computeLayerBBoxWithMatrix(laidOut.children[1], IDENTITY_MATRIX, laidOut.children);
    const totalW = imgBox.width + textBox.width;
    expect(imgBox.x + imgBox.width / 2).toBeCloseTo(-totalW / 2 + imgBox.width / 2, 3);
    expect(textBox.x + textBox.width / 2).toBeCloseTo(totalW / 2 - textBox.width / 2, 3);
    expect(imgBox.y + imgBox.height / 2).toBeCloseTo(0, 3);
    expect(textBox.y + textBox.height / 2).toBeCloseTo(0, 3);
    expect(computeAutoLayout(laidOut)).toBe(laidOut);
  });

  it('recomputes auto-layout automatically inside commitScene and supports Shift+A toggleAutoLayout', () => {
    const frame = createFrameLayer({
      x: 200,
      y: 200,
      width: 100,
      height: 100,
    });
    updateLayers([frame.id], {
      children: [makeRect('c1', 30, 30), makeRect('c2', 50, 30)],
    });
    const toggled = toggleAutoLayout([frame.id]);
    expect(toggled?.autoLayout?.enabled).toBe(true);

    const updated = findLayerById(
      useEditorStore.getState().scene.layers,
      frame.id
    ) as FrameLayer;
    expect(updated.children[0].x).toBeLessThan(updated.children[1].x);
  });
});
