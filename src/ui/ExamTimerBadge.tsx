import { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';

interface ExamTimerBadgeProps {
  durationMinutes: number;
  onTimeUp?: () => void;
  onOpenSubmit?: () => void;
}

function formatRemaining(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
}

function getOrCreateExamDeadline(durationMinutes: number): number {
  const durationMs = durationMinutes * 60_000;
  const key = `locus.examStart.${durationMinutes}`;
  try {
    const existing = globalThis.sessionStorage?.getItem(key);
    if (existing) {
      const parsed = Number(existing);
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed + durationMs;
      }
    }
    const now = Date.now();
    globalThis.sessionStorage?.setItem(key, String(now));
    return now + durationMs;
  } catch {
    return Date.now() + durationMs;
  }
}

export function ExamTimerBadge({
  durationMinutes,
  onTimeUp,
  onOpenSubmit,
}: ExamTimerBadgeProps) {
  const [deadlineMs] = useState(() => getOrCreateExamDeadline(durationMinutes));
  const [remainingSec, setRemainingSec] = useState(() =>
    Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000))
  );
  const firedTimeUpRef = useRef(false);
  const onTimeUpRef = useRef(onTimeUp);
  onTimeUpRef.current = onTimeUp;

  useEffect(() => {
    const tick = () => {
      const next = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
      setRemainingSec(next);
      if (next <= 0 && !firedTimeUpRef.current) {
        firedTimeUpRef.current = true;
        onTimeUpRef.current?.();
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [deadlineMs]);

  const isExpired = remainingSec <= 0;
  const isCritical = !isExpired && remainingSec <= 5 * 60;
  const isWarning = !isExpired && !isCritical && remainingSec <= 15 * 60;

  const toneClass = isExpired || isCritical
    ? 'bg-red-500/15 text-red-700 dark:text-red-400 ring-1 ring-inset ring-red-500/35'
    : isWarning
      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/35'
      : 'bg-ui-control text-paper-ink';

  return (
    <button
      type="button"
      onClick={onOpenSubmit}
      title="Демонстрационный экзамен · нажмите, чтобы сдать работу"
      className={`hidden h-7 items-center gap-1.5 rounded-lg px-2 font-display text-[11px] font-medium tabular-nums transition-colors md:flex ${toneClass} ${
        onOpenSubmit ? 'hover:opacity-85' : 'cursor-default'
      }`}
    >
      <Clock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
      <span>{isExpired ? 'Время вышло' : formatRemaining(remainingSec)}</span>
    </button>
  );
}
