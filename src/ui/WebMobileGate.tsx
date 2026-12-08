import { useEffect, useState, type ReactNode } from 'react';
import { Check, Copy, Monitor } from 'lucide-react';
import { APP_INFO } from '../core/appInfo';
import { isTauri } from '../platform/io';
import { LocusMark } from './LocusMark';

const MOBILE_UA_RE =
  /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i;

export interface ViewportProbe {
  width: number;
  height: number;
  coarsePointer: boolean;
  userAgent: string;
}

export function isBlockedWebViewport(probe: ViewportProbe): boolean {
  if (probe.width < 960 || probe.height < 520) {
    return true;
  }
  if (probe.coarsePointer && probe.width < 1024) {
    return true;
  }
  if (MOBILE_UA_RE.test(probe.userAgent) && probe.width < 1024) {
    return true;
  }
  return false;
}

function readViewportProbe(): ViewportProbe {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 800, coarsePointer: false, userAgent: '' };
  }
  const coarsePointer =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse) and (hover: none)').matches
      : false;
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    coarsePointer,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
  };
}

function copyTextFallback(text: string): boolean {
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

export function WebMobileGate({ children }: { children: ReactNode }) {
  const tauri = isTauri();
  const [blocked, setBlocked] = useState<boolean>(() =>
    tauri ? false : isBlockedWebViewport(readViewportProbe())
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (tauri) return;

    const update = () => {
      setBlocked(isBlockedWebViewport(readViewportProbe()));
    };

    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    const mq =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(pointer: coarse) and (hover: none)')
        : null;
    mq?.addEventListener?.('change', update);

    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      mq?.removeEventListener?.('change', update);
    };
  }, [tauri]);

  if (tauri || !blocked) {
    return <>{children}</>;
  }

  const handleCopyLink = async () => {
    const url = typeof window !== 'undefined' ? window.location.href : '';
    if (!url) return;
    let ok = false;
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(url);
        ok = true;
      } catch {
        ok = copyTextFallback(url);
      }
    } else {
      ok = copyTextFallback(url);
    }
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div
      className="flex min-h-dvh w-full items-center justify-center bg-[var(--bg-shell)] p-4 text-paper-ink"
      style={{
        backgroundImage:
          'radial-gradient(var(--border-subtle) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      }}
    >
      <div className="w-full max-w-sm rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-panel)] p-6 ui-surface-shadow">
        <div className="mb-4 flex items-center gap-3">
          <LocusMark variant="squircle" size={44} />
          <div className="flex items-center gap-2">
            <span className="font-brand text-[18px] font-bold tracking-tight text-paper-ink">
              Locus
            </span>
            <span className="rounded-full bg-paper-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--tool-active-fg)]">
              DEMO
            </span>
          </div>
        </div>

        <h1 className="text-[16px] font-semibold leading-snug text-paper-ink">
          Откройте на компьютере
        </h1>
        <p className="mt-1.5 text-[13px] leading-relaxed text-paper-muted">
          Холст, слои и горячие клавиши Locus рассчитаны на экран от 960 px, мышь и клавиатуру.
        </p>

        <div className="mt-5 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => void handleCopyLink()}
            className="ui-cta flex h-9 w-full items-center justify-center gap-2 rounded-xl px-3 text-[13px] font-medium"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4" strokeWidth={2} />
                <span>Скопировано</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" strokeWidth={1.75} />
                <span>Скопировать ссылку</span>
              </>
            )}
          </button>

          <a
            href={`${APP_INFO.repository}/releases`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-9 w-full items-center justify-center gap-2 rounded-xl border border-paper-border bg-ui-control px-3 text-[13px] font-medium text-paper-ink transition-colors hover:bg-paper-hover"
          >
            <Monitor className="h-4 w-4 text-paper-muted" strokeWidth={1.75} />
            <span>Скачать</span>
          </a>
        </div>
      </div>
    </div>
  );
}
