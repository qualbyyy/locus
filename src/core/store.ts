import { create, useStore } from 'zustand';
import { temporal, type ZundoOptions } from 'zundo';
import { findArtboardForSelection, getSceneArtboards } from './artboards';
import {
  createDefaultScene,
  type Layer,
  type Paint,
  type Scene,
  type SelectedNodeRef,
  type SmartShapeOptions,
  type StrokeStyle,
  type ToolType,
  type WorkTelemetry,
} from './types';

function createEmptyWorkTelemetry(): WorkTelemetry {
  return {
    activeSeconds: 0,
    commandCount: 0,
    importedExternalVector: false,
  };
}

export function sanitizeWorkTelemetry(raw?: Partial<WorkTelemetry> | null): WorkTelemetry {
  return {
    activeSeconds:
      typeof raw?.activeSeconds === 'number' && Number.isFinite(raw.activeSeconds) && raw.activeSeconds > 0
        ? Math.round(raw.activeSeconds)
        : 0,
    commandCount:
      typeof raw?.commandCount === 'number' && Number.isFinite(raw.commandCount) && raw.commandCount > 0
        ? Math.round(raw.commandCount)
        : 0,
    importedExternalVector: Boolean(raw?.importedExternalVector),
  };
}

export interface CameraFocusRequest {
  kind: 'fit-all' | 'focus-artboard';
  artboardId?: string;
  seq: number;
}

export interface TextSelectionRange {
  layerId: string;
  start: number;
  end: number;
}

export interface EditorState {
  scene: Scene;
  documentSessionId: number;
  selectedIds: string[];
  selectedNode: SelectedNodeRef | null;
  selectedNodes: SelectedNodeRef[];
  textSelection: TextSelectionRange | null;
  editingGroupId: string | null;
  croppingImageId: string | null;
  cropAspectRatio: number | null;
  activeArtboardId: string;
  activeTool: ToolType;
  previousTool: ToolType;
  activeGradientTarget: 'fill' | 'stroke';
  smartShapeOptions: SmartShapeOptions;
  textToolMode: 'point' | 'path';
  knifeToolMode: 'knife' | 'scissors';
  pencilSmoothness: number;
  defaultFill: Paint | null;
  defaultStroke: StrokeStyle | null;
  zoomPercent: number;
  isDirty: boolean;
  currentFilePath: string | null;
  trimView: boolean;
  pinMode: boolean;
  activePinId: string | null;
  showResolvedPins: boolean;
  livePreview: { layerIds: string[]; patch: Partial<Layer> } | null;
  cameraFocusRequest: CameraFocusRequest | null;
  workTelemetry: WorkTelemetry;

  setSelectedIds: (ids: string[]) => void;
  setSelectedNode: (node: SelectedNodeRef | null) => void;
  setSelectedNodes: (nodes: SelectedNodeRef[]) => void;
  setTextSelection: (sel: TextSelectionRange | null) => void;
  setEditingGroupId: (id: string | null) => void;
  setCroppingImageId: (id: string | null) => void;
  setCropAspectRatio: (ratio: number | null) => void;
  setActiveArtboardId: (id: string) => void;
  setActiveTool: (tool: ToolType) => void;
  toggleHandTool: () => void;
  setActiveGradientTarget: (target: 'fill' | 'stroke') => void;
  setSmartShapeOptions: (patch: Partial<SmartShapeOptions>) => void;
  setTextToolMode: (mode: 'point' | 'path') => void;
  setKnifeToolMode: (mode: 'knife' | 'scissors') => void;
  setPencilSmoothness: (smoothness: number) => void;
  setDefaultFill: (fill: Paint | null) => void;
  setDefaultStroke: (stroke: StrokeStyle | null) => void;
  setZoomPercent: (zoomPercent: number) => void;
  setDirty: (isDirty: boolean) => void;
  setCurrentFilePath: (path: string | null) => void;
  setTrimView: (trimView: boolean) => void;
  setPinMode: (pinMode: boolean) => void;
  setActivePinId: (activePinId: string | null) => void;
  setShowResolvedPins: (showResolvedPins: boolean) => void;
  setLivePreview: (preview: { layerIds: string[]; patch: Partial<Layer> } | null) => void;
  requestCameraFocus: (kind: 'fit-all' | 'focus-artboard', artboardId?: string) => void;
  recordWorkCommand: () => void;
  tickActiveWorkTime: (deltaSeconds: number) => void;
  markExternalVectorImported: () => void;
  resetWorkTelemetry: (initial?: Partial<WorkTelemetry>) => void;
}

