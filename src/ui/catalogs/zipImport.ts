import JSZip from 'jszip';
import {
  saveCustomCatalogItems,
  type CustomCatalogMeta,
  type CustomCatalogSaveInput,
} from './customStore';
import { parseSafeSvgIcon, SAFE_SVG_LIMITS } from './safeSvgParser';

export const CUSTOM_IMPORT_LIMITS = {
  maxFilesPerBatch: 256,
  maxZipBytes: 8 * 1024 * 1024,
  maxUnpackedTotalBytes: 16 * 1024 * 1024,
  maxZipEntries: 320,
  maxCompressionRatio: 100,
} as const;

export interface CustomImportSkipped {
  name: string;
  reason: string;
}

export interface CustomImportReport {
  added: number;
  total: number;
  saved: CustomCatalogMeta[];
  skipped: CustomImportSkipped[];
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, 0);
  });
}

function cleanDisplayName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  return base
    .replace(/\.svg$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Иконка';
}

function isUnsafeZipPath(name: string): boolean {
  if (!name || name.startsWith('/') || name.startsWith('\\')) return true;
  if (/^[a-zA-Z]:/.test(name)) return true;
  const parts = name.split(/[\\/]+/);
  return parts.some((p) => p === '..');
}

interface StreamHelperLike {
  on(event: 'data', cb: (chunk: Uint8Array) => void): StreamHelperLike;
  on(event: 'error', cb: (err: unknown) => void): StreamHelperLike;
  on(event: 'end', cb: () => void): StreamHelperLike;
  pause(): void;
  resume(): void;
}

function readZipEntryBounded(
  zipObj: JSZip.JSZipObject,
  maxEntryBytes: number,
  remainingTotalBytes: number,
  onBytes: (delta: number) => void
): Promise<Uint8Array> {
  const limit = Math.min(maxEntryBytes, remainingTotalBytes);
  return new Promise((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    let settled = false;

    const stream = (zipObj as unknown as {
      internalStream: (type: 'uint8array') => StreamHelperLike;
    }).internalStream('uint8array');

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      try {
        stream.pause();
      } catch {
        // ignore pause errors
      }
      reject(err);
    };

    stream
      .on('data', (chunk: Uint8Array) => {
        if (settled) return;
        total += chunk.byteLength;
        onBytes(chunk.byteLength);
        if (total > limit) {
          fail(new Error('Файл в архиве превышает допустимый размер'));
          return;
        }
        chunks.push(chunk);
      })
      .on('error', (err: unknown) => {
        fail(err instanceof Error ? err : new Error('Ошибка распаковки записи ZIP'));
      })
      .on('end', () => {
        if (settled) return;
        settled = true;
        const out = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
          out.set(c, offset);
          offset += c.byteLength;
        }
        resolve(out);
      })
      .resume();
  });
}

function getCompressedSize(entry: JSZip.JSZipObject): number {
  const raw = entry as unknown as {
    _data?: { compressedSize?: number };
  };
  return typeof raw._data?.compressedSize === 'number' ? raw._data.compressedSize : 0;
}

/**
 * Безопасно импортирует пачку пользовательских `.svg` и/или `.zip`-архивов
 * с жёсткими лимитами на объём, количество записей и коэффициент сжатия.
 */
