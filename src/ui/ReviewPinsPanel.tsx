import { Check, MapPin, RotateCcw, Trash2 } from 'lucide-react';
import {
  deleteReviewPin,
  toggleReviewPinResolved,
  updateReviewPin,
} from '../core/commands/reviewPins';
import { useEditorStore } from '../core/store';
import type { ReviewPin } from '../core/types';

const EMPTY_PINS: ReviewPin[] = [];

export function ReviewPinsPanel() {
  const pins = useEditorStore((s) => s.scene.reviewPins) ?? EMPTY_PINS;
  const pinMode = useEditorStore((s) => s.pinMode);
  const activePinId = useEditorStore((s) => s.activePinId);
  const showResolvedPins = useEditorStore((s) => s.showResolvedPins);
  const setPinMode = useEditorStore((s) => s.setPinMode);
  const setActivePinId = useEditorStore((s) => s.setActivePinId);
  const setShowResolvedPins = useEditorStore((s) => s.setShowResolvedPins);

  const visiblePins = showResolvedPins ? pins : pins.filter((p) => !p.resolved);
  const resolvedCount = pins.filter((p) => p.resolved).length;

  return (
    <div className="flex flex-col gap-2.5 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setPinMode(!pinMode)}
          className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
            pinMode
              ? 'bg-sky-500 text-white'
              : 'bg-ui-control text-paper-ink hover:bg-paper-hover'
          }`}
        >
          <MapPin className="h-3.5 w-3.5" strokeWidth={1.8} />
          {pinMode ? 'Кликните на холст' : 'Поставить заметку'}
        </button>

        {resolvedCount > 0 && (
          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-paper-muted">
            <input
              type="checkbox"
              checked={showResolvedPins}
              onChange={(e) => setShowResolvedPins(e.target.checked)}
              className="accent-sky-400"
            />
            Исправленные ({resolvedCount})
          </label>
        )}
      </div>

      {visiblePins.length === 0 ? (
        <p className="rounded-lg bg-ui-control/40 px-2.5 py-3 text-center text-[11px] text-paper-muted">
          Нет активных заметок на макете
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {visiblePins.map((pin, idx) => {
            const isActive = pin.id === activePinId;
            return (
              <div
                key={pin.id}
                onClick={() => setActivePinId(pin.id)}
                className={`flex flex-col gap-1.5 rounded-lg border p-2 transition-colors ${
                  isActive
                    ? 'border-sky-400 bg-sky-500/10'
                    : 'border-ui-border bg-ui-control/50'
                } ${pin.resolved ? 'opacity-70' : ''}`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[11px] font-medium text-paper-ink">
                    #{idx + 1} {pin.resolved ? '· Исправлено' : ''}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      title={pin.resolved ? 'Открыть снова' : 'Отметить исправленным'}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleReviewPinResolved(pin.id);
                      }}
                      className="rounded p-1 text-paper-muted hover:bg-paper-hover hover:text-emerald-400"
                    >
                      {pin.resolved ? (
                        <RotateCcw className="h-3 w-3" strokeWidth={1.8} />
                      ) : (
                        <Check className="h-3 w-3" strokeWidth={2} />
                      )}
                    </button>
                    <button
                      type="button"
                      title="Удалить заметку"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteReviewPin(pin.id);
                      }}
                      className="rounded p-1 text-paper-muted hover:bg-paper-hover hover:text-paper-danger"
                    >
                      <Trash2 className="h-3 w-3" strokeWidth={1.8} />
                    </button>
                  </div>
                </div>
                <textarea
                  value={pin.text}
                  onChange={(e) => updateReviewPin(pin.id, { text: e.target.value })}
                  placeholder="Текст заметки..."
                  rows={2}
                  className="w-full resize-none rounded-md border border-ui-border bg-ui-panel px-2 py-1 text-[11px] text-paper-ink outline-none focus:border-sky-400"
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
