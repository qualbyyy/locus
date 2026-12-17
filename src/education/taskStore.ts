import { create } from 'zustand';
import { bytesToDataUrl, inferImageMimeType } from '../core/assets';
import { loadScene, resetDocument } from '../core/commands';
import { clamp } from '../core/math';
import { useEditorStore } from '../core/store';
import type { Scene } from '../core/types';
import { useReviewStore } from './reviewStore';
import type { LocusTask, ReferencePlacement } from './taskTypes';

export const TRACING_REFERENCE_MAX_BYTES = 2 * 1024 * 1024;
export const TRACING_IMAGE_FILE_REGEX = /\.(png|jpe?g|webp)$/i;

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
  } else {
    resetDocument({
      name: task.title || 'Задание',
      width: 1080,
      height: 1080,
      dpi: 72,
      background: '#ffffff',
    });
  }
  useTaskStore.getState().openTask(task);
  return useEditorStore.getState().scene;
}

export function loadTracingReferenceFromBytes(
  name: string,
  bytes: Uint8Array
): TracingReferenceState {
  if (!TRACING_IMAGE_FILE_REGEX.test(name)) {
    throw new Error('Для кальки поддерживаются только изображения PNG, JPG и WebP');
  }
  if (bytes.byteLength === 0) {
    throw new Error('Файл эталона пустой');
  }
  if (bytes.byteLength > TRACING_REFERENCE_MAX_BYTES) {
    throw new Error('Файл эталона слишком большой (максимум 2 МБ)');
  }
  const mime = inferImageMimeType(name, bytes);
  if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp') {
    throw new Error('Для кальки поддерживаются только изображения PNG, JPG и WebP');
  }
  const dataUrl = bytesToDataUrl(bytes, mime);
  useTaskStore.getState().setTracingReference({
    dataUrl,
    name,
    visible: true,
  });
  return useTaskStore.getState().tracingReference!;
}