export const DEFAULT_SMART_SHAPE_OPTIONS: SmartShapeOptions = {
  preset: 'ellipse',
  points: 6,
  wobble: 0.35,
  cornerRadius: 0,
  innerRadiusRatio: 0.38,
  styleMode: 'fill',
  strokeWidth: 2,
};

const temporalOptions: ZundoOptions<EditorState, Pick<EditorState, 'scene'>> = {
  limit: 100,
  partialize: (state) => ({ scene: state.scene }),
  equality: (past, current) => past.scene === current.scene,
};

let cameraFocusSeq = 0;

export const useEditorStore = create<EditorState>()(
  temporal(
    (set) => ({
      scene: createDefaultScene(),
      documentSessionId: 1,
      selectedIds: [],
      selectedNode: null,
      selectedNodes: [],
      textSelection: null,
      editingGroupId: null,
      croppingImageId: null,
      cropAspectRatio: null,
      activeArtboardId: 'artboard_1',
      activeTool: 'select',
      previousTool: 'select',
      activeGradientTarget: 'fill',
      smartShapeOptions: { ...DEFAULT_SMART_SHAPE_OPTIONS },
      textToolMode: 'point',
      knifeToolMode: 'knife',
      pencilSmoothness: 2.5,
      defaultFill: '#1c1b1a',
      defaultStroke: null,
      zoomPercent: 100,
      isDirty: false,
      currentFilePath: null,
      trimView: false,
      pinMode: false,
      activePinId: null,
      showResolvedPins: true,
      livePreview: null,
      cameraFocusRequest: null,
      workTelemetry: createEmptyWorkTelemetry(),

      setSelectedIds: (ids) =>
        set((state) => {
          let nextActiveArtboardId = state.activeArtboardId;
          if (ids.length > 0 && getSceneArtboards(state.scene).length > 1) {
            const matchedAb = findArtboardForSelection(state.scene, ids);
            if (matchedAb && matchedAb.id !== state.activeArtboardId) {
              nextActiveArtboardId = matchedAb.id;
            }
          }
          return {
            selectedIds: ids,
            ...(nextActiveArtboardId !== state.activeArtboardId
              ? { activeArtboardId: nextActiveArtboardId }
              : {}),
            selectedNode:
              state.selectedNode && ids.includes(state.selectedNode.layerId)
                ? state.selectedNode
                : null,
            selectedNodes: state.selectedNodes.filter((n) =>
              ids.includes(n.layerId)
            ),
            textSelection:
              state.textSelection && ids.includes(state.textSelection.layerId)
                ? state.textSelection
                : null,
            croppingImageId:
              state.croppingImageId && ids.length === 1 && ids[0] === state.croppingImageId
                ? state.croppingImageId
                : null,
            cropAspectRatio:
              state.croppingImageId && ids.length === 1 && ids[0] === state.croppingImageId
                ? state.cropAspectRatio
                : null,
          };
        }),

      setSelectedNode: (node) =>
        set({
          selectedNode: node,
          selectedNodes: node ? [node] : [],
        }),

      setSelectedNodes: (nodes) =>
        set({
          selectedNodes: nodes,
          selectedNode: nodes.length > 0 ? nodes[nodes.length - 1] : null,
        }),

      setTextSelection: (textSelection) =>
        set((state) => {
          if (
            state.textSelection?.layerId === textSelection?.layerId &&
            state.textSelection?.start === textSelection?.start &&
            state.textSelection?.end === textSelection?.end
          ) {
            return state;
          }
          return { textSelection };
        }),

      setEditingGroupId: (editingGroupId) => set({ editingGroupId }),

      setCroppingImageId: (croppingImageId) =>
        set((state) =>
          state.croppingImageId === croppingImageId
            ? state
            : {
                croppingImageId,
                cropAspectRatio: croppingImageId ? state.cropAspectRatio : null,
              }
        ),

      setCropAspectRatio: (cropAspectRatio) =>
        set((state) =>
          state.cropAspectRatio === cropAspectRatio ? state : { cropAspectRatio }
        ),

      setActiveArtboardId: (activeArtboardId) => set({ activeArtboardId }),

      setActiveTool: (tool) =>
        set((state) => {
          if (state.activeTool === tool) return state;
          return {
            activeTool: tool,
            previousTool:
              state.activeTool !== 'hand' ? state.activeTool : state.previousTool,
            selectedNode: tool === 'node' ? state.selectedNode : null,
            croppingImageId: tool === 'select' ? state.croppingImageId : null,
            cropAspectRatio: tool === 'select' ? state.cropAspectRatio : null,
          };
        }),

      toggleHandTool: () =>
        set((state) => {
          if (state.activeTool === 'hand') {
            const nextTool: ToolType =
              state.previousTool && state.previousTool !== 'hand'
                ? state.previousTool
                : 'select';
            return {
              activeTool: nextTool,
              selectedNode: nextTool === 'node' ? state.selectedNode : null,
              croppingImageId: nextTool === 'select' ? state.croppingImageId : null,
              cropAspectRatio: nextTool === 'select' ? state.cropAspectRatio : null,
            };
          }
          return {
            activeTool: 'hand',
            previousTool: state.activeTool,
            selectedNode: null,
            croppingImageId: null,
            cropAspectRatio: null,
          };
        }),

      setActiveGradientTarget: (target) => set({ activeGradientTarget: target }),

      setSmartShapeOptions: (patch) =>
        set((state) => {
          const prev = state.smartShapeOptions;
          const next: SmartShapeOptions = { ...prev, ...patch };
          if (patch.preset === 'star' && prev.preset !== 'star' && patch.points === undefined && prev.points === 6) {
            next.points = 5;
          } else if (
            (patch.preset === 'polygon' || patch.preset === 'blob') &&
            prev.preset === 'star' &&
            patch.points === undefined &&
            prev.points === 5
          ) {
            next.points = 6;
          }
          return { smartShapeOptions: next };
        }),

      setTextToolMode: (textToolMode) => set({ textToolMode }),

      setKnifeToolMode: (knifeToolMode) => set({ knifeToolMode }),

      setPencilSmoothness: (smoothness) =>
        set({
          pencilSmoothness: Math.min(12, Math.max(0.5, Number.isFinite(smoothness) ? smoothness : 2.5)),
        }),

      setDefaultFill: (fill) => set({ defaultFill: fill }),

      setDefaultStroke: (stroke) => set({ defaultStroke: stroke }),

      setZoomPercent: (zoomPercent) => set({ zoomPercent }),

      setDirty: (isDirty) => set({ isDirty }),

      setCurrentFilePath: (currentFilePath) => set({ currentFilePath }),

      setTrimView: (trimView) =>
        set((state) => (state.trimView === trimView ? state : { trimView })),

      setPinMode: (pinMode) =>
        set((state) => (state.pinMode === pinMode ? state : { pinMode })),

      setActivePinId: (activePinId) =>
        set((state) => (state.activePinId === activePinId ? state : { activePinId })),

      setShowResolvedPins: (showResolvedPins) =>
        set((state) =>
          state.showResolvedPins === showResolvedPins ? state : { showResolvedPins }
        ),

      setLivePreview: (livePreview) =>
        set((state) =>
          state.livePreview === null && livePreview === null ? state : { livePreview }
        ),

      requestCameraFocus: (kind, artboardId) =>
        set(() => {
          cameraFocusSeq += 1;
          return {
            cameraFocusRequest: {
              kind,
              ...(artboardId ? { artboardId } : {}),
              seq: cameraFocusSeq,
            },
          };
        }),

      recordWorkCommand: () =>
        set((state) => ({
          workTelemetry: {
            ...state.workTelemetry,
            commandCount: state.workTelemetry.commandCount + 1,
          },
        })),

      tickActiveWorkTime: (deltaSeconds) =>
        set((state) => {
          if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return state;
          const add = Math.min(300, Math.round(deltaSeconds));
          if (add <= 0) return state;
          return {
            workTelemetry: {
              ...state.workTelemetry,
              activeSeconds: state.workTelemetry.activeSeconds + add,
            },
          };
        }),

      markExternalVectorImported: () =>
        set((state) =>
          state.workTelemetry.importedExternalVector
            ? state
            : {
                workTelemetry: {
                  ...state.workTelemetry,
                  importedExternalVector: true,
                },
              }
        ),

      resetWorkTelemetry: (initial) =>
        set({ workTelemetry: sanitizeWorkTelemetry(initial) }),
    }),
    temporalOptions
  )
);

