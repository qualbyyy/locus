import {
  ARTBOARD_DEFAULT_GAP,
  PRIMARY_ARTBOARD_ID,
  getActiveArtboard,
  getSceneArtboards,
} from '../artboards';
import { clearAssets } from '../assets';
import { clearClipboard } from '../clipboard';
import { clearProjectFonts } from '../fonts';
import { cloneLayersWithRemappedRefs, mapLayerTree } from '../layerTree';
import { clamp, computeLayerWorldBBox, normalizePathLayer } from '../math';
import { isGradientPaint } from '../paint';
import { clampCmyk, hexToCmyk, normalizeHexColor, type CmykColor } from '../colorCmyk';
import {
  resetHistoryPause,
  useEditorStore,
} from '../store';
import {
  createDefaultScene,
  type Artboard,
  type ColorSwatch,
  type CompositionOverlay,
  type DocumentUnit,
  type FoldLine,
  type Guide,
  type LayoutGrid,
  type Paint,
  type PrintSettings,
  type Scene,
} from '../types';
import {
  commitScene,
  createLayerId,
  runCommandBatch,
  validateSelectionAgainstScene,
} from './helpers';
import { clearImageCropSessionState } from './imageCrop';

export { runCommandBatch };

function normalizePrintSettings(raw: PrintSettings): PrintSettings {
  return {
    bleedMm: Number(clamp(Number.isFinite(raw.bleedMm) ? raw.bleedMm : 0, 0, 50).toFixed(2)),
    safeMarginMm: Number(clamp(Number.isFinite(raw.safeMarginMm) ? raw.safeMarginMm : 0, 0, 50).toFixed(2)),
    colorMode: raw.colorMode === 'cmyk' ? 'cmyk' : 'rgb',
  };
}

function samePrintSettings(a: PrintSettings | undefined, b: PrintSettings | undefined): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.bleedMm === b.bleedMm && a.safeMarginMm === b.safeMarginMm && a.colorMode === b.colorMode;
}

function normalizeLayoutGrid(raw: LayoutGrid): LayoutGrid {
  return {
    enabled: Boolean(raw.enabled),
    columns: clamp(Math.round(Number.isFinite(raw.columns) ? raw.columns : 12), 1, 24),
    gutter: Math.max(0, Math.round(Number.isFinite(raw.gutter) ? raw.gutter : 0)),
    marginX: Math.max(0, Math.round(Number.isFinite(raw.marginX) ? raw.marginX : 0)),
    marginY: Math.max(0, Math.round(Number.isFinite(raw.marginY) ? raw.marginY : 0)),
    color: typeof raw.color === 'string' && raw.color.trim() ? raw.color.trim() : '#ef4444',
  };
}

function sameLayoutGrid(a: LayoutGrid | undefined, b: LayoutGrid | undefined): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.enabled === b.enabled &&
    a.columns === b.columns &&
    a.gutter === b.gutter &&
    a.marginX === b.marginX &&
    a.marginY === b.marginY &&
    a.color === b.color
  );
}

function normalizeFoldLines(raw: FoldLine[] | undefined): FoldLine[] | undefined {
  if (!raw || raw.length === 0) return undefined;
  const out: FoldLine[] = [];
  for (const item of raw) {
    if (!item || (item.axis !== 'x' && item.axis !== 'y')) continue;
    if (!Number.isFinite(item.offsetMm) || item.offsetMm <= 0) continue;
    out.push({
      axis: item.axis,
      offsetMm: Number(clamp(item.offsetMm, 0.5, 2000).toFixed(1)),
    });
    if (out.length >= 16) break;
  }
  return out.length > 0 ? out : undefined;
}

function sameFoldLines(a: FoldLine[] | undefined, b: FoldLine[] | undefined): boolean {
  const na = a && a.length > 0 ? a : undefined;
  const nb = b && b.length > 0 ? b : undefined;
  if (!na && !nb) return true;
  if (!na || !nb || na.length !== nb.length) return false;
  return na.every((item, idx) => item.axis === nb[idx].axis && item.offsetMm === nb[idx].offsetMm);
}

export function resetDocument(
  init?: Partial<Pick<Scene, 'name' | 'width' | 'height' | 'dpi' | 'background' | 'unit' | 'print'>> & {
    screenCount?: number;
    foldLines?: FoldLine[];
  }
): Scene {
  clearAssets();
  clearProjectFonts();
  clearClipboard();
  clearImageCropSessionState();
  const nextScene = createDefaultScene(init);
  useEditorStore.setState((state) => ({
    scene: nextScene,
    documentSessionId: state.documentSessionId + 1,
    selectedIds: [],
    selectedNode: null,
    editingGroupId: null,
    croppingImageId: null,
    cropAspectRatio: null,
    activeArtboardId: PRIMARY_ARTBOARD_ID,
    isDirty: false,
    currentFilePath: null,
    livePreview: null,
    cameraFocusRequest: null,
    trimView: false,
  }));
  resetHistoryPause();
  useEditorStore.temporal.getState().clear();
  useEditorStore.getState().resetWorkTelemetry();
  return nextScene;
}

