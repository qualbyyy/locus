import type { Scene } from '../core/types';

export type TaskCriterionKind =
  | 'artboard_size_mm'
  | 'min_dpi'
  | 'bleed_required'
  | 'safe_margin'
  | 'preflight_no_errors'
  | 'min_layers'
  | 'text_outlined'
  | 'min_text_size'
  | 'swatches_limit'
  | 'custom_checklist';

export type TaskCriterionActionTarget =
  | 'doc_setup'
  | 'preflight'
  | 'inspector'
  | 'layers';

export interface CriterionGuidance {
  hint: string;
  actionTarget: TaskCriterionActionTarget;
  actionLabel: string;
}

export interface TaskCriterionParams {
  widthMm?: number;
  heightMm?: number;
  toleranceMm?: number;
  minDpi?: number;
  minBleedMm?: number;
  minSafeMarginMm?: number;
  minFontPt?: number;
  count?: number;
  maxColors?: number;
}

export interface TaskCriterion {
  id: string;
  title: string;
  kind: TaskCriterionKind;
  params?: TaskCriterionParams;
  hint?: string;
  actionTarget?: TaskCriterionActionTarget;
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

export interface SubmissionTechStats {
  widthPx: number;
  heightPx: number;
  widthMm: number;
  heightMm: number;
  dpi: number;
  colorMode: 'rgb' | 'cmyk';
  bleedMm: number;
  safeMarginMm: number;
  layerCount: number;
  textLayerCount: number;
  imageLayerCount: number;
  fonts: string[];
  artboardCount: number;
}

export interface SubmissionMetadata {
  version: 1;
  studentName: string;
  studentGroup: string;
  workTitle: string;
  submittedAt: string;
  task?: LocusTask;
  manualCheckedIds?: string[];
  techStats: SubmissionTechStats;
}
