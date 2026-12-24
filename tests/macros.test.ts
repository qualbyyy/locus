import { beforeEach, describe, expect, it } from 'vitest';
import { createDefaultScene } from '../src/core/types';
import { BUILT_IN_MACROS, runMacroRecipe, useMacrosStore } from '../src/core/macros';
import { useEditorStore } from '../src/core/store';

describe('macros', () => {
  beforeEach(() => {
    useMacrosStore.getState().clearCustom();
    const scene = createDefaultScene();
    scene.layers = [
      {
        id: 't1',
        name: 'Заголовок',
        type: 'text',
        visible: true,
        locked: false,
        x: 20,
        y: 20,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        opacity: 1,
        content: 'Locus - "лучший" редактор и друг',
        fontFamily: 'Inter',
        fontSize: 24,
        fontWeight: 700,
        lineHeight: 1.2,
        letterSpacing: 0,
        align: 'left',
        fill: '#000000',
      },
    ];
    useEditorStore.setState({ scene, selectedIds: ['t1'] });
  });

  it('runs built-in Russian typography macro across text layers', () => {
    const recipe = BUILT_IN_MACROS.find((m) => m.id === 'builtin-typograf-all')!;
    const res = runMacroRecipe(recipe);
    expect(res.changedTextLayers).toBe(1);
    const layer = useEditorStore.getState().scene.layers[0];
    expect(layer.type === 'text' ? layer.content : '').toBe(
      'Locus\u00A0— «лучший» редактор и\u00A0друг'
    );
  });

  it('stores and removes custom macro recipes', () => {
    const created = useMacrosStore.getState().addMacro({
      name: 'Капс',
      description: 'В прописные',
      steps: [{ kind: 'uppercaseSelectedText' }],
    });
    expect(useMacrosStore.getState().customMacros).toHaveLength(1);
    runMacroRecipe(created);
    const layer = useEditorStore.getState().scene.layers[0];
    expect(layer.type === 'text' ? layer.content : '').toContain('LOCUS');
    useMacrosStore.getState().removeMacro(created.id);
    expect(useMacrosStore.getState().customMacros).toHaveLength(0);
  });
});
