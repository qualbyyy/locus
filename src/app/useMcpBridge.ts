import { useEffect } from 'react';
import {
  isAiDisabled,
  isClassroomModeActive,
  useRuntimePolicyStore,
} from '../core/runtimePolicy';
import { useSettingsStore } from '../core/settings';
import { IS_WEB_DEMO, isTauri } from '../platform/io';

interface BridgeRequestPayload {
  id: string;
  method: string;
  params: unknown;
}

/**
 * Подключает живой локальный MCP-мост в десктопном окне Locus.
 * В веб-демо (VITE_WEB_DEMO) вырезается плагином Vite; в classroom_mode неактивен.
 */
export function useMcpBridge(): void {
  useEffect(() => {
    if (IS_WEB_DEMO || !isTauri()) return;

    let disposed = false;
    let unlisten: (() => void) | null = null;

    void (async () => {
      try {
        const [{ listen }, { invoke }] = await Promise.all([
          import('@tauri-apps/api/event'),
          import('@tauri-apps/api/core'),
        ]);
        if (disposed) return;

        let queue: Promise<void> = Promise.resolve();

        const handleRequest = async (payload: BridgeRequestPayload): Promise<void> => {
          const policy = useRuntimePolicyStore.getState().policy;
          const settings = useSettingsStore.getState().settings;
          if (
            isClassroomModeActive(policy) ||
            isAiDisabled(policy, settings.hideAi, settings.aiLockHash)
          ) {
            await invoke('mcp_bridge_reply', {
              id: payload.id,
              result: null,
              error: 'MCP-мост отключён в режиме практикума',
            }).catch(() => {});
            return;
          }

          try {
            const { dispatchMcpMethod } = await import('../mcp/bridgeDispatch');
            const result = await dispatchMcpMethod(payload.method, payload.params);
            await invoke('mcp_bridge_reply', {
              id: payload.id,
              result,
              error: null,
            });
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            await invoke('mcp_bridge_reply', {
              id: payload.id,
              result: null,
              error: message,
            }).catch(() => {});
          }
        };

        const stop = await listen<BridgeRequestPayload>('locus://mcp-request', (event) => {
          const payload = event.payload;
          if (!payload || typeof payload.id !== 'string') return;
          queue = queue.then(() => handleRequest(payload)).catch(() => {});
        });

        if (disposed) {
          stop();
        } else {
          unlisten = stop;
        }
      } catch {
        // Вне Tauri WebView или при завершении окна слушатель не нужен.
      }
    })();

    return () => {
      disposed = true;
      if (unlisten) {
        unlisten();
        unlisten = null;
      }
    };
  }, []);
}
