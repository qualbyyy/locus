import { useMemo, useState } from 'react';
import { Check, Copy, Download, GraduationCap } from 'lucide-react';
import type { RuntimePolicy } from '../../core/runtimePolicy';
import { saveFileBytes } from '../../platform/io';
import { Button } from '../primitives/Button';
import { Dialog } from '../primitives/Dialog';
import { ToggleRow } from '../settings/SettingsPrimitives';

interface ClassroomConfigModalProps {
  open: boolean;
  onClose: () => void;
  onNotice?: (msg: string) => void;
}

export function ClassroomConfigModal({
  open,
  onClose,
  onNotice,
}: ClassroomConfigModalProps) {
  const [classroomMode, setClassroomMode] = useState(true);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [courseLabel, setCourseLabel] = useState('Колледж · Полиграфия');
  const [examEnabled, setExamEnabled] = useState(false);
  const [examMinutes, setExamMinutes] = useState(90);
  const [submissionsDir, setSubmissionsDir] = useState('Сданные работы');
  const [copied, setCopied] = useState(false);

  const configObject = useMemo<RuntimePolicy>(() => {
    const safeAi = classroomMode ? false : aiEnabled;
    return {
      classroomMode,
      aiEnabled: safeAi,
      portableDataDir: './data',
      courseLabel: courseLabel.trim() || null,
      examDurationMinutes: examEnabled ? Math.max(1, Math.min(720, Math.round(examMinutes))) : null,
      submissionsDir: submissionsDir.trim() || null,
    };
  }, [aiEnabled, classroomMode, courseLabel, examEnabled, examMinutes, submissionsDir]);

  const jsonText = useMemo(() => JSON.stringify(configObject, null, 2), [configObject]);

  const applyPreset = (preset: 'lesson' | 'exam' | 'sandbox') => {
    if (preset === 'lesson') {
      setClassroomMode(true);
      setAiEnabled(false);
      setExamEnabled(false);
      setCourseLabel('Учебная пара');
    } else if (preset === 'exam') {
      setClassroomMode(true);
      setAiEnabled(false);
      setExamEnabled(true);
      setExamMinutes(90);
      setCourseLabel('Демонстрационный экзамен');
    } else {
      setClassroomMode(false);
      setAiEnabled(true);
      setExamEnabled(false);
      setCourseLabel('Практика (с ИИ)');
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(jsonText);
      setCopied(true);
      onNotice?.('Содержимое classroom.json скопировано');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotice?.('Не удалось скопировать JSON');
    }
  };

  const handleDownload = async () => {
    const bytes = new TextEncoder().encode(jsonText);
    const target = await saveFileBytes(bytes, {
      defaultName: 'classroom.json',
      filters: [{ name: 'Конфигурация класса (JSON)', extensions: ['json'] }],
    });
    if (target !== null) {
      onNotice?.(`Файл сохранён: ${target}`);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Генератор classroom.json"
      icon={<GraduationCap className="h-4 w-4 text-paper-accent" strokeWidth={1.75} />}
      size="lg"
      footer={
        <>
          <span />
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={onClose}>
              Закрыть
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void handleCopy()}>
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Скопировано' : 'Копировать JSON'}
            </Button>
            <Button variant="primary" size="sm" onClick={() => void handleDownload()}>
              <Download className="h-3.5 w-3.5" />
              Скачать classroom.json
            </Button>
          </div>
        </>
      }
    >
      <div className="flex flex-wrap gap-1.5">
        <Button variant="secondary" size="sm" onClick={() => applyPreset('lesson')}>
          Обычная пара (без ИИ)
        </Button>
        <Button variant="secondary" size="sm" onClick={() => applyPreset('exam')}>
          Демэкзамен (90 мин)
        </Button>
        <Button variant="secondary" size="sm" onClick={() => applyPreset('sandbox')}>
          Практика (с ИИ)
        </Button>
      </div>

      <div className="flex flex-col gap-2">
        <ToggleRow
          label="Учебный режим (Classroom Mode)"
          hint="Отключает ИИ, фиксирует политику класса и показывает плашку курса."
          checked={classroomMode}
          onChange={setClassroomMode}
        />
        <ToggleRow
          label="Разрешить ИИ-ассистента"
          hint="Автоматически выключен, когда активен учебный режим."
          checked={classroomMode ? false : aiEnabled}
          disabled={classroomMode}
          onChange={setAiEnabled}
        />
        <ToggleRow
          label="Таймер экзамена"
          hint="Показывает обратный отсчёт в верхней панели."
          checked={examEnabled}
          onChange={setExamEnabled}
        />
      </div>

      <div className={`grid grid-cols-1 gap-3 ${examEnabled ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        <div className="flex flex-col gap-1">
          <label htmlFor="classroom-course-label" className="text-[11px] text-paper-muted">
            Подпись курса / группы
          </label>
          <input
            id="classroom-course-label"
            type="text"
            value={courseLabel}
            onChange={(e) => setCourseLabel(e.target.value)}
            className="ui-focus-ring h-8 rounded-lg border border-paper-border bg-[var(--bg-field)] px-2.5 text-[12px] text-paper-ink"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="classroom-submissions-dir" className="text-[11px] text-paper-muted">
            Папка сдачи работ
          </label>
          <input
            id="classroom-submissions-dir"
            type="text"
            value={submissionsDir}
            onChange={(e) => setSubmissionsDir(e.target.value)}
            className="ui-focus-ring h-8 rounded-lg border border-paper-border bg-[var(--bg-field)] px-2.5 text-[12px] text-paper-ink"
          />
        </div>
        {examEnabled && (
          <div className="flex flex-col gap-1">
            <label htmlFor="classroom-exam-minutes" className="text-[11px] text-paper-muted">
              Длительность (мин)
            </label>
            <input
              id="classroom-exam-minutes"
              type="number"
              min={5}
              max={720}
              step={5}
              value={examMinutes}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n)) setExamMinutes(n);
              }}
              className="ui-focus-ring h-8 rounded-lg border border-paper-border bg-[var(--bg-field)] px-2.5 text-[12px] text-paper-ink tabular-nums"
            />
          </div>
        )}
      </div>

      <pre className="max-h-44 overflow-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-field)] p-3 font-mono text-[11px] leading-relaxed text-paper-ink">
        {jsonText}
      </pre>
    </Dialog>
  );
}