export function loadScene(scene: Scene): Scene {
  clearClipboard();
  clearImageCropSessionState();
  const normalizedLayers = mapLayerTree(scene.layers, (layer) =>
    layer.type === 'path' ? normalizePathLayer(layer) : layer
  );
  const nextScene: Scene = { ...scene, layers: normalizedLayers };
  const firstArtboardId = getSceneArtboards(nextScene)[0].id;
  useEditorStore.setState((state) => ({
    scene: nextScene,
    documentSessionId: state.documentSessionId + 1,
    selectedIds: [],
    selectedNode: null,
    editingGroupId: null,
    croppingImageId: null,
    cropAspectRatio: null,
    activeArtboardId: firstArtboardId,
    isDirty: false,
    currentFilePath: null,
    livePreview: null,
    cameraFocusRequest: null,
    trimView: false,
  }));
  resetHistoryPause();
  useEditorStore.temporal.getState().clear();
  useEditorStore.getState().resetWorkTelemetry(nextScene.telemetry);
  return nextScene;
}

export function updateArtboard(
  patch: Partial<Pick<Scene, 'name' | 'width' | 'height' | 'dpi' | 'background' | 'unit' | 'print'>>
): Scene {
  const activeId = useEditorStore.getState().activeArtboardId;
  return commitScene((scene) => {
    const nextName =
      patch.name !== undefined ? patch.name.trim() || scene.name : scene.name;
    const nextDpi =
      patch.dpi !== undefined ? clamp(Math.round(patch.dpi), 72, 600) : scene.dpi;
    const nextUnit: DocumentUnit | undefined =
      patch.unit !== undefined ? patch.unit : scene.unit;
    const nextPrint: PrintSettings | undefined =
      patch.print !== undefined ? normalizePrintSettings(patch.print) : scene.print;
    const shouldRescalePhysicalDpi =
      patch.dpi !== undefined &&
      nextDpi !== scene.dpi &&
      patch.width === undefined &&
      patch.height === undefined &&
      (nextUnit === 'mm' || nextUnit === 'cm');
    const dpiRatio = shouldRescalePhysicalDpi ? nextDpi / Math.max(1, scene.dpi) : 1;
    const scaledLayers = shouldRescalePhysicalDpi
      ? scene.layers.map((layer) => ({
          ...layer,
          x: layer.x * dpiRatio,
          y: layer.y * dpiRatio,
          scaleX: layer.scaleX * dpiRatio,
          scaleY: layer.scaleY * dpiRatio,
        }))
      : scene.layers;
    const scaledGuides =
      shouldRescalePhysicalDpi && scene.guides
        ? scene.guides.map((g) => ({
            ...g,
            position: Math.round(g.position * dpiRatio),
          }))
        : scene.guides;

    const metaChanged =
      nextName !== scene.name ||
      nextDpi !== scene.dpi ||
      nextUnit !== scene.unit ||
      !samePrintSettings(nextPrint, scene.print);

    if (scene.artboards && scene.artboards.length > 0) {
      let artboardsChanged = shouldRescalePhysicalDpi;
      const targetId = scene.artboards.some((a) => a.id === activeId)
        ? activeId
        : scene.artboards[0].id;

      const nextArtboards = scene.artboards.map((ab) => {
        if (shouldRescalePhysicalDpi) {
          return {
            ...ab,
            x: Math.round(ab.x * dpiRatio),
            y: Math.round(ab.y * dpiRatio),
            width: clamp(Math.round(ab.width * dpiRatio), 64, 16000),
            height: clamp(Math.round(ab.height * dpiRatio), 64, 16000),
            ...(ab.layoutGrid
              ? {
                  layoutGrid: {
                    ...ab.layoutGrid,
                    gutter: Math.round(ab.layoutGrid.gutter * dpiRatio),
                    marginX: Math.round(ab.layoutGrid.marginX * dpiRatio),
                    marginY: Math.round(ab.layoutGrid.marginY * dpiRatio),
                  },
                }
              : {}),
            ...(ab.id === targetId && patch.background ? { background: patch.background } : {}),
          };
        }
        if (ab.id !== targetId) return ab;
        const w =
          patch.width !== undefined
            ? clamp(Math.round(patch.width), 64, 16000)
            : ab.width;
        const h =
          patch.height !== undefined
            ? clamp(Math.round(patch.height), 64, 16000)
            : ab.height;
        const bg = patch.background ?? ab.background;
        if (w === ab.width && h === ab.height && bg === ab.background) {
          return ab;
        }
        artboardsChanged = true;
        return { ...ab, width: w, height: h, background: bg };
      });

      if (!artboardsChanged && !metaChanged) {
        return scene;
      }

      const first = nextArtboards[0];
      return {
        ...scene,
        name: nextName,
        dpi: nextDpi,
        layers: scaledLayers,
        ...(scaledGuides ? { guides: scaledGuides } : {}),
        ...(nextUnit !== undefined ? { unit: nextUnit } : {}),
        ...(nextPrint !== undefined ? { print: nextPrint } : {}),
        width: first.width,
        height: first.height,
        background: first.background,
        artboards: nextArtboards,
      };
    }

    const nextWidth =
      patch.width !== undefined
        ? clamp(Math.round(patch.width), 64, 16000)
        : shouldRescalePhysicalDpi
          ? clamp(Math.round(scene.width * dpiRatio), 64, 16000)
          : scene.width;
    const nextHeight =
      patch.height !== undefined
        ? clamp(Math.round(patch.height), 64, 16000)
        : shouldRescalePhysicalDpi
          ? clamp(Math.round(scene.height * dpiRatio), 64, 16000)
          : scene.height;
    const nextBg = patch.background ?? scene.background;

    if (
      !metaChanged &&
      !shouldRescalePhysicalDpi &&
      nextWidth === scene.width &&
      nextHeight === scene.height &&
      nextBg === scene.background
    ) {
      return scene;
    }

    return {
      ...scene,
      name: nextName,
      width: nextWidth,
      height: nextHeight,
      dpi: nextDpi,
      background: nextBg,
      layers: scaledLayers,
      ...(scaledGuides ? { guides: scaledGuides } : {}),
      ...(nextUnit !== undefined ? { unit: nextUnit } : {}),
      ...(nextPrint !== undefined ? { print: nextPrint } : {}),
    };
  });
}

