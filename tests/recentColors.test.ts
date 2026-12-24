import { beforeEach, describe, expect, it } from 'vitest';
import { pushRecentColor, useRecentColorsStore } from '../src/core/recentColors';

describe('recentColors store', () => {
  beforeEach(() => {
    useRecentColorsStore.getState().clear();
  });

  it('stores unique normalized hex colors in MRU order capped at 8', () => {
    for (let i = 0; i < 10; i += 1) {
      pushRecentColor(`#00000${i}`);
    }
    const colors = useRecentColorsStore.getState().colors;
    expect(colors).toHaveLength(8);
    expect(colors[0]).toBe('#000009');
    expect(colors[7]).toBe('#000002');
  });

  it('moves an existing color to the front instead of duplicating it', () => {
    pushRecentColor('#ff0000');
    pushRecentColor('#00ff00');
    pushRecentColor('#FF0000');
    expect(useRecentColorsStore.getState().colors).toEqual(['#ff0000', '#00ff00']);
  });
});
