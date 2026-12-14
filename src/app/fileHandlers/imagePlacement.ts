import { useCallback } from 'react';
import { getActiveArtboard } from '../../core/artboards';
import { inferImageMimeType, registerAssetFromBytes } from '../../core/assets';
import {
  addLayer,
  addLayers,
  createImageLayer,
  createLayerId,
  deleteLayers,
  reorderLayer,
  replaceImageLayerAsset,
  runCommandBatch,
} from '../../core/commands';
import { flattenLayers, formatLayerCount } from '../../core/layerTree';
import { useEditorStore } from '../../core/store';
import type { ImageLayer, ToolType } from '../../core/types';
import { parseSvgToLayers } from '../../export/importSvg';
import { pickOpenFile, pickOpenFiles } from '../../platform/io';

export const BACKGROUND_LAYER_NAME = 'Фон артборда';

export function stripFileExtension(fileName: string): string {
  const cleaned = fileName.replace(/\.[^.]+$/, '').trim();
  return cleaned || 'Изображение';
}

export function defaultClipboardImageName(mimeType: string, index: number): string {
  const lower = mimeType.toLowerCase();
  const ext =
    lower.includes('jpeg') || lower.includes('jpg')
      ? 'jpg'
      : lower.includes('webp')
        ? 'webp'
        : 'png';
  const base = ext === 'png' ? 'Скриншот' : 'Изображение';
  return index > 0 ? `${base}_${index + 1}.${ext}` : `${base}.${ext}`;
}

export interface GridImagePlacement {
  x: number;
  y: number;
  scale: number;
  width: number;
  height: number;
}

export function computeImageGridPlacements(
  items: Array<{ naturalWidth: number; naturalHeight: number }>,
  artboard: { x: number; y: number; width: number; height: number },
  options?: { padding?: number; gap?: number }
): GridImagePlacement[] {
  const count = items.length;
  if (count === 0) return [];
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  const padding = Math.min(
    options?.padding ?? 48,
    Math.floor(Math.min(artboard.width, artboard.height) * 0.1)
  );
  const gap = Math.min(
    options?.gap ?? 24,
    Math.floor(Math.min(artboard.width, artboard.height) * 0.05)
  );
  const availW = Math.max(16, artboard.width - padding * 2 - gap * Math.max(0, cols - 1));
  const availH = Math.max(16, artboard.height - padding * 2 - gap * Math.max(0, rows - 1));
  const cellW = availW / cols;
  const cellH = availH / rows;

  return items.map((item, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const width = Math.max(1, Math.round(item.naturalWidth));
    const height = Math.max(1, Math.round(item.naturalHeight));
    const scale = Number(Math.min(cellW / width, cellH / height).toFixed(4));
    const x = artboard.x + padding + col * (cellW + gap) + cellW / 2;
    const y = artboard.y + padding + row * (cellH + gap) + cellH / 2;
    return { x, y, scale, width, height };
  });
}

export interface UseImageAndSvgPlacementOptions {
  showNotice: (message: string) => void;
  setIsStartModalOpen: (open: boolean) => void;
  setIsHomeOpen?: (open: boolean) => void;
  setActiveTool: (tool: ToolType) => void;
  setSelectedIds: (ids: string[]) => void;
}

