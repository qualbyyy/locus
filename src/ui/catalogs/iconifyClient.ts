import { httpFetch, isTauri } from '../../platform/io';

const ICONIFY_MIRRORS = [
  'https://api.iconify.design',
  'https://api.simplesvg.com',
  'https://api.unisvg.com',
] as const;
const REQUEST_TIMEOUT_MS = 8000;

let preferredMirrorIndex = 0;

/**
 * Iconify отдаёт Access-Control-Allow-Origin: *, поэтому прямой fetch в WebView
 * работает стабильно с AbortController и не зависит от правил Tauri plugin-http.
 * При сетевой ошибке пробуем официальные зеркала и fallback на httpFetch.
 */
async function fetchIconifyPath(pathAndQuery: string, signal?: AbortSignal): Promise<Response> {
  let lastError: unknown = null;
  for (let offset = 0; offset < ICONIFY_MIRRORS.length; offset += 1) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const idx = (preferredMirrorIndex + offset) % ICONIFY_MIRRORS.length;
    const url = `${ICONIFY_MIRRORS[idx]}${pathAndQuery}`;

    try {
      const res = await globalThis.fetch(url, { signal });
      if (res.ok) {
        preferredMirrorIndex = idx;
        return res;
      }
      if (res.status === 404 || res.status === 429) {
        throw new Error(`HTTP ${res.status}`);
      }
      lastError = new Error(`HTTP ${res.status}`);
    } catch (err) {
      if (signal?.aborted) throw err;
      if (err instanceof Error && /^HTTP (404|429)$/.test(err.message)) {
        throw err;
      }
      lastError = err;
    }

    if (!isTauri()) {
      continue;
    }

    try {
      const res = await httpFetch(url, { signal });
      if (res.ok) {
        preferredMirrorIndex = idx;
        return res;
      }
      if (res.status === 404 || res.status === 429) {
        throw new Error(`HTTP ${res.status}`);
      }
      lastError = new Error(`HTTP ${res.status}`);
    } catch (err) {
      if (signal?.aborted) throw err;
      if (err instanceof Error && /^HTTP (404|429)$/.test(err.message)) {
        throw err;
      }
      lastError = err;
    }
  }
  console.warn('[Iconify] все зеркала недоступны:', lastError);
  throw lastError instanceof Error ? lastError : new Error('Нет связи с Iconify');
}

export interface IconifyCollectionInfo {
  prefix: string;
  name: string;
  total?: number;
  licenseTitle: string;
  licenseUrl?: string;
  authorName?: string;
  authorUrl?: string;
}

export interface IconifySearchResult {
  /** Полные идентификаторы вида "prefix:name" */
  icons: string[];
  total: number;
  start: number;
  limit: number;
  collections: Record<string, IconifyCollectionInfo>;
}

export interface IconifyIconSvg {
  fullId: string;
  prefix: string;
  name: string;
  svg: string;
  width: number;
  height: number;
}

export const POPULAR_ICONIFY_COLLECTIONS: ReadonlyArray<{
  prefix: string;
  label: string;
}> = [
  { prefix: '', label: 'Все наборы' },
  { prefix: 'material-symbols', label: 'Material Symbols' },
  { prefix: 'mdi', label: 'Material Design Icons' },
  { prefix: 'ph', label: 'Phosphor' },
  { prefix: 'tabler', label: 'Tabler Icons' },
  { prefix: 'solar', label: 'Solar' },
  { prefix: 'ri', label: 'Remix Icon' },
  { prefix: 'mingcute', label: 'MingCute' },
  { prefix: 'fluent', label: 'Fluent UI' },
  { prefix: 'lucide', label: 'Lucide' },
  { prefix: 'heroicons', label: 'Heroicons' },
  { prefix: 'bi', label: 'Bootstrap Icons' },
  { prefix: 'simple-icons', label: 'Simple Icons (бренды)' },
  { prefix: 'logos', label: 'Цветные логотипы' },
];

