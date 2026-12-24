import { describe, expect, it } from 'vitest';
import { blendPathLayers } from '../src/core/commands/vectorBlend';
import { useEditorStore } from '../src/core/store';
import { createDefaultScene, type PathLayer } from '../src/core/types';

function makeRect(id: string, x: number, y: number, w: number, h: number, fill: string): PathLayer {
  const zero = { x: 0, y: 0 };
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
    fill,
    fillRule: 'nonzero',
    stroke: null,
    subpaths: [
      {
        closed: true,
        anchors: [
          { x: 0, y: 0, handleIn: zero, handleOut: zero, smooth: false },
          { x: w, y: 0, handleIn: zero, handleOut: zero, smooth: false },
          { x: w, y: h, handleIn: zero, handleOut: zero, smooth: false },
          { x: 0, y: h, handleIn: zero, handleOut: zero, smooth: false },
        ],
      },
    ],
  };
}

describe('blendPathLayers', () => {
  it('interpolates intermediate shapes, positions, and fill colors in one Undo group', () => {
    const scene = createDefaultScene();
    scene.layers = [
      makeRect('p1', 0, 0, 40, 40, '#ff0000'),
      makeRect('p2', 100, 0, 80, 80, '#0000ff'),
    ];
    useEditorStore.setState({ scene, selectedIds: ['p1', 'p2'] });

    const res = blendPathLayers(['p1', 'p2'], 3);
    expect(res.stepCount).toBe(3);
    expect(res.groupId).toBeTruthy();

    const group = useEditorStore.getState().scene.layers.find((l) => l.id === res.groupId);
    expect(group?.type).toBe('group');
    if (group && group.type === 'group') {
      expect(group.children).toHaveLength(3);
      const mid = group.children[1];
      expect(mid.type).toBe('path');
      if (mid.type === 'path') {
        expect(mid.fill).toBe('#800080');
        expect(mid.subpaths[0].anchors[0].x).toBeCloseTo(50, 3);
        expect(mid.subpaths[0].anchors[1].x).toBeCloseTo(110, 3);
      }
    }
  });
});