export function useImageAndSvgPlacement({
  showNotice,
  setIsStartModalOpen,
  setIsHomeOpen,
  setActiveTool,
  setSelectedIds,
}: UseImageAndSvgPlacementOptions) {
  const insertDroppedImages = useCallback(
    async (entries: Array<{ name: string; bytes: Uint8Array }>) => {
      if (entries.length === 0) return;
      const registered = await Promise.all(
        entries.map(async (entry) => ({
          name: stripFileExtension(entry.name),
          asset: await registerAssetFromBytes({
            bytes: entry.bytes,
            name: entry.name,
            mimeType: inferImageMimeType(entry.name, entry.bytes),
          }),
        }))
      );

      setIsStartModalOpen(false);
      setIsHomeOpen?.(false);
      const st = useEditorStore.getState();
      const activeAb = getActiveArtboard(st.scene, st.activeArtboardId);
      const createdIds: string[] = [];

      if (registered.length === 1) {
        const { name, asset } = registered[0];
        const created = createImageLayer({
          assetId: asset.id,
          width: asset.naturalWidth,
          height: asset.naturalHeight,
          x: activeAb.x + activeAb.width / 2,
          y: activeAb.y + activeAb.height / 2,
          name,
        });
        createdIds.push(created.id);
      } else {
        const placements = computeImageGridPlacements(
          registered.map((r) => r.asset),
          activeAb,
          { padding: 48, gap: 24 }
        );
        const imageLayers: ImageLayer[] = registered.map(({ name, asset }, idx) => {
          const place = placements[idx];
          return {
            id: createLayerId('img'),
            name: name || `Изображение ${idx + 1}`,
            type: 'image',
            visible: true,
            locked: false,
            x: place.x,
            y: place.y,
            rotation: 0,
            scaleX: place.scale,
            scaleY: place.scale,
            opacity: 1,
            assetId: asset.id,
            width: place.width,
            height: place.height,
          };
        });
        const added = addLayers(imageLayers, { select: true });
        for (const layer of added) {
          createdIds.push(layer.id);
        }
      }

      if (createdIds.length > 0) {
        setSelectedIds(createdIds);
        setActiveTool('select');
      }
    },
    [setActiveTool, setIsHomeOpen, setIsStartModalOpen, setSelectedIds]
  );

  const handleImportBackgroundImage = useCallback(async () => {
    try {
      const file = await pickOpenFile({
        title: 'Фон артборда из изображения',
        filters: [
          { name: 'Изображения', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg'] },
        ],
      });
      if (!file) return;

      const asset = await registerAssetFromBytes({
        bytes: file.bytes,
        name: file.name,
        mimeType: inferImageMimeType(file.name, file.bytes),
      });

      const st = useEditorStore.getState();
      const scene = st.scene;
      const activeAb = getActiveArtboard(scene, st.activeArtboardId);
      const previous = flattenLayers(scene.layers).find(
        (layer) => layer.type === 'image' && layer.name === BACKGROUND_LAYER_NAME
      );
      const coverScale = Math.max(
        activeAb.width / Math.max(1, asset.naturalWidth),
        activeAb.height / Math.max(1, asset.naturalHeight)
      );

      runCommandBatch(() => {
        if (previous) {
          deleteLayers([previous.id]);
        }
        const layer: ImageLayer = {
          id: createLayerId('img'),
          name: BACKGROUND_LAYER_NAME,
          type: 'image',
          visible: true,
          locked: true,
          x: activeAb.x + activeAb.width / 2,
          y: activeAb.y + activeAb.height / 2,
          rotation: 0,
          scaleX: coverScale,
          scaleY: coverScale,
          opacity: 1,
          assetId: asset.id,
          width: asset.naturalWidth,
          height: asset.naturalHeight,
        };
        const created = addLayer(layer, { select: false });
        reorderLayer(created.id, 'back');
      });

      showNotice('Фон артборда заменён изображением');
    } catch (err) {
      showNotice(
        err instanceof Error ? err.message : 'Не удалось загрузить фон артборда'
      );
    }
  }, [showNotice]);

  const handlePlaceImage = useCallback(async () => {
    let selectedName = '';
    try {
      const files = await pickOpenFiles({
        title: 'Вставить изображение',
        filters: [
          { name: 'Изображения', extensions: ['png', 'jpg', 'jpeg', 'webp'] },
        ],
      });
      if (files.length === 0) return;
      selectedName = files[0].name;
      await insertDroppedImages(files.map((f) => ({ name: f.name, bytes: f.bytes })));
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : selectedName
            ? `Не удалось загрузить изображение «${selectedName}»`
            : 'Не удалось выбрать изображение'
      );
    }
  }, [insertDroppedImages, showNotice]);

  const insertSvgFiles = useCallback(
    async (
      entries: Array<{ name: string; bytes: Uint8Array }>,
      options?: { silent?: boolean }
    ): Promise<number> => {
      if (entries.length === 0) return 0;
      const st = useEditorStore.getState();
      const activeAb = getActiveArtboard(st.scene, st.activeArtboardId);
      const decoder = new TextDecoder('utf-8');
      const collected: ReturnType<typeof addLayers> = [];
      const allWarnings = new Set<string>();

      for (const entry of entries) {
        const svgText = decoder.decode(entry.bytes);
        const result = await parseSvgToLayers(svgText, {
          fileName: entry.name,
          targetArtboard: {
            width: activeAb.width,
            height: activeAb.height,
          },
        });
        const shifted =
          activeAb.x !== 0 || activeAb.y !== 0
            ? result.layers.map((layer) => ({
                ...layer,
                x: layer.x + activeAb.x,
                y: layer.y + activeAb.y,
              }))
            : result.layers;
        collected.push(...shifted);
        for (const w of result.warnings) {
          allWarnings.add(w);
        }
      }

      if (collected.length === 0) {
        showNotice(
          entries.length === 1
            ? `В SVG «${entries[0].name}» не найдено векторных объектов`
            : 'В выбранных SVG не найдено векторных объектов'
        );
        return 0;
      }

      setIsStartModalOpen(false);
      setIsHomeOpen?.(false);
      addLayers(collected);
      useEditorStore.getState().markExternalVectorImported();
      setActiveTool('select');

      if (!options?.silent) {
        const firstWarning = allWarnings.values().next().value;
        const suffix = firstWarning ? ` (${firstWarning})` : '';
        showNotice(
          entries.length === 1
            ? `Импортировано из «${entries[0].name}»: ${formatLayerCount(collected.length)}${suffix}`
            : `Импортировано слоёв из SVG: ${collected.length}${suffix}`
        );
      }
      return collected.length;
    },
    [setActiveTool, setIsHomeOpen, setIsStartModalOpen, showNotice]
  );

  const handleImportSvg = useCallback(async () => {
    let selectedName = '';
    try {
      const file = await pickOpenFile({
        title: 'Импорт SVG в векторные слои',
        filters: [{ name: 'SVG Vector', extensions: ['svg'] }],
      });
      if (!file) return;
      selectedName = file.name;
      await insertSvgFiles([file]);
    } catch (err) {
      showNotice(
        err instanceof Error
          ? err.message
          : selectedName
            ? `Не удалось импортировать SVG «${selectedName}»`
            : 'Не удалось выбрать SVG'
      );
    }
  }, [insertSvgFiles, showNotice]);

  const handleReplaceImage = useCallback(
    async (layerId: string) => {
      let selectedName = '';
      try {
        const file = await pickOpenFile({
          title: 'Заменить изображение',
          filters: [
            {
              name: 'Изображения',
              extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg'],
            },
          ],
        });
        if (!file) return;
        selectedName = file.name;
        const asset = await registerAssetFromBytes({
          bytes: file.bytes,
          name: file.name,
          mimeType: inferImageMimeType(file.name, file.bytes),
        });
        replaceImageLayerAsset(layerId, asset);
      } catch (err) {
        showNotice(
          err instanceof Error
            ? err.message
            : selectedName
              ? `Не удалось заменить изображение «${selectedName}»`
              : 'Не удалось выбрать изображение'
        );
      }
    },
    [showNotice]
  );

  return {
    insertDroppedImages,
    insertSvgFiles,
    handleImportBackgroundImage,
    handlePlaceImage,
    handleImportSvg,
    handleReplaceImage,
  };
}
