import { useEffect } from 'react';
import { Download, Lock, X } from 'lucide-react';
import { APP_INFO } from '../core/appInfo';

interface DemoLockedModalProps {
  featureName: string | null;
  onClose: () => void;
}

export function DemoLockedModal({ featureName, onClose }: DemoLockedModalProps) {
  useEffect(() => {
    if (!featureName) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [featureName, onClose]);

  if (!featureName) return null;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="animate-fade-in ui-backdrop fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4"
    >
      <div className="animate-modal-in w-full max-w-sm rounded-2xl border border-ui-border-soft bg-paper-panel p-5 ui-surface-shadow">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-paper-border bg-ui-control text-paper-ink">
              <Lock className="h-3.5 w-3.5" strokeWidth={1.8} />
            </span>
            <span className="rounded-full bg-paper-accent px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.06em] text-[var(--tool-active-fg)]">
              DEMO
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Закрыть (Esc)"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-paper-muted hover:bg-ui-control hover:text-paper-ink"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <h2 className="mt-3 text-[15px] font-semibold text-paper-ink">
          Недоступно в демо-версии
        </h2>
        <p className="mt-1.5 text-[12px] leading-relaxed text-paper-muted">
          Функция «{featureName}» доступна только в полной версии Locus для ПК — вместе с ИИ-ассистентом, печатным PDF, импортом/экспортом PSD/AI/FIG, практикумами и системными шрифтами.
        </p>

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-8 rounded-lg border border-paper-border bg-ui-control px-3 text-[12px] font-medium text-paper-ink transition-colors hover:bg-paper-hover"
          >
            Понятно
          </button>
          <a
            href={`${APP_INFO.repository}/releases`}
            target="_blank"
            rel="noopener noreferrer"
            className="ui-cta flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-[12px] font-medium"
          >
            <Download className="h-3.5 w-3.5" strokeWidth={1.8} />
            <span>Скачать</span>
          </a>
        </div>
      </div>
    </div>
  );
}
