import type { Scene } from '../core/types';

export type TaskCriterionKind =
  | 'artboard_size_mm'
  | 'min_dpi'
  | 'bleed_required'
  | 'preflight_no_errors'
  | 'min_layers'
  | 'text_outlined'
  | 'swatches_limit'
  | 'custom_checklist';

export interface TaskCriterionParams {
  widthMm?: number;
  heightMm?: number;
  toleranceMm?: number;
  minDpi?: number;
  minBleedMm?: number;
  count?: number;
  maxColors?: number;
}

export interface TaskCriterion {
  id: string;
  title: string;
  kind: TaskCriterionKind;
  params?: TaskCriterionParams;
}

export interface LocusTask {
  version: 1;
  id: string;
  title: string;
  course?: string;
  author?: string;
  brief: string;
  starterScene?: Scene;
  criteria: TaskCriterion[];
}

export interface CriterionEvalResult {
  criterion: TaskCriterion;
  passed: boolean;
  detail: string;
}

export interface TaskEvalSummary {
  results: CriterionEvalResult[];
  passedCount: number;
  totalCount: number;
  allPassed: boolean;
}

export interface SubmissionStudentInfo {
  name: string;
  group: string;
}
