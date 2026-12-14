import type { Layer } from '../../core/types';

export interface FlatLayerRow {
  layer: Layer;
  parentId: string | null;
  siblingIndex: number;
  depth: number;
  isTop: boolean;
  isBottom: boolean;
}

export type DropPosition = 'above' | 'inside' | 'below';

export interface DropIndicator {
  targetId: string;
  position: DropPosition;
}

export type LayerTypeFilter = 'all' | 'text' | 'path' | 'image' | 'hidden';

export const LAYER_TYPE_FILTERS: Array<{ id: LayerTypeFilter; label: string }> = [
  { id: 'all', label: 'Все' },
  { id: 'text', label: 'Текст' },
  { id: 'path', label: 'Вектор' },
  { id: 'image', label: 'Фото' },
  { id: 'hidden', label: 'Скрытые' },
];

export function matchesTypeFilter(layer: Layer, filter: LayerTypeFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'text') return layer.type === 'text';
  if (filter === 'path') return layer.type === 'path';
  if (filter === 'image') return layer.type === 'image';
  return !layer.visible;
}

export const ROW_HEIGHT = 30;
export const VIRTUALIZE_THRESHOLD = 40;
export const OVERSCAN = 8;
