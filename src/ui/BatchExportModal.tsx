import { useEffect, useRef, useState } from 'react';
import { Archive, Check, Lock, X } from 'lucide-react';
import { getSceneArtboards } from '../core/artboards';
import { exportBatchZipDialog } from '../core/documentFile';
import { useEditorStore } from '../core/store';
import {
  buildBatchExportZip,
  type BatchExportFormat,
} from '../export/batchExport';
import { isTauri } from '../platform/io';
import { Checkbox } from './controls';

interface BatchExportModalProps {
  open: boolean;
  onClose: () => void;
  onNotice?: (message: string) => void;
  onLockedFeature?: (featureName: string) => void;
}

const FORMAT_OPTIONS: Array<{ id: BatchExportFormat; label: string; hint: string }> = [
  { id: 'png1x', label: 'PNG 1×', hint: 'Оригинальный размер' },
  { id: 'png2x', label: 'PNG 2×', hint: 'Retina / HiDPI' },
  { id: 'jpg', label: 'JPG', hint: '92% качество' },
  { id: 'webp', label: 'WebP', hint: 'Лёгкий веб + альфа' },
  { id: 'svg', label: 'SVG', hint: 'Чистый вектор' },
  { id: 'ai', label: 'AI / PDF', hint: 'Полиграфия и слои' },
];

const QUICK_FORMAT_PRESETS: Array<{
  id: string;
  label: string;
  formats: BatchExportFormat[];
}> = [
  { id: 'social_png1x', label: 'PNG 1× (соцсети)', formats: ['png1x'] },
  { id: 'design_pack', label: 'PNG 2× + SVG', formats: ['png2x', 'svg'] },
  { id: 'web_webp', label: 'WebP', formats: ['webp'] },
];

