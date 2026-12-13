let initialized = false;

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
export async function ensureHeadlessEnv(): Promise<void> {
  if (initialized) return;
  initialized = true;

  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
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
}
