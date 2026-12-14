import { create } from 'zustand';
import type {
  ReviewPinNote,
  ReviewStatus,
  SubmissionMetadata,
} from './taskTypes';

export type ReviewXrayKey = 'xrayWireframe' | 'xrayPrintZones' | 'xrayDpiBadges';

export interface ReviewBatchItem {
  id: string;
  fileName: string;
  filePath?: string;
  bytes: Uint8Array;
  submission: SubmissionMetadata;
  preflightErrors: number;
  preflightWarnings: number;
  criteriaPassed: number | null;
  criteriaTotal: number | null;
  hasUnsavedChanges?: boolean;
}

let pinFallbackCounter = 0;
function createPinId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `pin_${globalThis.crypto.randomUUID().slice(0, 8)}`;
  }
  pinFallbackCounter += 1;
  return `pin_${Date.now().toString(36)}_${pinFallbackCounter}`;
}

function mirrorSubmissionToBatch(
  batchItems: ReviewBatchItem[],
  activeBatchIndex: number,
  submission: SubmissionMetadata
): ReviewBatchItem[] {
  if (activeBatchIndex < 0 || activeBatchIndex >= batchItems.length) {
    return batchItems;
  }
  return batchItems.map((item, idx) =>
    idx === activeBatchIndex
      ? { ...item, submission, hasUnsavedChanges: true }
      : item
  );
}

interface ReviewState {
  activeSubmission: SubmissionMetadata | null;
  isPanelOpen: boolean;
  isReviewReadOnly: boolean;
  xrayWireframe: boolean;
  xrayPrintZones: boolean;
  xrayDpiBadges: boolean;
  pinMode: boolean;
  activePinId: string | null;
  isReviewDirty: boolean;
  batchItems: ReviewBatchItem[];
  activeBatchIndex: number;
  openReview: (submission: SubmissionMetadata) => void;
  openBatchReview: (items: ReviewBatchItem[], activeIndex?: number) => void;
  activateBatchIndex: (
    index: number,
    stats?: {
      preflightErrors: number;
      preflightWarnings: number;
      criteriaPassed: number | null;
      criteriaTotal: number | null;
    }
  ) => void;
  updateBatchItemBytes: (
    index: number,
    bytes: Uint8Array,
    submission: SubmissionMetadata,
    stats?: {
      preflightErrors: number;
      preflightWarnings: number;
      criteriaPassed: number | null;
      criteriaTotal: number | null;
    }
  ) => void;
  closeReview: () => void;
  setPanelOpen: (open: boolean) => void;
  setReadOnly: (readOnly: boolean) => void;
  setXrayOption: (key: ReviewXrayKey, value: boolean) => void;
  toggleXrayOption: (key: ReviewXrayKey) => void;
  setPinMode: (enabled: boolean) => void;
  setActivePinId: (id: string | null) => void;
  setReviewStatus: (status: ReviewStatus) => void;
  addReviewNote: (x: number, y: number, text?: string) => ReviewPinNote | null;
  updateReviewNote: (id: string, text: string) => void;
  deleteReviewNote: (id: string) => void;
  markReviewSaved: (updatedBytes?: Uint8Array, savedPath?: string) => void;
}

