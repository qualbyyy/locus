import { beforeEach, describe, expect, it } from 'vitest';
import { addLayers, resetDocument } from '../src/core/commands';
import { computeSubPathsBBox } from '../src/core/math';
import { useEditorStore } from '../src/core/store';
import type { PathLayer } from '../src/core/types';
import {
  buildCatalogLayer,
  catalogEntryToSvgPathD,
  CATALOG_CATEGORIES,
  CATALOG_PACKS,
  computeCatalogInsertCenter,
  computeDefaultInsertColor,
  computeDefaultInsertSize,
  filterCatalogEntries,
  loadCatalogPack,
  normalizeSearchText,
  type CatalogEntry,
} from '../src/ui/catalogs';
import { LUCIDE_ICON_CATALOG } from '../src/ui/iconCatalog';
import { CATALOG_LICENSES, getCatalogLicenseInfo } from '../src/ui/catalogs/licenses';

function assertValidPathLayer(layer: PathLayer, label: string): void {
  expect(layer.type, label).toBe('path');
  expect(Number.isFinite(layer.x), `${label}: x`).toBe(true);
  expect(Number.isFinite(layer.y), `${label}: y`).toBe(true);
  expect(layer.subpaths.length, `${label}: subpaths`).toBeGreaterThan(0);

  let totalAnchors = 0;
  for (const sp of layer.subpaths) {
    expect(sp.anchors.length, `${label}: anchors`).toBeGreaterThan(0);
    totalAnchors += sp.anchors.length;
    for (const a of sp.anchors) {
      expect(Number.isFinite(a.x), `${label}: anchor.x`).toBe(true);
      expect(Number.isFinite(a.y), `${label}: anchor.y`).toBe(true);
      expect(Number.isFinite(a.handleIn.x), `${label}: handleIn.x`).toBe(true);
      expect(Number.isFinite(a.handleIn.y), `${label}: handleIn.y`).toBe(true);
      expect(Number.isFinite(a.handleOut.x), `${label}: handleOut.x`).toBe(true);
      expect(Number.isFinite(a.handleOut.y), `${label}: handleOut.y`).toBe(true);
    }
  }
  expect(totalAnchors, `${label}: totalAnchors`).toBeGreaterThan(0);
}

