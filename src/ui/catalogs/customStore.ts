import { isTauri } from '../../platform/io';
import type { SafeSvgIconData, SvgTone } from './safeSvgParser';

export interface CustomCatalogMeta {
  id: string;
  name: string;
  fileName: string;
  viewBox: { minX: number; minY: number; width: number; height: number };
  tone: SvgTone;
  byteSize: number;
  addedAt: number;
  /** Компактный слепок геометрии для быстрого превью (если <= 24 КБ, иначе грузится по требованию) */
  inlinePreview?: SafeSvgIconData;
}

export interface CustomCatalogSaveInput {
  name: string;
  fileName: string;
  data: SafeSvgIconData;
  tone: SvgTone;
}

export const CUSTOM_CATALOG_MAX_ITEMS = 1000;
export const CUSTOM_CATALOG_MAX_BYTES_DESKTOP = 64 * 1024 * 1024;
export const CUSTOM_CATALOG_MAX_BYTES_WEB = 32 * 1024 * 1024;

const TAURI_DIR = 'custom-catalog';
const TAURI_INDEX_PATH = `${TAURI_DIR}/index.json`;
const TAURI_ITEMS_DIR = `${TAURI_DIR}/items`;

const IDB_NAME = 'locus-custom-catalog';
const IDB_VERSION = 1;
const IDB_STORE_INDEX = 'index';
const IDB_STORE_ITEMS = 'items';

const geometryCache = new Map<string, SafeSvgIconData>();
const MAX_GEO_CACHE = 128;

function setCachedGeo(id: string, data: SafeSvgIconData): void {
  if (geometryCache.size >= MAX_GEO_CACHE) {
    const oldest = geometryCache.keys().next().value;
    if (oldest !== undefined) geometryCache.delete(oldest);
  }
  geometryCache.set(id, data);
}

function getMaxLibraryBytes(): number {
  return isTauri() ? CUSTOM_CATALOG_MAX_BYTES_DESKTOP : CUSTOM_CATALOG_MAX_BYTES_WEB;
}

function createItemId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `c_${Date.now().toString(36)}_${rand}`;
}

function getItemPath(id: string): string {
  if (!/^[a-z0-9_-]+$/i.test(id)) {
    throw new Error('Некорректный идентификатор файла');
  }
  return `${TAURI_ITEMS_DIR}/${id}.json`;
}

// ─── IndexedDB (браузер и веб-демо) ───────────────────────────────────────────

let idbPromise: Promise<IDBDatabase> | null = null;

function openIdb(): Promise<IDBDatabase> {
  if (idbPromise) return idbPromise;
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('Локальное хранилище IndexedDB недоступно'));
  }
  idbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE_INDEX)) {
        db.createObjectStore(IDB_STORE_INDEX, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(IDB_STORE_ITEMS)) {
        db.createObjectStore(IDB_STORE_ITEMS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      idbPromise = null;
      reject(req.error ?? new Error('Не удалось открыть IndexedDB'));
    };
  });
  return idbPromise;
}

async function idbListIndex(): Promise<CustomCatalogMeta[]> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE_INDEX, 'readonly');
    const req = tx.objectStore(IDB_STORE_INDEX).getAll();
    req.onsuccess = () => {
      const list = Array.isArray(req.result) ? (req.result as CustomCatalogMeta[]) : [];
      list.sort((a, b) => b.addedAt - a.addedAt);
      resolve(list);
    };
    req.onerror = () => reject(req.error ?? new Error('Ошибка чтения библиотеки'));
  });
}

async function idbGetItem(id: string): Promise<SafeSvgIconData | null> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE_ITEMS, 'readonly');
    const req = tx.objectStore(IDB_STORE_ITEMS).get(id);
    req.onsuccess = () => {
      const row = req.result as { id: string; data: SafeSvgIconData } | undefined;
      resolve(row?.data ?? null);
    };
    req.onerror = () => reject(req.error ?? new Error('Ошибка чтения иконки'));
  });
}

function mapIdbTxError(err: DOMException | null, fallback: string): Error {
  if (err && (err.name === 'QuotaExceededError' || /quota/i.test(err.message))) {
    return new Error('Недостаточно места в локальном хранилище браузера');
  }
  return err ?? new Error(fallback);
}

