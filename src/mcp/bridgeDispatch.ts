import { buildSceneContext, type SceneContextLayer } from '../ai/context';
import { executeTool, normalizeHexColor } from '../ai/tools';
import { getActiveArtboard, getSceneArtboards } from '../core/artboards';
import {
  redoCommand,
  resetDocument,
  runCommandBatch,
  undoCommand,
} from '../core/commands';
import { exportFileName, locusFileName, openWorkspaceBytes } from '../core/documentFile';
import { flattenLayers } from '../core/layerTree';
import { useEditorStore } from '../core/store';
import { buildLocusArchive } from '../export/projectFile';
import { zeroCanvas } from '../export/raster/canvasPool';
import { rasterizeSceneToBytes } from '../export/rasterize';
import { extractSelectionScene } from '../export/selectionScene';
import { sceneToSvg } from '../export/toSvg';

const MAX_EXPORT_SIDE = 16384;
const MAX_EXPORT_PIXELS = 64_000_000;

export interface McpBatchStep {
  tool: string;
  args?: Record<string, unknown>;
}

export interface McpBatchStepResult {
  index: number;
  tool: string;
  ok: boolean;
  result?: Record<string, unknown>;
  error?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function bytesToBase64(bytes: Uint8Array): string {
  const globalBuf = (globalThis as { Buffer?: typeof Buffer }).Buffer;
  if (typeof globalBuf === 'function') {
    return globalBuf.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + chunkSize));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const globalBuf = (globalThis as { Buffer?: typeof Buffer }).Buffer;
  if (typeof globalBuf === 'function') {
    const buf = globalBuf.from(base64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function compactLayer(layer: SceneContextLayer): Record<string, unknown> {
  return {
    id: layer.id,
    name: layer.name,
    type: layer.type,
    visible: layer.visible,
    locked: layer.locked,
    bbox: layer.bbox,
    ...(layer.content !== undefined ? { content: layer.content } : {}),
    ...(layer.children?.length ? { children: layer.children.map(compactLayer) } : {}),
  };
}

function filterContextLayers(
  layers: SceneContextLayer[],
  allowedIds: Set<string>
): SceneContextLayer[] {
  const result: SceneContextLayer[] = [];
  for (const layer of layers) {
    const matchedChildren = layer.children ? filterContextLayers(layer.children, allowedIds) : [];
    if (allowedIds.has(layer.id) || matchedChildren.length > 0) {
      result.push(
        matchedChildren.length > 0 ? { ...layer, children: matchedChildren } : layer
      );
    }
  }
  return result;
}

/**
 * Подставляет ссылки вида "$0.layerId", "$prev.layerId" или "$1.layerIds.0"
 * в аргументы шага внутри locus_batch.
 */
function resolveBatchRefs(
  value: unknown,
  results: Array<Record<string, unknown> | undefined>
): unknown {
  if (typeof value === 'string') {
    const match = value.match(/^\$(prev|\d+)\.([a-zA-Z0-9_.]+)$/);
    if (!match) return value;
    const stepIndex = match[1] === 'prev' ? results.length - 1 : Number(match[1]);
    const stepResult = stepIndex >= 0 && stepIndex < results.length ? results[stepIndex] : undefined;
    if (!stepResult) return value;
    let cursor: unknown = stepResult;
    for (const part of match[2].split('.')) {
      if (Array.isArray(cursor)) {
        const idx = Number(part);
        cursor = Number.isInteger(idx) ? cursor[idx] : undefined;
      } else if (isRecord(cursor)) {
        cursor = cursor[part];
      } else {
        return value;
      }
      if (cursor === undefined) return value;
    }
    return cursor;
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveBatchRefs(item, results));
  }
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = resolveBatchRefs(v, results);
    }
    return out;
  }
  return value;
}

function getDocumentSummary() {
  const state = useEditorStore.getState();
  const temporal = useEditorStore.temporal.getState();
  const artboards = getSceneArtboards(state.scene);
  const flat = flattenLayers(state.scene.layers);
  return {
    name: state.scene.name,
    width: state.scene.width,
    height: state.scene.height,
    dpi: state.scene.dpi,
    background: state.scene.background,
    artboardCount: artboards.length,
    activeArtboardId: state.activeArtboardId,
    layerCount: flat.length,
    topLevelLayerCount: state.scene.layers.length,
    selectedIds: state.selectedIds,
    isDirty: state.isDirty,
    canUndo: temporal.pastStates.length > 0,
    canRedo: temporal.futureStates.length > 0,
  };
}

