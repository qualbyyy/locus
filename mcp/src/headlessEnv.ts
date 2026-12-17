import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let initialized = false;

function getLocalFontCandidates(urlPath: string): string[] {
  const clean = urlPath.split(/[?#]/)[0];
  const rel = clean.replace(/^\.?\//, '');
  const safeRel = path.posix.normalize(rel);
  if (!safeRel.startsWith('fonts/') || safeRel.includes('..')) return [];

  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const roots = [
    moduleDir,
    path.resolve(moduleDir, '..', '..', 'public'),
    path.join(process.cwd(), 'public'),
    process.cwd(),
  ];
  return roots.map((root) => path.join(root, ...safeRel.split('/')));
}

function installLocalFontFetchShim(): void {
  const originalFetch = globalThis.fetch;
  if (typeof originalFetch !== 'function') return;
  const target = globalThis as { __locusFontFetchShim?: boolean };
  if (target.__locusFontFetchShim) return;

  const shimmedFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    let rawUrl = '';
    if (typeof input === 'string') rawUrl = input;
    else if (input instanceof URL) rawUrl = input.href;
    else if (typeof Request !== 'undefined' && input instanceof Request) rawUrl = input.url;

    const isRelativeFontPath =
      rawUrl.startsWith('/fonts/') || rawUrl.startsWith('./fonts/') || rawUrl.startsWith('fonts/');
    if (isRelativeFontPath) {
      const candidates = getLocalFontCandidates(rawUrl);
      for (const candidate of candidates) {
        try {
          const bytes = await readFile(candidate);
          return new Response(new Uint8Array(bytes), {
            status: 200,
            headers: { 'content-type': 'font/ttf' },
          });
        } catch {
          // Пробуем следующую возможную директорию со шрифтами.
        }
      }
      return new Response(null, { status: 404, statusText: 'Font Not Found' });
    }
    return originalFetch(input, init);
  };

  try {
    Object.defineProperty(shimmedFetch, '__locusFontFetchShim', { value: true });
  } catch {
    // Не критично: отдельный флаг в target защищает от повторной подмены.
  }
  target.__locusFontFetchShim = true;
  try {
    globalThis.fetch = shimmedFetch as typeof fetch;
  } catch {
    try {
      Object.defineProperty(globalThis, 'fetch', {
        value: shimmedFetch,
        configurable: true,
        writable: true,
      });
    } catch {
      // Оставляем исходный fetch, если глобал защищён.
    }
  }
}

function defineGlobalIfMissing(key: string, value: unknown): void {
  if (value === undefined) return;
  const target = globalThis as Record<string, unknown>;
  if (key in target && target[key] !== undefined) return;
  try {
    target[key] = value;
  } catch {
    try {
      Object.defineProperty(globalThis, key, {
        value,
        configurable: true,
        writable: true,
      });
    } catch {
      // Игнорируем неконфигурируемые глобалы Node.
    }
  }
}

/**
 * Поднимает минимальное DOM + 2D Canvas окружение в Node.js (jsdom + @napi-rs/canvas)
 * для автономного выполнения команд Locus, Paper.js, importSvg и rasterizeSceneToBytes.
 */
let initPromise: Promise<void> | null = null;

export async function ensureHeadlessEnv(): Promise<void> {
  if (initialized) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    installLocalFontFetchShim();

    if (typeof document !== 'undefined' && typeof window !== 'undefined') {
      initialized = true;
      return;
    }

    const { JSDOM } = await import('jsdom');
    const dom = new JSDOM('<!doctype html><html><body></body></html>', {
      url: 'http://localhost/',
      pretendToBeVisual: true,
    });

    const win = dom.window;
    defineGlobalIfMissing('window', win);
    defineGlobalIfMissing('self', win);
    defineGlobalIfMissing('document', win.document);
    defineGlobalIfMissing('DOMParser', win.DOMParser);
    defineGlobalIfMissing('XMLSerializer', win.XMLSerializer);
    defineGlobalIfMissing('Node', win.Node);
    defineGlobalIfMissing('Element', win.Element);
    defineGlobalIfMissing('HTMLElement', win.HTMLElement);
    defineGlobalIfMissing('SVGElement', win.SVGElement);
    defineGlobalIfMissing('HTMLCanvasElement', win.HTMLCanvasElement);
    defineGlobalIfMissing('HTMLImageElement', win.HTMLImageElement);
    defineGlobalIfMissing('Image', win.Image);
    defineGlobalIfMissing('Path2D', (win as unknown as Record<string, unknown>).Path2D);
    defineGlobalIfMissing('devicePixelRatio', 1);
    // Node 25+ определяет experimental getter globalThis.localStorage, чтение которого
    // печатает предупреждение без --localstorage-file; заменяем его напрямую через defineProperty.
    try {
      Object.defineProperty(globalThis, 'localStorage', {
        value: win.localStorage,
        configurable: true,
        writable: true,
      });
    } catch {
      // Игнорируем, если localStorage защищён средой.
    }
    defineGlobalIfMissing('requestAnimationFrame', (cb: FrameRequestCallback) =>
      setTimeout(() => cb(Date.now()), 0)
    );
    defineGlobalIfMissing('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) =>
      clearTimeout(id)
    );
    initialized = true;
  })();

  try {
    await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}