async function idbPutItem(meta: CustomCatalogMeta, data: SafeSvgIconData): Promise<void> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err: DOMException | null) => {
      if (settled) return;
      settled = true;
      reject(mapIdbTxError(err, 'Не удалось сохранить иконку'));
    };
    const tx = db.transaction([IDB_STORE_INDEX, IDB_STORE_ITEMS], 'readwrite');
    tx.objectStore(IDB_STORE_INDEX).put(meta);
    tx.objectStore(IDB_STORE_ITEMS).put({ id: meta.id, data });
    tx.oncomplete = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    tx.onerror = () => fail(tx.error);
    tx.onabort = () => fail(tx.error);
  });
}

async function idbDeleteItem(id: string): Promise<void> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err: DOMException | null) => {
      if (settled) return;
      settled = true;
      reject(mapIdbTxError(err, 'Не удалось удалить иконку'));
    };
    const tx = db.transaction([IDB_STORE_INDEX, IDB_STORE_ITEMS], 'readwrite');
    tx.objectStore(IDB_STORE_INDEX).delete(id);
    tx.objectStore(IDB_STORE_ITEMS).delete(id);
    tx.oncomplete = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    tx.onerror = () => fail(tx.error);
    tx.onabort = () => fail(tx.error);
  });
}

async function idbClearAll(): Promise<void> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err: DOMException | null) => {
      if (settled) return;
      settled = true;
      reject(mapIdbTxError(err, 'Не удалось очистить библиотеку'));
    };
    const tx = db.transaction([IDB_STORE_INDEX, IDB_STORE_ITEMS], 'readwrite');
    tx.objectStore(IDB_STORE_INDEX).clear();
    tx.objectStore(IDB_STORE_ITEMS).clear();
    tx.oncomplete = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    tx.onerror = () => fail(tx.error);
    tx.onabort = () => fail(tx.error);
  });
}

// ─── Tauri FS (десктоп, $APPCONFIG/custom-catalog) ───────────────────────────

async function tauriReadIndex(): Promise<CustomCatalogMeta[]> {
  const { BaseDirectory, exists, readTextFile } = await import('@tauri-apps/plugin-fs');
  const found = await exists(TAURI_INDEX_PATH, { baseDir: BaseDirectory.AppConfig });
  if (!found) return [];
  const raw = await readTextFile(TAURI_INDEX_PATH, { baseDir: BaseDirectory.AppConfig });
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) return [];
  return (parsed as CustomCatalogMeta[]).sort((a, b) => b.addedAt - a.addedAt);
}

async function tauriWriteIndex(list: CustomCatalogMeta[]): Promise<void> {
  const { BaseDirectory, mkdir, writeTextFile } = await import('@tauri-apps/plugin-fs');
  await mkdir(TAURI_DIR, { baseDir: BaseDirectory.AppConfig, recursive: true });
  await writeTextFile(TAURI_INDEX_PATH, JSON.stringify(list), {
    baseDir: BaseDirectory.AppConfig,
  });
}

async function tauriWriteItem(id: string, data: SafeSvgIconData): Promise<void> {
  const { BaseDirectory, mkdir, writeTextFile } = await import('@tauri-apps/plugin-fs');
  await mkdir(TAURI_ITEMS_DIR, { baseDir: BaseDirectory.AppConfig, recursive: true });
  await writeTextFile(getItemPath(id), JSON.stringify(data), {
    baseDir: BaseDirectory.AppConfig,
  });
}

async function tauriReadItem(id: string): Promise<SafeSvgIconData | null> {
  const { BaseDirectory, exists, readTextFile } = await import('@tauri-apps/plugin-fs');
  const path = getItemPath(id);
  const found = await exists(path, { baseDir: BaseDirectory.AppConfig });
  if (!found) return null;
  const raw = await readTextFile(path, { baseDir: BaseDirectory.AppConfig });
  return JSON.parse(raw) as SafeSvgIconData;
}

async function tauriRemoveItemFile(id: string): Promise<void> {
  const { BaseDirectory, exists, remove, writeTextFile } = await import('@tauri-apps/plugin-fs');
  const path = getItemPath(id);
  const found = await exists(path, { baseDir: BaseDirectory.AppConfig });
  if (!found) return;
  try {
    await remove(path, { baseDir: BaseDirectory.AppConfig });
  } catch {
    // Если старая сборка не имеет fs:allow-remove, освобождаем место пустым файлом
    await writeTextFile(path, '', { baseDir: BaseDirectory.AppConfig }).catch(() => {});
  }
}

// ─── Публичный интерфейс ─────────────────────────────────────────────────────

