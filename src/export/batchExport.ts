import JSZip from 'jszip';
import { extractArtboardScene, getSceneArtboards } from '../core/artboards';
import type { Scene } from '../core/types';
import { IS_WEB_DEMO } from '../platform/io';
import { zeroCanvas } from './raster/canvasPool';
import { rasterizeSceneToBytes } from './rasterize';
import { sceneToSvg } from './toSvg';

export type BatchExportFormat = 'png1x' | 'png2x' | 'jpg' | 'webp' | 'svg' | 'ai';

export interface BatchExportOptions {
  artboardIds: string[];
  formats: BatchExportFormat[];
  jpgQuality?: number;
  transparentPng?: boolean;
  onProgress?: (done: number, total: number) => void;
}

function sanitizeFileSegment(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

export async function buildBatchExportZip(
  scene: Scene,
  options: BatchExportOptions
): Promise<{ bytes: Uint8Array; fileCount: number }> {
  const allArtboards = getSceneArtboards(scene);
  const selectedIds = new Set(options.artboardIds);
  const targetArtboards = allArtboards.filter((ab) => selectedIds.has(ab.id));
  const formats = Array.from(new Set(options.formats));

  if (targetArtboards.length === 0 || formats.length === 0) {
    throw new Error('Выберите хотя бы один артборд и один формат для пакетного экспорта.');
  }

  const zip = new JSZip();
  const usedNames = new Set<string>();
  const docBase = sanitizeFileSegment(scene.name || 'locus', 'locus');
  const total = targetArtboards.length * formats.length;
  let done = 0;

  const uniqueName = (stem: string, ext: string): string => {
    let candidate = `${stem}.${ext}`;
    let counter = 2;
    while (usedNames.has(candidate)) {
      candidate = `${stem}_${counter}.${ext}`;
      counter += 1;
    }
    usedNames.add(candidate);
    return candidate;
  };

  for (const ab of targetArtboards) {
    const abPart =
      allArtboards.length > 1
        ? `_${sanitizeFileSegment(ab.name, ab.id)}`
        : '';
    const abScene = extractArtboardScene(scene, ab);

    for (const fmt of formats) {
      if (fmt === 'png1x' || fmt === 'png2x') {
        const scale = fmt === 'png2x' ? 2 : 1;
        const { bytes, canvas } = await rasterizeSceneToBytes(scene, {
          format: 'png',
          scale,
          quality: 1,
          transparent: Boolean(options.transparentPng),
          backgroundColor: ab.background || scene.background || '#ffffff',
          scope: 'artboard',
          artboardId: ab.id,
        });
        zeroCanvas(canvas);
        const suffix = fmt === 'png2x' ? '@2x' : '';
        zip.file(uniqueName(`${docBase}${abPart}${suffix}`, 'png'), bytes);
      } else if (fmt === 'jpg') {
        const { bytes, canvas } = await rasterizeSceneToBytes(scene, {
          format: 'jpg',
          scale: 1,
          quality: options.jpgQuality ?? 0.92,
          transparent: false,
          backgroundColor: ab.background || scene.background || '#ffffff',
          scope: 'artboard',
          artboardId: ab.id,
        });
        zeroCanvas(canvas);
        zip.file(uniqueName(`${docBase}${abPart}`, 'jpg'), bytes);
      } else if (fmt === 'webp') {
        const { bytes, canvas } = await rasterizeSceneToBytes(scene, {
          format: 'webp',
          scale: 1,
          quality: options.jpgQuality ?? 0.9,
          transparent: Boolean(options.transparentPng),
          backgroundColor: ab.background || scene.background || '#ffffff',
          scope: 'artboard',
          artboardId: ab.id,
        });
        zeroCanvas(canvas);
        zip.file(uniqueName(`${docBase}${abPart}`, 'webp'), bytes);
      } else if (fmt === 'svg') {
        const svg = await sceneToSvg(abScene, { artboardId: ab.id });
        zip.file(uniqueName(`${docBase}${abPart}`, 'svg'), svg);
      } else if (fmt === 'ai') {
        if (IS_WEB_DEMO) {
          throw new Error('Экспорт в .ai недоступен в веб-демо');
        }
        const { sceneToAiBytes } = await import('./toAi');
        const aiBytes = await sceneToAiBytes(abScene);
        zip.file(uniqueName(`${docBase}${abPart}`, 'ai'), aiBytes);
      }

      done += 1;
      options.onProgress?.(done, total);
    }
  }

  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return { bytes, fileCount: done };
}