describe('Catalog geometry, packs, search, and insertion helpers', () => {
  beforeEach(() => {
    resetDocument({ name: 'Catalog Test', width: 1080, height: 1080 });
  });

  it('normalizes non-square and negative viewBox without aspect distortion', () => {
    const entry: CatalogEntry = {
      id: 'rect-vb',
      pack: 'lucide',
      name: 'Rect VB',
      ru: 'Тест viewBox',
      category: 'shapes',
      tags: [],
      viewBox: { minX: -10, minY: -5, width: 40, height: 20 },
      style: 'fill',
      primitives: [{ tag: 'rect', x: -10, y: -5, width: 40, height: 20 }],
    };

    const layer = buildCatalogLayer(entry, {
      size: 100,
      color: '#112233',
      centerX: 200,
      centerY: 300,
      fit: 'viewBox',
    });

    assertValidPathLayer(layer, 'rect-vb');
    const bbox = computeSubPathsBBox(layer.subpaths);
    // xMidYMid meet: 40x20 в 100x100 -> scale = min(100/40, 100/20) = 2.5 -> 100x50
    expect(bbox.width).toBeCloseTo(100, 4);
    expect(bbox.height).toBeCloseTo(50, 4);
    expect(layer.x).toBeCloseTo(200, 4);
    expect(layer.y).toBeCloseTo(300, 4);
  });

  it('distinguishes fit: "viewBox" (preserves margins) vs fit: "bounds" (exact contour size)', () => {
    const entry: CatalogEntry = {
      id: 'padded-square',
      pack: 'material-expressive',
      name: 'Padded',
      ru: 'С отступами',
      category: 'shapes',
      tags: [],
      viewBox: { minX: 0, minY: 0, width: 24, height: 24 },
      style: 'fill',
      primitives: [{ tag: 'rect', x: 6, y: 6, width: 12, height: 12 }],
    };

    const byVb = buildCatalogLayer(entry, {
      size: 100,
      color: '#000000',
      centerX: 0,
      centerY: 0,
      fit: 'viewBox',
    });
    const byBounds = buildCatalogLayer(entry, {
      size: 360,
      color: '#000000',
      centerX: 0,
      centerY: 0,
      fit: 'bounds',
    });

    const vbBox = computeSubPathsBBox(byVb.subpaths);
    const boundsBox = computeSubPathsBBox(byBounds.subpaths);
    expect(vbBox.width).toBeCloseTo(50, 4);
    expect(vbBox.height).toBeCloseTo(50, 4);
    expect(boundsBox.width).toBeCloseTo(360, 4);
    expect(boundsBox.height).toBeCloseTo(360, 4);
  });

  it('scales strokeWidth linearly without intermediate rounding', () => {
    const entry: CatalogEntry = {
      id: 'stroke-test',
      pack: 'lucide',
      name: 'Line',
      ru: 'Линия',
      category: 'shapes',
      tags: [],
      viewBox: { minX: 0, minY: 0, width: 24, height: 24 },
      style: 'stroke',
      strokeWidth: 2,
      primitives: [{ tag: 'line', x1: 4, y1: 12, x2: 20, y2: 12 }],
    };

    const layer = buildCatalogLayer(entry, {
      size: 64,
      color: '#1c1b1a',
      centerX: 50,
      centerY: 50,
      fit: 'viewBox',
    });

    expect(layer.fill).toBeNull();
    expect(layer.stroke).not.toBeNull();
    expect(layer.stroke!.width).toBeCloseTo((2 * 64) / 24, 10);
    expect(layer.stroke!.width).not.toBe(5.33);
    expect(layer.stroke!.width).not.toBe(5.25);
  });

  it('converts all SVG path commands (M/L/H/V/C/S/Q/T/A/Z) and all primitive tags', () => {
    const entry: CatalogEntry = {
      id: 'all-cmds',
      pack: 'lucide',
      name: 'All Commands',
      ru: 'Все команды',
      category: 'shapes',
      tags: [],
      viewBox: { minX: 0, minY: 0, width: 100, height: 100 },
      style: 'stroke',
      strokeWidth: 2,
      primitives: [
        { tag: 'path', d: 'M10 10 L20 10 H30 V20 l5 5 h5 v5' },
        { tag: 'path', d: 'M10 40 C15 30 25 30 30 40 S45 50 50 40 s10-10 15 0' },
        { tag: 'path', d: 'M10 60 Q20 45 30 60 T50 60 t20 0' },
        { tag: 'path', d: 'M20 80 A10 10 0 0140 80 a10 5 15 1 0 20 0 Z' },
        { tag: 'circle', cx: 80, cy: 20, r: 8 },
        { tag: 'ellipse', cx: 80, cy: 40, rx: 10, ry: 5 },
        { tag: 'rect', x: 70, y: 55, width: 20, height: 12, rx: 3 },
        { tag: 'line', x1: 70, y1: 75, x2: 90, y2: 75 },
        { tag: 'polyline', points: '70,82 80,88 90,82' },
        { tag: 'polygon', points: '70,92 80,98 90,92' },
      ],
    };

    const layer = buildCatalogLayer(entry, {
      size: 100,
      color: '#1c1b1a',
      centerX: 50,
      centerY: 50,
    });
    assertValidPathLayer(layer, 'all-cmds');
    expect(layer.subpaths).toHaveLength(10);
    // Проверка individual closed flag для каждой команды/примитива
    expect(layer.subpaths[0].closed).toBe(false); // M L H V
    expect(layer.subpaths[1].closed).toBe(false); // C S
    expect(layer.subpaths[2].closed).toBe(false); // Q T
    expect(layer.subpaths[3].closed).toBe(true);  // A ... Z
    expect(layer.subpaths[4].closed).toBe(true);  // circle
    expect(layer.subpaths[5].closed).toBe(true);  // ellipse
    expect(layer.subpaths[6].closed).toBe(true);  // rect
    expect(layer.subpaths[7].closed).toBe(false); // line
    expect(layer.subpaths[8].closed).toBe(false); // polyline
    expect(layer.subpaths[9].closed).toBe(true);  // polygon

    const dStr = catalogEntryToSvgPathD(entry);
    expect(dStr).toContain('M');
    expect(dStr).toContain('C');
    expect(dStr).toContain('Z');
  });

  it('keeps open Lucide strokes open in a single PathLayer', async () => {
    const lucide = await loadCatalogPack('lucide');
    const arrowRight = lucide.find((e) => e.id === 'arrow-right')!;
    expect(arrowRight).toBeDefined();

    const layer = buildCatalogLayer(arrowRight, {
      size: 64,
      color: '#1c1b1a',
      centerX: 100,
      centerY: 100,
    });
    assertValidPathLayer(layer, 'lucide:arrow-right');
    expect(layer.subpaths.length).toBeGreaterThanOrEqual(2);
    expect(layer.subpaths.every((sp) => sp.closed === false)).toBe(true);
    expect(layer.fill).toBeNull();
    expect(layer.stroke).not.toBeNull();
  });

  it('preserves evenodd / nonzero fillRule for Heroicons Solid holes', async () => {
    const heroicons = await loadCatalogPack('heroicons-solid');
    const cog = heroicons.find((e) => e.id === 'cog-6-tooth')!;
    const heart = heroicons.find((e) => e.id === 'heart')!;
    expect(cog).toBeDefined();
    expect(heart).toBeDefined();

    const cogLayer = buildCatalogLayer(cog, {
      size: 64,
      color: '#1c1b1a',
      centerX: 0,
      centerY: 0,
    });
    const heartLayer = buildCatalogLayer(heart, {
      size: 64,
      color: '#1c1b1a',
      centerX: 0,
      centerY: 0,
    });

    expect(cogLayer.fillRule).toBe('evenodd');
    expect(cogLayer.subpaths.length).toBeGreaterThanOrEqual(2);
    expect(cogLayer.fill).toBe('#1c1b1a');
    expect(cogLayer.stroke).toBeNull();

    expect(heartLayer.fillRule).toBe('nonzero');
    expect(heartLayer.subpaths.length).toBe(1);
    expect(heartLayer.subpaths[0].closed).toBe(true);
  });

  it('builds valid PathLayers with zero NaN for ALL entries in all 3 packs', async () => {
    expect(CATALOG_PACKS).toHaveLength(3);

    const lucide = await loadCatalogPack('lucide');
    const heroicons = await loadCatalogPack('heroicons-solid');
    const material = await loadCatalogPack('material-expressive');

    expect(lucide.length).toBeGreaterThanOrEqual(240);
    expect(heroicons.length).toBeGreaterThanOrEqual(200);
    expect(material.length).toBe(35);

    // Все 48 старых id из src/ui/iconCatalog.ts сохранены в Lucide
    const lucideIds = new Set(lucide.map((e) => e.id));
    for (const legacy of LUCIDE_ICON_CATALOG) {
      expect(lucideIds.has(legacy.id), `legacy lucide id missing: ${legacy.id}`).toBe(true);
    }

    // Базовые формы Material 3 Expressive стоят в конце списка
    const tailIds = material.slice(-4).map((e) => e.id);
    expect(new Set(tailIds)).toEqual(new Set(['triangle', 'oval', 'square', 'circle']));

    const validCategories = new Set(CATALOG_CATEGORIES.map((c) => c.id));

    for (const pack of [lucide, heroicons, material]) {
      const seenIds = new Set<string>();
      for (const entry of pack) {
        expect(seenIds.has(entry.id), `duplicate id ${entry.pack}:${entry.id}`).toBe(false);
        seenIds.add(entry.id);
        expect(validCategories.has(entry.category), `invalid category ${entry.category}`).toBe(true);

        const layer = buildCatalogLayer(entry, {
          size: entry.pack === 'material-expressive' ? 360 : 64,
          color: '#1c1b1a',
          centerX: 540,
          centerY: 540,
        });
        assertValidPathLayer(layer, `${entry.pack}:${entry.id}`);
      }
    }

    // Повторный вызов loadCatalogPack возвращает кешированный промис
    expect(await loadCatalogPack('lucide')).toBe(lucide);

    // Проверка лицензий
    for (const pack of CATALOG_PACKS) {
      const lic = getCatalogLicenseInfo(pack.id);
      expect(lic).toBe(CATALOG_LICENSES[pack.id]);
      expect(lic.licenseText.length).toBeGreaterThan(200);
      expect(lic.summaryRu).toContain('коммерческих');
    }
  });

  it('handles е/ё search equivalence and category/tag filtering', async () => {
    expect(normalizeSearchText('  Шестерёнка   UI  ')).toBe('шестеренка ui');

    const lucide = await loadCatalogPack('lucide');
    const heroicons = await loadCatalogPack('heroicons-solid');

    const l1 = filterCatalogEntries(lucide, 'шестеренка');
    const l2 = filterCatalogEntries(lucide, 'шестерёнка');
    expect(l1.map((e) => e.id)).toEqual(l2.map((e) => e.id));
    expect(l1.some((e) => e.id === 'settings')).toBe(true);

    const h1 = filterCatalogEntries(heroicons, 'шестеренка');
    const h2 = filterCatalogEntries(heroicons, 'шестерёнка');
    expect(h1.map((e) => e.id)).toEqual(h2.map((e) => e.id));
    expect(h1.length).toBeGreaterThanOrEqual(2);

    const arrowsOnly = filterCatalogEntries(lucide, '', 'arrows');
    expect(arrowsOnly.length).toBeGreaterThan(10);
    expect(arrowsOnly.every((e) => e.category === 'arrows')).toBe(true);

    // Поиск по русскому названию категории
    const byCatLabel = filterCatalogEntries(lucide, 'бизнес');
    expect(byCatLabel.length).toBeGreaterThan(5);
  });

  it('computes default insert size, contrasting color, and insert center', () => {
    // Без артборда
    expect(computeDefaultInsertSize('icons', undefined)).toBe(64);
    expect(computeDefaultInsertSize('shapes', undefined)).toBe(256);

    // 1080×1080 -> 88 / 360
    expect(computeDefaultInsertSize('icons', { width: 1080, height: 1080 })).toBe(88);
    expect(computeDefaultInsertSize('shapes', { width: 1080, height: 1080 })).toBe(360);

    // A4 300dpi (2480×3508) -> 208 / 824
    expect(computeDefaultInsertSize('icons', { width: 2480, height: 3508 })).toBe(208);
    expect(computeDefaultInsertSize('shapes', { width: 2480, height: 3508 })).toBe(824);

    // Маленький артборд -> нижние границы 48 / 96
    expect(computeDefaultInsertSize('icons', { width: 200, height: 200 })).toBe(48);
    expect(computeDefaultInsertSize('shapes', { width: 150, height: 150 })).toBe(96);

    // Контрастный цвет
    expect(computeDefaultInsertColor('#2563eb', '#ffffff')).toBe('#2563eb');
    expect(computeDefaultInsertColor('#111111', '#0d0d0d')).toBe('#ffffff');
    expect(computeDefaultInsertColor('#f5f5f5', '#ffffff')).toBe('#1c1b1a');
    expect(computeDefaultInsertColor(null, '#121212')).toBe('#ffffff');
    expect(computeDefaultInsertColor(null, '#fafafa')).toBe('#1c1b1a');

    // Центр вставки
    const ab = { x: 100, y: 200, width: 800, height: 600 };
    expect(computeCatalogInsertCenter(ab, { x: 300, y: 400 }, 0)).toEqual({ x: 300, y: 400 });
    expect(computeCatalogInsertCenter(ab, { x: 300, y: 400 }, 2)).toEqual({ x: 332, y: 432 });
    expect(computeCatalogInsertCenter(ab, { x: -50, y: 400 }, 0)).toEqual({ x: 500, y: 500 });
    expect(computeCatalogInsertCenter(ab, null, 1)).toEqual({ x: 516, y: 516 });
  });

  it('inserts in a single Undo step and creates independent copies on repeat insert', async () => {
    const material = await loadCatalogPack('material-expressive');
    const cookie = material.find((e) => e.id === 'cookie-9-sided')!;
    expect(cookie).toBeDefined();

    const first = buildCatalogLayer(cookie, {
      size: 360,
      color: '#2563eb',
      centerX: 540,
      centerY: 540,
    });
    const second = buildCatalogLayer(cookie, {
      size: 360,
      color: '#2563eb',
      centerX: 556,
      centerY: 556,
    });

    expect(first.id).not.toBe(second.id);
    expect(first.subpaths).not.toBe(second.subpaths);

    addLayers([first]);
    expect(useEditorStore.getState().scene.layers).toHaveLength(1);
    addLayers([second]);
    expect(useEditorStore.getState().scene.layers).toHaveLength(2);

    // Один шаг Undo удаляет только последнюю вставку
    useEditorStore.temporal.getState().undo();
    expect(useEditorStore.getState().scene.layers).toHaveLength(1);
    expect(useEditorStore.getState().scene.layers[0].id).toBe(first.id);

    // Второй шаг Undo удаляет первую вставку
    useEditorStore.temporal.getState().undo();
    expect(useEditorStore.getState().scene.layers).toHaveLength(0);
  });
});