export async function dispatchMcpMethod(
  method: string,
  rawParams: unknown
): Promise<Record<string, unknown>> {
  const params = isRecord(rawParams) ? rawParams : {};

  switch (method) {
    case 'get_status': {
      return getDocumentSummary();
    }

    case 'get_scene': {
      const state = useEditorStore.getState();
      const ctx = buildSceneContext(state.scene, state.selectedIds);
      const compact = Boolean(params.compact);
      const filterIds = Array.isArray(params.layerIds)
        ? new Set(params.layerIds.filter((id): id is string => typeof id === 'string'))
        : null;
      const filteredLayers =
        filterIds && filterIds.size > 0
          ? filterContextLayers(ctx.layers, filterIds)
          : ctx.layers;
      return {
        ...ctx,
        layers: compact ? filteredLayers.map(compactLayer) : filteredLayers,
        summary: getDocumentSummary(),
      };
    }

    case 'execute_tool': {
      const tool = typeof params.tool === 'string' ? params.tool.trim() : '';
      if (!tool) {
        throw new Error('Параметр tool обязателен');
      }
      const args = isRecord(params.args) ? params.args : {};
      const res = executeTool(tool, args);
      if (!res.ok) {
        throw new Error(res.error);
      }
      if (params.fitCamera === true) {
        useEditorStore.getState().requestCameraFocus('fit-all');
      }
      return {
        tool,
        result: res.result,
        summary: getDocumentSummary(),
      };
    }

    case 'execute_batch': {
      const rawSteps = Array.isArray(params.steps) ? params.steps : null;
      if (!rawSteps || rawSteps.length === 0) {
        throw new Error('steps должен быть непустым массивом шагов { tool, args }');
      }
      if (rawSteps.length > 100) {
        throw new Error('Максимум 100 шагов в одном locus_batch');
      }
      const stopOnError = params.stopOnError !== false;
      const steps: McpBatchStep[] = rawSteps.map((item, idx) => {
        if (!isRecord(item) || typeof item.tool !== 'string' || !item.tool.trim()) {
          throw new Error(`Шаг #${idx}: ожидается объект { tool: string, args?: object }`);
        }
        return {
          tool: item.tool.trim().replace(/^locus_/, ''),
          args: isRecord(item.args) ? item.args : {},
        };
      });

      const stepResults: McpBatchStepResult[] = [];
      const rawResultList: Array<Record<string, unknown> | undefined> = [];
      let failedCount = 0;

      runCommandBatch(() => {
        for (let i = 0; i < steps.length; i += 1) {
          const step = steps[i];
          const resolvedArgs = resolveBatchRefs(step.args ?? {}, rawResultList) as Record<
            string,
            unknown
          >;
          const exec = executeTool(step.tool, resolvedArgs);
          if (exec.ok) {
            rawResultList.push(exec.result);
            stepResults.push({
              index: i,
              tool: step.tool,
              ok: true,
              result: exec.result,
            });
          } else {
            failedCount += 1;
            rawResultList.push(undefined);
            stepResults.push({
              index: i,
              tool: step.tool,
              ok: false,
              error: exec.error,
            });
            if (stopOnError) break;
          }
        }
      });

      if (params.fitCamera === true) {
        useEditorStore.getState().requestCameraFocus('fit-all');
      }

      return {
        completed: stepResults.length,
        total: steps.length,
        failed: failedCount,
        steps: stepResults,
        summary: getDocumentSummary(),
      };
    }

    case 'render_preview': {
      const state = useEditorStore.getState();
      const scope = params.scope === 'selection' ? 'selection' : 'artboard';
      if (scope === 'selection' && state.selectedIds.length === 0) {
        throw new Error('Выделение пусто — нечего экспортировать в режиме selection');
      }
      const artboardId =
        typeof params.artboardId === 'string' && params.artboardId.trim()
          ? params.artboardId.trim()
          : state.activeArtboardId;
      const activeAb = getActiveArtboard(state.scene, artboardId);
      const maxDim =
        typeof params.maxDimension === 'number' && Number.isFinite(params.maxDimension)
          ? Math.max(64, Math.min(2048, Math.round(params.maxDimension)))
          : 1024;
      const baseMax = Math.max(activeAb.width, activeAb.height, 1);
      const requestedScale =
        typeof params.scale === 'number' && Number.isFinite(params.scale)
          ? Math.max(0.1, Math.min(4, params.scale))
          : Math.min(1, maxDim / baseMax);
      const effectiveScale = Math.min(requestedScale, maxDim / baseMax);
      const transparent = Boolean(params.transparent);
      const format =
        params.format === 'jpg' || params.format === 'webp' ? params.format : 'png';
      const quality =
        typeof params.quality === 'number' && Number.isFinite(params.quality)
          ? Math.max(0.1, Math.min(1, params.quality))
          : 0.9;

      const rendered = await rasterizeSceneToBytes(state.scene, {
        format,
        scale: effectiveScale,
        quality,
        transparent,
        backgroundColor: activeAb.background || state.scene.background || '#ffffff',
        scope,
        selectedIds: scope === 'selection' ? state.selectedIds : undefined,
        artboardId,
      });
      zeroCanvas(rendered.canvas);

      const mimeType =
        format === 'jpg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
      return {
        mimeType,
        width: rendered.width,
        height: rendered.height,
        base64: bytesToBase64(rendered.bytes),
      };
    }

    case 'undo': {
      const steps =
        typeof params.steps === 'number' && Number.isFinite(params.steps)
          ? Math.max(1, Math.min(50, Math.round(params.steps)))
          : 1;
      for (let i = 0; i < steps; i += 1) {
        undoCommand();
      }
      return { steps, summary: getDocumentSummary() };
    }

    case 'redo': {
      const steps =
        typeof params.steps === 'number' && Number.isFinite(params.steps)
          ? Math.max(1, Math.min(50, Math.round(params.steps)))
          : 1;
      for (let i = 0; i < steps; i += 1) {
        redoCommand();
      }
      return { steps, summary: getDocumentSummary() };
    }

    case 'new_document': {
      const init: Partial<{
        name: string;
        width: number;
        height: number;
        dpi: number;
        background: string;
      }> = {};
      if (typeof params.name === 'string' && params.name.trim()) {
        init.name = params.name.trim();
      }
      if (typeof params.width === 'number' && Number.isFinite(params.width)) {
        init.width = Math.max(16, Math.min(16000, Math.round(params.width)));
      }
      if (typeof params.height === 'number' && Number.isFinite(params.height)) {
        init.height = Math.max(16, Math.min(16000, Math.round(params.height)));
      }
      if (typeof params.dpi === 'number' && Number.isFinite(params.dpi)) {
        init.dpi = Math.max(36, Math.min(600, Math.round(params.dpi)));
      }
      if (typeof params.background === 'string' && params.background.trim()) {
        init.background = normalizeHexColor(params.background, 'background');
      }
      resetDocument(init);
      useEditorStore.getState().requestCameraFocus('fit-all');
      return {
        summary: getDocumentSummary(),
      };
    }

    case 'open_file_bytes': {
      const fileName = typeof params.fileName === 'string' ? params.fileName.trim() : '';
      const base64 = typeof params.base64 === 'string' ? params.base64 : '';
      if (!fileName || !base64) {
        throw new Error('Требуются fileName и base64');
      }
      const bytes = base64ToBytes(base64);
      const opened = await openWorkspaceBytes(fileName, bytes);
      if (opened.kind === 'task') {
        throw new Error('Файлы заданий практикума (.locus-task) не открываются через MCP');
      }
      useEditorStore.getState().requestCameraFocus('fit-all');
      return {
        fileName,
        warnings: opened.warnings ?? [],
        summary: getDocumentSummary(),
      };
    }

    case 'build_locus_bytes': {
      const state = useEditorStore.getState();
      const bytes = await buildLocusArchive(state.scene);
      return {
        suggestedFileName: locusFileName(state.scene.name),
        byteLength: bytes.byteLength,
        base64: bytesToBase64(bytes),
      };
    }

    case 'export_bytes': {
      const format = typeof params.format === 'string' ? params.format.toLowerCase().trim() : '';
      const state = useEditorStore.getState();
      const artboardId =
        typeof params.artboardId === 'string' && params.artboardId.trim()
          ? params.artboardId.trim()
          : state.activeArtboardId;
      const scope = params.scope === 'selection' ? 'selection' : 'artboard';
      if (scope === 'selection' && state.selectedIds.length === 0) {
        throw new Error('Выделение пусто — нечего экспортировать в режиме selection');
      }

      if (format === 'svg') {
        const svg = await sceneToSvg(state.scene, {
          artboardId: scope === 'artboard' ? artboardId : undefined,
          layerIds: scope === 'selection' && state.selectedIds.length > 0 ? state.selectedIds : undefined,
          embedLocusProject: Boolean(params.embedRoundTrip),
          outlineText: Boolean(params.textAsOutlines),
        });
        const bytes = new TextEncoder().encode(svg);
        return {
          format: 'svg',
          mimeType: 'image/svg+xml',
          suggestedFileName: exportFileName(state.scene.name, 'svg'),
          byteLength: bytes.byteLength,
          text: svg,
          base64: bytesToBase64(bytes),
        };
      }

      if (format === 'png' || format === 'jpg' || format === 'webp') {
        const scale =
          typeof params.scale === 'number' && Number.isFinite(params.scale)
            ? Math.max(0.1, Math.min(4, params.scale))
            : 2;
        const quality =
          typeof params.quality === 'number' && Number.isFinite(params.quality)
            ? Math.max(0.1, Math.min(1, params.quality))
            : 0.92;
        const activeAb = getActiveArtboard(state.scene, artboardId);
        const selectionScene =
          scope === 'selection' && state.selectedIds.length > 0
            ? extractSelectionScene(state.scene, state.selectedIds)
            : null;
        const baseWidth =
          scope === 'selection' ? (selectionScene ?? state.scene).width : activeAb.width;
        const baseHeight =
          scope === 'selection' ? (selectionScene ?? state.scene).height : activeAb.height;
        const exportWidth = Math.max(1, Math.round(baseWidth * scale));
        const exportHeight = Math.max(1, Math.round(baseHeight * scale));
        if (
          exportWidth > MAX_EXPORT_SIDE ||
          exportHeight > MAX_EXPORT_SIDE ||
          exportWidth * exportHeight > MAX_EXPORT_PIXELS
        ) {
          throw new Error(
            `Слишком большой экспорт ${exportWidth}×${exportHeight}: лимит ${MAX_EXPORT_SIDE}px по стороне и ${MAX_EXPORT_PIXELS.toLocaleString('en-US')} пикселей. Уменьшите scale.`
          );
        }
        const rendered = await rasterizeSceneToBytes(state.scene, {
          format,
          scale,
          quality,
          transparent: Boolean(params.transparent),
          backgroundColor: activeAb.background || state.scene.background || '#ffffff',
          scope,
          selectedIds: scope === 'selection' ? state.selectedIds : undefined,
          artboardId,
        });
        zeroCanvas(rendered.canvas);
        const mimeType =
          format === 'jpg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
        return {
          format,
          mimeType,
          width: rendered.width,
          height: rendered.height,
          suggestedFileName: exportFileName(state.scene.name, format === 'webp' ? 'png' : format).replace(
            /\.png$/,
            `.${format}`
          ),
          byteLength: rendered.bytes.byteLength,
          base64: bytesToBase64(rendered.bytes),
        };
      }

      if (format === 'ai') {
        const { sceneToAiBytes } = await import('../export/toAi');
        const bytes = await sceneToAiBytes(state.scene, {
          embedLocusProject: params.embedRoundTrip !== false,
        });
        return {
          format: 'ai',
          mimeType: 'application/pdf',
          suggestedFileName: exportFileName(state.scene.name, 'ai'),
          byteLength: bytes.byteLength,
          base64: bytesToBase64(bytes),
        };
      }

      if (format === 'fig') {
        const { sceneToFigBytes } = await import('../export/toFig');
        const bytes = await sceneToFigBytes(state.scene, {
          embedLocusProject: params.embedRoundTrip !== false,
        });
        return {
          format: 'fig',
          mimeType: 'application/octet-stream',
          suggestedFileName: exportFileName(state.scene.name, 'fig'),
          byteLength: bytes.byteLength,
          base64: bytesToBase64(bytes),
        };
      }

      if (format === 'psd') {
        const { sceneToPsdBytes } = await import('../export/toPsd');
        const scale =
          typeof params.scale === 'number' && Number.isFinite(params.scale)
            ? Math.max(0.5, Math.min(4, params.scale))
            : 1;
        const bytes = await sceneToPsdBytes(state.scene, { scale });
        return {
          format: 'psd',
          mimeType: 'image/vnd.adobe.photoshop',
          suggestedFileName: exportFileName(state.scene.name, 'psd'),
          byteLength: bytes.byteLength,
          base64: bytesToBase64(bytes),
        };
      }

      throw new Error(`Неподдерживаемый формат экспорта «${format}». Доступны: svg, png, jpg, webp, ai, fig, psd`);
    }

    default:
      throw new Error(`Неизвестный RPC-метод MCP: «${method}»`);
  }
}
