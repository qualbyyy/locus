import { useEffect } from 'react';
import {
  ArrowUpRight,
  Check,
  Download,
  FilePlus2,
  FolderOpen,
  Lock,
  X,
} from 'lucide-react';
import { APP_INFO } from '../core/appInfo';
import { LocusMark } from './LocusMark';

interface QuickPreset {
  label: string;
  name: string;
  width: number;
  height: number;
  meta: string;
}

const QUICK_PRESETS: QuickPreset[] = [
  { label: 'Пост', name: 'Пост 1080×1080', width: 1080, height: 1080, meta: '1080×1080' },
  { label: 'Экран', name: 'Экран 1440×900', width: 1440, height: 900, meta: '1440×900' },
  { label: 'Слайд', name: 'Слайд 1920×1080', width: 1920, height: 1080, meta: '1920×1080' },
];

const DEMO_AVAILABLE_ITEMS = [
  'Векторное перо и фигуры',
  'Слои, маски и автолейаут',
  'Экспорт PNG и SVG',
  'Сохранение проекта (.locus)',
];

const DESKTOP_ONLY_ITEMS = [
  'ИИ-ассистент',
  'Полиграфия и печатный PDF',
  'Экспорт PSD / AI',
  'Переназначение горячих клавиш',
  'Системные шрифты и автосейв',
  'Практикумы и проверка макета',
];

interface WebWelcomeModalProps {
  isOpen: boolean;
  onStartNewDocument: () => void;
  onOpenProject: () => void;
  onQuickCreatePreset?: (preset: { name: string; width: number; height: number }) => void;
  onDismiss: () => void;
}

export function WebWelcomeModal({
  isOpen,
  onStartNewDocument,
  onOpenProject,
  onQuickCreatePreset,
  onDismiss,
}: WebWelcomeModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onDismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onDismiss]);

  if (!isOpen) return null;

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onDismiss();
        }
      }}
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      style={{
        backgroundImage:
          'radial-gradient(rgba(255, 255, 255, 0.06) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      }}
    >
      <div className="animate-modal-in grid w-full max-w-2xl grid-cols-1 overflow-hidden rounded-2xl border border-ui-border-soft bg-paper-panel ui-surface-shadow md:grid-cols-[1.15fr_0.85fr]">
        {/* Left column: main actions and quick presets */}
        <div className="flex flex-col justify-between p-6">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <LocusMark variant="squircle" size={44} />
                <div className="flex items-center gap-2">
                  <span className="font-brand text-[20px] font-bold tracking-tight text-paper-ink">
                    Locus
                  </span>
                  <span className="rounded-full bg-paper-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--tool-active-fg)]">
                    DEMO
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={onDismiss}
                title="Перейти на холст (Esc)"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-paper-muted hover:bg-ui-control hover:text-paper-ink md:hidden"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <h1 className="mt-5 text-[18px] font-semibold leading-snug text-paper-ink">
              Векторный редактор в браузере
            </h1>
            <p className="mt-1.5 text-[13px] leading-relaxed text-paper-muted">
              Создайте макет с нуля или откройте готовый файл. Без регистрации и установки.
            </p>

            <div className="mt-5 flex flex-col gap-2">
              <button
                type="button"
                onClick={onStartNewDocument}
                className="ui-cta flex h-9 w-full items-center justify-center gap-2 rounded-xl px-3.5 text-[13px] font-medium"
              >
                <FilePlus2 className="h-4 w-4" strokeWidth={1.8} />
                <span>Новый макет…</span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onOpenProject}
                  className="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-paper-border bg-ui-control px-3 text-[12px] font-medium text-paper-ink transition-colors hover:bg-paper-hover"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                  <span>Открыть файл…</span>
                </button>

                <a
                  href={`${APP_INFO.repository}/releases`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-paper-border bg-ui-control px-3 text-[12px] font-medium text-paper-ink transition-colors hover:bg-paper-hover"
                >
                  <Download className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
                  <span>Скачать</span>
                </a>
              </div>
            </div>
          </div>

          {onQuickCreatePreset && (
            <div className="mt-6">
              <div className="text-[11px] font-medium uppercase tracking-wide text-paper-muted/80">
                Быстрый старт
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {QUICK_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      onQuickCreatePreset({
                        name: preset.name,
                        width: preset.width,
                        height: preset.height,
                      })
                    }
                    className="flex flex-col items-start rounded-xl border border-ui-border-soft bg-paper-bg/70 px-3 py-2 text-left transition-colors hover:border-paper-border hover:bg-ui-control"
                  >
                    <span className="text-[12px] font-medium text-paper-ink">
                      {preset.label}
                    </span>
                    <span className="mt-0.5 font-display text-[10px] text-paper-muted tabular-nums">
                      {preset.meta}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right column: capability comparison */}
        <div className="flex flex-col justify-between border-t border-ui-border-soft bg-paper-bg/60 p-6 md:border-l md:border-t-0">
          <div>
            <div className="hidden justify-end md:flex">
              <button
                type="button"
                onClick={onDismiss}
                title="Перейти на холст (Esc)"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-paper-muted hover:bg-ui-control hover:text-paper-ink"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="md:mt-1">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-paper-ink/90">
                Доступно в веб-демо
              </div>
              <div className="mt-2.5 flex flex-col gap-1.5">
                {DEMO_AVAILABLE_ITEMS.map((item) => (
                  <div
                    key={item}
                    className="flex items-center gap-2 text-[12px] text-paper-ink/90"
                  >
                    <Check className="h-3.5 w-3.5 shrink-0 text-paper-accent" strokeWidth={2} />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-5 border-t border-ui-border-soft pt-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-paper-muted">
                В полной версии для ПК
              </div>
              <div className="mt-2.5 flex flex-col gap-1.5">
                {DESKTOP_ONLY_ITEMS.map((item) => (
                  <div
                    key={item}
                    className="flex items-center gap-2 text-[12px] text-paper-muted"
                  >
                    <Lock className="h-3.5 w-3.5 shrink-0 text-paper-muted/75" strokeWidth={1.8} />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <a
            href={`${APP_INFO.repository}/releases`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-5 inline-flex items-center gap-1 text-[12px] font-medium text-paper-ink underline-offset-4 hover:underline"
          >
            <span>Скачать полную версию</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-paper-muted" strokeWidth={1.75} />
          </a>
        </div>
      </div>
    </div>
  );
}