const collectionsCache: { data: Record<string, IconifyCollectionInfo> | null } = {
  data: null,
};
const iconSvgCache = new Map<string, IconifyIconSvg>();
const MAX_SVG_CACHE = 512;

function setCachedIcon(icon: IconifyIconSvg): void {
  if (iconSvgCache.size >= MAX_SVG_CACHE) {
    const firstKey = iconSvgCache.keys().next().value;
    if (firstKey !== undefined) {
      iconSvgCache.delete(firstKey);
    }
  }
  iconSvgCache.set(icon.fullId, icon);
}

function withTimeout(
  externalSignal?: AbortSignal
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      globalThis.clearTimeout(timer);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
  };
}

function parseCollectionInfo(
  prefix: string,
  raw: Record<string, unknown> | undefined
): IconifyCollectionInfo {
  const license =
    raw && typeof raw.license === 'object' && raw.license !== null
      ? (raw.license as Record<string, unknown>)
      : {};
  const author =
    raw && typeof raw.author === 'object' && raw.author !== null
      ? (raw.author as Record<string, unknown>)
      : {};
  return {
    prefix,
    name: typeof raw?.name === 'string' ? raw.name : prefix,
    total: typeof raw?.total === 'number' ? raw.total : undefined,
    licenseTitle: typeof license.title === 'string' ? license.title : 'См. источник набора',
    licenseUrl: typeof license.url === 'string' ? license.url : undefined,
    authorName: typeof author.name === 'string' ? author.name : undefined,
    authorUrl: typeof author.url === 'string' ? author.url : undefined,
  };
}

export async function loadIconifyCollections(
  signal?: AbortSignal
): Promise<Record<string, IconifyCollectionInfo>> {
  if (collectionsCache.data) return collectionsCache.data;
  const timed = withTimeout(signal);
  try {
    const res = await fetchIconifyPath('/collections', timed.signal);
    if (!res.ok) {
      throw new Error(`Ошибка Iconify (${res.status})`);
    }
    const json = (await res.json()) as Record<string, Record<string, unknown>>;
    const parsed: Record<string, IconifyCollectionInfo> = {};
    for (const [prefix, info] of Object.entries(json)) {
      if (!/^[a-z0-9-]+$/i.test(prefix)) continue;
      parsed[prefix] = parseCollectionInfo(prefix, info);
    }
    collectionsCache.data = parsed;
    return parsed;
  } finally {
    timed.cleanup();
  }
}

export function getCachedIconifyCollection(
  prefix: string
): IconifyCollectionInfo | null {
  return collectionsCache.data?.[prefix] ?? null;
}

export async function searchIconify(
  query: string,
  options?: {
    prefix?: string;
    limit?: number;
    start?: number;
    signal?: AbortSignal;
  }
): Promise<IconifySearchResult> {
  const q = query.trim();
  const limit = Math.max(1, Math.min(999, options?.limit ?? 64));
  const start = Math.max(0, options?.start ?? 0);
  const prefix = options?.prefix?.trim() ?? '';

  if (!q) {
    return { icons: [], total: 0, start, limit, collections: {} };
  }

  const params = new URLSearchParams();
  params.set('query', q);
  params.set('limit', String(limit));
  if (start > 0) params.set('start', String(start));
  if (prefix && /^[a-z0-9-]+$/i.test(prefix)) {
    params.set('prefix', prefix);
  }

  const timed = withTimeout(options?.signal);
  try {
    const res = await fetchIconifyPath(`/search?${params.toString()}`, timed.signal);
    if (!res.ok) {
      throw new Error(`Iconify вернул статус ${res.status}`);
    }
    const json = (await res.json()) as {
      icons?: unknown;
      total?: unknown;
      start?: unknown;
      limit?: unknown;
      collections?: Record<string, Record<string, unknown>>;
    };
    const icons = Array.isArray(json.icons)
      ? json.icons.filter(
          (id): id is string =>
            typeof id === 'string' && /^[a-z0-9-]+:[a-z0-9-]+$/i.test(id)
        )
      : [];
    const collections: Record<string, IconifyCollectionInfo> = {};
    if (json.collections && typeof json.collections === 'object') {
      for (const [k, v] of Object.entries(json.collections)) {
        if (!/^[a-z0-9-]+$/i.test(k)) continue;
        collections[k] = parseCollectionInfo(k, v);
      }
      if (!collectionsCache.data) collectionsCache.data = {};
      Object.assign(collectionsCache.data, collections);
    }
    return {
      icons,
      total: typeof json.total === 'number' ? json.total : icons.length,
      start: typeof json.start === 'number' ? json.start : start,
      limit: typeof json.limit === 'number' ? json.limit : limit,
      collections,
    };
  } finally {
    timed.cleanup();
  }
}