export function addArtboard(
  init?: Partial<Omit<Artboard, 'id'>>
): Artboard {
  const activeId = useEditorStore.getState().activeArtboardId;
  let created: Artboard | null = null;

  commitScene((scene) => {
    const base = getSceneArtboards(scene);
    const active = getActiveArtboard(scene, activeId);
    const maxRight = Math.max(...base.map((a) => a.x + a.width));

    created = {
      id: createLayerId('ab'),
      name: init?.name?.trim() || `Артборд ${base.length + 1}`,
      x: init?.x !== undefined ? Math.round(init.x) : maxRight + ARTBOARD_DEFAULT_GAP,
      y: init?.y !== undefined ? Math.round(init.y) : active.y,
      width: clamp(Math.round(init?.width ?? active.width), 64, 16000),
      height: clamp(Math.round(init?.height ?? active.height), 64, 16000),
      background: init?.background ?? active.background,
    };

    const nextArtboards = [...base, created];
    return {
      ...scene,
      width: nextArtboards[0].width,
      height: nextArtboards[0].height,
      background: nextArtboards[0].background,
      artboards: nextArtboards,
    };
  });

  if (!created) {
    return getActiveArtboard(useEditorStore.getState().scene, activeId);
  }
  useEditorStore.setState({ activeArtboardId: (created as Artboard).id });
  return created;
}

export function duplicateArtboard(
  artboardId: string,
  includeLayers = true
): Artboard | null {
  let created: Artboard | null = null;

  commitScene((scene) => {
    const base = getSceneArtboards(scene);
    const source = base.find((a) => a.id === artboardId);
    if (!source) return scene;

    const maxRight = Math.max(...base.map((a) => a.x + a.width));
    const dx = maxRight + ARTBOARD_DEFAULT_GAP - source.x;
    const dy = 0;

    created = {
      id: createLayerId('ab'),
      name: `${source.name} копия`,
      x: source.x + dx,
      y: source.y + dy,
      width: source.width,
      height: source.height,
      background: source.background,
      ...(source.layoutGrid ? { layoutGrid: { ...source.layoutGrid } } : {}),
      ...(source.foldLines?.length
        ? { foldLines: source.foldLines.map((f) => ({ ...f })) }
        : {}),
      ...(source.compositionOverlay && source.compositionOverlay !== 'none'
        ? { compositionOverlay: source.compositionOverlay }
        : {}),
    };

    let nextLayers = scene.layers;
    if (includeLayers) {
      const topToClone = scene.layers.filter((layer) => {
        const b = computeLayerWorldBBox(layer, scene.layers);
        const cx = b.x + b.width / 2;
        const cy = b.y + b.height / 2;
        return (
          cx >= source.x &&
          cx <= source.x + source.width &&
          cy >= source.y &&
          cy <= source.y + source.height
        );
      });
      if (topToClone.length > 0) {
        const { clones: finalized } = cloneLayersWithRemappedRefs(
          topToClone,
          createLayerId,
          { offsetX: dx, offsetY: dy }
        );
        nextLayers = [...scene.layers, ...finalized];
      }
    }

    let nextGuides = scene.guides;
    if (scene.guides && scene.guides.length > 0) {
      const sourceGuides = scene.guides.filter(
        (g) =>
          g.artboardId === source.id ||
          (!g.artboardId &&
            (g.orientation === 'vertical'
              ? g.position >= source.x && g.position <= source.x + source.width
              : g.position >= source.y && g.position <= source.y + source.height))
      );
      if (sourceGuides.length > 0) {
        const clonedGuides: Guide[] = sourceGuides.map((g) => ({
          id: createLayerId('guide'),
          orientation: g.orientation,
          position: Math.round(
            g.position + (g.orientation === 'vertical' ? dx : dy)
          ),
          artboardId: created!.id,
        }));
        nextGuides = [...scene.guides, ...clonedGuides];
      }
    }

    const nextArtboards = [...base, created];
    return {
      ...scene,
      width: nextArtboards[0].width,
      height: nextArtboards[0].height,
      background: nextArtboards[0].background,
      artboards: nextArtboards,
      layers: nextLayers,
      ...(nextGuides ? { guides: nextGuides } : {}),
    };
  });

  if (created) {
    useEditorStore.setState({ activeArtboardId: (created as Artboard).id });
  }
  return created;
}

