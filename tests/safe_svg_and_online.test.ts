import JSZip from 'jszip';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildLayerFromSafeSvg,
  detectSvgTone,
  parseSafeSvgIcon,
  SAFE_SVG_LIMITS,
} from '../src/ui/catalogs/safeSvgParser';
import { importCustomSvgFiles } from '../src/ui/catalogs/zipImport';

describe('safeSvgParser security & geometry', () => {
  it('blocks dangerous XML/SVG constructs, attributes, and external URLs', () => {
    const payloads = [
      '<!DOCTYPE svg [<!ENTITY xxe "boom">]><svg viewBox="0 0 24 24"><path d="M0 0h10v10z"/></svg>',
      '<?xml-stylesheet href="https://evil.test/a.css"?><svg viewBox="0 0 24 24"><path d="M0 0h10v10z"/></svg>',
      '<svg viewBox="0 0 24 24"><script>alert(1)</script><path d="M0 0h10v10z"/></svg>',
      '<svg viewBox="0 0 24 24"><foreignObject><div>x</div></foreignObject></svg>',
      '<svg viewBox="0 0 24 24"><image href="https://evil.test/a.png"/></svg>',
      '<svg viewBox="0 0 24 24"><use href="#foo"/></svg>',
      '<svg viewBox="0 0 24 24"><style>path{fill:red}</style><path d="M0 0h10v10z"/></svg>',
      '<svg viewBox="0 0 24 24"><path onclick="alert(1)" d="M0 0h10v10z"/></svg>',
      '<svg viewBox="0 0 24 24" xml:base="https://evil.test/"><path d="M0 0h10v10z"/></svg>',
      '<svg viewBox="0 0 24 24"><path data-paper-data="{}" d="M0 0h10v10z"/></svg>',
      '<svg viewBox="0 0 24 24"><path fill="url(#g)" d="M0 0h10v10z"/></svg>',
      '<svg viewBox="0 0 24 24"><svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="2"/></svg></svg>',
    ];
    for (const p of payloads) {
      expect(() => parseSafeSvgIcon(p)).toThrow();
    }
  });

  it('enforces size, element, depth, and anchor limits', () => {
    const big = `<svg viewBox="0 0 24 24"><path d="M0 0${'h1'.repeat(SAFE_SVG_LIMITS.maxBytes)}"/></svg>`;
    expect(() => parseSafeSvgIcon(big)).toThrow();

    const manyElems = `<svg viewBox="0 0 24 24">${'<circle cx="1" cy="1" r="1"/>'.repeat(SAFE_SVG_LIMITS.maxElements + 5)}</svg>`;
    expect(() => parseSafeSvgIcon(manyElems)).toThrow();

    const deep = `<svg viewBox="0 0 24 24">${'<g>'.repeat(20)}<circle cx="1" cy="1" r="1"/>${'</g>'.repeat(20)}</svg>`;
    expect(() => parseSafeSvgIcon(deep)).toThrow();
  });

  it('applies nested transforms and produces PathLayer for monochrome icons and GroupLayer for multicolor icons', () => {
    const mono = parseSafeSvgIcon(
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><g transform="translate(2 2)"><line x1="0" y1="0" x2="10" y2="10"/><circle cx="5" cy="5" r="3"/></g></svg>'
    );
    expect(mono.isMonochrome).toBe(true);
    expect(mono.tone).toBe('mono');
    const monoLayer = buildLayerFromSafeSvg(mono, 'Тест', {
      size: 64,
      color: '#ff3300',
      centerX: 100,
      centerY: 200,
    });
    expect(monoLayer.type).toBe('path');
    if (monoLayer.type === 'path') {
      expect(monoLayer.stroke?.color).toBe('#ff3300');
      expect(monoLayer.subpaths.length).toBe(2);
      expect(monoLayer.subpaths[0].closed).toBe(false);
      expect(monoLayer.subpaths[1].closed).toBe(true);
    }

    const multi = parseSafeSvgIcon(
      '<svg viewBox="0 0 24 24"><rect x="2" y="2" width="10" height="10" fill="#ff0000"/><circle cx="16" cy="16" r="5" fill="#0055ff"/></svg>'
    );
    expect(multi.isMonochrome).toBe(false);
    const multiLayer = buildLayerFromSafeSvg(multi, 'Цветная', {
      size: 96,
      color: '#111111',
      centerX: 50,
      centerY: 60,
    });
    expect(multiLayer.type).toBe('group');
    if (multiLayer.type === 'group') {
      expect(multiLayer.children).toHaveLength(2);
      expect((multiLayer.children[0] as { fill: string }).fill).toBe('#ff0000');
      expect((multiLayer.children[1] as { fill: string }).fill).toBe('#0055ff');
    }
  });

  it('detects light, dark, and mixed SVG tones', () => {
    const light = parseSafeSvgIcon('<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="#ffffff"/></svg>');
    expect(detectSvgTone(light.shapes)).toBe('light');
    const dark = parseSafeSvgIcon('<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="#111111"/></svg>');
    expect(detectSvgTone(dark.shapes)).toBe('dark');
    const mixed = parseSafeSvgIcon(
      '<svg viewBox="0 0 24 24"><rect x="0" y="0" width="10" height="10" fill="#ffffff"/><rect x="10" y="10" width="10" height="10" fill="#000000"/></svg>'
    );
    expect(detectSvgTone(mixed.shapes)).toBe('mixed');
  });

  it('rejects unsafe zip entries and parses safe SVGs inside ZIP', async () => {
    const zip = new JSZip();
    zip.file('ok.svg', '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#222222"/></svg>');
    zip.file('bad.svg', '<svg viewBox="0 0 24 24"><script>alert(1)</script></svg>');
    zip.file('../escape.svg', '<svg viewBox="0 0 24 24"><circle cx="1" cy="1" r="1"/></svg>');
    zip.file('nested.zip', 'fake');
    const blob = await zip.generateAsync({ type: 'blob' });
    const file = new File([blob], 'pack.zip', { type: 'application/zip' });

    // В Node без IndexedDB сохранение в store вернёт ошибку хранилища, но отсев небезопасных файлов проверим напрямую
    const report = await importCustomSvgFiles([file]);
    const reasons = report.skipped.map((s) => `${s.name}:${s.reason}`).join('\n');
    expect(reasons).toContain('bad.svg');
    expect(reasons).toContain('escape.svg');
    expect(reasons).toContain('nested.zip');
    expect(report.skipped.find((s) => s.name === 'ok.svg')?.reason ?? '').toContain('IndexedDB');
  });

  it('handles 25+ self-closing siblings without leaking styles or hitting depth limit', () => {
    const siblings = Array.from({ length: 25 }, (_, i) =>
      i === 0
        ? '<circle cx="2" cy="2" r="1" fill="#ff0000"/>'
        : `<circle cx="${(i % 20) + 2}" cy="10" r="1"/>`
    ).join('');
    const parsed = parseSafeSvgIcon(`<svg viewBox="0 0 24 24" fill="#0000ff">${siblings}</svg>`);
    expect(parsed.shapes).toHaveLength(25);
    expect(parsed.shapes[0].fill).toBe('#ff0000');
    expect(parsed.shapes[1].fill).toBe('#0000ff');
  });

  it('preserves fill-opacity and stroke-opacity separately and rejects skewed strokes', () => {
    const alphaSvg = parseSafeSvgIcon(
      '<svg viewBox="0 0 24 24"><rect x="1" y="1" width="10" height="10" fill="#ff0000" fill-opacity="0.5" stroke="#0000ff" stroke-width="2" stroke-opacity="0.25"/><circle cx="16" cy="16" r="4" fill="#00aa00"/></svg>'
    );
    const grp = buildLayerFromSafeSvg(alphaSvg, 'Alpha', {
      size: 64,
      color: '#111111',
      centerX: 0,
      centerY: 0,
    });
    expect(grp.type).toBe('group');
    if (grp.type === 'group') {
      const rect = grp.children[0] as { fill: string; stroke: { color: string }; opacity: number };
      expect(rect.opacity).toBe(1);
      expect(rect.fill).toBe('rgba(255, 0, 0, 0.5)');
      expect(rect.stroke.color).toBe('rgba(0, 0, 255, 0.25)');
    }

    expect(() =>
      parseSafeSvgIcon(
        '<svg viewBox="0 0 24 24" fill="none" stroke="#000000" stroke-width="2"><g transform="scale(3 1)"><line x1="0" y1="0" x2="10" y2="10"/></g></svg>'
      )
    ).toThrow();

    // Отражение scale(-1, 1) равномерно и должно приниматься
    const flipped = parseSafeSvgIcon(
      '<svg viewBox="0 0 24 24" fill="none" stroke="#000000" stroke-width="2"><g transform="translate(24 0) scale(-1 1)"><line x1="2" y1="2" x2="10" y2="10"/></g></svg>'
    );
    expect(flipped.shapes).toHaveLength(1);
  });

  it('never uses dangerouslySetInnerHTML across all catalog UI files', () => {
    for (const rel of [
      'src/ui/IconCatalogModal.tsx',
      'src/ui/catalogs/CustomLibraryTab.tsx',
      'src/ui/catalogs/OnlineCatalogTab.tsx',
      'src/ui/catalogs/SafeSvgPreview.tsx',
    ]) {
      const src = readFileSync(resolve(process.cwd(), rel), 'utf8');
      expect(src).not.toContain('dangerouslySetInnerHTML');
    }
  });
});
