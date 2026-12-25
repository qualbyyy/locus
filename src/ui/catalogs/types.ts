export type CatalogTab = 'icons' | 'shapes';

export type CatalogIconStyle = 'stroke' | 'fill';

export interface CatalogCategory {
  id: string;
  label: string;
}

export const CATALOG_CATEGORIES: ReadonlyArray<CatalogCategory> = [
  { id: 'arrows', label: 'Стрелки' },
  { id: 'ui', label: 'Интерфейс' },
  { id: 'media', label: 'Медиа' },
  { id: 'files', label: 'Файлы' },
  { id: 'social', label: 'Связь и люди' },
  { id: 'shapes', label: 'Фигуры' },
  { id: 'design', label: 'Дизайн' },
  { id: 'commerce', label: 'Бизнес и покупки' },
  { id: 'misc', label: 'Разное' },
];

export type CatalogPrimitive =
  | { tag: 'path'; d: string; fillRule?: 'nonzero' | 'evenodd' }
  | { tag: 'circle'; cx: number; cy: number; r: number }
  | { tag: 'ellipse'; cx: number; cy: number; rx: number; ry: number }
  | { tag: 'rect'; x: number; y: number; width: number; height: number; rx?: number; ry?: number }
  | { tag: 'line'; x1: number; y1: number; x2: number; y2: number }
  | { tag: 'polyline'; points: string }
  | { tag: 'polygon'; points: string };

/**
 * Кубическая кривая Безье в нормализованных координатах viewBox:
 * [x0, y0, cx1, cy1, cx2, cy2, x1, y1]
 */
export type CatalogCubicSegment = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export interface CatalogCubicSubPath {
  closed: boolean;
  segments: CatalogCubicSegment[];
}

export interface CatalogViewBox {
  minX: number;
  minY: number;
  width: number;
  height: number;
}

export type CatalogPackId = 'lucide' | 'heroicons-solid' | 'material-expressive';

export interface CatalogPackMeta {
  id: CatalogPackId;
  label: string;
  shortLabel: string;
  license: string;
  author: string;
  summaryRu: string;
  attributionUrl: string;
  licenseFile: string;
  style: CatalogIconStyle;
  viewBox: CatalogViewBox;
  strokeWidth?: number;
}

export interface CatalogEntry {
  id: string;
  pack: CatalogPackId;
  name: string;
  ru: string;
  category: string;
  tags: string[];
  viewBox: CatalogViewBox;
  style: CatalogIconStyle;
  strokeWidth?: number;
  primitives?: CatalogPrimitive[];
  cubics?: CatalogCubicSubPath[];
}