export async function listCustomCatalog(): Promise<CustomCatalogMeta[]> {
  if (isTauri()) {
    return tauriReadIndex();
  }
  return idbListIndex();
}

export async function getCustomCatalogGeometry(id: string): Promise<SafeSvgIconData | null> {
  const cached = geometryCache.get(id);
  if (cached) return cached;
  const data = isTauri() ? await tauriReadItem(id) : await idbGetItem(id);
  if (data) setCachedGeo(id, data);
  return data;
}

// Простая очередь-мьютекс: исключает гонки параллельных import/delete/clear над index.json
let storeQueue: Promise<unknown> = Promise.resolve();

function enqueueStoreOp<T>(fn: () => Promise<T>): Promise<T> {
  const next = storeQueue.then(fn, fn);
  storeQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

export async function saveCustomCatalogItems(
  inputs: ReadonlyArray<CustomCatalogSaveInput>
): Promise<{ saved: CustomCatalogMeta[]; errors: Array<{ name: string; reason: string }> }> {
  return enqueueStoreOp(async () => {
    const existing = await listCustomCatalog();
    let totalBytes = existing.reduce((sum, item) => sum + (item.byteSize || 0), 0);
    let totalCount = existing.length;
    const maxBytes = getMaxLibraryBytes();
    const encoder = new TextEncoder();

    const saved: CustomCatalogMeta[] = [];
    const errors: Array<{ name: string; reason: string }> = [];
    const nextIndex = [...existing];
    const writtenIds: string[] = [];

    for (const input of inputs) {
      if (totalCount >= CUSTOM_CATALOG_MAX_ITEMS) {
        errors.push({
          name: input.fileName,
          reason: `Достигнут лимит библиотеки (${CUSTOM_CATALOG_MAX_ITEMS} файлов)`,
        });
        continue;
      }

      const dataBytes = encoder.encode(JSON.stringify(input.data)).byteLength;
      const inlinePreview = dataBytes <= 24 * 1024 ? input.data : undefined;
      const meta: CustomCatalogMeta = {
        id: createItemId(),
        name: input.name,
        fileName: input.fileName,
        viewBox: input.data.viewBox,
        tone: input.tone,
        byteSize: 0,
        addedAt: Date.now() + saved.length,
        inlinePreview,
      };
      // Учитываем полный сериализованный объём (файл геометрии + метаданные с inlinePreview)
      const metaBytes = encoder.encode(JSON.stringify(meta)).byteLength;
      const byteSize = dataBytes + metaBytes;
      meta.byteSize = byteSize;

      if (totalBytes + byteSize > maxBytes) {
        const mb = Math.round(maxBytes / (1024 * 1024));
        errors.push({
          name: input.fileName,
          reason: `Превышен лимит локальной библиотеки (${mb} МБ)`,
        });
        continue;
      }

      try {
        if (isTauri()) {
          await tauriWriteItem(meta.id, input.data);
          writtenIds.push(meta.id);
          nextIndex.unshift(meta);
        } else {
          await idbPutItem(meta, input.data);
        }
        setCachedGeo(meta.id, input.data);
        saved.push(meta);
        totalBytes += byteSize;
        totalCount += 1;
      } catch (err) {
        errors.push({
          name: input.fileName,
          reason: err instanceof Error ? err.message : 'Ошибка сохранения',
        });
      }
    }

    if (isTauri() && saved.length > 0) {
      try {
        await tauriWriteIndex(nextIndex);
      } catch (err) {
        // Откатываем незарегистрированные файлы при сбое записи индекса
        for (const id of writtenIds) {
          geometryCache.delete(id);
          await tauriRemoveItemFile(id).catch(() => {});
        }
        throw err;
      }
    }

    return { saved, errors };
  });
}

export async function deleteCustomCatalogItem(id: string): Promise<void> {
  return enqueueStoreOp(async () => {
    geometryCache.delete(id);
    if (isTauri()) {
      const existing = await tauriReadIndex();
      const next = existing.filter((item) => item.id !== id);
      await tauriWriteIndex(next);
      await tauriRemoveItemFile(id);
      return;
    }
    await idbDeleteItem(id);
  });
}

export async function clearCustomCatalog(): Promise<void> {
  return enqueueStoreOp(async () => {
    geometryCache.clear();
    if (isTauri()) {
      const existing = await tauriReadIndex();
      await tauriWriteIndex([]);
      for (const item of existing) {
        await tauriRemoveItemFile(item.id);
      }
      return;
    }
    await idbClearAll();
  });
}
