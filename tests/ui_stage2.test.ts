import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sanitizeSettings } from '../src/core/settings';
import type { SmartShapePreset, ToolType } from '../src/core/types';
import { getToolHint } from '../src/ui/CanvasHintBar';

describe('Stage 2B UX helpers and contrast invariants', () => {
  it('returns concise Russian hints for every tool and shape preset', () => {
    const tools: ToolType[] = [
      'select',
      'node',
      'frame',
      'pen',
      'pencil',
      'blob',
      'shapeBuilder',
      'knife',
      'text',
      'eyedropper',
    ];
    for (const tool of tools) {
      expect(getToolHint(tool, 'ellipse', 0).length).toBeGreaterThan(10);
    }

    const presets: SmartShapePreset[] = [
      'ellipse',
      'rect',
      'polygon',
      'star',
      'capsule',
      'blob',
    ];
    for (const preset of presets) {
      expect(getToolHint('blob', preset, 0).length).toBeGreaterThan(10);
    }

    expect(getToolHint('select', 'rect', 1)).toContain('Alt');
    expect(getToolHint('blob', 'rect', 0)).toContain('скруглить');
    expect(getToolHint('blob', 'star', 0)).toContain('звезда');
  });

  it('has no white-on-white bg-paper-accent + text-white classes in src/ui', () => {
    const collectTsx = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of readdirSync(dir)) {
        const full = path.join(dir, entry);
        if (statSync(full).isDirectory()) out.push(...collectTsx(full));
        else if (full.endsWith('.tsx')) out.push(full);
      }
      return out;
    };

    const uiFiles = collectTsx(path.resolve(__dirname, '../src/ui'));
    for (const file of uiFiles) {
      const content = readFileSync(file, 'utf8');
      const lines = content.split('\n');
      for (const line of lines) {
        if (line.includes('bg-paper-accent') && line.includes('text-white')) {
          throw new Error(`Found white-on-white class combination in ${file}: ${line.trim()}`);
        }
      }
    }
    expect(uiFiles.length).toBeGreaterThan(5);
  });

  it('keeps ToggleRow checked knob high-contrast via --tool-active-fg and migrates toolbarPosition', () => {
    const primitives = readFileSync(
      path.resolve(__dirname, '../src/ui/settings/SettingsPrimitives.tsx'),
      'utf8'
    );
    expect(primitives).toContain('bg-[var(--tool-active-fg)]');

    const migrated = sanitizeSettings({ toolbarSide: 'right' });
    expect(migrated.toolbarPosition).toBe('right');

    const floating = sanitizeSettings({
      toolbarPosition: 'floating',
      toolbarFloatingPos: { x: 220, y: 140 },
      toolbarFloatingOrientation: 'horizontal',
    });
    expect(floating.toolbarPosition).toBe('floating');
    expect(floating.toolbarFloatingPos).toEqual({ x: 220, y: 140 });
    expect(floating.toolbarFloatingOrientation).toBe('horizontal');
  });
});
