import { lazy, Suspense, type RefObject } from 'react';
import type { AppContextMenuState } from '../app/useAppModals';
import { hasCopiedLayers } from '../core/clipboard';
import { updateLayerEffects, updateLayers } from '../core/commands';
import {
  buildContextMenuModel,
  type ContextMenuActionId,
} from '../core/contextMenu';
import type { VectorSaveFormat } from '../core/documentFile';
import { findLayerById } from '../core/layerTree';
import type { ToolbarOrientation, ToolbarPosition } from '../core/settings';
import type {
  DocumentUnit,
  FoldLine,
  Layer,
  PrintSettings,
  Scene,
  SelectedNodeRef,
  ToolType,
} from '../core/types';
import { useEducationLibraryStore } from '../education/libraryStore';
import type { LocusTask } from '../education/taskTypes';
import type { PaperCanvasHandle } from '../engine/PaperCanvas';
import { IS_WEB_DEMO } from '../platform/io';
import { AiTaskIndicator } from './AiTaskIndicator';
import { ContextMenu } from './ContextMenu';
import { DemoLockedModal } from './DemoLockedModal';
import type { HomeSectionId } from './HomeScreen';
import type { EffectTarget } from './inspector/EffectControls';
import type { SettingsTabId } from './SettingsModal';
import { UnsavedChangesModal } from './UnsavedChangesModal';
import { WebWelcomeModal } from './WebWelcomeModal';

const CommandBar = lazy(() =>
  import('./CommandBar').then((m) => ({ default: m.CommandBar }))
);
const EffectModal = lazy(() =>
  import('./inspector/EffectModal').then((m) => ({ default: m.EffectModal }))
);
const PreflightModal = lazy(() =>
  import('./PreflightModal').then((m) => ({ default: m.PreflightModal }))
);
const PrintExportModal = lazy(() =>
  import('./PrintExportModal').then((m) => ({ default: m.PrintExportModal }))
);
const RasterExportModal = lazy(() =>
  import('./RasterExportModal').then((m) => ({ default: m.RasterExportModal }))
);
const VectorExportModal = lazy(() =>
  import('./VectorExportModal').then((m) => ({ default: m.VectorExportModal }))
);
const SnapshotsModal = lazy(() =>
  import('./SnapshotsModal').then((m) => ({ default: m.SnapshotsModal }))
);
const RecolorModal = lazy(() =>
  import('./RecolorModal').then((m) => ({ default: m.RecolorModal }))
);
const BatchExportModal = lazy(() =>
  import('./BatchExportModal').then((m) => ({ default: m.BatchExportModal }))
);
const QrCodeModal = lazy(() =>
  import('./QrCodeModal').then((m) => ({ default: m.QrCodeModal }))
);
import { addArtboard, runCommandBatch } from '../core/commands';
import { mmToPx } from '../core/printCalculator';
const IconCatalogModal = lazy(() =>
  import('./IconCatalogModal').then((m) => ({ default: m.IconCatalogModal }))
);
const RepeatModal = lazy(() =>
  import('./RepeatModal').then((m) => ({ default: m.RepeatModal }))
);
const BlendModal = lazy(() =>
  import('./BlendModal').then((m) => ({ default: m.BlendModal }))
);
const ClassroomConfigModal = lazy(() =>
  import('./education/ClassroomConfigModal').then((m) => ({ default: m.ClassroomConfigModal }))
);
const PrintCalculatorModal = lazy(() =>
  import('./PrintCalculatorModal').then((m) => ({ default: m.PrintCalculatorModal }))
);
const MacrosModal = lazy(() =>
  import('./MacrosModal').then((m) => ({ default: m.MacrosModal }))
);
const FontImportModal = lazy(() =>
  import('./FontImportModal').then((m) => ({ default: m.FontImportModal }))
);
const FindReplacePanel = lazy(() =>
  import('./FindReplacePanel').then((m) => ({ default: m.FindReplacePanel }))
);
const SubmitWorkModal = lazy(() =>
  import('./education/SubmitWorkModal').then((m) => ({ default: m.SubmitWorkModal }))
);
const TaskBuilderModal = lazy(() =>
  import('./education/TaskBuilderModal').then((m) => ({ default: m.TaskBuilderModal }))
);
const TutorialSpotlight = lazy(() =>
  import('./tutorial/TutorialSpotlight').then((m) => ({
    default: m.TutorialSpotlight,
  }))
);

