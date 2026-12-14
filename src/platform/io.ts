import type { DragDropEvent } from '@tauri-apps/api/webview';

export interface FileFilter {
  name: string;
  extensions: string[];
}

export interface OpenedFile {
  name: string;
  path?: string;
  bytes: Uint8Array;
}

export interface SaveFileOptions {
  defaultName: string;
  filters?: FileFilter[];
  currentPath?: string;
}

export const IS_WEB_DEMO: boolean = import.meta.env.VITE_WEB_DEMO === 'true';

export function isTauri(): boolean {
  if (IS_WEB_DEMO) return false;
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function httpFetch(
  input: string | URL | Request,
  init?: RequestInit
): Promise<Response> {
  if (isTauri()) {
    const { fetch: tauriFetch } = await import('@tauri-apps/plugin-http');
    return tauriFetch(input, init);
  }
  return globalThis.fetch(input, init);
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!/^(https?:\/\/|mailto:)/i.test(url)) {
    throw new Error('Поддерживаются только ссылки http, https и mailto');
  }
  if (isTauri()) {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(url);
    return;
  }
  globalThis.open(url, '_blank', 'noopener,noreferrer');
}

export async function readFileBytes(path: string): Promise<Uint8Array> {
  if (!isTauri()) {
    throw new Error('Чтение локальных путей доступно только в приложении Locus');
  }
  const { readFile } = await import('@tauri-apps/plugin-fs');
  return readFile(path);
}

export async function pickOpenFile(options?: {
  title?: string;
  filters?: FileFilter[];
}): Promise<OpenedFile | null> {
  if (isTauri()) {
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const selected = await open({
        title: options?.title,
        multiple: false,
        directory: false,
        filters: options?.filters,
      });
      if (typeof selected !== 'string') {
        return null;
      }
      const bytes = await readFileBytes(selected);
      const name = selected.split(/[\\/]/).pop() || 'file';
      return { name, path: selected, bytes };
    } catch (err) {
      console.warn(
        'Locus: не удалось прочитать файл через fs, пробуем file input',
        err
      );
      return pickOpenFileViaInput(options);
    }
  }

  return pickOpenFileViaInput(options);
}

async function pickOpenFileViaInput(options?: {
  title?: string;
  filters?: FileFilter[];
}): Promise<OpenedFile | null> {
  if (typeof document === 'undefined') {
    return null;
  }

  return new Promise<OpenedFile | null>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (options?.filters?.length) {
      input.accept = options.filters
        .flatMap((filter) => filter.extensions.map((ext) => `.${ext}`))
        .join(',');
    }

    let settled = false;
    let cancelTimer: number | null = null;
    const finish = (value: OpenedFile | null) => {
      if (settled) return;
      settled = true;
      if (cancelTimer !== null) {
        window.clearTimeout(cancelTimer);
        cancelTimer = null;
      }
      window.removeEventListener('focus', handleFocusBack);
      input.removeEventListener('cancel', handleCancel);
      resolve(value);
    };

    const handleCancel = () => finish(null);

    const handleFocusBack = () => {
      cancelTimer = window.setTimeout(() => {
        if (!settled && !input.files?.length) {
          finish(null);
        }
      }, 1500);
    };

    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        finish(null);
        return;
      }
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        finish({ name: file.name, bytes });
      } catch {
        finish(null);
      }
    };

    input.addEventListener('cancel', handleCancel, { once: true });
    window.addEventListener('focus', handleFocusBack, { once: true });
    input.click();
  });
}

export async function pickOpenFiles(options?: {
  title?: string;
  filters?: FileFilter[];
}): Promise<OpenedFile[]> {
  if (isTauri()) {
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const selected = await open({
        title: options?.title,
        multiple: true,
        directory: false,
        filters: options?.filters,
      });
      const paths = Array.isArray(selected)
        ? selected.filter((p): p is string => typeof p === 'string')
        : typeof selected === 'string'
          ? [selected]
          : [];
      if (paths.length === 0) return [];
      const out: OpenedFile[] = [];
      for (const p of paths) {
        const bytes = await readFileBytes(p);
        const name = p.split(/[\\/]/).pop() || 'file';
        out.push({ name, path: p, bytes });
      }
      return out;
    } catch (err) {
      console.warn(
        'Locus: не удалось прочитать файлы через fs, пробуем file input',
        err
      );
      return pickOpenFilesViaInput(options);
    }
  }
  return pickOpenFilesViaInput(options);
}

