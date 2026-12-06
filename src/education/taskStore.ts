import { create } from 'zustand';
import { loadScene } from '../core/commands';
import { clamp } from '../core/math';
import { useEditorStore } from '../core/store';
import type { Scene } from '../core/types';
import { useReviewStore } from './reviewStore';
import type { LocusTask, ReferencePlacement } from './taskTypes';

export interface TracingReferenceState {
  dataUrl: string;
  name: string;
  visible: boolean;
  opacity: number; // 0.1..0.9
  placement: ReferencePlacement;
}

interface TaskState {
  activeTask: LocusTask | null;
  isPanelOpen: boolean;
  manualCheckedIds: string[];
  studentName: string;
  studentGroup: string;
  tracingReference: TracingReferenceState | null;
  openTask: (task: LocusTask) => void;
  closeTask: () => void;
  setPanelOpen: (open: boolean) => void;
  toggleManualCriterion: (criterionId: string) => void;
  setStudentInfo: (patch: { name?: string; group?: string }) => void;
  setTracingReference: (
    ref: {
      dataUrl: string;
      name?: string;
      opacity?: number;
      placement?: ReferencePlacement;
      visible?: boolean;
    } | null
  ) => void;
  updateTracingReference: (
    patch: Partial<Pick<TracingReferenceState, 'visible' | 'opacity' | 'placement'>>
  ) => void;
  clearTracingReference: () => void;
}

export const useTaskStore = create<TaskState>((set) => ({
  activeTask: null,
  isPanelOpen: false,
  manualCheckedIds: [],
  studentName: '',
  studentGroup: '',
  tracingReference: null,

  openTask: (task) =>
    set({
      activeTask: task,
      isPanelOpen: true,
      manualCheckedIds: [],
      tracingReference: task.referenceImage?.dataUrl
        ? {
            dataUrl: task.referenceImage.dataUrl,
            name: task.referenceImage.name?.trim() || 'Эталон задания',
            visible: false,
            opacity: clamp(task.referenceImage.opacity ?? 0.35, 0.1, 0.9),
            placement: task.referenceImage.placement ?? 'under',
          }
        : null,
    }),

  closeTask: () =>
    set({
      activeTask: null,
      isPanelOpen: false,
      manualCheckedIds: [],
      tracingReference: null,
    }),

  setPanelOpen: (open) => set({ isPanelOpen: open }),

  toggleManualCriterion: (criterionId) =>
    set((state) => {
      const exists = state.manualCheckedIds.includes(criterionId);
      return {
        manualCheckedIds: exists
          ? state.manualCheckedIds.filter((id) => id !== criterionId)
          : [...state.manualCheckedIds, criterionId],
      };
    }),

  setStudentInfo: (patch) =>
    set((state) => ({
      studentName: patch.name !== undefined ? patch.name : state.studentName,
      studentGroup: patch.group !== undefined ? patch.group : state.studentGroup,
    })),

  setTracingReference: (ref) =>
    set({
      tracingReference: ref
        ? {
            dataUrl: ref.dataUrl,
            name: ref.name?.trim() || 'Эталон',
            visible: ref.visible ?? false,
            opacity: clamp(ref.opacity ?? 0.35, 0.1, 0.9),
            placement: ref.placement ?? 'under',
          }
        : null,
    }),

  updateTracingReference: (patch) =>
    set((state) => {
      if (!state.tracingReference) return state;
      return {
        tracingReference: {
          ...state.tracingReference,
          ...(patch.visible !== undefined ? { visible: patch.visible } : {}),
          ...(patch.opacity !== undefined
            ? { opacity: clamp(patch.opacity, 0.1, 0.9) }
            : {}),
          ...(patch.placement !== undefined ? { placement: patch.placement } : {}),
        },
      };
    }),

  clearTracingReference: () => set({ tracingReference: null }),
}));

export function activateLoadedTask(task: LocusTask): Scene {
  useReviewStore.getState().closeReview();
  if (task.starterScene) {
    loadScene(structuredClone(task.starterScene));
  }
  useTaskStore.getState().openTask(task);
  return useEditorStore.getState().scene;
}