export function getUndoLimit(): number {
  return temporalOptions.limit ?? 100;
}

export function setUndoLimit(limit: number): void {
  const safeLimit = Number.isFinite(limit) ? Math.round(limit) : 100;
  const clamped = Math.min(300, Math.max(20, safeLimit));
  temporalOptions.limit = clamped;
  const temporalState = useEditorStore.temporal.getState();
  const past = temporalState.pastStates;
  const future = temporalState.futureStates;
  const patch: Partial<{ pastStates: typeof past; futureStates: typeof future }> = {};
  if (past.length > clamped) {
    patch.pastStates = past.slice(past.length - clamped);
  }
  if (future.length > clamped) {
    patch.futureStates = future.slice(future.length - clamped);
  }
  if (patch.pastStates || patch.futureStates) {
    useEditorStore.temporal.setState(patch);
  }
}

let historyPauseDepth = 0;

/**
 * Приостанавливает запись Undo-истории с подсчётом вложенности.
 * Возвращает true, если именно этот вызов перевёл историю из активного состояния в паузу.
 */
export function pauseHistory(): boolean {
  const temporalState = useEditorStore.temporal.getState();
  const wasTracking = historyPauseDepth === 0 && temporalState.isTracking;
  historyPauseDepth += 1;
  if (temporalState.isTracking) {
    temporalState.pause();
  }
  return wasTracking;
}