async function pickOpenFilesViaInput(options?: {
  title?: string;
  filters?: FileFilter[];
}): Promise<OpenedFile[]> {
  if (typeof document === 'undefined') {
    return [];
  }
  return new Promise<OpenedFile[]>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    if (options?.filters?.length) {
      input.accept = options.filters
        .flatMap((filter) => filter.extensions.map((ext) => `.${ext}`))
        .join(',');
    }

    let settled = false;
    let cancelTimer: number | null = null;
    const finish = (value: OpenedFile[]) => {
      if (settled) return;
      settled = true;
      if (cancelTimer !== null) {
        window.clearTimeout(cancelTimer);
        cancelTimer = null;
      }
      window.removeEventListener('focus', handleFocusBack);
      input.removeEventListener('cancel', handleCancel);
      resolve(value);
    };

    const handleCancel = () => finish([]);
    const handleFocusBack = () => {
      cancelTimer = window.setTimeout(() => {
        if (!settled && !input.files?.length) {
          finish([]);
        }
      }, 1500);
    };

    input.onchange = async () => {
      const fileList = Array.from(input.files ?? []);
      if (fileList.length === 0) {
        finish([]);
        return;
      }
      try {
        const out = await Promise.all(
          fileList.map(async (file) => ({
            name: file.name,
            bytes: new Uint8Array(await file.arrayBuffer()),
          }))
        );
        finish(out);
      } catch {
        finish([]);
      }
    };

    input.addEventListener('cancel', handleCancel, { once: true });
    window.addEventListener('focus', handleFocusBack, { once: true });
    input.click();
  });
}

export async function saveFileBytes(
  data: Uint8Array,
  options: SaveFileOptions
): Promise<string | null> {
  if (isTauri()) {
    let targetPath = options.currentPath;
    if (!targetPath) {
      const { save } = await import('@tauri-apps/plugin-dialog');
      const selected = await save({
        defaultPath: options.defaultName,
        filters: options.filters,
      });
      if (!selected) {
        return null;
      }
      targetPath = selected;
    }
    const { writeFile } = await import('@tauri-apps/plugin-fs');
    await writeFile(targetPath, data);
    return targetPath;
  }

  if (typeof document !== 'undefined') {
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    const blob = new Blob([copy.buffer]);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = options.defaultName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return options.defaultName;
}

const MEMORY_CONFIG_FALLBACK = new Map<string, string>();
const MEMORY_BYTES_FALLBACK = new Map<string, Uint8Array>();

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 8192;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function readAppConfigBytes(relPath: string): Promise<Uint8Array | null> {
  if (isTauri()) {
    const { BaseDirectory, exists, readFile } = await import('@tauri-apps/plugin-fs');
    const found = await exists(relPath, { baseDir: BaseDirectory.AppConfig });
    if (!found) return null;
    return readFile(relPath, { baseDir: BaseDirectory.AppConfig });
  }

  if (typeof localStorage !== 'undefined') {
    const raw = localStorage.getItem(`locus-bytes:${relPath}`);
    return raw ? base64ToBytes(raw) : null;
  }
  return MEMORY_BYTES_FALLBACK.get(relPath) ?? null;
}

async function ensureAppConfigDir(relPath: string): Promise<void> {
  const { BaseDirectory, mkdir } = await import('@tauri-apps/plugin-fs');
  const parts = relPath.split('/').filter(Boolean);
  const dir = parts.length > 1 ? parts.slice(0, -1).join('/') : '';
  await mkdir(dir, { baseDir: BaseDirectory.AppConfig, recursive: true });
}

export async function writeAppConfigBytes(
  relPath: string,
  data: Uint8Array
): Promise<void> {
  if (isTauri()) {
    const { BaseDirectory, writeFile } = await import('@tauri-apps/plugin-fs');
    await ensureAppConfigDir(relPath);
    await writeFile(relPath, data, { baseDir: BaseDirectory.AppConfig });
    return;
  }

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(`locus-bytes:${relPath}`, bytesToBase64(data));
      return;
    } catch {
      // Fallback to memory cache on QuotaExceededError
    }
  }
  MEMORY_BYTES_FALLBACK.set(relPath, data);
}

interface PortableReadResult {
  active: boolean;
  content: string | null;
}

export async function readAppConfigText(relPath: string): Promise<string | null> {
  if (isTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const portable = await invoke<PortableReadResult>('read_portable_config', { relPath });
      if (portable.active) {
        return portable.content;
      }
    } catch {
      // Переход к AppConfig при недоступности портативного хранилища
    }
    const { BaseDirectory, exists, readTextFile } = await import('@tauri-apps/plugin-fs');
    const found = await exists(relPath, { baseDir: BaseDirectory.AppConfig });
    if (!found) {
      return null;
    }
    return readTextFile(relPath, { baseDir: BaseDirectory.AppConfig });
  }

  if (typeof localStorage !== 'undefined') {
    return localStorage.getItem(`locus:${relPath}`);
  }
  return MEMORY_CONFIG_FALLBACK.get(relPath) ?? null;
}

