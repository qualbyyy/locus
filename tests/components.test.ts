import { beforeEach, describe, expect, it } from 'vitest';
import {
  createComponentFromSelection,
  createFrameLayer,
  createInstance,
  detachInstance,
  resetDocument,
  resetInstanceOverrides,
  setInstanceOverride,
  updateLayers,
} from '../src/core/commands';
import { findLayerById } from '../src/core/layerTree';
import { useEditorStore } from '../src/core/store';
import type { FrameLayer, InstanceLayer, TextLayer } from '../src/core/types';
import { isValidScene } from '../src/export/projectFile';

describe('Components and Instances', () => {
  beforeEach(() => {
    resetDocument({ name: 'Components Test', width: 800, height: 600 });
  });

  it('creates master component, instantiates, propagates master edits with preserved overrides, and detaches', () => {
    const label: TextLayer = {
      id: 'txt_btn',
      name: 'Label',
      type: 'text',
      visible: true,
      locked: false,
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      content: 'Кнопка',
      fontSize: 16,
      fontFamily: 'Inter',
      fontWeight: 700,
      lineHeight: 1.2,
      fill: '#ffffff',
      align: 'center',
    };

    const frame = createFrameLayer({
      x: 200,
      y: 200,
      width: 140,
      height: 44,
      fill: '#0070e7',
      cornerRadius: 8,
    });
    updateLayers([frame.id], { children: [label] });

    const master = createComponentFromSelection([frame.id]);
    expect(master?.isComponent).toBe(true);

    const inst = createInstance(master!.id, 400, 200);
    expect(inst?.type).toBe('instance');
    expect(inst?.children).toHaveLength(1);
    expect((inst?.children[0] as TextLayer).content).toBe('Кнопка');

    // Override text on instance
    setInstanceOverride(inst!.id, label.id, { text: 'Отправить' });
    let syncedInst = findLayerById(
      useEditorStore.getState().scene.layers,
      inst!.id
    ) as InstanceLayer;
    expect((syncedInst.children[0] as TextLayer).content).toBe('Отправить');

    // Edit master fill -> propagates to instance while keeping text override
    updateLayers([master!.id], { fill: '#10b981' });
    syncedInst = findLayerById(
      useEditorStore.getState().scene.layers,
      inst!.id
    ) as InstanceLayer;
    expect(syncedInst.fill).toBe('#10b981');
    expect((syncedInst.children[0] as TextLayer).content).toBe('Отправить');

    expect(isValidScene(useEditorStore.getState().scene)).toBe(true);

    // Reset overrides restores master text
    resetInstanceOverrides(inst!.id);
    syncedInst = findLayerById(
      useEditorStore.getState().scene.layers,
      inst!.id
    ) as InstanceLayer;
    expect((syncedInst.children[0] as TextLayer).content).toBe('Кнопка');

    // Detach converts instance to regular FrameLayer
    const detached = detachInstance(inst!.id) as FrameLayer;
    expect(detached.type).toBe('frame');
    expect(detached.isComponent).toBeUndefined();
  });
});