/** Возобновляет запись Undo-истории, когда все вложенные паузы сняты. */
export function resumeHistory(): void {
  if (historyPauseDepth > 0) {
    historyPauseDepth -= 1;
  }
  if (historyPauseDepth === 0) {
    useEditorStore.temporal.getState().resume();
  }
}

/** Принудительно сбрасывает стек пауз (при смене или сбросе документа). */
export function resetHistoryPause(): void {
  historyPauseDepth = 0;
  useEditorStore.temporal.getState().resume();
}

export function withHistoryPaused<T>(fn: () => T): T {
  pauseHistory();
  try {
    return fn();
  } finally {
    resumeHistory();
  }
}

export function getEffectiveWorkTelemetry(scene: Scene): WorkTelemetry {
  const fromScene = sanitizeWorkTelemetry(scene.telemetry);
  const storeState = useEditorStore.getState();
  if (scene !== storeState.scene) {
    return fromScene;
  }
  const fromStore = sanitizeWorkTelemetry(storeState.workTelemetry);
  return {
    activeSeconds: Math.max(fromScene.activeSeconds, fromStore.activeSeconds),
    commandCount: Math.max(fromScene.commandCount, fromStore.commandCount),
    importedExternalVector: fromScene.importedExternalVector || fromStore.importedExternalVector,
  };
}

export function useCanUndo(): boolean {
  return useStore(useEditorStore.temporal, (state) => state.pastStates.length > 0);
}

export function useCanRedo(): boolean {
  return useStore(useEditorStore.temporal, (state) => state.futureStates.length > 0);
}
