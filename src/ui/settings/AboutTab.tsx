import { useEffect, useState } from 'react';
import { Copy, FileText, Package, Scale, ShieldCheck, X } from 'lucide-react';
import {
  APP_INFO,
  LEGAL_DOCUMENTS,
  formatDiagnostics,
  getRuntimeDiagnostics,
  type AppContactLink,
  type LegalDocument,
} from '../../core/appInfo';
import { openExternalUrl } from '../../platform/io';
import { LocusMark } from '../LocusMark';

const LEGAL_DOC_ICONS: Record<LegalDocument['id'], typeof FileText> = {
  eula: FileText,
  license: Scale,
  privacy: ShieldCheck,
  'third-party': Package,
};

function AboutRow({
  label,
  value,
  links,
  onOpenLink,
}: {
  label: string;
  value?: string;
  links?: AppContactLink[];
  onOpenLink?: (url: string) => void;
}) {
  return (
    <>
      <dt className="text-paper-muted">{label}</dt>
      <dd className="break-all text-paper-ink">
        {value}
        {links && links.length > 0 && (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {links.map((link) => (
              <button
                key={link.url}
                type="button"
                onClick={() => onOpenLink?.(link.url)}
                className="text-paper-accent underline underline-offset-2 hover:text-paper-accent-hover"
              >
                {link.label}
              </button>
            ))}
          </span>
        )}
      </dd>
    </>
  );
}

export function AboutTab() {
  const [aboutStatus, setAboutStatus] = useState<string | null>(null);
  const [activeDoc, setActiveDoc] = useState<LegalDocument | null>(null);
  const [docCopyStatus, setDocCopyStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!activeDoc) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setActiveDoc(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [activeDoc]);

  const handleOpenLink = async (url: string) => {
    try {
      await openExternalUrl(url);
      setAboutStatus(null);
    } catch {
      setAboutStatus('Не удалось открыть ссылку');
    }
  };

  const handleCopyDiagnostics = async () => {
    try {
      await navigator.clipboard.writeText(
        formatDiagnostics(getRuntimeDiagnostics())
      );
      setAboutStatus('Сведения скопированы');
    } catch {
      setAboutStatus('Не удалось скопировать сведения');
    }
  };

  const handleCopyDoc = async (doc: LegalDocument) => {
    try {
      await navigator.clipboard.writeText(doc.content);
      setDocCopyStatus('Текст скопирован');
    } catch {
      setDocCopyStatus('Не удалось скопировать');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
          О приложении
        </span>
        <div className="flex items-center gap-3 rounded-xl border border-ui-border-soft bg-paper-bg/50 p-3">
          <LocusMark variant="squircle" size={64} />
          <div className="min-w-0">
            <div className="font-brand text-[15px] font-bold tracking-tight text-paper-ink">
              {APP_INFO.name}
            </div>
            <p className="mt-1 text-[12px] text-paper-muted">
              {APP_INFO.description}
            </p>
          </div>
        </div>
        <dl className="grid grid-cols-[150px_1fr] gap-x-3 gap-y-1.5 text-[12px]">
          <AboutRow label="Версия" value={`${APP_INFO.version} ${APP_INFO.codename}`} />
          <AboutRow label="Сборка" value={APP_INFO.build} />
          <AboutRow label="Лицензия" value={APP_INFO.license} />
          <AboutRow label="Правообладатель" value={APP_INFO.copyright} />
          <AboutRow
            label="Контакты"
            links={APP_INFO.contactsLinks}
            onOpenLink={(url) => void handleOpenLink(url)}
          />
        </dl>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
          Правовая информация
        </span>
        <p className="text-[12px] text-paper-muted">{APP_INFO.licenseSummary}</p>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {LEGAL_DOCUMENTS.map((doc) => {
            const Icon = LEGAL_DOC_ICONS[doc.id];
            return (
              <button
                key={doc.id}
                type="button"
                onClick={() => {
                  setDocCopyStatus(null);
                  setActiveDoc(doc);
                }}
                className="flex items-start gap-2.5 rounded-lg border border-ui-border-soft bg-paper-bg/50 px-2.5 py-2 text-left transition-colors hover:border-paper-border hover:bg-paper-hover"
              >
                <Icon className="mt-0.5 h-4 w-4 shrink-0 text-paper-muted" />
                <span className="min-w-0">
                  <span className="block text-[12px] font-medium text-paper-ink">
                    {doc.title}
                  </span>
                  <span className="block text-[11px] text-paper-muted">
                    {doc.subtitle}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-paper-muted">
          Диагностика
        </span>
        <p className="text-[12px] text-paper-muted">
          Сведения о системе не содержат API-ключей, файлов проекта и изображений.
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyDiagnostics()}
            className="h-7 rounded-lg border border-paper-border bg-paper-panel px-2.5 text-[12px] text-paper-ink hover:bg-paper-hover"
          >
            Скопировать сведения о системе
          </button>
          {aboutStatus && (
            <span className="text-[11px] text-paper-muted">
              {aboutStatus}
            </span>
          )}
        </div>
      </div>

      {activeDoc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={activeDoc.title}
          onClick={() => setActiveDoc(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="flex max-h-[82vh] w-full max-w-[640px] flex-col overflow-hidden rounded-xl border border-paper-border bg-paper-panel shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-ui-border-soft px-4 py-3">
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-paper-ink">
                  {activeDoc.title}
                </div>
                <div className="text-[11px] text-paper-muted">
                  {activeDoc.subtitle}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveDoc(null)}
                aria-label="Закрыть документ"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-y-auto px-4 py-3">
              <pre className="whitespace-pre-wrap font-sans text-[12px] leading-relaxed text-paper-ink">
                {activeDoc.content}
              </pre>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-ui-border-soft px-4 py-2.5">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyDoc(activeDoc)}
                  className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-paper-border bg-paper-bg/60 px-2.5 text-[12px] text-paper-ink hover:bg-paper-hover"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Скопировать текст
                </button>
                {docCopyStatus && (
                  <span className="text-[11px] text-paper-muted">
                    {docCopyStatus}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setActiveDoc(null)}
                className="h-7 rounded-lg border border-paper-border bg-paper-panel px-3 text-[12px] text-paper-ink hover:bg-paper-hover"
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
