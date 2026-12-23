import { useReviewStore } from '../../education/reviewStore';
import { useEditorStore } from '../store';
import type { ReviewPin, Scene } from '../types';
import { createLayerId } from './helpers';

export const MAX_REVIEW_PINS = 200;

function mirrorPinsToReviewStore(pins: ReviewPin[]): void {
  const reviewState = useReviewStore.getState();
  if (!reviewState.activeSubmission) return;
  const nextNotes = pins.map((p) => ({
    id: p.id,
    x: p.x,
    y: p.y,
    text: p.text,
    createdAt: p.createdAt,
  }));
  const nextSub = {
    ...reviewState.activeSubmission,
    reviewNotes: nextNotes,
  };
  const nextBatch =
    reviewState.activeBatchIndex >= 0 &&
    reviewState.activeBatchIndex < reviewState.batchItems.length
      ? reviewState.batchItems.map((item, idx) =>
          idx === reviewState.activeBatchIndex
            ? { ...item, submission: nextSub, hasUnsavedChanges: true }
            : item
        )
      : reviewState.batchItems;
  useReviewStore.setState({
    activeSubmission: nextSub,
    batchItems: nextBatch,
    isReviewDirty: true,
  });
}

/**
 * Узкий коммит только массива `scene.reviewPins`.
 * В режиме проверки (`isReviewReadOnly`) меняет только `reviewPins`, сохраняя ссылку `scene.layers`,
 * не трогая учебную статистику и помечая review dirty.
 */
function commitReviewPins(updater: (pins: ReviewPin[]) => ReviewPin[] | null): boolean {
  const state = useEditorStore.getState();
  const prevScene = state.scene;
  const currentPins = prevScene.reviewPins ?? [];
  const nextPins = updater(currentPins);
  if (nextPins === null) return false;

  const clamped = nextPins.slice(0, MAX_REVIEW_PINS);
  const nextScene: Scene = {
    ...prevScene,
    reviewPins: clamped,
  };

  const isReviewReadOnly = useReviewStore.getState().isReviewReadOnly;
  useEditorStore.setState({
    scene: nextScene,
    isDirty: isReviewReadOnly ? state.isDirty : true,
  });

  if (isReviewReadOnly || useReviewStore.getState().activeSubmission) {
    mirrorPinsToReviewStore(clamped);
  } else if (useEditorStore.temporal.getState().isTracking) {
    useEditorStore.getState().recordWorkCommand();
  }
  return true;
}

export function addReviewPin(
  x: number,
  y: number,
  text = ''
): ReviewPin | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const current = useEditorStore.getState().scene.reviewPins ?? [];
  if (current.length >= MAX_REVIEW_PINS) return null;

  const pin: ReviewPin = {
    id: createLayerId('pin'),
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
    text: text.trim(),
    createdAt: new Date().toISOString(),
    resolved: false,
  };

  const ok = commitReviewPins((pins) => [...pins, pin]);
  if (!ok) return null;
  useEditorStore.getState().setActivePinId(pin.id);
  return pin;
}

export function updateReviewPin(
  id: string,
  patch: { text?: string; resolved?: boolean; x?: number; y?: number }
): boolean {
  return commitReviewPins((pins) => {
    const idx = pins.findIndex((p) => p.id === id);
    if (idx === -1) return null;
    const prev = pins[idx];
    const next: ReviewPin = {
      ...prev,
      ...(patch.text !== undefined ? { text: patch.text } : {}),
      ...(patch.resolved !== undefined ? { resolved: patch.resolved } : {}),
      ...(patch.x !== undefined && Number.isFinite(patch.x) ? { x: patch.x } : {}),
      ...(patch.y !== undefined && Number.isFinite(patch.y) ? { y: patch.y } : {}),
    };
    if (
      next.text === prev.text &&
      Boolean(next.resolved) === Boolean(prev.resolved) &&
      next.x === prev.x &&
      next.y === prev.y
    ) {
      return null;
    }
    return pins.map((p) => (p.id === id ? next : p));
  });
}

export function toggleReviewPinResolved(id: string): boolean {
  const existing = useEditorStore
    .getState()
    .scene.reviewPins?.find((p) => p.id === id);
  if (!existing) return false;
  return updateReviewPin(id, { resolved: !existing.resolved });
}

export function deleteReviewPin(id: string): boolean {
  const ok = commitReviewPins((pins) => {
    if (!pins.some((p) => p.id === id)) return null;
    return pins.filter((p) => p.id !== id);
  });
  if (ok && useEditorStore.getState().activePinId === id) {
    useEditorStore.getState().setActivePinId(null);
  }
  return ok;
}