export interface AppModalsHostProps {
  scene: Scene;
  selectedIds: string[];
  selectedLayers: Layer[];
  activeArtboardId: string;
  canvasRef: RefObject<PaperCanvasHandle | null>;
  aiDisabled: boolean;
  toolbarPosition: ToolbarPosition;
  toolbarOrientation: ToolbarOrientation;
  showToolbar: boolean;
  showLayers: boolean;
  showInspector: boolean;
  isFileDragHover: boolean;
  notice: string | null;
  setNotice: (notice: string | null) => void;
  showNotice: (message: string) => void;
  contextMenu: AppContextMenuState | null;
  setContextMenu: (menu: AppContextMenuState | null) => void;
  onContextMenuAction: (action: ContextMenuActionId) => void;
  isCommandBarOpen: boolean;
  setIsCommandBarOpen: (open: boolean) => void;
  preflightTrigger: number;
  setPreflightTrigger: (value: number) => void;
  openCommandBar: () => void;
  closeCommandBar: () => void;
  openSettingsTab: (tab?: SettingsTabId | null) => void;
  isWebWelcomeOpen: boolean;
  setIsWebWelcomeOpen: (open: boolean) => void;
  openHomeSection: (section: HomeSectionId) => void;
  requestOpenProject: () => void;
  onCreateDocument: (opts: {
    name: string;
    width: number;
    height: number;
    dpi: number;
    background: string;
    unit?: DocumentUnit;
    print?: PrintSettings;
    screenCount?: number;
    foldLines?: FoldLine[];
  }) => void;
  hasTutorialHighlight: boolean;
  setPanelsCollapsed: (collapsed: boolean) => void;
  setShowToolbar: (show: boolean) => void;
  setShowLayers: (show: boolean) => void;
  setShowInspector: (show: boolean) => void;
  openTutorial: () => void;
  rasterExportOpen: boolean;
  setRasterExportOpen: (open: boolean) => void;
  rasterExportFormat: 'png' | 'jpg' | 'webp';
  rasterExportScope: 'artboard' | 'selection';
  preflightOpen: boolean;
  setPreflightOpen: (open: boolean) => void;
  setSelectedIds: (ids: string[]) => void;
  setSelectedNode: (node: SelectedNodeRef | null) => void;
  onConvertToOutlines: (ids: string[]) => Promise<void>;
  openPrintExport: () => void;
  printExportOpen: boolean;
  setPrintExportOpen: (open: boolean) => void;
  submitWorkOpen: boolean;
  setSubmitWorkOpen: (open: boolean) => void;
  taskBuilderOpen: boolean;
  setTaskBuilderOpen: (open: boolean) => void;
  editingTaskForBuilder: LocusTask | null;
  setEditingTaskForBuilder: (task: LocusTask | null) => void;
  isUnsavedOpen: boolean;
  isSavingBeforeAction: boolean;
  cancelUnsaved: () => void;
  resolveUnsaved: (decision: 'save' | 'discard') => Promise<void>;
  effectModalTarget: EffectTarget | null;
  setEffectModalTarget: (target: EffectTarget | null) => void;
  vectorExportFormat: VectorSaveFormat | null;
  setVectorExportFormat: (format: VectorSaveFormat | null) => void;
  lockedFeatureName: string | null;
  setLockedFeatureName: (name: string | null) => void;
  snapshotsOpen: boolean;
  setSnapshotsOpen: (open: boolean) => void;
  recolorOpen: boolean;
  setRecolorOpen: (open: boolean) => void;
  batchExportOpen: boolean;
  setBatchExportOpen: (open: boolean) => void;
  qrModalOpen: boolean;
  setQrModalOpen: (open: boolean) => void;
  iconCatalogOpen: boolean;
  setIconCatalogOpen: (open: boolean) => void;
  iconCatalogTab?: 'icons' | 'shapes';
  repeatModalOpen: boolean;
  setRepeatModalOpen: (open: boolean) => void;
  blendModalOpen: boolean;
  setBlendModalOpen: (open: boolean) => void;
  printCalcOpen: boolean;
  setPrintCalcOpen: (open: boolean) => void;
  macrosModalOpen: boolean;
  setMacrosModalOpen: (open: boolean) => void;
  classroomConfigOpen: boolean;
  setClassroomConfigOpen: (open: boolean) => void;
  setActiveTool: (tool: ToolType) => void;
  fontImportOpen: boolean;
  setFontImportOpen: (open: boolean) => void;
  findReplaceOpen: boolean;
  setFindReplaceOpen: (open: boolean) => void;
}

