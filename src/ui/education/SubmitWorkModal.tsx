import { useEffect, useState, type FormEvent } from 'react';
import { Download, FolderUp, GraduationCap, X } from 'lucide-react';
import { documentFileBaseName } from '../../core/documentFile';
import { useRuntimePolicyStore } from '../../core/runtimePolicy';
import type { Scene } from '../../core/types';
import {
  buildStandaloneSubmissionLocus,
  buildTaskSubmissionLocus,
} from '../../education/taskEvaluator';
import { useReviewStore } from '../../education/reviewStore';
import { useTaskStore } from '../../education/taskStore';
import { isTauri, saveFileBytes } from '../../platform/io';

interface SubmitWorkModalProps {
  isOpen: boolean;
  scene: Scene;
  onClose: () => void;
  onNotice: (message: string) => void;
}

export function SubmitWorkModal({
  isOpen,
  scene,
  onClose,
  onNotice,
}: SubmitWorkModalProps) {
  const storedName = useTaskStore((s) => s.studentName);
  const storedGroup = useTaskStore((s) => s.studentGroup);
  const activeTask = useTaskStore((s) => s.activeTask);
  const manualCheckedIds = useTaskStore((s) => s.manualCheckedIds);
  const reviewTask = useReviewStore((s) => s.activeSubmission?.task ?? null);
  const effectiveTask = activeTask ?? reviewTask;
  const setStudentInfo = useTaskStore((s) => s.setStudentInfo);
  const submissionsDir = useRuntimePolicyStore((s) => s.policy.submissionsDir);
  const canAutoSubmitToFolder = Boolean(submissionsDir && isTauri());

  const [workTitle, setWorkTitle] = useState(scene.name);
  const [studentName, setStudentName] = useState(storedName);
  const [studentGroup, setStudentGroup] = useState(storedGroup);
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setWorkTitle(scene.name || 'Работа');
    setStudentName(storedName);
    setStudentGroup(storedGroup);
  }, [isOpen, scene.name, storedGroup, storedName]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const buildPayload = async () => {
    const trimmedName = studentName.trim();
    const trimmedGroup = studentGroup.trim();
    const trimmedTitle = workTitle.trim() || scene.name || 'Работа';
    if (!trimmedName) {
      onNotice('Укажите ФИО студента перед сдачей работы');
      return null;
    }

    setStudentInfo({ name: trimmedName, group: trimmedGroup });
    const locusBytes = effectiveTask
      ? await buildTaskSubmissionLocus(
          effectiveTask,
          scene,
          { name: trimmedName, group: trimmedGroup || 'Без группы' },
          new Set(manualCheckedIds)
        )
      : await buildStandaloneSubmissionLocus(
          scene,
          { name: trimmedName, group: trimmedGroup || 'Без группы' },
          trimmedTitle
        );
    const base = documentFileBaseName(trimmedTitle);
    const who = documentFileBaseName(trimmedName);
    const groupPart = trimmedGroup ? `${documentFileBaseName(trimmedGroup)}_` : '';
    return {
      locusBytes,
      saveAsName: `${base}_${who}.locus`,
      classroomFileName: `${groupPart}${who}_${base}.locus`,
    };
  };

  const handleSaveManual = async () => {
    setIsExporting(true);
    try {
      const built = await buildPayload();
      if (!built) return;
      const target = await saveFileBytes(built.locusBytes, {
        defaultName: built.saveAsName,
        filters: [{ name: 'Файл сдачи Locus', extensions: ['locus'] }],
      });
      if (target !== null) {
        onNotice(`Файл сдачи сохранён: ${target}`);
        onClose();
      }
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Не удалось сохранить файл сдачи');
    } finally {
      setIsExporting(false);
    }
  };

  const handleAutoSubmitToClassroom = async () => {
    setIsExporting(true);
    try {
      const built = await buildPayload();
      if (!built) return;
      const { invoke } = await import('@tauri-apps/api/core');
      const savedPath = await invoke<string>('write_classroom_submission', {
        filename: built.classroomFileName,
        bytes: Array.from(built.locusBytes),
      });
      onNotice(`Работа отправлена в папку класса: ${savedPath}`);
      onClose();
    } catch (err) {
      onNotice(
        err instanceof Error ? err.message : 'Не удалось отправить работу в папку класса'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (canAutoSubmitToFolder) {
      await handleAutoSubmitToClassroom();
    } else {
      await handleSaveManual();
    }
  };

  return (
    <div
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="animate-fade-in fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Сдать работу преподавателю"
        className="animate-rise max-h-[88vh] w-full max-w-md overflow-y-auto rounded-2xl border border-ui-border-soft bg-paper-panel p-4 text-paper-ink"
      >
        <div className="flex items-center justify-between gap-2 border-b border-ui-border-soft pb-3">
          <div className="flex items-center gap-2">
            <GraduationCap className="h-4 w-4 text-paper-ink" strokeWidth={1.75} />
            <h2 className="text-[14px] font-semibold">Сдать преподавателю</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-paper-muted hover:bg-ui-control hover:text-paper-ink"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-3 flex flex-col gap-3">
          <p className="text-[11.5px] leading-relaxed text-paper-muted">
            Сохранится единый файл <span className="font-medium text-paper-ink">.locus</span> с вашим именем, группой и технической сводкой — преподаватель откроет его сразу в режиме проверки.
          </p>

          {canAutoSubmitToFolder && (
            <div className="rounded-lg border border-paper-accent/35 bg-paper-accent/10 px-2.5 py-2 text-[11px] text-paper-ink">
              <div className="font-medium">Подключена автосдача в папку класса:</div>
              <div className="mt-0.5 truncate font-display text-[10.5px] text-paper-muted" title={submissionsDir ?? ''}>
                {submissionsDir}
              </div>
            </div>
          )}

          <label className="flex flex-col gap-1 text-[11px] text-paper-muted">
            <span>Название работы / тема</span>
            <input
              type="text"
              value={workTitle}
              onChange={(e) => setWorkTitle(e.target.value)}
              placeholder="Например: Афиша А4"
              className="ui-field h-8 rounded-lg px-2.5 text-[12px] text-paper-ink outline-none"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-[11px] text-paper-muted">
              <span>ФИО студента</span>
              <input
                type="text"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                placeholder="Иванова Анна"
                className="ui-field h-8 rounded-lg px-2.5 text-[12px] text-paper-ink outline-none"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] text-paper-muted">
              <span>Группа</span>
              <input
                type="text"
                value={studentGroup}
                onChange={(e) => setStudentGroup(e.target.value)}
                placeholder="Р-21"
                className="ui-field h-8 rounded-lg px-2.5 text-[12px] text-paper-ink outline-none"
              />
            </label>
          </div>

          <div className="mt-1 flex flex-wrap items-center justify-end gap-2 border-t border-ui-border-soft pt-3">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-lg border border-paper-border bg-ui-control px-3 text-[12px] text-paper-ink hover:bg-paper-hover"
            >
              Отмена
            </button>
            {canAutoSubmitToFolder && (
              <button
                type="button"
                disabled={isExporting}
                onClick={() => void handleSaveManual()}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-paper-border bg-ui-control px-3 text-[12px] text-paper-ink hover:bg-paper-hover disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Сохранить копию…</span>
              </button>
            )}
            <button
              type="submit"
              disabled={isExporting}
              className="ui-cta flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-[12px] font-medium transition-opacity disabled:opacity-50"
            >
              {canAutoSubmitToFolder ? (
                <FolderUp className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              <span>
                {isExporting
                  ? 'Сохранение…'
                  : canAutoSubmitToFolder
                    ? 'Отправить в папку класса'
                    : 'Сдать работу (.locus)'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
