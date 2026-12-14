import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { clearProjectFonts, getProjectFonts } from '../src/core/fonts';
import {
  importFontFromUrl,
  importGoogleFont,
  parseFontFaceCss,
} from '../src/core/remoteFonts';
import { saveProjectDialog } from '../src/core/documentFile';
import { loadScene, resetDocument } from '../src/core/commands';
import { useEditorStore } from '../src/core/store';

const ioMocks = vi.hoisted(() => ({
  httpFetch: vi.fn(),
  isTauri: vi.fn(() => false),
  saveFileBytes: vi.fn(),
  pickOpenFile: vi.fn(),
}));

vi.mock('../src/platform/io', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/platform/io')>();
  return {
    ...actual,
    httpFetch: ioMocks.httpFetch,
    isTauri: ioMocks.isTauri,
    saveFileBytes: ioMocks.saveFileBytes,
    pickOpenFile: ioMocks.pickOpenFile,
  };
});

const SAMPLE_FONT_BYTES = new Uint8Array(
  readFileSync(path.resolve(process.cwd(), 'public/fonts/Inter-Regular.ttf'))
);

function mockResponse(body: string | Uint8Array, init?: { status?: number; contentType?: string }): Response {
  const status = init?.status ?? 200;
  const contentType = init?.contentType ?? (typeof body === 'string' ? 'text/css' : 'font/ttf');
  const headers = new Headers({ 'content-type': contentType });
  if (typeof body !== 'string') {
    headers.set('content-length', String(body.byteLength));
  }
  return new Response(body as BodyInit, { status, headers });
}

describe('remoteFonts', () => {
  beforeEach(() => {
    clearProjectFonts();
    ioMocks.httpFetch.mockReset();
    ioMocks.isTauri.mockReturnValue(true);
  });

  it('parseFontFaceCss extracts family, weight, style, and resolves relative URLs', () => {
    const css = `
      @font-face {
        font-family: 'Montserrat';
        font-style: normal;
        font-weight: 400;
        src: url(./Montserrat-Regular.ttf) format('truetype');
      }
      @font-face {
        font-family: "Montserrat";
        font-style: italic;
        font-weight: 700;
        src: url(https://cdn.example.com/Montserrat-BoldItalic.ttf) format('truetype');
      }
    `;
    const faces = parseFontFaceCss(css, 'https://fonts.example.com/css/style.css');
    expect(faces).toHaveLength(2);
    expect(faces[0]).toMatchObject({
      family: 'Montserrat',
      weight: 400,
      style: 'normal',
      url: 'https://fonts.example.com/css/Montserrat-Regular.ttf',
    });
    expect(faces[1]).toMatchObject({
      family: 'Montserrat',
      weight: 700,
      style: 'italic',
      url: 'https://cdn.example.com/Montserrat-BoldItalic.ttf',
    });
  });

  it('importGoogleFont falls back to 400 when 400+700+italic returns 400', async () => {
    ioMocks.httpFetch.mockImplementation(async (url: string) => {
      if (url.includes('ital,wght@') || url.includes('wght@400;700')) {
        return mockResponse('Not found', { status: 400, contentType: 'text/plain' });
      }
      if (url.includes('wght@400')) {
        return mockResponse(
          `@font-face { font-family: 'Pacifico'; font-style: normal; font-weight: 400; src: url(https://fonts.gstatic.com/s/pacifico/v1/regular.ttf) format('truetype'); }`,
          { status: 200, contentType: 'text/css' }
        );
      }
      return mockResponse(SAMPLE_FONT_BYTES, { status: 200, contentType: 'font/ttf' });
    });

    const entries = await importGoogleFont({
      family: 'Pacifico',
      weights: [400, 700],
      includeItalic: true,
    });

    expect(entries).toHaveLength(1);
    expect(entries[0].family).toBe('Pacifico');
    expect(entries[0].weight).toBe(400);
    expect(getProjectFonts()).toHaveLength(1);
  });

  it('importFontFromUrl rejects HTML pages and non-http protocols', async () => {
    await expect(
      importFontFromUrl({ url: 'javascript:alert(1)' })
    ).rejects.toThrow(/http:\/\/ и https:\/\//);

    ioMocks.httpFetch.mockResolvedValueOnce(
      mockResponse('<html><body>404</body></html>', {
        status: 200,
        contentType: 'text/html; charset=utf-8',
      })
    );
    await expect(
      importFontFromUrl({ url: 'https://example.com/font.ttf' })
    ).rejects.toThrow(/HTML/);
  });

  it('importFontFromUrl imports direct binary font and respects familyOverride', async () => {
    ioMocks.httpFetch.mockResolvedValueOnce(
      mockResponse(SAMPLE_FONT_BYTES, { status: 200, contentType: 'font/ttf' })
    );
    const entries = await importFontFromUrl({
      url: 'https://cdn.example.com/custom.ttf',
      familyOverride: 'My Brand Font',
    });
    expect(entries).toHaveLength(1);
    expect(entries[0].family).toBe('My Brand Font');
  });
});

describe('saveProjectDialog currentFilePath', () => {
  beforeEach(() => {
    resetDocument();
    ioMocks.saveFileBytes.mockReset();
    ioMocks.isTauri.mockReturnValue(true);
  });

  it('reuses currentFilePath on subsequent saves and bypasses it on saveAs', async () => {
    ioMocks.saveFileBytes.mockResolvedValueOnce('/tmp/poster.locus');
    const first = await saveProjectDialog();
    expect(first).toBe('/tmp/poster.locus');
    expect(ioMocks.saveFileBytes).toHaveBeenLastCalledWith(
      expect.any(Uint8Array),
      expect.objectContaining({ currentPath: undefined })
    );
    expect(useEditorStore.getState().currentFilePath).toBe('/tmp/poster.locus');

    ioMocks.saveFileBytes.mockResolvedValueOnce('/tmp/poster.locus');
    await saveProjectDialog();
    expect(ioMocks.saveFileBytes).toHaveBeenLastCalledWith(
      expect.any(Uint8Array),
      expect.objectContaining({ currentPath: '/tmp/poster.locus' })
    );

    ioMocks.saveFileBytes.mockResolvedValueOnce('/tmp/poster_v2.locus');
    await saveProjectDialog({ saveAs: true });
    expect(ioMocks.saveFileBytes).toHaveBeenLastCalledWith(
      expect.any(Uint8Array),
      expect.objectContaining({ currentPath: undefined })
    );
    expect(useEditorStore.getState().currentFilePath).toBe('/tmp/poster_v2.locus');

    loadScene(useEditorStore.getState().scene);
    expect(useEditorStore.getState().currentFilePath).toBeNull();
  });
});
