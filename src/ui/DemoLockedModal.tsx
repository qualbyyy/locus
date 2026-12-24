import { Download, Lock } from 'lucide-react';
import { APP_INFO } from '../core/appInfo';
import { Button, Dialog } from './primitives';

interface DemoLockedModalProps {
  featureName: string | null;
  onClose: () => void;
}

export function DemoLockedModal({ featureName, onClose }: DemoLockedModalProps) {
  return (
    <Dialog
      open={Boolean(featureName)}
      onClose={onClose}
      size="sm"
      layer="confirm"
      title="Недоступно в демо-версии"
      icon={
        <span className="flex h-6 w-6 items-center justify-center rounded-[var(--ui-radius-sm)] border border-paper-border bg-[var(--bg-field)] text-[var(--text-primary)]">
          <Lock className="h-3.5 w-3.5" strokeWidth={1.8} />
        </span>
      }
      headerRight={
        <span className="rounded-full bg-paper-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--tool-active-fg)]">
          DEMO
        </span>
      }
      footer={
        <>
          <span />
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Понятно
            </Button>
            <a
              href={`${APP_INFO.repository}/releases`}
              target="_blank"
              rel="noopener noreferrer"
              className="ui-cta ui-focus-ring inline-flex h-7 items-center gap-1.5 rounded-[var(--ui-radius-sm)] px-3.5 text-[12px] font-medium"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.8} />
              <span>Скачать</span>
            </a>
          </div>
        </>
      }
    >
      <p className="text-[12px] leading-[18px] text-[var(--text-muted)]">
        Функция «{featureName}» доступна только в полной версии Locus для ПК — вместе с ИИ-ассистентом, печатным PDF, импортом/экспортом PSD/AI/FIG, практикумами и системными шрифтами.
      </p>
    </Dialog>
  );
}