function normalizeCompositionOverlay(
  raw: CompositionOverlay | undefined
): CompositionOverlay | undefined {
  if (raw === 'thirds' || raw === 'golden' || raw === 'diagonals') {
    return raw;
  }
  return undefined;
}

export function updateArtboardById(
  artboardId: string,
  patch: Partial<
    Pick<
      Artboard,
      | 'name'
      | 'x'
      | 'y'
      | 'width'
      | 'height'
      | 'background'
      | 'layoutGrid'
      | 'foldLines'
      | 'compositionOverlay'
    >
  >
): Scene {
  return commitScene((scene) => {
    const base = getSceneArtboards(scene);
    const idx = base.findIndex((a) => a.id === artboardId);
    if (idx === -1) return scene;

    const target = base[idx];
    const nextGrid =
      patch.layoutGrid !== undefined
        ? normalizeLayoutGrid(patch.layoutGrid)
        : target.layoutGrid;
    const nextFoldLines =
      patch.foldLines !== undefined
        ? normalizeFoldLines(patch.foldLines)
        : target.foldLines;
    const nextCompositionOverlay =
      patch.compositionOverlay !== undefined
        ? normalizeCompositionOverlay(patch.compositionOverlay)
        : normalizeCompositionOverlay(target.compositionOverlay);
    const nextAb: Artboard = {
      ...target,
      name: patch.name !== undefined ? patch.name.trim() || target.name : target.name,
      x: patch.x !== undefined ? Math.round(patch.x) : target.x,
      y: patch.y !== undefined ? Math.round(patch.y) : target.y,
      width:
        patch.width !== undefined
          ? clamp(Math.round(patch.width), 64, 16000)
          : target.width,
      height:
        patch.height !== undefined
          ? clamp(Math.round(patch.height), 64, 16000)
          : target.height,
      background: patch.background ?? target.background,
      ...(nextGrid ? { layoutGrid: nextGrid } : {}),
    };
    if (nextFoldLines && nextFoldLines.length > 0) {
      nextAb.foldLines = nextFoldLines;
    } else {
      delete nextAb.foldLines;
    }
    if (nextCompositionOverlay) {
      nextAb.compositionOverlay = nextCompositionOverlay;
    } else {
      delete nextAb.compositionOverlay;
    }

    if (
      nextAb.name === target.name &&
      nextAb.x === target.x &&
      nextAb.y === target.y &&
      nextAb.width === target.width &&
      nextAb.height === target.height &&
      nextAb.background === target.background &&
      sameLayoutGrid(nextAb.layoutGrid, target.layoutGrid) &&
      sameFoldLines(nextAb.foldLines, target.foldLines) &&
      (nextAb.compositionOverlay ?? 'none') === (target.compositionOverlay ?? 'none')
    ) {
      return scene;
    }

    const dx = nextAb.x - target.x;
    const dy = nextAb.y - target.y;
    let nextGuides = scene.guides;
    if ((dx !== 0 || dy !== 0) && scene.guides && scene.guides.length > 0) {
      let guidesChanged = false;
      const mapped = scene.guides.map((g) => {
        if (g.artboardId !== target.id) return g;
        const delta = g.orientation === 'vertical' ? dx : dy;
        if (delta === 0) return g;
        guidesChanged = true;
        return { ...g, position: g.position + delta };
      });
      if (guidesChanged) nextGuides = mapped;
    }

    const nextArtboards = base.map((ab, i) => (i === idx ? nextAb : ab));
    const first = nextArtboards[0];
    const shouldStoreArray =
      Boolean(scene.artboards) ||
      nextArtboards.length > 1 ||
      first.x !== 0 ||
      first.y !== 0 ||
      first.name !== 'Артборд 1' ||
      Boolean(first.layoutGrid) ||
      Boolean(first.foldLines?.length) ||
      Boolean(first.compositionOverlay && first.compositionOverlay !== 'none');

    return {
      ...scene,
      width: first.width,
      height: first.height,
      background: first.background,
      ...(shouldStoreArray ? { artboards: nextArtboards } : {}),
      ...(nextGuides !== scene.guides ? { guides: nextGuides } : {}),
    };
  });
}

const arrangedScenes = new WeakSet<Scene>();

