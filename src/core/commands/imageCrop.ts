import { findLayerById } from '../layerTree';
import { isFullImageCrop, normalizeImageCrop } from '../math';
import { useEditorStore, withHistoryPaused } from '../store';
import type { ImageCrop, ImageLayer } from '../types';
import { computeCenteredCropForAspect } from '../../engine/overlay/cropOverlay';
import { updateLayers } from './layers';

interface CropSessionState {
  layerId: string;
  initialCrop: ImageCrop | undefined;
}

let activeCropSession: CropSessionState | null = null;

function sameCrop(a: ImageCrop | undefined, b: ImageCrop | undefined): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    Math.abs(a.x - b.x) < 1e-5 &&
    Math.abs(a.y - b.y) < 1e-5 &&
    Math.abs(a.width - b.width) < 1e-5 &&
    Math.abs(a.height - b.height) < 1e-5
  );
}

function sanitizeOptionalCrop(crop: ImageCrop | undefined): ImageCrop | undefined {
  if (!crop) return undefined;
  const norm = normalizeImageCrop(crop);
  return isFullImageCrop(norm) ? undefined : norm;
}

export function startImageCrop(layerId: string): boolean {
  const state = useEditorStore.getState();
  if (state.croppingImageId === layerId && activeCropSession?.layerId === layerId) {
    return true;
  }
  if (state.croppingImageId && state.croppingImageId !== layerId) {
    commitImageCrop();
  }
  const latest = useEditorStore.getState();
  const layer = findLayerById(latest.scene.layers, layerId);
  if (!layer || layer.type !== 'image' || layer.locked || !layer.visible) {
    return false;
  }
  activeCropSession = {
    layerId: layer.id,
    initialCrop: layer.crop ? { ...layer.crop } : undefined,
  };
  useEditorStore.setState({
    activeTool: 'select',
    selectedIds: [layer.id],
    selectedNode: null,
    croppingImageId: layer.id,
    cropAspectRatio: null,
  });
  return true;
}

/** Применяет промежуточное значение кропа внутри активной сессии без создания шага Undo. */
export function updateImageCropLive(layerId: string, crop: ImageCrop | undefined): void {
  const sanitized = sanitizeOptionalCrop(crop);
  withHistoryPaused(() => {
    updateLayers([layerId], (layer) => {
      if (layer.type !== 'image') return layer;
      if (sanitized === undefined) {
        if (!layer.crop) return layer;
        const copy = { ...layer };
        delete copy.crop;
        return copy;
      }
      return { ...layer, crop: sanitized };
    });
  });
}

/** Завершает режим обрезки, фиксируя все изменения за 1 шаг Undo. */
export function commitImageCrop(): boolean {
  const state = useEditorStore.getState();
  const layerId = state.croppingImageId;
  const session = activeCropSession;
  activeCropSession = null;

  if (!layerId) return false;

  const currentLayer = findLayerById(state.scene.layers, layerId);
  const finalCrop =
    currentLayer?.type === 'image' ? sanitizeOptionalCrop(currentLayer.crop) : undefined;
  const initialCrop =
    session && session.layerId === layerId ? session.initialCrop : undefined;

  useEditorStore.setState({ croppingImageId: null, cropAspectRatio: null });

  if (currentLayer?.type === 'image' && !sameCrop(initialCrop, finalCrop)) {
    withHistoryPaused(() => {
      updateLayers([layerId], (layer) => {
        if (layer.type !== 'image') return layer;
        if (initialCrop === undefined) {
          const copy = { ...layer };
          delete copy.crop;
          return copy;
        }
        return { ...layer, crop: { ...initialCrop } };
      });
    });
    updateLayers([layerId], (layer) => {
      if (layer.type !== 'image') return layer;
      if (finalCrop === undefined) {
        const copy = { ...layer };
        delete copy.crop;
        return copy;
      }
      return { ...layer, crop: { ...finalCrop } };
    });
  }
  return true;
}

/** Отменяет режим обрезки и возвращает исходный crop без записи в Undo. */
export function cancelImageCrop(): boolean {
  const state = useEditorStore.getState();
  const layerId = state.croppingImageId;
  const session = activeCropSession;
  activeCropSession = null;

  if (!layerId) return false;

  useEditorStore.setState({ croppingImageId: null, cropAspectRatio: null });

  if (session && session.layerId === layerId) {
    const initialCrop = session.initialCrop;
    withHistoryPaused(() => {
      updateLayers([layerId], (layer) => {
        if (layer.type !== 'image') return layer;
        if (initialCrop === undefined) {
          if (!layer.crop) return layer;
          const copy = { ...layer };
          delete copy.crop;
          return copy;
        }
        return { ...layer, crop: { ...initialCrop } };
      });
    });
  }
  return true;
}

/** Применяет пресет пропорций (1:1, 4:5, 16:9 или null для свободного режима). */
export function applyImageCropAspect(layerId: string, aspectRatio: number | null): void {
  const state = useEditorStore.getState();
  const layer = findLayerById(state.scene.layers, layerId);
  if (!layer || layer.type !== 'image' || layer.locked) return;

  useEditorStore.setState({ cropAspectRatio: aspectRatio });

  if (aspectRatio === null) return;
  const centered = computeCenteredCropForAspect(
    layer.width,
    layer.height,
    aspectRatio
  );
  let targetCrop = centered;
  if (layer.crop && centered) {
    const curCx = layer.crop.x + layer.crop.width / 2;
    const curCy = layer.crop.y + layer.crop.height / 2;
    const w = centered.width;
    const h = centered.height;
    const x = Math.min(Math.max(0, curCx - w / 2), Math.max(0, 1 - w));
    const y = Math.min(Math.max(0, curCy - h / 2), Math.max(0, 1 - h));
    targetCrop = { x, y, width: w, height: h };
  }
  const nextCrop = sanitizeOptionalCrop(targetCrop);

  if (state.croppingImageId === layerId) {
    updateImageCropLive(layerId, nextCrop);
  } else {
    updateLayers([layerId], (l) => {
      if (l.type !== 'image') return l;
      if (!nextCrop) {
        const copy = { ...l };
        delete copy.crop;
        return copy;
      }
      return { ...l, crop: nextCrop };
    });
  }
}

/** Сбрасывает обрезку изображения. */
export function resetImageCrop(layerId: string): void {
  const state = useEditorStore.getState();
  const layer = findLayerById(state.scene.layers, layerId);
  if (!layer || layer.type !== 'image' || layer.locked) return;

  if (state.croppingImageId === layerId) {
    useEditorStore.setState({ cropAspectRatio: null });
    updateImageCropLive(layerId, undefined);
  } else if (layer.crop) {
    updateLayers([layerId], (l): ImageLayer => {
      if (l.type !== 'image') return l as unknown as ImageLayer;
      const copy = { ...l };
      delete copy.crop;
      return copy;
    });
  }
}

export function clearImageCropSessionState(): void {
  activeCropSession = null;
}