export function AppModalsHost({
  scene,
  selectedIds,
  selectedLayers,
  activeArtboardId,
  canvasRef,
  aiDisabled,
  toolbarPosition,
  toolbarOrientation,
  showToolbar,
  showLayers,
  showInspector,
  isFileDragHover,
  notice,
  setNotice,
  showNotice,
  contextMenu,
  setContextMenu,
  onContextMenuAction,
  isCommandBarOpen,
  setIsCommandBarOpen,
  preflightTrigger,
  setPreflightTrigger,
  openCommandBar,
  closeCommandBar,
  openSettingsTab,
  isWebWelcomeOpen,
  setIsWebWelcomeOpen,
  openHomeSection,
  requestOpenProject,
  onCreateDocument,
  hasTutorialHighlight,
  setPanelsCollapsed,
  setShowToolbar,
  setShowLayers,
  setShowInspector,
  openTutorial,
  rasterExportOpen,
  setRasterExportOpen,
  rasterExportFormat,
  rasterExportScope,
  preflightOpen,
  setPreflightOpen,
  setSelectedIds,
  setSelectedNode,
  onConvertToOutlines,
  openPrintExport,
  printExportOpen,
  setPrintExportOpen,
  submitWorkOpen,
  setSubmitWorkOpen,
  taskBuilderOpen,
  setTaskBuilderOpen,
  editingTaskForBuilder,
  setEditingTaskForBuilder,
  isUnsavedOpen,
  isSavingBeforeAction,
  cancelUnsaved,
  resolveUnsaved,
  effectModalTarget,
  setEffectModalTarget,
  vectorExportFormat,
  setVectorExportFormat,
  lockedFeatureName,
  setLockedFeatureName,
  snapshotsOpen,
  setSnapshotsOpen,
  recolorOpen,
  setRecolorOpen,
  batchExportOpen,
  setBatchExportOpen,
  qrModalOpen,
  setQrModalOpen,
  iconCatalogOpen,
  setIconCatalogOpen,
  iconCatalogTab = 'icons',
  repeatModalOpen,
  setRepeatModalOpen,
  blendModalOpen,
  setBlendModalOpen,
  printCalcOpen,
  setPrintCalcOpen,
  macrosModalOpen,
  setMacrosModalOpen,
  classroomConfigOpen,
  setClassroomConfigOpen,
  setActiveTool,
  fontImportOpen,
  setFontImportOpen,
  findReplaceOpen,
  setFindReplaceOpen,
}: AppModalsHostProps) {
  return (
    <>
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={buildContextMenuModel({
            area: contextMenu.area,
            layerIds: contextMenu.layerIds,
            hasCopiedLayers: hasCopiedLayers(),
            hasGroupSelected: contextMenu.layerIds.some(
              (id) => findLayerById(scene.layers, id)?.type === 'group'
            ),
            hasOutlinedTextSelected: contextMenu.layerIds.some((id) => {
              const l = findLayerById(scene.layers, id);
              return (
                l?.type === 'path' &&
                !l.locked &&
                Boolean(l.glyphGroups && l.glyphGroups.length > 1)
              );
            }),
            hasCompoundPathSelected: contextMenu.layerIds.some((id) => {
              const l = findLayerById(scene.layers, id);
              return l?.type === 'path' && !l.locked && l.subpaths.length > 1;
            }),
            aiDisabled,
            toolbarPosition,
            toolbarOrientation,
            showToolbar,
            showLayers,
            showInspector,
          })}
          onAction={onContextMenuAction}
          onClose={() => setContextMenu(null)}
        />
      )}

      {isFileDragHover && !fontImportOpen && (
        <div className="pointer-events-none fixed inset-3 z-50 flex items-center justify-center rounded-2xl border border-dashed border-paper-accent bg-paper-bg/85">
          <div className="rounded-xl border border-ui-border-soft bg-paper-panel px-4 py-2 text-[13px] font-medium text-paper-ink ui-surface-shadow">
            {IS_WEB_DEMO
              ? 'Отпустите .locus, .svg, шрифт (.ttf, .otf, .woff2) или изображение (PNG, JPEG, WebP)'
              : 'Отпустите .locus, .svg, .ai, .fig, шрифт (.ttf, .otf, .woff2) или изображение (PNG, JPEG, WebP)'}
          </div>
        </div>
      )}

      {notice && (
        <div
          onClick={() => setNotice(null)}
          className="animate-rise fixed bottom-8 left-1/2 z-40 -translate-x-1/2 cursor-pointer rounded-xl border border-ui-border-soft bg-ui-elevated px-3.5 py-2 text-[12px] font-medium text-paper-ink ui-surface-shadow"
        >
          {notice}
        </div>
      )}

      {!IS_WEB_DEMO && !aiDisabled && (isCommandBarOpen || preflightTrigger > 0) && (
        <Suspense fallback={null}>
          <CommandBar
            isOpen={isCommandBarOpen}
            preflightTrigger={preflightTrigger}
            onPreflightConsumed={() => setPreflightTrigger(0)}
            onClose={closeCommandBar}
            onOpenSettings={(tab) => {
              setIsCommandBarOpen(false);
              openSettingsTab(tab ?? null);
            }}
          />
        </Suspense>
      )}

      {!IS_WEB_DEMO && !aiDisabled && <AiTaskIndicator onOpen={openCommandBar} />}

      <WebWelcomeModal
        isOpen={isWebWelcomeOpen}
        onStartNewDocument={() => {
          setIsWebWelcomeOpen(false);
          openHomeSection('create');
        }}
        onOpenProject={() => {
          setIsWebWelcomeOpen(false);
          requestOpenProject();
        }}
        onQuickCreatePreset={(preset) => {
          setIsWebWelcomeOpen(false);
          onCreateDocument({
            name: preset.name,
            width: preset.width,
            height: preset.height,
            dpi: 72,
            background: '#ffffff',
            unit: 'px',
            screenCount: 1,
          });
        }}
        onDismiss={() => setIsWebWelcomeOpen(false)}
      />

      {hasTutorialHighlight && (
        <Suspense fallback={null}>
          <TutorialSpotlight
            onEnsurePanel={(panel) => {
              if (panel) setPanelsCollapsed(false);
              if (panel === 'toolbar') setShowToolbar(true);
              else if (panel === 'layers') setShowLayers(true);
              else if (panel === 'inspector') setShowInspector(true);
            }}
            onReturnToLesson={openTutorial}
            onLessonCompleted={(title) => showNotice(`Урок «${title}» пройден!`)}
          />
        </Suspense>
      )}

      {rasterExportOpen && (
        <Suspense fallback={null}>
          <RasterExportModal
            isOpen={rasterExportOpen}
            scene={scene}
            selectedIds={selectedIds}
            activeArtboardId={activeArtboardId}
            initialFormat={rasterExportFormat}
            initialScope={rasterExportScope}
            onClose={() => setRasterExportOpen(false)}
            onExported={(target) => showNotice(`Экспортировано: ${target}`)}
            onError={(msg) => showNotice(msg)}
          />
        </Suspense>
      )}

      {preflightOpen && (
        <Suspense fallback={null}>
          <PreflightModal
            isOpen={preflightOpen}
            scene={scene}
            activeArtboardId={activeArtboardId}
            onClose={() => setPreflightOpen(false)}
            onFocusLayer={(layerId) => {
              setPreflightOpen(false);
              setSelectedIds([layerId]);
              setSelectedNode(null);
              requestAnimationFrame(() => {
                canvasRef.current?.zoomToSelection();
              });
            }}
            onFixPureBlack={(layerId) => {
              updateLayers([layerId], { fill: '#000000' });
              showNotice('Применён чистый чёрный 100% Black (0/0/0/100)');
            }}
            onOutlineAllText={async (ids) => {
              await onConvertToOutlines(ids);
              showNotice('Текст переведён в кривые');
            }}
            onOpenPrintExport={openPrintExport}
          />
        </Suspense>
      )}

      {!IS_WEB_DEMO && (
        <Suspense fallback={null}>
          {printExportOpen && (
            <PrintExportModal
              isOpen={printExportOpen}
              scene={scene}
              activeArtboardId={activeArtboardId}
              onClose={() => setPrintExportOpen(false)}
              onExported={(target) => showNotice(`Экспортирован печатный PDF: ${target}`)}
              onError={(msg) => showNotice(msg)}
            />
          )}

          {submitWorkOpen && (
            <SubmitWorkModal
              isOpen={submitWorkOpen}
              scene={scene}
              onClose={() => setSubmitWorkOpen(false)}
              onNotice={showNotice}
              onOpenPreflight={() => {
                setSubmitWorkOpen(false);
                setPreflightOpen(true);
              }}
            />
          )}

          {taskBuilderOpen && (
            <TaskBuilderModal
              isOpen={taskBuilderOpen}
              currentScene={scene}
              editingTask={editingTaskForBuilder}
              onClose={() => {
                setTaskBuilderOpen(false);
                setEditingTaskForBuilder(null);
              }}
              onSaveToLibrary={(task) => {
                const saved = useEducationLibraryStore.getState().saveTask(task);
                showNotice(`Задание «${saved.title}» сохранено в практикум`);
              }}
              onSaved={(target) => showNotice(`Задание сохранено: ${target}`)}
              onError={showNotice}
            />
          )}
        </Suspense>
      )}

      <UnsavedChangesModal
        isOpen={isUnsavedOpen}
        documentName={scene.name}
        isSaving={isSavingBeforeAction}
        onCancel={cancelUnsaved}
        onDiscard={() => void resolveUnsaved('discard')}
        onSave={() => void resolveUnsaved('save')}
      />

      {effectModalTarget && (
        <Suspense fallback={null}>
          <EffectModal
            target={effectModalTarget}
            layers={selectedLayers}
            onClose={() => setEffectModalTarget(null)}
            onApply={(ids, patch) => {
              updateLayerEffects(ids, patch);
            }}
          />
        </Suspense>
      )}

      {vectorExportFormat !== null && (
        <Suspense fallback={null}>
          <VectorExportModal
            isOpen={vectorExportFormat !== null}
            initialFormat={vectorExportFormat}
            scene={scene}
            activeArtboardId={activeArtboardId}
            onClose={() => setVectorExportFormat(null)}
            onSaved={(target, formatLabel) => {
              showNotice(`Сохранено (${formatLabel}): ${target}`);
            }}
            onError={showNotice}
            onLockedFeature={setLockedFeatureName}
          />
        </Suspense>
      )}

      {snapshotsOpen && (
        <Suspense fallback={null}>
          <SnapshotsModal
            open={snapshotsOpen}
            onClose={() => setSnapshotsOpen(false)}
            onNotice={showNotice}
          />
        </Suspense>
      )}

      {recolorOpen && (
        <Suspense fallback={null}>
          <RecolorModal
            open={recolorOpen}
            onClose={() => setRecolorOpen(false)}
            onNotice={showNotice}
          />
        </Suspense>
      )}

      {batchExportOpen && (
        <Suspense fallback={null}>
          <BatchExportModal
            open={batchExportOpen}
            onClose={() => setBatchExportOpen(false)}
            onNotice={showNotice}
            onLockedFeature={setLockedFeatureName}
          />
        </Suspense>
      )}

      {qrModalOpen && (
        <Suspense fallback={null}>
          <QrCodeModal
            isOpen={qrModalOpen}
            scene={scene}
            activeArtboardId={activeArtboardId}
            onClose={() => setQrModalOpen(false)}
            onInserted={(msg) => {
              setActiveTool('select');
              showNotice(msg);
            }}
          />
        </Suspense>
      )}

      {iconCatalogOpen && (
        <Suspense fallback={null}>
          <IconCatalogModal
            initialTab={iconCatalogTab}
            onClose={() => setIconCatalogOpen(false)}
            onNotice={showNotice}
            onInserted={(msg) => {
              setActiveTool('select');
              showNotice(msg);
            }}
          />
        </Suspense>
      )}

      {repeatModalOpen && (
        <Suspense fallback={null}>
          <RepeatModal
            open={repeatModalOpen}
            selectedIds={selectedIds}
            onClose={() => setRepeatModalOpen(false)}
            onApplied={(msg) => showNotice(msg)}
          />
        </Suspense>
      )}

      {blendModalOpen && (
        <Suspense fallback={null}>
          <BlendModal
            open={blendModalOpen}
            selectedIds={selectedIds}
            onClose={() => setBlendModalOpen(false)}
            onApplied={(msg) => showNotice(msg)}
          />
        </Suspense>
      )}

      {classroomConfigOpen && (
        <Suspense fallback={null}>
          <ClassroomConfigModal
            open={classroomConfigOpen}
            onClose={() => setClassroomConfigOpen(false)}
            onNotice={showNotice}
          />
        </Suspense>
      )}

      {printCalcOpen && (
        <Suspense fallback={null}>
          <PrintCalculatorModal
            open={printCalcOpen}
            documentDpi={scene.dpi ?? 96}
            onClose={() => setPrintCalcOpen(false)}
            onCreateArtboard={({ name, widthMm, heightMm }) => {
              const docDpi = scene.dpi ?? 96;
              const widthPx = mmToPx(widthMm, docDpi);
              const heightPx = mmToPx(heightMm, docDpi);
              runCommandBatch(() => {
                addArtboard({
                  name,
                  width: widthPx,
                  height: heightPx,
                });
              });
              showNotice(`Создан артборд: ${name} (${widthPx}×${heightPx} px @ ${docDpi} DPI)`);
            }}
          />
        </Suspense>
      )}

      {macrosModalOpen && (
        <Suspense fallback={null}>
          <MacrosModal
            open={macrosModalOpen}
            onClose={() => setMacrosModalOpen(false)}
            onExecuted={(msg) => showNotice(msg)}
          />
        </Suspense>
      )}

      {fontImportOpen && (
        <Suspense fallback={null}>
          <FontImportModal
            isOpen={fontImportOpen}
            onClose={() => setFontImportOpen(false)}
            onImported={showNotice}
          />
        </Suspense>
      )}

      {findReplaceOpen && (
        <Suspense fallback={null}>
          <FindReplacePanel
            isOpen={findReplaceOpen}
            scene={scene}
            onClose={() => setFindReplaceOpen(false)}
            onFocusLayer={(layerId) => {
              setSelectedIds([layerId]);
              setSelectedNode(null);
              requestAnimationFrame(() => {
                canvasRef.current?.zoomToSelection();
              });
            }}
            onNotice={showNotice}
          />
        </Suspense>
      )}

      <DemoLockedModal
        featureName={lockedFeatureName}
        onClose={() => setLockedFeatureName(null)}
      />
    </>
  );
}
