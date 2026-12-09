import type { Scene, WorkTelemetry } from '../core/types';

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
  | 'cmyk_mode'
  | 'pure_black_text'
  | 'min_image_dpi'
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
  minImageDpi?: number;
}

export interface TaskCriterion {
  id: string;
  title: string;
  kind: TaskCriterionKind;
  params?: TaskCriterionParams;
  hint?: string;
  actionTarget?: TaskCriterionActionTarget;
}

export type ReferencePlacement = 'under' | 'over';

export interface TaskReferenceImage {
  dataUrl: string;
  name?: string;
  opacity?: number; // 0.1..0.9
  placement?: ReferencePlacement;
}

export interface LocusTask {
  version: 1;
  id: string;
  title: string;
  course?: string;
  author?: string;
  brief: string;
  starterScene?: Scene;
  referenceImage?: TaskReferenceImage;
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

export type ReviewStatus = 'pending' | 'approved' | 'rework';

export interface ReviewPinNote {
  id: string;
  x: number;
  y: number;
  text: string;
  createdAt: string;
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
  telemetry?: WorkTelemetry;
  reviewStatus?: ReviewStatus;
  reviewNotes?: ReviewPinNote[];
}
