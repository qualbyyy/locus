import { create } from 'zustand';
import { isTauri } from '../platform/io';

export interface RuntimePolicy {
  classroomMode: boolean;
  aiEnabled: boolean;
  portableDataDir: string | null;
  courseLabel: string | null;
}

export const DEFAULT_RUNTIME_POLICY: RuntimePolicy = {
  classroomMode: false,
  aiEnabled: true,
  portableDataDir: null,
  courseLabel: null,
};

export function isAiDisabled(
  policy: RuntimePolicy,
  hideAiSetting: boolean,
  aiLockHash?: string | null
): boolean {
  return policy.classroomMode || !policy.aiEnabled || hideAiSetting || Boolean(aiLockHash);
}

export function isClassroomModeActive(policy: RuntimePolicy): boolean {
  return policy.classroomMode;
}

function sanitizeRuntimePolicy(raw: unknown): RuntimePolicy {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_RUNTIME_POLICY };
  }
  const obj = raw as Partial<RuntimePolicy>;
  const classroomMode = Boolean(obj.classroomMode);
  const aiEnabled =
    typeof obj.aiEnabled === 'boolean' ? obj.aiEnabled : !classroomMode;
  return {
    classroomMode,
    aiEnabled: classroomMode ? false : aiEnabled,
    portableDataDir:
      typeof obj.portableDataDir === 'string' && obj.portableDataDir.trim()
        ? obj.portableDataDir
        : null,
    courseLabel:
      typeof obj.courseLabel === 'string' && obj.courseLabel.trim()
        ? obj.courseLabel.trim()
        : null,
  };
}

interface RuntimePolicyStoreState {
  policy: RuntimePolicy;
  loaded: boolean;
  loadRuntimePolicy: () => Promise<RuntimePolicy>;
}

let inFlightPolicyLoad: Promise<RuntimePolicy> | null = null;

export const useRuntimePolicyStore = create<RuntimePolicyStoreState>((set, get) => ({
  policy: { ...DEFAULT_RUNTIME_POLICY, aiEnabled: isTauri() },
  loaded: false,

  loadRuntimePolicy: async () => {
    if (get().loaded) return get().policy;
    if (inFlightPolicyLoad) return inFlightPolicyLoad;

    inFlightPolicyLoad = (async () => {
      let next: RuntimePolicy = { ...DEFAULT_RUNTIME_POLICY, aiEnabled: isTauri() };
      if (isTauri()) {
        try {
          const { invoke } = await import('@tauri-apps/api/core');
          const raw = await invoke<unknown>('get_runtime_policy');
          next = sanitizeRuntimePolicy(raw);
        } catch {
          next = { ...DEFAULT_RUNTIME_POLICY };
        }
      } else if (typeof window !== 'undefined') {
        const params = new URLSearchParams(window.location.search);
        if (params.get('classroom') === '1') {
          next = {
            classroomMode: true,
            aiEnabled: false,
            portableDataDir: null,
            courseLabel: 'Учебный режим',
          };
        }
      }
      set({ policy: next, loaded: true });
      inFlightPolicyLoad = null;
      return next;
    })();

    return inFlightPolicyLoad;
  },
}));
