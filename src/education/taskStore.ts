import { create } from 'zustand';
import { loadScene } from '../core/commands';
import { useEditorStore } from '../core/store';
import type { Scene } from '../core/types';
import type { LocusTask } from './taskTypes';

interface TaskState {
  activeTask: LocusTask | null;
  isPanelOpen: boolean;
  manualCheckedIds: string[];
  studentName: string;
  studentGroup: string;
  openTask: (task: LocusTask) => void;
  closeTask: () => void;
  setPanelOpen: (open: boolean) => void;
  toggleManualCriterion: (criterionId: string) => void;
  setStudentInfo: (patch: { name?: string; group?: string }) => void;
}

export const useTaskStore = create<TaskState>((set) => ({
  activeTask: null,
  isPanelOpen: false,
  manualCheckedIds: [],
  studentName: '',
  studentGroup: '',

  openTask: (task) =>
    set({
      activeTask: task,
      isPanelOpen: true,
      manualCheckedIds: [],
    }),

  closeTask: () =>
    set({
      activeTask: null,
      isPanelOpen: false,
      manualCheckedIds: [],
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
}));

export function activateLoadedTask(task: LocusTask): Scene {
  if (task.starterScene) {
    loadScene(structuredClone(task.starterScene));
  }
  useTaskStore.getState().openTask(task);
  return useEditorStore.getState().scene;
}
