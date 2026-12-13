import type { DocumentUnit, Scene } from './types';

export type RecentProjectFormat = 'locus' | 'ai' | 'fig' | 'svg' | 'task';

export interface RecentProjectItem {
  id: string;
  name: string;
  format: RecentProjectFormat;
  path?: string;
  width: number;
  height: number;
  unit?: DocumentUnit;
  colorMode?: 'rgb' | 'cmyk';
  background: string;
  thumbnail?: string;
  openedAt: number;
}

const STORAGE_KEY = 'locus:recent-projects:v1';
const MAX_RECENT_PROJECTS = 12;
const MAX_THUMBNAIL_CHARS = 45_000;

const recentListeners = new Set<() => void>();

export function subscribeRecentProjects(listener: () => void): () => void {
  recentListeners.add(listener);
  return () => {
    recentListeners.delete(listener);
  };
}

function notifyRecentListeners(): void {
  for (const listener of recentListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

function isValidFormat(value: unknown): value is RecentProjectFormat {
  return (
    value === 'locus' ||
    value === 'ai' ||
    value === 'fig' ||
    value === 'svg' ||
    value === 'task'
  );
}

export function inferRecentFormatFromFileName(fileName: string): RecentProjectFormat {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.ai')) return 'ai';
  if (lower.endsWith('.fig')) return 'fig';
  if (lower.endsWith('.svg')) return 'svg';
  if (lower.endsWith('.locus-task')) return 'task';
  return 'locus';
}

export function loadRecentProjects(): RecentProjectItem[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is RecentProjectItem => {
        if (!item || typeof item !== 'object') return false;
        const rec = item as Record<string, unknown>;
        return (
          typeof rec.id === 'string' &&
          typeof rec.name === 'string' &&
          isValidFormat(rec.format) &&
          typeof rec.width === 'number' &&
          typeof rec.height === 'number' &&
          typeof rec.background === 'string' &&
          typeof rec.openedAt === 'number'
        );
      })
      .slice(0, MAX_RECENT_PROJECTS);
  } catch {
    return [];
  }
}

function stripThumbnails(items: RecentProjectItem[], keepFirst: number): RecentProjectItem[] {
  return items.map((item, idx) => {
    if (idx < keepFirst || !item.thumbnail) return item;
    const { thumbnail: _dropped, ...rest } = item;
    return rest;
  });
}

function saveRecentProjects(items: RecentProjectItem[]): void {
  const capped = items.slice(0, MAX_RECENT_PROJECTS);
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      notifyRecentListeners();
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(capped));
    } catch {
      try {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify(stripThumbnails(capped, 4))
        );
      } catch {
        window.localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify(stripThumbnails(capped, 0))
        );
      }
    }
  } catch {
    // Ignore storage quota / privacy mode failures
  }
  notifyRecentListeners();
}

export function recordRecentProject(
  input: Omit<RecentProjectItem, 'id' | 'openedAt'> & { openedAt?: number }
): RecentProjectItem[] {
  const existing = loadRecentProjects();
  const normalizedPath = input.path?.trim() || undefined;
  const dedupeKey = normalizedPath
    ? `path:${normalizedPath.toLowerCase()}`
    : `name:${input.format}:${input.name.trim().toLowerCase()}`;

  const prevMatch = existing.find((item) => item.id === dedupeKey);
  const nextThumbnail =
    input.thumbnail && input.thumbnail.length <= MAX_THUMBNAIL_CHARS
      ? input.thumbnail
      : prevMatch?.thumbnail;

  const nextItem: RecentProjectItem = {
    id: dedupeKey,
    name: input.name.trim() || 'Без названия',
    format: input.format,
    ...(normalizedPath ? { path: normalizedPath } : {}),
    width: Math.max(1, Math.round(input.width)),
    height: Math.max(1, Math.round(input.height)),
    ...(input.unit ? { unit: input.unit } : {}),
    ...(input.colorMode ? { colorMode: input.colorMode } : {}),
    background: input.background || '#ffffff',
    ...(nextThumbnail ? { thumbnail: nextThumbnail } : {}),
    openedAt: input.openedAt ?? Date.now(),
  };

  const merged = [nextItem, ...existing.filter((item) => item.id !== dedupeKey)].slice(
    0,
    MAX_RECENT_PROJECTS
  );
  saveRecentProjects(merged);
  return merged;
}

export function updateRecentProjectThumbnail(id: string, thumbnail: string): void {
  if (!thumbnail || thumbnail.length > MAX_THUMBNAIL_CHARS) return;
  const existing = loadRecentProjects();
  let changed = false;
  const next = existing.map((item) => {
    if (item.id !== id) return item;
    changed = true;
    return { ...item, thumbnail };
  });
  if (changed) saveRecentProjects(next);
}

export async function renderSceneThumbnailDataUrl(
  scene: Scene
): Promise<string | undefined> {
  if (typeof document === 'undefined') return undefined;
  try {
    const { rasterizeComposite } = await import('../export/rasterize');
    const maxW = 260;
    const maxH = 180;
    const scale = Math.max(
      0.05,
      Math.min(maxW / Math.max(1, scene.width), maxH / Math.max(1, scene.height), 1)
    );
    const canvas = await rasterizeComposite(scene, { scale });
    if (!canvas || canvas.width <= 0 || canvas.height <= 0) return undefined;
    const tryEncode = (mime: 'image/webp' | 'image/jpeg', quality: number): string | undefined => {
      const url = canvas.toDataURL(mime, quality);
      if (!url || !url.startsWith(`data:${mime}`) || url.length > MAX_THUMBNAIL_CHARS) {
        return undefined;
      }
      return url;
    };
    return (
      tryEncode('image/webp', 0.72) ??
      tryEncode('image/webp', 0.52) ??
      tryEncode('image/jpeg', 0.68) ??
      tryEncode('image/jpeg', 0.48)
    );
  } catch {
    return undefined;
  }
}

export function removeRecentProject(id: string): RecentProjectItem[] {
  const next = loadRecentProjects().filter((item) => item.id !== id);
  saveRecentProjects(next);
  return next;
}

export function clearRecentProjects(): void {
  saveRecentProjects([]);
}