export function BatchExportModal({
  open,
  onClose,
  onNotice,
  onLockedFeature,
}: BatchExportModalProps) {
  const scene = useEditorStore((s) => s.scene);
  const artboards = getSceneArtboards(scene);

  const [selectedArtboardIds, setSelectedArtboardIds] = useState<string[]>(() =>
    artboards.map((ab) => ab.id)
  );
  const [selectedFormats, setSelectedFormats] = useState<BatchExportFormat[]>([
    'png2x',
    'svg',
  ]);
  const [transparentPng, setTransparentPng] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    setSelectedArtboardIds(getSceneArtboards(useEditorStore.getState().scene).map((a) => a.id));
    setProgress(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyRef.current) {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!open) return null;

  const toggleArtboard = (id: string) => {
    setSelectedArtboardIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleFormat = (fmt: BatchExportFormat) => {
    setSelectedFormats((prev) =>
      prev.includes(fmt) ? prev.filter((item) => item !== fmt) : [...prev, fmt]
    );
  };

  const totalFiles = selectedArtboardIds.length * selectedFormats.length;
  const hasAlphaFormat =
    selectedFormats.includes('png1x') ||
    selectedFormats.includes('png2x') ||
    selectedFormats.includes('webp');

  const handleExport = async () => {
    if (totalFiles === 0 || busy) return;
    setBusy(true);
    setProgress({ done: 0, total: totalFiles });
    try {
      const { bytes, fileCount } = await buildBatchExportZip(scene, {
        artboardIds: selectedArtboardIds,
        formats: selectedFormats,
        transparentPng,
        onProgress: (done, total) => setProgress({ done, total }),
      });
      const savedPath = await exportBatchZipDialog(bytes, scene.name);
      if (savedPath) {
        onNotice?.(`Пакетный экспорт готов: ${fileCount} файл(ов) в ZIP`);
        onClose();
      }
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : 'Не удалось выполнить пакетный экспорт');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      className="animate-fade-in ui-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Пакетный экспорт"
        className="animate-modal-in flex max-h-[88vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-ui-border-soft bg-paper-panel ui-surface-shadow"
      >
        <div className="flex h-10 shrink-0 items-center justify-between border-b border-paper-border px-3.5">
          <div className="flex items-center gap-2">
            <Archive className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
            <span className="text-[13px] font-semibold text-paper-ink">
              Пакетный экспорт (.zip)
            </span>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Закрыть"
            className="flex h-6 w-6 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-ink disabled:opacity-40"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-paper-muted">
                Артборды ({selectedArtboardIds.length} из {artboards.length})
              </span>
              {artboards.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedArtboardIds(
                      selectedArtboardIds.length === artboards.length
                        ? []
                        : artboards.map((a) => a.id)
                    )
                  }
                  className="text-[11px] text-paper-accent hover:underline"
                >
                  {selectedArtboardIds.length === artboards.length ? 'Снять все' : 'Выбрать все'}
                </button>
              )}
            </div>
            <div className="max-h-36 divide-y divide-paper-border overflow-y-auto rounded-xl border border-paper-border bg-paper-bg/60">
              {artboards.map((ab) => (
                <div key={ab.id} className="flex items-center justify-between px-3 py-1.5">
                  <Checkbox
                    checked={selectedArtboardIds.includes(ab.id)}
                    onChange={() => toggleArtboard(ab.id)}
                    label={ab.name}
                  />
                  <span className="text-[10.5px] text-paper-muted tabular-nums">
                    {ab.width}×{ab.height}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-medium text-paper-muted">Форматы</span>
            <div className="flex flex-wrap gap-1">
              {QUICK_FORMAT_PRESETS.map((preset) => {
                const isActive =
                  selectedFormats.length === preset.formats.length &&
                  preset.formats.every((f) => selectedFormats.includes(f));
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setSelectedFormats([...preset.formats])}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                      isActive
                        ? 'border-paper-accent bg-paper-accent/15 text-paper-ink'
                        : 'border-paper-border bg-paper-bg/60 text-paper-muted hover:bg-paper-hover hover:text-paper-ink'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {FORMAT_OPTIONS.map((fmt) => {
                const lockedFormat = fmt.id === 'ai' && !isTauri();
                const active = !lockedFormat && selectedFormats.includes(fmt.id);
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    title={lockedFormat ? 'Недоступно в демо-версии' : undefined}
                    onClick={() => {
                      if (lockedFormat) {
                        onLockedFeature?.('Экспорт в Adobe Illustrator (.ai)');
                        return;
                      }
                      toggleFormat(fmt.id);
                    }}
                    className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                      active
                        ? 'border-paper-accent bg-paper-accent/10 text-paper-ink'
                        : lockedFormat
                          ? 'border-paper-border bg-paper-bg/40 text-paper-muted/75 hover:bg-paper-hover/60'
                          : 'border-paper-border bg-paper-bg/50 text-paper-muted hover:text-paper-ink'
                    }`}
                  >
                    <div>
                      <div className="text-[12px] font-medium">{fmt.label}</div>
                      <div className="text-[10px] opacity-75">
                        {lockedFormat ? 'Только в Desktop' : fmt.hint}
                      </div>
                    </div>
                    {lockedFormat ? (
                      <Lock className="h-3.5 w-3.5 shrink-0 text-paper-muted/80" strokeWidth={1.75} />
                    ) : (
                      active && <Check className="h-3.5 w-3.5 text-paper-accent" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className={hasAlphaFormat ? '' : 'opacity-50'}>
            <Checkbox
              checked={transparentPng}
              disabled={!hasAlphaFormat}
              onChange={setTransparentPng}
              label="Прозрачный фон (PNG / WebP)"
            />
          </div>

          {progress && (
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[11px] text-paper-muted tabular-nums">
                <span>Сборка архива…</span>
                <span>
                  {progress.done} / {progress.total}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-ui-control">
                <div
                  className="h-full bg-paper-accent transition-all"
                  style={{
                    width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between border-t border-paper-border bg-paper-bg/60 px-4 py-2.5">
          <span className="text-[11px] text-paper-muted">
            Файлов в архиве: <strong className="text-paper-ink">{totalFiles}</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="h-7 rounded-lg border border-paper-border bg-paper-panel px-3 text-[12px] text-paper-ink hover:bg-paper-hover disabled:opacity-40"
            >
              Отмена
            </button>
            <button
              type="button"
              disabled={totalFiles === 0 || busy}
              onClick={handleExport}
              className="h-7 rounded-lg ui-cta px-3.5 text-[12px] font-medium hover:opacity-90 disabled:opacity-40"
            >
              {busy ? 'Экспорт…' : 'Скачать .zip'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
