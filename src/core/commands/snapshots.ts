import { useEditorStore } from '../store';
import type { Scene, SceneSnapshot } from '../types';
import { commitScene, createLayerId, validateSelectionAgainstScene } from './helpers';
import { clearImageCropSessionState } from './imageCrop';

const MAX_SCENE_SNAPSHOTS = 30;

function cloneSnapshotData(scene: Scene): SceneSnapshot['data'] {
  return structuredClone({
    width: scene.width,
    height: scene.height,
    dpi: scene.dpi,
    background: scene.background,
    ...(scene.unit ? { unit: scene.unit } : {}),
    ...(scene.print ? { print: scene.print } : {}),
    ...(scene.artboards ? { artboards: scene.artboards } : {}),
    ...(scene.swatches ? { swatches: scene.swatches } : {}),
    ...(scene.colorStyles ? { colorStyles: scene.colorStyles } : {}),
    ...(scene.textStyles ? { textStyles: scene.textStyles } : {}),
    ...(scene.guides ? { guides: scene.guides } : {}),
    ...(scene.reviewPins ? { reviewPins: scene.reviewPins } : {}),
    layers: scene.layers,
  });
}

export function createSceneSnapshot(name?: string): SceneSnapshot {
  const state = useEditorStore.getState();
  const existing = state.scene.snapshots ?? [];
  const cleanName =
    name && name.trim().length > 0
      ? name.trim()
      : `Снимок ${existing.length + 1}`;

  const snapshot: SceneSnapshot = {
    id: createLayerId('snap'),
    name: cleanName,
    createdAt: Date.now(),
    data: cloneSnapshotData(state.scene),
  };

  commitScene((scene) => {
    const prev = scene.snapshots ?? [];
    const next = [...prev, snapshot].slice(-MAX_SCENE_SNAPSHOTS);
    return { ...scene, snapshots: next };
  });

  return snapshot;
}

export function restoreSceneSnapshot(snapshotId: string): boolean {
  const state = useEditorStore.getState();
  const target = state.scene.snapshots?.find((s) => s.id === snapshotId);
  if (!target) return false;

  const prevScene = state.scene;
  const restored = structuredClone(target.data);

  const nextScene = commitScene((scene) => ({
    ...scene,
    width: restored.width,
    height: restored.height,
    dpi: restored.dpi,
    background: restored.background,
    unit: restored.unit,
    print: restored.print,
    artboards: restored.artboards,
    swatches: restored.swatches,
    colorStyles: restored.colorStyles,
    textStyles: restored.textStyles,
    guides: restored.guides,
    reviewPins: restored.reviewPins,
    layers: restored.layers,
  }));

  if (nextScene === prevScene) return false;
  clearImageCropSessionState();
  useEditorStore.setState({ croppingImageId: null, cropAspectRatio: null });
  validateSelectionAgainstScene(nextScene);
  return true;
}

export function renameSceneSnapshot(snapshotId: string, nextName: string): boolean {
  const trimmed = nextName.trim();
  if (!trimmed) return false;
  let renamed = false;

  commitScene((scene) => {
    const prev = scene.snapshots;
    if (!prev || prev.length === 0) return scene;
    const idx = prev.findIndex((s) => s.id === snapshotId);
    if (idx === -1) return scene;
    renamed = true;
    const next = prev.map((s) => (s.id === snapshotId ? { ...s, name: trimmed } : s));
    return { ...scene, snapshots: next };
  });

  return renamed;
}

export function deleteSceneSnapshot(snapshotId: string): boolean {
  let deleted = false;

  commitScene((scene) => {
    const prev = scene.snapshots;
    if (!prev || prev.length === 0) return scene;
    const next = prev.filter((s) => s.id !== snapshotId);
    if (next.length === prev.length) return scene;
    deleted = true;
    return { ...scene, snapshots: next.length > 0 ? next : undefined };
  });

  return deleted;
}
