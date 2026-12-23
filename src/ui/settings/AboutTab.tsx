import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Copy, FileText, Package, Scale, ShieldCheck, X } from 'lucide-react';
import {
  APP_INFO,
  LEGAL_DOCUMENTS,
  formatDiagnostics,
  getRuntimeDiagnostics,
  type AppContactLink,
  type LegalDocument,
} from '../../core/appInfo';
import { isTauri, openExternalUrl } from '../../platform/io';
import { LocusMark } from '../LocusMark';

const LEGAL_DOC_ICONS: Record<LegalDocument['id'], typeof FileText> = {
  eula: FileText,
  license: Scale,
  privacy: ShieldCheck,
  'third-party': Package,
};

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

function renderMarkdownInline(
  text: string,
  onOpenExternal: (url: string) => void,
  onScrollToAnchor: (slug: string) => void
): ReactNode[] {
  const parts: ReactNode[] = [];
  const tokenRe =
    /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|<https?:\/\/[^>]+>)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`md-b-${keyIdx++}`} className="font-semibold text-paper-ink">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={`md-i-${keyIdx++}`} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={`md-c-${keyIdx++}`}
          className="rounded bg-ui-control px-1 py-0.5 font-display text-[11px] text-paper-ink"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('<') && token.endsWith('>')) {
      const url = token.slice(1, -1);
      parts.push(
        <button
          key={`md-au-${keyIdx++}`}
          type="button"
          onClick={() => onOpenExternal(url)}
          className="text-left text-[var(--canvas-selection)] underline underline-offset-2 hover:opacity-85"
        >
          {url}
        </button>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (linkMatch) {
        const [, label, href] = linkMatch;
        if (href.startsWith('#')) {
          parts.push(
            <button
              key={`md-an-${keyIdx++}`}
              type="button"
              onClick={() => onScrollToAnchor(href.slice(1))}
              className="text-left text-[var(--canvas-selection)] underline underline-offset-2 hover:opacity-85"
            >
              {label}
            </button>
          );
        } else if (/^(https?:\/\/|mailto:)/i.test(href)) {
          parts.push(
            <button
              key={`md-lk-${keyIdx++}`}
              type="button"
              onClick={() => onOpenExternal(href)}
              className="text-left text-[var(--canvas-selection)] underline underline-offset-2 hover:opacity-85"
            >
              {label}
            </button>
          );
        } else {
          parts.push(label);
        }
      } else {
        parts.push(token);
      }
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function LegalMarkdown({
  content,
  onOpenExternal,
  scrollContainerRef,
}: {
  content: string;
  onOpenExternal: (url: string) => void;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
}) {
  const handleScrollToAnchor = (slug: string) => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const rawId = `legal-md-${slug}`;
    const escaped =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(rawId)
        : rawId.replace(/[^a-zA-Z0-9_-]/g, '');
    const target = container.querySelector<HTMLElement>(`#${escaped}`);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${blockKey++}`} className="border-ui-border-soft my-2" />);
      i += 1;
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2].trim();
      const id = `legal-md-${slugifyHeading(text)}`;
      const cls =
        level === 1
          ? 'text-[14px] font-semibold text-paper-ink pt-1'
          : level === 2
            ? 'text-[13px] font-semibold text-paper-ink pt-2'
            : 'text-[12px] font-semibold text-paper-ink pt-1';
      blocks.push(
        <div key={`h-${blockKey++}`} id={id} className={cls}>
          {renderMarkdownInline(text, onOpenExternal, handleScrollToAnchor)}
        </div>
      );
      i += 1;
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`ul-${blockKey++}`} className="list-disc space-y-1 pl-5 text-[12px] text-paper-ink/90">
          {items.map((item, idx) => (
            <li key={idx}>
              {renderMarkdownInline(item, onOpenExternal, handleScrollToAnchor)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`ol-${blockKey++}`} className="list-decimal space-y-1 pl-5 text-[12px] text-paper-ink/90">
          {items.map((item, idx) => (
            <li key={idx}>
              {renderMarkdownInline(item, onOpenExternal, handleScrollToAnchor)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !/^#{1,3}\s+/.test(lines[i].trim()) &&
      !/^---+$/.test(lines[i].trim()) &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    blocks.push(
      <p key={`p-${blockKey++}`} className="text-[12px] leading-relaxed text-paper-ink/90">
        {renderMarkdownInline(paraLines.join(' '), onOpenExternal, handleScrollToAnchor)}
      </p>
    );
  }

  return <div className="space-y-2.5">{blocks}</div>;
}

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
  const docScrollRef = useRef<HTMLDivElement | null>(null);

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
        <div className="flex items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-chrome)]/60 p-3.5">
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
        <dl className="grid grid-cols-[150px_1fr] gap-x-3 gap-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-chrome)]/60 px-3.5 py-3 text-[12px]">
          <AboutRow
            label="Версия"
            value={`${APP_INFO.displayVersion} ${isTauri() ? APP_INFO.codename : 'Valdai Demo'}`}
          />
          <AboutRow label="Сборка" value={isTauri() ? APP_INFO.build : 'Web Demo / React'} />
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
                className="ui-press ui-focus-ring flex items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-chrome)]/60 px-3 py-2 text-left transition-colors hover:border-[var(--border-hover)] hover:bg-paper-hover"
              >
                <Icon className="h-3.5 w-3.5 shrink-0 text-paper-muted" strokeWidth={1.75} />
                <span className="min-w-0">
                  <span className="block truncate text-[11.5px] font-medium leading-tight text-paper-ink">
                    {doc.title}
                  </span>
                  <span className="block truncate text-[10.5px] leading-tight text-paper-muted">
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
            className="ui-press ui-focus-ring h-8 rounded-lg border border-[var(--border-subtle)] bg-ui-control px-3 text-[12px] font-medium text-paper-ink shadow-[var(--shadow-btn)] transition-all hover:border-[var(--border-hover)] hover:bg-paper-hover"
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

      <p className="pt-1 text-[10.5px] leading-snug text-paper-muted/60">
        {APP_INFO.licenseSummary}
      </p>

      {activeDoc &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={activeDoc.title}
            onClick={() => setActiveDoc(null)}
            className="animate-fade-in ui-backdrop fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4"
          >
            <div
              onClick={(event) => event.stopPropagation()}
              className="flex max-h-[82vh] w-full max-w-[660px] flex-col overflow-hidden rounded-xl border border-paper-border bg-paper-panel ui-surface-shadow"
            >
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-ui-border-soft px-4 py-2.5">
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-semibold text-paper-ink">
                    {activeDoc.title}
                  </div>
                  <div className="truncate text-[11px] text-paper-muted">
                    {activeDoc.subtitle}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveDoc(null)}
                  aria-label="Закрыть документ"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-hover hover:text-paper-ink"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
              <div ref={docScrollRef} className="panel-scroll min-h-0 flex-1 overflow-y-auto px-4 py-3">
                <LegalMarkdown
                  content={activeDoc.content}
                  scrollContainerRef={docScrollRef}
                  onOpenExternal={(url) => void handleOpenLink(url)}
                />
              </div>
              <div className="flex shrink-0 items-center justify-between gap-2 border-t border-ui-border-soft px-4 py-2.5">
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
          </div>,
          document.body
        )}
    </div>
  );
}
