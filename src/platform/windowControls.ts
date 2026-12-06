import { isTauri } from './io';

export async function minimizeAppWindow(): Promise<void> {
  if (!isTauri()) return;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().minimize();
  } catch {
    // Игнорируем в браузерном/тестовом окружении
  }
}

export async function toggleMaximizeAppWindow(): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const win = getCurrentWindow();
    await win.toggleMaximize();
    return await win.isMaximized();
  } catch {
    return false;
  }
}

export async function isAppWindowMaximized(): Promise<boolean> {
  if (!isTauri()) return false;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    return await getCurrentWindow().isMaximized();
  } catch {
    return false;
  }
}

export async function closeAppWindow(): Promise<void> {
  if (!isTauri()) return;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().close();
  } catch {
    // Игнорируем в браузерном/тестовом окружении
  }
}

export async function subscribeWindowMaximized(
  onChange: (maximized: boolean) => void
): Promise<() => void> {
  if (!isTauri()) return () => {};
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const win = getCurrentWindow();
    onChange(await win.isMaximized());
    const unlisten = await win.onResized(async () => {
      try {
        onChange(await win.isMaximized());
      } catch {
        // ignore
      }
    });
    return unlisten;
  } catch {
    return () => {};
  }
}