export function arrangeArtboards(options: {
  columns: number;
  gapX?: number;
  gapY?: number;
}): Scene {
  const columns = clamp(Math.round(options.columns), 1, 12);
  const gapX = clamp(
    Math.round(
      options.gapX !== undefined && Number.isFinite(options.gapX)
        ? options.gapX
        : ARTBOARD_DEFAULT_GAP
    ),
    0,
    4000
  );
  const gapY = clamp(
    Math.round(
      options.gapY !== undefined && Number.isFinite(options.gapY)
        ? options.gapY
        : gapX
    ),
    0,
    4000
  );

  let hasMultipleArtboards = false;
  const resultScene = commitScene((scene) => {
    const base = getSceneArtboards(scene);
    if (base.length <= 1) return scene;
    hasMultipleArtboards = true;

    const startX = base[0].x;
    const startY = base[0].y;
    const rowCount = Math.ceil(base.length / columns);
    const colWidths = new Array<number>(columns).fill(0);
    const rowHeights = new Array<number>(rowCount).fill(0);

    base.forEach((ab, idx) => {
      const col = idx % columns;
      const row = Math.floor(idx / columns);
      if (ab.width > colWidths[col]) colWidths[col] = ab.width;
      if (ab.height > rowHeights[row]) rowHeights[row] = ab.height;
    });

    const colOffsets = new Array<number>(columns).fill(startX);
    for (let c = 1; c < columns; c += 1) {
      colOffsets[c] = colOffsets[c - 1] + colWidths[c - 1] + gapX;
    }
    const rowOffsets = new Array<number>(rowCount).fill(startY);
    for (let r = 1; r < rowCount; r += 1) {
      rowOffsets[r] = rowOffsets[r - 1] + rowHeights[r - 1] + gapY;
    }

    let anyMoved = false;
    const deltas = new Map<string, { dx: number; dy: number }>();
    const nextArtboards = base.map((ab, idx) => {
      const col = idx % columns;
      const row = Math.floor(idx / columns);
      const nextX = Math.round(colOffsets[col]);
      const nextY = Math.round(rowOffsets[row]);
      const dx = nextX - ab.x;
      const dy = nextY - ab.y;
      if (dx !== 0 || dy !== 0) {
        anyMoved = true;
        deltas.set(ab.id, { dx, dy });
        return { ...ab, x: nextX, y: nextY };
      }
      return ab;
    });

    if (!anyMoved) return scene;

    let layersChanged = false;
    const nextLayers = scene.layers.map((layer) => {
      const b = computeLayerWorldBBox(layer, scene.layers);
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      const owner = base.find(
        (ab) =>
          cx >= ab.x &&
          cx <= ab.x + ab.width &&
          cy >= ab.y &&
          cy <= ab.y + ab.height
      );
      if (!owner) return layer;
      const delta = deltas.get(owner.id);
      if (!delta) return layer;
      layersChanged = true;
      return {
        ...layer,
        x: layer.x + delta.dx,
        y: layer.y + delta.dy,
      };
    });

    let guidesChanged = false;
    const activeIdForGuides = useEditorStore.getState().activeArtboardId;
    const nextGuides =
      scene.guides && scene.guides.length > 0
        ? scene.guides.map((g) => {
            let ownerId =
              g.artboardId && base.some((ab) => ab.id === g.artboardId)
                ? g.artboardId
                : undefined;
            if (!ownerId) {
              const matching = base.filter((ab) =>
                g.orientation === 'vertical'
                  ? g.position >= ab.x && g.position <= ab.x + ab.width
                  : g.position >= ab.y && g.position <= ab.y + ab.height
              );
              if (matching.length === 1) {
                ownerId = matching[0].id;
              } else if (matching.length > 1) {
                ownerId =
                  matching.find((ab) => ab.id === activeIdForGuides)?.id ??
                  matching[0].id;
              }
            }
            if (!ownerId) return g;
            const delta = deltas.get(ownerId);
            const shift = delta
              ? g.orientation === 'vertical'
                ? delta.dx
                : delta.dy
              : 0;
            if (shift === 0 && g.artboardId === ownerId) return g;
            guidesChanged = true;
            return {
              ...g,
              position: g.position + shift,
              artboardId: ownerId,
            };
          })
        : scene.guides;

    const first = nextArtboards[0];
    return {
      ...scene,
      width: first.width,
      height: first.height,
      background: first.background,
      artboards: nextArtboards,
      layers: layersChanged ? nextLayers : scene.layers,
      ...(guidesChanged && nextGuides ? { guides: nextGuides } : {}),
    };
  });

  if (hasMultipleArtboards) {
    arrangedScenes.add(resultScene);
    useEditorStore.getState().requestCameraFocus('fit-all');
  }
  return resultScene;
}

export function deleteArtboard(artboardId: string): boolean {
  let deleted = false;
  let fallbackId = PRIMARY_ARTBOARD_ID;

  commitScene((scene) => {
    const base = getSceneArtboards(scene);
    if (base.length <= 1) return scene;
    const next = base.filter((a) => a.id !== artboardId);
    if (next.length === base.length) return scene;

    deleted = true;
    const first = next[0];
    const keepArray =
      next.length > 1 ||
      first.x !== 0 ||
      first.y !== 0 ||
      first.name !== 'Артборд 1' ||
      Boolean(first.layoutGrid) ||
      Boolean(first.foldLines?.length) ||
      Boolean(first.compositionOverlay && first.compositionOverlay !== 'none');
    fallbackId = keepArray ? first.id : PRIMARY_ARTBOARD_ID;

    const result: Scene = {
      ...scene,
      width: first.width,
      height: first.height,
      background: first.background,
    };
    if (scene.guides && scene.guides.length > 0) {
      const remainingGuides = scene.guides.filter((g) => g.artboardId !== artboardId);
      if (remainingGuides.length === 0) {
        delete result.guides;
      } else if (remainingGuides.length !== scene.guides.length) {
        result.guides = remainingGuides;
      }
    }
    if (keepArray) {
      result.artboards = next;
    } else {
      delete result.artboards;
    }
    return result;
  });

  if (deleted) {
    const state = useEditorStore.getState();
    const stillExists = getSceneArtboards(state.scene).some(
      (a) => a.id === state.activeArtboardId
    );
    if (!stillExists || state.activeArtboardId === artboardId) {
      useEditorStore.setState({ activeArtboardId: fallbackId });
    }
  }
  return deleted;
}