export async function writeAppConfigText(
  relPath: string,
  content: string
): Promise<void> {
  if (isTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const writtenPortable = await invoke<boolean>('write_portable_config', {
        relPath,
        content,
      });
      if (writtenPortable) {
        return;
      }
    } catch {
      // Переход к AppConfig
    }
    const { BaseDirectory, writeTextFile } = await import('@tauri-apps/plugin-fs');
    await ensureAppConfigDir(relPath);
    await writeTextFile(relPath, content, { baseDir: BaseDirectory.AppConfig });
    return;
  }

  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(`locus:${relPath}`, content);
      return;
    } catch {
      // Fallback to memory cache on QuotaExceededError
    }
  }
  MEMORY_CONFIG_FALLBACK.set(relPath, content);
}

export async function removeAppConfigFile(relPath: string): Promise<void> {
  if (isTauri()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const removedPortable = await invoke<boolean>('remove_portable_config', {
        relPath,
      });
      if (removedPortable) {
        return;
      }
    } catch {
      // Переход к AppConfig
    }
    const { BaseDirectory, remove } = await import('@tauri-apps/plugin-fs');
    await remove(relPath, { baseDir: BaseDirectory.AppConfig }).catch(() => {});
    return;
  }

  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(`locus:${relPath}`);
    return;
  }
  MEMORY_CONFIG_FALLBACK.delete(relPath);
}

export async function readSystemClipboardFiles(): Promise<string[]> {
  if (!isTauri()) {
    return [];
  }
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const paths = await invoke<string[]>('read_system_clipboard_files');
    return Array.isArray(paths)
      ? paths.filter((p): p is string => typeof p === 'string' && p.length > 0)
      : [];
  } catch {
    return [];
  }
}

export async function readSystemClipboardText(): Promise<string | null> {
  if (!isTauri()) {
    return null;
  }
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const text = await invoke<string | null>('read_system_clipboard_text');
    return typeof text === 'string' && text.length > 0 ? text : null;
  } catch {
    return null;
  }
}

export async function writeSystemClipboardText(text: string): Promise<boolean> {
  if (!isTauri()) {
    return false;
  }
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return Boolean(await invoke<boolean>('write_system_clipboard_text', { text }));
  } catch {
    return false;
  }
}

export interface SystemClipboardImage {
  mimeType: string;
  bytes: Uint8Array;
}

export async function readSystemClipboardImage(): Promise<SystemClipboardImage | null> {
  if (!isTauri()) {
    return null;
  }
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const payload = await invoke<{
      mime_type: string;
      bytes: number[];
    } | null>('read_system_clipboard_image');
    if (!payload || !Array.isArray(payload.bytes) || payload.bytes.length === 0) {
      return null;
    }
    return {
      mimeType: payload.mime_type || 'image/png',
      bytes: new Uint8Array(payload.bytes),
    };
  } catch {
    return null;
  }
}

export async function takeLaunchFile(): Promise<OpenedFile | null> {
  if (!isTauri()) {
    return null;
  }
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const payload = await invoke<{
      name: string;
      path: string;
      bytes: number[];
    } | null>('take_launch_file');
    if (!payload) return null;
    return {
      name: payload.name,
      path: payload.path,
      bytes: new Uint8Array(payload.bytes),
    };
  } catch {
    return null;
  }
}

export interface FileDropPosition {
  x: number;
  y: number;
}

function toCssDropPosition(pos?: { x: number; y: number }): FileDropPosition | undefined {
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) {
    return undefined;
  }
  const dpr =
    typeof window !== 'undefined' && window.devicePixelRatio > 0
      ? window.devicePixelRatio
      : 1;
  return { x: pos.x / dpr, y: pos.y / dpr };
}

export async function subscribeFileDrop(
  onDrop: (paths: string[], position?: FileDropPosition) => void,
  onHoverChange?: (hovering: boolean, position?: FileDropPosition) => void
): Promise<() => void> {
  if (!isTauri()) {
    return () => {};
  }

  const { getCurrentWebview } = await import('@tauri-apps/api/webview');
  const unlisten = await getCurrentWebview().onDragDropEvent(
    (event: { payload: DragDropEvent }) => {
      const payload = event.payload;
      if (payload.type === 'enter' || payload.type === 'over') {
        onHoverChange?.(true, toCssDropPosition(payload.position));
      } else if (payload.type === 'leave') {
        onHoverChange?.(false, undefined);
      } else if (payload.type === 'drop') {
        onHoverChange?.(false, undefined);
        if (payload.paths.length > 0) {
          onDrop(payload.paths, toCssDropPosition(payload.position));
        }
      }
    }
  );
  return unlisten;
}
