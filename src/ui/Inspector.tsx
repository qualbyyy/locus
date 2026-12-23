import { useMemo } from 'react';
import {
  Copy,
  Crop,
  Download,
  FileCode2,
  FolderOpen,
  Palette,
  SlidersHorizontal,
  Trash2,
  Ungroup,
  Unlink,
} from 'lucide-react';
import { getActiveArtboard, getSceneArtboards } from '../core/artboards';
import type { AlignMode, AlignReference, TextCaseMode, TextSplitMode } from '../core/commands';
import type { ExportKind } from '../core/documentFile';
import { findLayerById, flattenLayers, formatLayerCount, getParentGroupId, getScopeLayers } from '../core/layerTree';
import type {
  Artboard,
  DocumentUnit,
  Layer,
  LayerEffects,
  PathLayer,
  PrintSettings,
  Scene,
  SmartShapeOptions,
  ToolType,
} from '../core/types';
import type { BooleanOp } from '../engine/booleans';
import type { ImageTraceOptions } from '../engine/imageTrace';
import { CollapsibleSection } from './InspectorControls';
import { HintTooltip } from './HintTooltip';
import { collectDocumentColors, InspectorAppearance } from './inspector/InspectorAppearance';
import { ConstraintsControl } from './inspector/ConstraintsControl';
import { InspectorArtboard } from './inspector/InspectorArtboard';
import {
  InspectorAutoLayoutChildSizing,
  InspectorAutoLayoutSection,
} from './inspector/InspectorAutoLayout';
import { InspectorEffects, type EffectTarget } from './inspector/InspectorEffects';
import {
  InspectorFrameSection,
  InspectorInstanceSection,
} from './inspector/InspectorFrame';
import { InspectorImageTrace } from './inspector/InspectorImageTrace';
import { InspectorMultiSelect } from './inspector/InspectorMultiSelect';
import { InspectorText } from './inspector/InspectorText';
import { InspectorToolOptions } from './inspector/InspectorToolOptions';
import { InspectorTransform } from './inspector/InspectorTransform';
import { InspectorVectorOps } from './inspector/InspectorVectorOps';

interface InspectorProps {
  scene: Scene;
  selectedIds: string[];
  activeArtboardId: string;
  activeTool: ToolType;
  smartShapeOptions: SmartShapeOptions;
  pencilSmoothness: number;
  onChangeSmartShapeOptions: (patch: Partial<SmartShapeOptions>) => void;
  onChangePencilSmoothness: (val: number) => void;
  onSelectArtboard: (artboardId: string) => void;
  onAddArtboard: () => void;
  onDuplicateArtboard: (artboardId: string) => void;
  onDeleteArtboard: (artboardId: string) => void;
  onUpdateArtboard: (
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
    > & {
      dpi?: number;
      unit?: DocumentUnit;
      print?: PrintSettings;
    }
  ) => void;
  showPrintMarks?: boolean;
  onTogglePrintMarks?: () => void;
  onExportArtboard?: (kind: ExportKind, artboardId: string) => void;
  onImportBackgroundImage: () => void;
  onUpdateLayers: (
    layerIds: string[],
    patch: Partial<Layer> | ((layer: Layer) => Layer)
  ) => void;
  onGroupLayers: (layerIds: string[]) => void;
  onUngroupLayers: (layerIds: string[]) => void;
  onEnterGroup: (groupId: string | null) => void;
  onUploadFont: () => void;
  onSmoothLayers: (layerIds: string[]) => void;
  onWobbleLayers: (layerIds: string[], intensity: number) => void;
  onDuplicateLayers: (layerIds: string[]) => void;
  onDeleteLayers: (layerIds: string[]) => void;
  onReorderLayer: (
    layerId: string,
    mode: 'front' | 'back' | 'forward' | 'backward'
  ) => void;
  onAlignLayers: (
    layerIds: string[],
    mode: AlignMode,
    reference?: AlignReference
  ) => void;
  onFlipLayers: (layerIds: string[], axis: 'horizontal' | 'vertical') => void;
  onBooleanOp: (layerIds: string[], operation: BooleanOp) => void;
  onCreateClipMask: (layerIds: string[]) => void;
  onReleaseClipMask: (maskId: string) => void;
  onDetachFromMask: (layerId: string) => void;
  onReplaceImage: (layerId: string) => void;
  onTraceImage: (layerId: string, options: Partial<ImageTraceOptions>) => void;
  onEditTextOnCanvas: (layerId: string) => void;
  onTransformTextCase: (layerIds: string[], mode: TextCaseMode) => void;
  onConvertToOutlines: (layerIds: string[]) => void;
  onSplitText?: (layerIds: string[], mode: TextSplitMode) => void;
  onAttachTextToPath: (textLayerId: string, pathLayerId: string) => void;
  onDetachTextFromPath: (textLayerId: string) => void;
  onApplyTextPathArc?: (textLayerId: string, arc: 'top' | 'bottom') => void;
  onCreateTextOnPath?: (pathLayerId: string) => void;
  onSplitCompound: (layerIds: string[]) => void;
  onCombineCompound: (layerIds: string[]) => void;
  onOffsetLayers: (layerIds: string[], distance: number, copyBehind: boolean) => void;
  onOutlineStroke: (layerIds: string[]) => void;
  onSimplifyLayers: (layerIds: string[]) => void;
  focusedEffect: EffectTarget | null;
  onConsumeFocusedEffect: () => void;
  onUpdateEffects: (layerIds: string[], patch: Partial<LayerEffects> | null) => void;
  onExpandAppearance: (layerIds: string[]) => void;
  onCopySvg: () => void;
  onExportSelectionRaster: () => void;
  onOpenRecolor?: () => void;
}