export function addGuide(
  orientation: 'horizontal' | 'vertical',
  position: number,
  artboardId?: string
): Guide {
  const st = useEditorStore.getState();
  const resolvedArtboardId =
    artboardId ?? getActiveArtboard(st.scene, st.activeArtboardId).id;
  const guide: Guide = {
    id: createLayerId('guide'),
    orientation,
    position: Number.isFinite(position) ? position : 0,
    ...(resolvedArtboardId ? { artboardId: resolvedArtboardId } : {}),
  };
  commitScene((scene) => ({
    ...scene,
    guides: [...(scene.guides ?? []), guide],
  }));
  return guide;
}

export function updateGuide(
  id: string,
  position: number,
  artboardId?: string
): boolean {
  let updated = false;
  commitScene((scene) => {
    const existing = scene.guides;
    if (!existing || existing.length === 0) return scene;
    let changed = false;
    const next = existing.map((g) => {
      if (g.id !== id) return g;
      const nextPos = Number.isFinite(position) ? position : g.position;
      const nextAbId = artboardId !== undefined ? artboardId : g.artboardId;
      if (nextPos === g.position && nextAbId === g.artboardId) return g;
      changed = true;
      return {
        ...g,
        position: nextPos,
        ...(nextAbId ? { artboardId: nextAbId } : {}),
      };
    });
    if (!changed) return scene;
    updated = true;
    return { ...scene, guides: next };
  });
  return updated;
}

export function copyGuidesToAllArtboards(
  sourceArtboardId?: string
): { copiedCount: number; targetArtboardCount: number } {
  const st = useEditorStore.getState();
  let copiedCount = 0;
  let targetArtboardCount = 0;

  commitScene((scene) => {
    const artboards = getSceneArtboards(scene);
    const existing = scene.guides ?? [];
    if (artboards.length <= 1 || existing.length === 0) {
      return scene;
    }

    const sourceAb = getActiveArtboard(scene, sourceArtboardId ?? st.activeArtboardId);
    const sourceGuides = existing.filter(
      (g) =>
        g.artboardId === sourceAb.id ||
        (!g.artboardId &&
          (g.orientation === 'vertical'
            ? g.position >= sourceAb.x && g.position <= sourceAb.x + sourceAb.width
            : g.position >= sourceAb.y && g.position <= sourceAb.y + sourceAb.height))
    );
    if (sourceGuides.length === 0) {
      return scene;
    }

    const sourceGuideIds = new Set(sourceGuides.map((g) => g.id));
    const nextGuides: Guide[] = existing.map((g) =>
      sourceGuideIds.has(g.id) && !g.artboardId
        ? { ...g, artboardId: sourceAb.id }
        : g
    );

    const targets = artboards.filter((ab) => ab.id !== sourceAb.id);
    const touchedTargets = new Set<string>();

    for (const targetAb of targets) {
      for (const sg of sourceGuides) {
        const rel =
          sg.orientation === 'vertical'
            ? sg.position - sourceAb.x
            : sg.position - sourceAb.y;
        const nextPos = Math.round(
          (sg.orientation === 'vertical' ? targetAb.x : targetAb.y) + rel
        );
        const alreadyExists = nextGuides.some(
          (g) =>
            g.artboardId === targetAb.id &&
            g.orientation === sg.orientation &&
            Math.abs(g.position - nextPos) < 0.5
        );
        if (alreadyExists) continue;
        nextGuides.push({
          id: createLayerId('guide'),
          orientation: sg.orientation,
          position: nextPos,
          artboardId: targetAb.id,
        });
        copiedCount += 1;
        touchedTargets.add(targetAb.id);
      }
    }

    targetArtboardCount = touchedTargets.size;
    if (copiedCount === 0 && nextGuides.every((g, i) => g === existing[i])) {
      return scene;
    }

    return {
      ...scene,
      guides: nextGuides,
    };
  });

  return { copiedCount, targetArtboardCount };
}

export function deleteGuide(id: string): boolean {
  let deleted = false;
  commitScene((scene) => {
    const existing = scene.guides;
    if (!existing || existing.length === 0) return scene;
    const next = existing.filter((g) => g.id !== id);
    if (next.length === existing.length) return scene;
    deleted = true;
    if (next.length === 0) {
      const copy = { ...scene };
      delete copy.guides;
      return copy;
    }
    return { ...scene, guides: next };
  });
  return deleted;
}

export function clearGuides(): void {
  commitScene((scene) => {
    if (!scene.guides || scene.guides.length === 0) return scene;
    const copy = { ...scene };
    delete copy.guides;
    return copy;
  });
}