export const useReviewStore = create<ReviewState>((set, get) => ({
  activeSubmission: null,
  isPanelOpen: false,
  isReviewReadOnly: false,
  xrayWireframe: false,
  xrayPrintZones: false,
  xrayDpiBadges: false,
  pinMode: false,
  activePinId: null,
  isReviewDirty: false,
  batchItems: [],
  activeBatchIndex: -1,

  openReview: (submission) =>
    set({
      activeSubmission: submission,
      isPanelOpen: true,
      isReviewReadOnly: true,
      xrayWireframe: false,
      xrayPrintZones: false,
      xrayDpiBadges: false,
      pinMode: false,
      activePinId: null,
      isReviewDirty: false,
      batchItems: [],
      activeBatchIndex: -1,
    }),

  openBatchReview: (items, activeIndex = 0) => {
    const safeIdx =
      items.length === 0 ? -1 : Math.max(0, Math.min(items.length - 1, activeIndex));
    const current = safeIdx >= 0 ? items[safeIdx].submission : null;
    set({
      activeSubmission: current,
      isPanelOpen: Boolean(current),
      isReviewReadOnly: Boolean(current),
      xrayWireframe: false,
      xrayPrintZones: false,
      xrayDpiBadges: false,
      pinMode: false,
      activePinId: null,
      isReviewDirty: false,
      batchItems: items,
      activeBatchIndex: safeIdx,
    });
  },

  activateBatchIndex: (index, stats) =>
    set((state) => {
      if (index < 0 || index >= state.batchItems.length) return state;
      const nextItems = stats
        ? state.batchItems.map((item, idx) =>
            idx === index ? { ...item, ...stats } : item
          )
        : state.batchItems;
      return {
        batchItems: nextItems,
        activeBatchIndex: index,
        activeSubmission: nextItems[index].submission,
        isPanelOpen: true,
        isReviewReadOnly: true,
        pinMode: false,
        activePinId: null,
        isReviewDirty: Boolean(nextItems[index].hasUnsavedChanges),
      };
    }),

  updateBatchItemBytes: (index, bytes, submission, stats) =>
    set((state) => {
      if (index < 0 || index >= state.batchItems.length) return state;
      return {
        batchItems: state.batchItems.map((item, idx) =>
          idx === index
            ? { ...item, bytes, submission, ...(stats ?? {}) }
            : item
        ),
      };
    }),

  closeReview: () =>
    set({
      activeSubmission: null,
      isPanelOpen: false,
      isReviewReadOnly: false,
      xrayWireframe: false,
      xrayPrintZones: false,
      xrayDpiBadges: false,
      pinMode: false,
      activePinId: null,
      isReviewDirty: false,
      batchItems: [],
      activeBatchIndex: -1,
    }),

  setPanelOpen: (open) => set({ isPanelOpen: open }),

  setReadOnly: (readOnly) => set({ isReviewReadOnly: readOnly }),

  setXrayOption: (key, value) => set({ [key]: value } as Pick<ReviewState, ReviewXrayKey>),

  toggleXrayOption: (key) =>
    set((state) => ({ [key]: !state[key] }) as Pick<ReviewState, ReviewXrayKey>),

  setPinMode: (enabled) => set({ pinMode: enabled }),

  setActivePinId: (id) => set({ activePinId: id }),

  setReviewStatus: (status) =>
    set((state) => {
      if (!state.activeSubmission) return state;
      const nextSub: SubmissionMetadata = {
        ...state.activeSubmission,
        reviewStatus: status,
      };
      return {
        activeSubmission: nextSub,
        isReviewDirty: true,
        batchItems: mirrorSubmissionToBatch(
          state.batchItems,
          state.activeBatchIndex,
          nextSub
        ),
      };
    }),

  addReviewNote: (x, y, text = '') => {
    const state = get();
    if (!state.activeSubmission) return null;
    const note: ReviewPinNote = {
      id: createPinId(),
      x: Math.round(x),
      y: Math.round(y),
      text,
      createdAt: new Date().toISOString(),
    };
    const nextNotes = [...(state.activeSubmission.reviewNotes ?? []), note];
    const nextSub: SubmissionMetadata = {
      ...state.activeSubmission,
      reviewNotes: nextNotes,
    };
    set({
      activeSubmission: nextSub,
      activePinId: note.id,
      pinMode: false,
      isReviewDirty: true,
      batchItems: mirrorSubmissionToBatch(
        state.batchItems,
        state.activeBatchIndex,
        nextSub
      ),
    });
    return note;
  },

  updateReviewNote: (id, text) =>
    set((state) => {
      if (!state.activeSubmission) return state;
      const prevNotes = state.activeSubmission.reviewNotes ?? [];
      if (!prevNotes.some((n) => n.id === id)) return state;
      const nextSub: SubmissionMetadata = {
        ...state.activeSubmission,
        reviewNotes: prevNotes.map((n) => (n.id === id ? { ...n, text } : n)),
      };
      return {
        activeSubmission: nextSub,
        isReviewDirty: true,
        batchItems: mirrorSubmissionToBatch(
          state.batchItems,
          state.activeBatchIndex,
          nextSub
        ),
      };
    }),

  deleteReviewNote: (id) =>
    set((state) => {
      if (!state.activeSubmission) return state;
      const prevNotes = state.activeSubmission.reviewNotes ?? [];
      const nextNotes = prevNotes.filter((n) => n.id !== id);
      if (nextNotes.length === prevNotes.length) return state;
      const nextSub: SubmissionMetadata = {
        ...state.activeSubmission,
        reviewNotes: nextNotes,
      };
      return {
        activeSubmission: nextSub,
        activePinId: state.activePinId === id ? null : state.activePinId,
        isReviewDirty: true,
        batchItems: mirrorSubmissionToBatch(
          state.batchItems,
          state.activeBatchIndex,
          nextSub
        ),
      };
    }),

  markReviewSaved: (updatedBytes, savedPath) =>
    set((state) => ({
      isReviewDirty: false,
      batchItems:
        updatedBytes &&
        state.activeBatchIndex >= 0 &&
        state.activeBatchIndex < state.batchItems.length &&
        state.activeSubmission
          ? state.batchItems.map((item, idx) =>
              idx === state.activeBatchIndex
                ? {
                    ...item,
                    ...(savedPath ? { filePath: savedPath } : {}),
                    bytes: updatedBytes,
                    submission: state.activeSubmission!,
                    hasUnsavedChanges: false,
                  }
                : item
            )
          : state.batchItems,
    })),
}));