interface IconifyJsonSet {
  prefix?: string;
  width?: number;
  height?: number;
  left?: number;
  top?: number;
  icons?: Record<
    string,
    {
      body?: string;
      width?: number;
      height?: number;
      left?: number;
      top?: number;
      rotate?: number;
      hFlip?: boolean;
      vFlip?: boolean;
    }
  >;
  aliases?: Record<
    string,
    {
      parent?: string;
      width?: number;
      height?: number;
      left?: number;
      top?: number;
      rotate?: number;
      hFlip?: boolean;
      vFlip?: boolean;
    }
  >;
}

function wrapIconifyBodyToSvg(
  body: string,
  width: number,
  height: number,
  left: number,
  top: number,
  rotate: number,
  hFlip: boolean,
  vFlip: boolean
): string {
  const transforms: string[] = [];
  let vbW = width;
  let vbH = height;
  const rot = ((rotate % 4) + 4) % 4;

  // Учитываем смещение left/top в координатах viewBox при повороте и отражении
  if (hFlip || vFlip || rot !== 0) {
    const cx = left + width / 2;
    const cy = top + height / 2;
    const sx = hFlip ? -1 : 1;
    const sy = vFlip ? -1 : 1;

    if (rot === 1 || rot === 3) {
      vbW = height;
      vbH = width;
    }
    const targetCx = left + vbW / 2;
    const targetCy = top + vbH / 2;
    transforms.push(`translate(${targetCx} ${targetCy})`);
    if (rot === 1) transforms.push('rotate(90)');
    else if (rot === 2) transforms.push('rotate(180)');
    else if (rot === 3) transforms.push('rotate(270)');
    if (hFlip || vFlip) transforms.push(`scale(${sx} ${sy})`);
    transforms.push(`translate(${-cx} ${-cy})`);
  }

  const inner =
    transforms.length > 0
      ? `<g transform="${transforms.join(' ')}">${body}</g>`
      : body;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left} ${top} ${vbW} ${vbH}" width="${vbW}" height="${vbH}">${inner}</svg>`;
}

interface ResolvedIconifyDef {
  body: string;
  width: number;
  height: number;
  left: number;
  top: number;
  rotate: number;
  hFlip: boolean;
  vFlip: boolean;
}

function resolveIconifyIconDef(
  data: IconifyJsonSet,
  name: string,
  defW: number,
  defH: number,
  defLeft: number,
  defTop: number
): ResolvedIconifyDef | null {
  const chain: Array<{
    width?: number;
    height?: number;
    left?: number;
    top?: number;
    rotate?: number;
    hFlip?: boolean;
    vFlip?: boolean;
  }> = [];
  const visited = new Set<string>();
  let curName: string | undefined = name;
  let body: string | null = null;

  for (let depth = 0; depth < 8 && curName; depth += 1) {
    if (visited.has(curName)) return null;
    visited.add(curName);
    const direct = data.icons?.[curName];
    if (direct && typeof direct.body === 'string') {
      chain.unshift(direct);
      body = direct.body;
      break;
    }
    const alias: NonNullable<IconifyJsonSet['aliases']>[string] | undefined = data.aliases?.[curName];
    if (!alias || typeof alias.parent !== 'string') return null;
    chain.unshift(alias);
    curName = alias.parent;
  }

  if (body === null) return null;

  let width = defW;
  let height = defH;
  let left = defLeft;
  let top = defTop;
  let rotate = 0;
  let hFlip = false;
  let vFlip = false;

  // Применяем параметры от родителя к самому внешнему алиасу (по спецификации Iconify)
  for (const node of chain) {
    if (typeof node.width === 'number' && node.width > 0) width = node.width;
    if (typeof node.height === 'number' && node.height > 0) height = node.height;
    if (typeof node.left === 'number') left = node.left;
    if (typeof node.top === 'number') top = node.top;
    if (typeof node.rotate === 'number') rotate += node.rotate;
    if (node.hFlip) hFlip = !hFlip;
    if (node.vFlip) vFlip = !vFlip;
  }

  return { body, width, height, left, top, rotate, hFlip, vFlip };
}