export async function importCustomSvgFiles(
  files: ReadonlyArray<File>,
  onProgress?: (current: number, total: number) => void
): Promise<CustomImportReport> {
  const toSave: CustomCatalogSaveInput[] = [];
  const skipped: CustomImportSkipped[] = [];
  const seenNames = new Set<string>();
  const decoder = new TextDecoder('utf-8', { fatal: false });

  let unpackedTotalBytes = 0;
  let processedFiles = 0;
  let totalCandidates = 0;
  let lastYield = Date.now();

  const maybeYield = async () => {
    if (Date.now() - lastYield >= 10) {
      await yieldToUi();
      lastYield = Date.now();
    }
  };

  const processSvgText = (fileName: string, svgText: string) => {
    if (toSave.length >= CUSTOM_IMPORT_LIMITS.maxFilesPerBatch) {
      skipped.push({
        name: fileName,
        reason: `Превышен лимит пачки (${CUSTOM_IMPORT_LIMITS.maxFilesPerBatch} файлов)`,
      });
      return;
    }
    try {
      const data = parseSafeSvgIcon(svgText);
      toSave.push({
        name: cleanDisplayName(fileName),
        fileName,
        data,
        tone: data.tone,
      });
    } catch (err) {
      skipped.push({
        name: fileName,
        reason: err instanceof Error ? err.message : 'Не удалось разобрать SVG',
      });
    }
  };

  for (const file of files) {
    const lower = file.name.toLowerCase();

    if (lower.endsWith('.zip')) {
      if (file.size > CUSTOM_IMPORT_LIMITS.maxZipBytes) {
        totalCandidates += 1;
        skipped.push({
          name: file.name,
          reason: `ZIP превышает ${Math.round(CUSTOM_IMPORT_LIMITS.maxZipBytes / (1024 * 1024))} МБ`,
        });
        continue;
      }

      let zip: JSZip;
      try {
        const buf = await file.arrayBuffer();
        zip = await JSZip.loadAsync(buf);
      } catch {
        totalCandidates += 1;
        skipped.push({ name: file.name, reason: 'Не удалось открыть ZIP-архив' });
        continue;
      }

      const allEntries = Object.values(zip.files);
      if (allEntries.length > CUSTOM_IMPORT_LIMITS.maxZipEntries) {
        totalCandidates += 1;
        skipped.push({
          name: file.name,
          reason: `В архиве слишком много записей (лимит ${CUSTOM_IMPORT_LIMITS.maxZipEntries})`,
        });
        continue;
      }

      const zipCompressedTotal = Math.max(1, file.size);
      let archiveUnpackedBytes = 0;
      const seenInZip = new Set<string>();

      for (const entry of allEntries) {
        if (entry.dir) continue;
        const originalName =
          (entry as unknown as { unsafeOriginalName?: string }).unsafeOriginalName ?? entry.name;
        const entryName = originalName;
        const entryLower = entryName.toLowerCase();
        if (entryName.startsWith('__MACOSX/') || entryName.split(/[\\/]/).pop()?.startsWith('.')) {
          continue;
        }
        if (isUnsafeZipPath(originalName) || isUnsafeZipPath(entry.name)) {
          totalCandidates += 1;
          skipped.push({ name: originalName, reason: 'Небезопасный путь в архиве' });
          continue;
        }
        if (entryLower.endsWith('.zip')) {
          totalCandidates += 1;
          skipped.push({ name: entryName, reason: 'Вложенные архивы не поддерживаются' });
          continue;
        }
        if (!entryLower.endsWith('.svg')) continue;

        totalCandidates += 1;
        const normKey = entryName.toLowerCase();
        if (seenInZip.has(normKey) || seenNames.has(normKey)) {
          skipped.push({ name: entryName, reason: 'Дубликат имени в архиве' });
          continue;
        }
        seenInZip.add(normKey);
        seenNames.add(normKey);

        if (unpackedTotalBytes >= CUSTOM_IMPORT_LIMITS.maxUnpackedTotalBytes) {
          skipped.push({ name: entryName, reason: 'Превышен общий лимит распаковки (16 МБ)' });
          break;
        }

        try {
          const remaining = CUSTOM_IMPORT_LIMITS.maxUnpackedTotalBytes - unpackedTotalBytes;
          const bytes = await readZipEntryBounded(
            entry,
            SAFE_SVG_LIMITS.maxBytes,
            remaining,
            (delta) => {
              // Считаем каждый реально полученный байт, даже если запись затем отклонится
              unpackedTotalBytes += delta;
              archiveUnpackedBytes += delta;
            }
          );
          const comp = Math.max(1, getCompressedSize(entry));
          if (bytes.byteLength > 4096 && bytes.byteLength / comp > CUSTOM_IMPORT_LIMITS.maxCompressionRatio) {
            skipped.push({ name: entryName, reason: 'Слишком высокая степень сжатия (защита от zip-бомбы)' });
            continue;
          }
          if (
            archiveUnpackedBytes / zipCompressedTotal > CUSTOM_IMPORT_LIMITS.maxCompressionRatio &&
            archiveUnpackedBytes > 64 * 1024
          ) {
            skipped.push({ name: entryName, reason: 'Превышен общий коэффициент сжатия архива' });
            break;
          }
          processSvgText(entryName, decoder.decode(bytes));
        } catch (err) {
          skipped.push({
            name: entryName,
            reason: err instanceof Error ? err.message : 'Ошибка чтения записи ZIP',
          });
        }

        processedFiles += 1;
        onProgress?.(processedFiles, totalCandidates);
        await maybeYield();
      }
      continue;
    }

    if (lower.endsWith('.svg')) {
      totalCandidates += 1;
      if (file.size > SAFE_SVG_LIMITS.maxBytes) {
        skipped.push({
          name: file.name,
          reason: `SVG превышает ${Math.round(SAFE_SVG_LIMITS.maxBytes / 1024)} КБ`,
        });
        continue;
      }
      unpackedTotalBytes += file.size;
      if (unpackedTotalBytes > CUSTOM_IMPORT_LIMITS.maxUnpackedTotalBytes) {
        skipped.push({ name: file.name, reason: 'Превышен общий лимит пачки (16 МБ)' });
        continue;
      }
      try {
        const text = await file.text();
        processSvgText(file.name, text);
      } catch {
        skipped.push({ name: file.name, reason: 'Не удалось прочитать файл' });
      }
      processedFiles += 1;
      onProgress?.(processedFiles, totalCandidates);
      await maybeYield();
      continue;
    }

    totalCandidates += 1;
    skipped.push({ name: file.name, reason: 'Поддерживаются только файлы .svg и .zip' });
  }

  let saved: CustomCatalogMeta[] = [];
  if (toSave.length > 0) {
    try {
      const res = await saveCustomCatalogItems(toSave);
      saved = res.saved;
      for (const err of res.errors) {
        skipped.push(err);
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Ошибка локального хранилища';
      for (const item of toSave) {
        skipped.push({ name: item.fileName, reason });
      }
    }
  }

  return {
    added: saved.length,
    total: totalCandidates,
    saved,
    skipped,
  };
}
