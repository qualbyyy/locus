import { create } from 'zustand';
import type { SubmissionMetadata } from './taskTypes';

interface ReviewState {
  activeSubmission: SubmissionMetadata | null;
  isPanelOpen: boolean;
  isReviewReadOnly: boolean;
  openReview: (submission: SubmissionMetadata) => void;
  closeReview: () => void;
  setPanelOpen: (open: boolean) => void;
  setReadOnly: (readOnly: boolean) => void;
}

export const useReviewStore = create<ReviewState>((set) => ({
  activeSubmission: null,
  isPanelOpen: false,
  isReviewReadOnly: false,

  openReview: (submission) =>
    set({
      activeSubmission: submission,
      isPanelOpen: true,
      isReviewReadOnly: true,
    }),

  closeReview: () =>
    set({
      activeSubmission: null,
      isPanelOpen: false,
      isReviewReadOnly: false,
    }),

  setPanelOpen: (open) => set({ isPanelOpen: open }),

  setReadOnly: (readOnly) => set({ isReviewReadOnly: readOnly }),
}));