/**
 * Пакетно загружает SVG для списка id вида "prefix:name" через /{prefix}.json?icons=...
 * (1 HTTP-запрос на префикс вместо 64 отдельных запросов).
 */
export async function fetchIconifySvgs(
  fullIds: ReadonlyArray<string>,
  signal?: AbortSignal
): Promise<Map<string, IconifyIconSvg>> {
  const out = new Map<string, IconifyIconSvg>();
  const missingByPrefix = new Map<string, string[]>();

  for (const fullId of fullIds) {
    const cached = iconSvgCache.get(fullId);
    if (cached) {
      out.set(fullId, cached);
      continue;
    }
    const colon = fullId.indexOf(':');
    if (colon <= 0) continue;
    const prefix = fullId.slice(0, colon);
    const name = fullId.slice(colon + 1);
    if (!/^[a-z0-9-]+$/i.test(prefix) || !/^[a-z0-9-]+$/i.test(name)) continue;
    const arr = missingByPrefix.get(prefix);
    if (arr) arr.push(name);
    else missingByPrefix.set(prefix, [name]);
  }

  if (missingByPrefix.size === 0) return out;

  const timed = withTimeout(signal);
  try {
    const entries = Array.from(missingByPrefix.entries());
    await Promise.allSettled(
      entries.map(async ([prefix, names]) => {
        // Разбиваем длинные списки, чтобы не упереться в лимит длины URL
        const chunkSize = 48;
        for (let i = 0; i < names.length; i += chunkSize) {
          try {
            const chunk = names.slice(i, i + chunkSize);
            const res = await fetchIconifyPath(
              `/${encodeURIComponent(prefix)}.json?icons=${chunk.map(encodeURIComponent).join(',')}`,
              timed.signal
            );
            if (!res.ok) continue;
            const data = (await res.json()) as IconifyJsonSet;
            // Стандартный размер Iconify по спецификации равен 16x16
            const defW = typeof data.width === 'number' && data.width > 0 ? data.width : 16;
            const defH = typeof data.height === 'number' && data.height > 0 ? data.height : 16;
            const defLeft = typeof data.left === 'number' ? data.left : 0;
            const defTop = typeof data.top === 'number' ? data.top : 0;

            for (const name of chunk) {
              const resolved = resolveIconifyIconDef(data, name, defW, defH, defLeft, defTop);
              if (!resolved) continue;

              const fullId = `${prefix}:${name}`;
              const item: IconifyIconSvg = {
                fullId,
                prefix,
                name,
                svg: wrapIconifyBodyToSvg(
                  resolved.body,
                  resolved.width,
                  resolved.height,
                  resolved.left,
                  resolved.top,
                  resolved.rotate,
                  resolved.hFlip,
                  resolved.vFlip
                ),
                width: resolved.rotate % 2 !== 0 ? resolved.height : resolved.width,
                height: resolved.rotate % 2 !== 0 ? resolved.width : resolved.height,
              };
              setCachedIcon(item);
              out.set(fullId, item);
            }
          } catch {
            // Сбой одного батча не должен ломать результаты остальных наборов
          }
        }
      })
    );
  } finally {
    timed.cleanup();
  }

  return out;
}