function diffArtboardLayouts(
  prevScene: Scene,
  nextScene: Scene
): { movedCount: number; countChanged: boolean } {
  const prev = getSceneArtboards(prevScene);
  const next = getSceneArtboards(nextScene);
  const prevMap = new Map(prev.map((ab) => [ab.id, ab] as const));
  let movedCount = 0;
  for (const ab of next) {
    const old = prevMap.get(ab.id);
    if (
      !old ||
      old.x !== ab.x ||
      old.y !== ab.y ||
      old.width !== ab.width ||
      old.height !== ab.height
    ) {
      movedCount += 1;
    }
  }
  return {
    movedCount,
    countChanged: prev.length !== next.length,
  };
}

export function undoCommand(): void {
  const temporal = useEditorStore.temporal.getState();
  if (temporal.pastStates.length === 0) return;
  const prevScene = useEditorStore.getState().scene;
  temporal.undo();
  const curScene = useEditorStore.getState().scene;
  if (curScene !== prevScene) {
    useEditorStore.setState({ isDirty: true, livePreview: null });
  } else if (useEditorStore.getState().livePreview !== null) {
    useEditorStore.setState({ livePreview: null });
  }
  validateSelectionAgainstScene(curScene);
  if (curScene !== prevScene) {
    const diff = diffArtboardLayouts(prevScene, curScene);
    if (diff.movedCount > 0 || diff.countChanged) {
      const latest = useEditorStore.getState();
      latest.requestCameraFocus('focus-artboard', latest.activeArtboardId);
    }
  }
}

export function redoCommand(): void {
  const temporal = useEditorStore.temporal.getState();
  if (temporal.futureStates.length === 0) return;
  const prevScene = useEditorStore.getState().scene;
  temporal.redo();
  const curScene = useEditorStore.getState().scene;
  if (curScene !== prevScene) {
    useEditorStore.setState({ isDirty: true, livePreview: null });
  } else if (useEditorStore.getState().livePreview !== null) {
    useEditorStore.setState({ livePreview: null });
  }
  validateSelectionAgainstScene(curScene);
  if (curScene !== prevScene) {
    const diff = diffArtboardLayouts(prevScene, curScene);
    if (arrangedScenes.has(curScene) || diff.movedCount >= 2) {
      useEditorStore.getState().requestCameraFocus('fit-all');
    } else if (diff.movedCount > 0 || diff.countChanged) {
      const latest = useEditorStore.getState();
      latest.requestCameraFocus('focus-artboard', latest.activeArtboardId);
    }
  }
}

function replaceHexInPaint(
  paint: Paint | null | undefined,
  oldHex: string,
  nextHex: string
): { paint: Paint | null | undefined; changed: boolean } {
  if (!paint) return { paint, changed: false };
  if (typeof paint === 'string') {
    const norm = normalizeHexColor(paint);
    if (norm === oldHex) {
      return { paint: nextHex, changed: true };
    }
    return { paint, changed: false };
  }
  if (isGradientPaint(paint)) {
    let anyChanged = false;
    const nextStops = paint.stops.map((s) => {
      const norm = normalizeHexColor(s.color);
      if (norm === oldHex) {
        anyChanged = true;
        return { ...s, color: nextHex };
      }
      return s;
    });
    if (!anyChanged) return { paint, changed: false };
    return {
      paint: { ...paint, stops: nextStops },
      changed: true,
    };
  }
  return { paint, changed: false };
}

export function addColorSwatch(params: {
  name?: string;
  color: string;
  cmyk?: CmykColor;
  global?: boolean;
}): ColorSwatch | null {
  const norm = normalizeHexColor(params.color);
  if (!norm) return null;
  const isGlobal = params.global !== false;
  let result: ColorSwatch | null = null;

  commitScene((scene) => {
    const existing = scene.swatches ?? [];
    if (isGlobal) {
      const dup = existing.find(
        (sw) => sw.global && normalizeHexColor(sw.color) === norm
      );
      if (dup) {
        result = dup;
        return scene;
      }
    }
    const created: ColorSwatch = {
      id: createLayerId('sw'),
      name: params.name?.trim() || norm.toUpperCase(),
      color: norm,
      cmyk: params.cmyk ? clampCmyk(params.cmyk) : hexToCmyk(norm),
      global: isGlobal,
    };
    result = created;
    return {
      ...scene,
      swatches: [...existing, created],
    };
  });

  return result;
}

export function removeColorSwatch(swatchId: string): boolean {
  let removed = false;
  commitScene((scene) => {
    const existing = scene.swatches;
    if (!existing || existing.length === 0) return scene;
    const next = existing.filter((sw) => sw.id !== swatchId);
    if (next.length === existing.length) return scene;
    removed = true;
    if (next.length === 0) {
      const copy = { ...scene };
      delete copy.swatches;
      return copy;
    }
    return { ...scene, swatches: next };
  });
  return removed;
}