export function Inspector({
  scene,
  selectedIds,
  activeArtboardId,
  activeTool,
  smartShapeOptions,
  pencilSmoothness,
  onChangeSmartShapeOptions,
  onChangePencilSmoothness,
  onSelectArtboard,
  onAddArtboard,
  onDuplicateArtboard,
  onDeleteArtboard,
  onUpdateArtboard,
  showPrintMarks,
  onTogglePrintMarks,
  onExportArtboard,
  onImportBackgroundImage,
  onUpdateLayers,
  onGroupLayers,
  onUngroupLayers,
  onEnterGroup,
  onUploadFont,
  onSmoothLayers,
  onWobbleLayers,
  onDuplicateLayers,
  onDeleteLayers,
  onReorderLayer,
  onAlignLayers,
  onFlipLayers,
  onBooleanOp,
  onCreateClipMask,
  onReleaseClipMask,
  onDetachFromMask,
  onReplaceImage,
  onTraceImage,
  onEditTextOnCanvas,
  onTransformTextCase,
  onConvertToOutlines,
  onSplitText,
  onAttachTextToPath,
  onDetachTextFromPath,
  onApplyTextPathArc,
  onCreateTextOnPath,
  onSplitCompound,
  onCombineCompound,
  onOffsetLayers,
  onOutlineStroke,
  onSimplifyLayers,
  focusedEffect,
  onConsumeFocusedEffect,
  onUpdateEffects,
  onExpandAppearance,
  onCopySvg,
  onExportSelectionRaster,
  onOpenRecolor,
}: InspectorProps) {
  const artboards = useMemo(() => getSceneArtboards(scene), [scene]);
  const activeArtboard = useMemo(
    () => getActiveArtboard(scene, activeArtboardId),
    [scene, activeArtboardId]
  );

  const selectedLayers = useMemo(() => {
    const out: Layer[] = [];
    for (const id of selectedIds) {
      const found = findLayerById(scene.layers, id);
      if (found) out.push(found);
    }
    return out;
  }, [scene.layers, selectedIds]);
  const singleLayer = selectedLayers.length === 1 ? selectedLayers[0] : null;
  const singleParentId = singleLayer ? getParentGroupId(scene.layers, singleLayer.id) : null;
  const singleScope = singleLayer ? getScopeLayers(scene.layers, singleParentId) : scene.layers;
  const singleIndex = singleLayer
    ? singleScope.findIndex((l) => l.id === singleLayer.id)
    : -1;

  const singleParent = singleParentId ? findLayerById(scene.layers, singleParentId) : null;
  const isChildOfFrame = singleParent?.type === 'frame';
  const isChildOfAutoLayout = Boolean(
    singleParent?.type === 'frame' && singleParent.autoLayout?.enabled
  );
  const allFlatLayers = useMemo(() => flattenLayers(scene.layers), [scene.layers]);
  const referencedMaskIds = useMemo(() => {
    const ids = new Set<string>();
    for (const layer of allFlatLayers) {
      if (layer.clipMaskId) {
        ids.add(layer.clipMaskId);
      }
    }
    return ids;
  }, [allFlatLayers]);
  const attachedPathId =
    selectedLayers.length === 1 && selectedLayers[0].type === 'text'
      ? selectedLayers[0].pathId
      : undefined;
  const availablePaths = useMemo(
    () =>
      allFlatLayers
        .filter(
          (l): l is PathLayer =>
            l.type === 'path' &&
            ((l.visible && !l.locked) || (attachedPathId !== undefined && l.id === attachedPathId))
        )
        .map((l) => ({
          id: l.id,
          name: l.visible ? l.name : `${l.name} (скрыт)`,
          closed: l.subpaths.some((sp) => sp.closed),
        })),
    [allFlatLayers, attachedPathId]
  );

  const isLayerActiveMask = (layer: Layer): boolean =>
    layer.type === 'path' &&
    (Boolean(layer.isClipMask) || referencedMaskIds.has(layer.id));

  const documentColors = useMemo(() => collectDocumentColors(scene), [scene]);

  const contextMeta = (() => {
    if (selectedLayers.length === 0) {
      return {
        title: artboards.length > 1 ? activeArtboard.name : 'Артборд',
        hint: 'Размер, фон, печать и сетка листа',
      };
    }
    if (selectedLayers.length > 1) {
      return {
        title: `Выделено: ${selectedLayers.length}`,
        hint: 'Выравнивание, группировка и объединение',
      };
    }
    switch (singleLayer?.type) {
      case 'path':
        return {
          title: 'Фигура',
          hint: 'Тяните точку в углу, чтобы скруглить',
        };
      case 'text':
        return {
          title: 'Текст',
          hint: 'Двойной клик на холсте — редактировать',
        };
      case 'image':
        return {
          title: 'Картинка',
          hint: 'Двойной клик — обрезка, трассировка и палитра',
        };
      case 'frame':
        return {
          title: singleLayer.isComponent ? 'Компонент' : 'Фрейм',
          hint: 'Контейнер с авто-выравниванием',
        };
      case 'instance':
        return {
          title: 'Копия компонента',
          hint: 'Связана с главным компонентом',
        };
      case 'group':
        return {
          title: `Группа · ${formatLayerCount(singleLayer.children.length)}`,
          hint: 'Двойной клик — войти внутрь группы',
        };
      default:
        return {
          title: 'Слой',
          hint: '',
        };
    }
  })();

  return (
    <section
      data-tour="inspector.root"
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-paper-panel"
    >
      <div className="flex shrink-0 flex-col gap-0.5 border-b border-ui-border-soft px-3 py-2">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
            <span className="truncate text-[12px] font-semibold text-paper-ink">
              {contextMeta.title}
            </span>
            {selectedLayers.length > 0 && artboards.length > 1 && (
              <span
                title={`Активный артборд: ${activeArtboard.name}`}
                className="shrink-0 rounded-md border border-paper-border bg-paper-bg px-1.5 py-0.5 text-[10px] font-medium text-paper-muted"
              >
                {activeArtboard.name}
              </span>
            )}
          </div>
          {onOpenRecolor && (
            <button
              type="button"
              onClick={onOpenRecolor}
              title="Перекрасить макет…"
              className="flex h-6 shrink-0 items-center gap-1 rounded-md border border-paper-border bg-paper-bg px-1.5 text-[10.5px] text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
            >
              <Palette className="h-3 w-3 text-paper-accent" strokeWidth={1.75} />
              <span>Цвета</span>
            </button>
          )}
        </div>
        {contextMeta.hint && (
          <span className="truncate text-[10.5px] text-paper-muted">
            {contextMeta.hint}
          </span>
        )}
      </div>

      <div className="panel-scroll min-h-0 flex-1 pr-0.5">
        <InspectorToolOptions
          activeTool={activeTool}
          smartShapeOptions={smartShapeOptions}
          pencilSmoothness={pencilSmoothness}
          onChangeSmartShapeOptions={onChangeSmartShapeOptions}
          onChangePencilSmoothness={onChangePencilSmoothness}
        />

        {selectedLayers.length === 0 ? (
        <InspectorArtboard
          artboards={artboards}
          activeArtboard={activeArtboard}
          dpi={scene.dpi}
          unit={scene.unit ?? 'px'}
          print={scene.print}
          showPrintMarks={showPrintMarks}
          onTogglePrintMarks={onTogglePrintMarks}
          onSelectArtboard={onSelectArtboard}
          onAddArtboard={onAddArtboard}
          onDuplicateArtboard={onDuplicateArtboard}
          onDeleteArtboard={onDeleteArtboard}
          onUpdateArtboard={onUpdateArtboard}
          onExportArtboard={onExportArtboard}
          onImportBackgroundImage={onImportBackgroundImage}
        />
      ) : singleLayer ? (
        <div className="flex flex-col gap-3 p-3">
          <InspectorTransform
            layer={singleLayer}
            layerIndex={singleIndex}
            totalLayers={singleScope.length}
            onUpdateLayers={onUpdateLayers}
            onAlignLayers={onAlignLayers}
            onFlipLayers={onFlipLayers}
            onReorderLayer={onReorderLayer}
          />

          {singleLayer.type === 'group' && (
            <CollapsibleSection
              title="Группа"
              badge={formatLayerCount(singleLayer.children.length)}
              defaultOpen
            >
              <button
                type="button"
                onClick={() => onEnterGroup(singleLayer.id)}
                className="flex h-7 items-center justify-center gap-1.5 rounded-lg bg-ui-control text-[12px] text-paper-ink transition-colors hover:bg-paper-hover"
              >
                <FolderOpen className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
                <span>Войти в группу</span>
              </button>
              <button
                type="button"
                onClick={() => onUngroupLayers([singleLayer.id])}
                className="flex h-7 items-center justify-center gap-1.5 rounded-lg bg-ui-control text-[12px] text-paper-ink transition-colors hover:bg-paper-hover"
              >
                <Ungroup className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                <span>Разгруппировать (Ctrl+Shift+G)</span>
              </button>
            </CollapsibleSection>
          )}

          {singleLayer.type === 'path' && (
            <>
              <InspectorAppearance
                layer={singleLayer}
                documentColors={documentColors}
                onUpdateLayers={onUpdateLayers}
              />
              <InspectorVectorOps
                layer={singleLayer}
                onSmoothLayers={onSmoothLayers}
                onSimplifyLayers={onSimplifyLayers}
                onWobbleLayers={onWobbleLayers}
                onOffsetLayers={onOffsetLayers}
                onOutlineStroke={onOutlineStroke}
                onSplitCompound={onSplitCompound}
                onCreateTextOnPath={onCreateTextOnPath}
              />
            </>
          )}

          {singleLayer.type === 'text' && (
            <InspectorText
              layer={singleLayer}
              documentColors={documentColors}
              availablePaths={availablePaths}
              onUpdateLayers={onUpdateLayers}
              onEditTextOnCanvas={onEditTextOnCanvas}
              onTransformTextCase={onTransformTextCase}
              onConvertToOutlines={onConvertToOutlines}
              onSplitText={onSplitText}
              onAttachTextToPath={onAttachTextToPath}
              onDetachTextFromPath={onDetachTextFromPath}
              onApplyTextPathArc={onApplyTextPathArc}
              onUploadFont={onUploadFont}
            />
          )}

          {singleLayer.type === 'image' && (
            <InspectorImageTrace
              layer={singleLayer}
              onReplaceImage={onReplaceImage}
              onTraceImage={onTraceImage}
            />
          )}

          {singleLayer.type === 'frame' && (
            <>
              <InspectorFrameSection
                layer={singleLayer}
                documentColors={documentColors}
                onUpdateLayers={onUpdateLayers}
              />
              <InspectorAutoLayoutSection
                layer={singleLayer}
                onUpdateLayers={onUpdateLayers}
              />
            </>
          )}

          {singleLayer.type === 'instance' && (
            <InspectorInstanceSection layer={singleLayer} />
          )}

          {isChildOfAutoLayout ? (
            <>
              <InspectorAutoLayoutChildSizing
                layer={singleLayer}
                onUpdateLayers={onUpdateLayers}
              />
              <ConstraintsControl
                value={singleLayer.constraints}
                disabledByAutoLayout
                onChange={() => {}}
              />
            </>
          ) : (
            isChildOfFrame && (
              <ConstraintsControl
                value={singleLayer.constraints}
                onChange={(constraints) =>
                  onUpdateLayers([singleLayer.id], { constraints })
                }
              />
            )
          )}

          {(singleLayer.type === 'path' || singleLayer.clipMaskId) && (
            <CollapsibleSection
              title="Маска по форме"
              defaultOpen={
                isLayerActiveMask(singleLayer) || Boolean(singleLayer.clipMaskId)
              }
            >
              {singleLayer.type === 'path' &&
                (isLayerActiveMask(singleLayer) ? (
                  <HintTooltip
                    title="Убрать маску по форме"
                    description="Вернёт нижний слой без обрезки по контуру (снять обтравочную маску)"
                    className="flex w-full"
                  >
                    <button
                      type="button"
                      onClick={() => onReleaseClipMask(singleLayer.id)}
                      className="flex h-7 w-full items-center justify-center gap-1.5 rounded-lg border border-ui-border-soft bg-ui-control text-[12px] text-paper-ink hover:bg-paper-hover"
                    >
                      <Unlink className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
                      <span>Убрать маску</span>
                    </button>
                  </HintTooltip>
                ) : (
                  <HintTooltip
                    title="Сделать маской по форме"
                    description="Обрезает нижний слой по контуру этой фигуры (обтравочная маска)"
                    disabled={singleIndex <= 0}
                    disabledReason="Поместите эту фигуру выше слоя, который хотите обрезать"
                    className="flex w-full"
                  >
                    <button
                      type="button"
                      disabled={singleIndex <= 0}
                      onClick={() => onCreateClipMask([singleLayer.id])}
                      className="flex h-7 w-full items-center justify-center gap-1.5 rounded-lg border border-ui-border-soft bg-ui-control text-[12px] text-paper-ink hover:bg-paper-hover disabled:opacity-40"
                    >
                      <Crop className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                      <span>Сделать маской слоя ниже</span>
                    </button>
                  </HintTooltip>
                ))}
              {singleLayer.clipMaskId && (
                <button
                  type="button"
                  onClick={() => onDetachFromMask(singleLayer.id)}
                  className="flex h-7 items-center justify-center gap-1.5 rounded-lg border border-ui-border-soft bg-ui-control text-[12px] text-paper-ink hover:bg-paper-hover"
                >
                  <Unlink className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                  <span>Открепить от маски</span>
                </button>
              )}
            </CollapsibleSection>
          )}

          <InspectorEffects
            layers={[singleLayer]}
            focusedEffect={focusedEffect}
            onConsumeFocus={onConsumeFocusedEffect}
            onUpdateEffects={onUpdateEffects}
            onExpandAppearance={onExpandAppearance}
          />

          <CollapsibleSection
            title="Экспорт выделения"
            defaultOpen={false}
          >
            <div data-tour="inspector.export" className="flex gap-2">
              <button
                type="button"
                onClick={onCopySvg}
                className="flex h-7 flex-1 items-center justify-center gap-1 rounded-lg border border-ui-border-soft bg-ui-control text-[11px] text-paper-ink hover:bg-paper-hover"
              >
                <FileCode2 className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
                <span>Копировать SVG</span>
              </button>
              <button
                type="button"
                onClick={onExportSelectionRaster}
                className="flex h-7 flex-1 items-center justify-center gap-1 rounded-lg border border-ui-border-soft bg-ui-control text-[11px] text-paper-ink hover:bg-paper-hover"
              >
                <Download className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                <span>Экспорт PNG</span>
              </button>
            </div>
          </CollapsibleSection>

          <CollapsibleSection title="Действия со слоем" defaultOpen>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onDuplicateLayers([singleLayer.id])}
                className="flex h-7 flex-1 items-center justify-center gap-1 rounded-lg border border-ui-border-soft bg-ui-control text-[12px] text-paper-ink hover:bg-paper-hover"
              >
                <Copy className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                <span>Дубль</span>
              </button>
              <button
                type="button"
                onClick={() => onDeleteLayers([singleLayer.id])}
                className="flex h-7 flex-1 items-center justify-center gap-1 rounded-lg border border-ui-border-soft bg-ui-control text-[12px] text-paper-danger hover:bg-paper-hover"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Удалить</span>
              </button>
            </div>
          </CollapsibleSection>
        </div>
      ) : (
        <InspectorMultiSelect
          selectedIds={selectedIds}
          selectedLayers={selectedLayers}
          documentColors={documentColors}
          isLayerActiveMask={isLayerActiveMask}
          focusedEffect={focusedEffect}
          onConsumeFocusedEffect={onConsumeFocusedEffect}
          onUpdateLayers={onUpdateLayers}
          onAlignLayers={onAlignLayers}
          onFlipLayers={onFlipLayers}
          onGroupLayers={onGroupLayers}
          onUngroupLayers={onUngroupLayers}
          onAttachTextToPath={onAttachTextToPath}
          onConvertToOutlines={onConvertToOutlines}
          onBooleanOp={onBooleanOp}
          onCombineCompound={onCombineCompound}
          onCreateClipMask={onCreateClipMask}
          onReleaseClipMask={onReleaseClipMask}
          onDetachFromMask={onDetachFromMask}
          onSmoothLayers={onSmoothLayers}
          onUpdateEffects={onUpdateEffects}
          onExpandAppearance={onExpandAppearance}
          onCopySvg={onCopySvg}
          onExportSelectionRaster={onExportSelectionRaster}
          onDuplicateLayers={onDuplicateLayers}
          onDeleteLayers={onDeleteLayers}
        />
      )}
      </div>
    </section>
  );
}
