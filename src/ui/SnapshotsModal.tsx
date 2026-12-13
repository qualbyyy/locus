import { useEffect, useRef, useState } from 'react';
import { Camera, Check, History, Pencil, RotateCcw, Trash2, X } from 'lucide-react';
import {
  createSceneSnapshot,
  deleteSceneSnapshot,
  renameSceneSnapshot,
  restoreSceneSnapshot,
} from '../core/commands/snapshots';
import { useEditorStore } from '../core/store';
import type { SceneSnapshot } from '../core/types';

const EMPTY_SNAPSHOTS: SceneSnapshot[] = [];

interface SnapshotsModalProps {
  open: boolean;
  onClose: () => void;
  onNotice?: (message: string) => void;
}

export function SnapshotsModal({ open, onClose, onNotice }: SnapshotsModalProps) {
  const snapshots = useEditorStore((s) => s.scene.snapshots) ?? EMPTY_SNAPSHOTS;
  const [nameInput, setNameInput] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [justSaved, setJustSaved] = useState(false);
  const saveTimerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      setJustSaved(false);
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!open) return null;

  const handleCreate = () => {
    const snap = createSceneSnapshot(nameInput);
    setNameInput('');
    onNotice?.(`Снимок «${snap.name}» сохранён`);
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    setJustSaved(true);
    saveTimerRef.current = window.setTimeout(() => {
      setJustSaved(false);
      saveTimerRef.current = null;
    }, 2000);
  };

  const handleRestore = (id: string, name: string) => {
    if (restoreSceneSnapshot(id)) {
      onNotice?.(`Восстановлен снимок «${name}» (можно отменить Ctrl+Z)`);
      onClose();
    }
  };

  const commitRename = (id: string) => {
    if (editingName.trim()) {
      renameSceneSnapshot(id, editingName.trim());
    }
    setEditingId(null);
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="animate-fade-in ui-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Снимки версий"
        className="animate-modal-in flex max-h-[88vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-ui-border-soft bg-paper-panel ui-surface-shadow"
      >
        <div className="flex h-10 shrink-0 items-center justify-between border-b border-paper-border px-3.5">
          <div className="flex items-center gap-2">
            <History className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
            <span className="text-[13px] font-semibold text-paper-ink">
              Снимки версий (.locus)
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="flex h-6 w-6 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCreate();
              }}
              placeholder="Название снимка (необязательно)…"
              className="h-8 min-w-0 flex-1 rounded-lg border border-paper-border bg-paper-bg px-2.5 text-[12px] text-paper-ink placeholder:text-paper-muted/70 outline-none focus:border-paper-accent"
            />
            <button
              type="button"
              onClick={handleCreate}
              className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg ui-cta px-3 text-[12px] font-medium hover:opacity-90"
            >
              {justSaved ? (
                <>
                  <Check className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>Сохранено</span>
                </>
              ) : (
                <>
                  <Camera className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Сохранить</span>
                </>
              )}
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto rounded-xl border border-paper-border bg-paper-bg/60">
            {snapshots.length === 0 ? (
              <div className="px-4 py-8 text-center text-[12px] text-paper-muted">
                Снимков пока нет. Сохраните контрольную точку — она запишется прямо внутрь .locus без дублирования картинок.
              </div>
            ) : (
              <div className="divide-y divide-paper-border">
                {[...snapshots].reverse().map((snap) => (
                  <div
                    key={snap.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-[12px]"
                  >
                    <div className="min-w-0 flex-1">
                      {editingId === snap.id ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            autoFocus
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitRename(snap.id);
                              if (e.key === 'Escape') setEditingId(null);
                            }}
                            className="h-6 min-w-0 flex-1 rounded border border-paper-accent bg-paper-panel px-1.5 text-[12px] text-paper-ink outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => commitRename(snap.id)}
                            className="flex h-6 w-6 items-center justify-center rounded text-paper-accent hover:bg-paper-hover"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="truncate font-medium text-paper-ink">{snap.name}</div>
                          <div className="text-[10.5px] text-paper-muted">
                            {new Date(snap.createdAt).toLocaleString('ru-RU', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}{' '}
                            · {snap.data.layers.length} сл.
                          </div>
                        </>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleRestore(snap.id, snap.name)}
                        title="Восстановить снимок"
                        className="flex h-7 items-center gap-1 rounded-lg border border-paper-border bg-paper-panel px-2 text-[11px] text-paper-ink hover:bg-paper-hover"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Открыть</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(snap.id);
                          setEditingName(snap.name);
                        }}
                        title="Переименовать"
                        className="flex h-7 w-7 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteSceneSnapshot(snap.id)}
                        title="Удалить снимок"
                        className="flex h-7 w-7 items-center justify-center rounded-lg text-paper-muted hover:bg-red-500/15 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