export function updateGlobalSwatch(
  swatchId: string,
  nextColor: string,
  nextCmyk?: CmykColor,
  nextName?: string
): boolean {
  const nextHex = normalizeHexColor(nextColor);
  if (!nextHex) return false;

  let updated = false;
  commitScene((scene) => {
    const existing = scene.swatches;
    if (!existing || existing.length === 0) return scene;
    const target = existing.find((sw) => sw.id === swatchId);
    if (!target) return scene;

    const oldHex = normalizeHexColor(target.color) ?? target.color.toLowerCase();
    if (
      target.global &&
      nextHex !== oldHex &&
      existing.some(
        (sw) => sw.id !== swatchId && sw.global && normalizeHexColor(sw.color) === nextHex
      )
    ) {
      return scene;
    }

    const resolvedCmyk = nextCmyk ? clampCmyk(nextCmyk) : hexToCmyk(nextHex);
    const resolvedName = nextName !== undefined ? nextName.trim() || target.name : target.name;

    const nextSwatches = existing.map((sw) =>
      sw.id === swatchId
        ? {
            ...sw,
            name: resolvedName,
            color: nextHex,
            cmyk: resolvedCmyk,
          }
        : sw
    );

    let layersChanged = false;
    const nextLayers =
      target.global && oldHex !== nextHex
        ? mapLayerTree(scene.layers, (layer) => {
            if (layer.type === 'path') {
              const f = replaceHexInPaint(layer.fill, oldHex, nextHex);
              const s = layer.stroke
                ? replaceHexInPaint(layer.stroke.color, oldHex, nextHex)
                : { paint: undefined, changed: false };
              let fillsChanged = false;
              const nextFills = layer.fills?.map((entry) => {
                const res = replaceHexInPaint(entry.paint, oldHex, nextHex);
                if (res.changed && res.paint) {
                  fillsChanged = true;
                  return { ...entry, paint: res.paint };
                }
                return entry;
              });
              let strokesChanged = false;
              const nextStrokes = layer.strokes?.map((entry) => {
                const res = replaceHexInPaint(entry.stroke.color, oldHex, nextHex);
                if (res.changed && res.paint) {
                  strokesChanged = true;
                  return { ...entry, stroke: { ...entry.stroke, color: res.paint } };
                }
                return entry;
              });
              if (!f.changed && !s.changed && !fillsChanged && !strokesChanged) return layer;
              layersChanged = true;
              return {
                ...layer,
                fill: f.paint ?? null,
                ...(fillsChanged ? { fills: nextFills } : {}),
                stroke:
                  layer.stroke && s.changed && s.paint
                    ? { ...layer.stroke, color: s.paint }
                    : layer.stroke,
                ...(strokesChanged ? { strokes: nextStrokes } : {}),
              };
            }
            if (layer.type === 'frame') {
              const f = replaceHexInPaint(layer.fill, oldHex, nextHex);
              const s = layer.stroke
                ? replaceHexInPaint(layer.stroke.color, oldHex, nextHex)
                : { paint: undefined, changed: false };
              let fillsChanged = false;
              const nextFills = layer.fills?.map((entry) => {
                const res = replaceHexInPaint(entry.paint, oldHex, nextHex);
                if (res.changed && res.paint) {
                  fillsChanged = true;
                  return { ...entry, paint: res.paint };
                }
                return entry;
              });
              let strokesChanged = false;
              const nextStrokes = layer.strokes?.map((entry) => {
                const res = replaceHexInPaint(entry.stroke.color, oldHex, nextHex);
                if (res.changed && res.paint) {
                  strokesChanged = true;
                  return { ...entry, stroke: { ...entry.stroke, color: res.paint } };
                }
                return entry;
              });
              if (!f.changed && !s.changed && !fillsChanged && !strokesChanged) return layer;
              layersChanged = true;
              return {
                ...layer,
                fill: f.paint ?? null,
                ...(fillsChanged ? { fills: nextFills } : {}),
                stroke:
                  layer.stroke && s.changed && s.paint
                    ? { ...layer.stroke, color: s.paint }
                    : layer.stroke,
                ...(strokesChanged ? { strokes: nextStrokes } : {}),
              };
            }
            if (layer.type === 'text') {
              const f = replaceHexInPaint(layer.fill, oldHex, nextHex);
              const s = layer.stroke
                ? replaceHexInPaint(layer.stroke.color, oldHex, nextHex)
                : { paint: undefined, changed: false };
              let fillsChanged = false;
              const nextFills = layer.fills?.map((entry) => {
                const res = replaceHexInPaint(entry.paint, oldHex, nextHex);
                if (res.changed && res.paint) {
                  fillsChanged = true;
                  return { ...entry, paint: res.paint };
                }
                return entry;
              });
              let strokesChanged = false;
              const nextStrokes = layer.strokes?.map((entry) => {
                const res = replaceHexInPaint(entry.stroke.color, oldHex, nextHex);
                if (res.changed && res.paint) {
                  strokesChanged = true;
                  return { ...entry, stroke: { ...entry.stroke, color: res.paint } };
                }
                return entry;
              });
              if (!f.changed && !s.changed && !fillsChanged && !strokesChanged) return layer;
              layersChanged = true;
              return {
                ...layer,
                fill: f.paint ?? layer.fill,
                ...(fillsChanged ? { fills: nextFills } : {}),
                stroke:
                  layer.stroke && s.changed && s.paint
                    ? { ...layer.stroke, color: s.paint }
                    : layer.stroke,
                ...(strokesChanged ? { strokes: nextStrokes } : {}),
              };
            }
            return layer;
          })
        : scene.layers;

    updated = true;
    return {
      ...scene,
      swatches: nextSwatches,
      ...(layersChanged ? { layers: nextLayers } : {}),
    };
  });

  return updated;
}
