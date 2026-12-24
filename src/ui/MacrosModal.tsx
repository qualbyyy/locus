import { useState } from 'react';
import { Play, Plus, Trash2, Zap } from 'lucide-react';
import {
  BUILT_IN_MACROS,
  runMacroRecipe,
  useMacrosStore,
  type MacroRecipe,
  type MacroStep,
} from '../core/macros';
import { Button } from './primitives/Button';
import { Dialog } from './primitives/Dialog';

interface MacrosModalProps {
  open: boolean;
  onClose: () => void;
  onExecuted?: (message: string) => void;
}

const STEP_LABELS: Record<MacroStep['kind'], string> = {
  typografAllText: 'Русский типограф (весь макет)',
  typografSelectedText: 'Русский типограф (выделенное)',
  uppercaseSelectedText: 'ПРОПИСНЫЕ (выделенное)',
  selectAll: 'Выделить всё',
  deselect: 'Снять выделение',
  align: 'Выровнять по центру артборда',
  distribute: 'Распределить по горизонтали (3+)',
  group: 'Сгруппировать (2+)',
};

export function MacrosModal({ open, onClose, onExecuted }: MacrosModalProps) {
  const customMacros = useMacrosStore((s) => s.customMacros);
  const addMacro = useMacrosStore((s) => s.addMacro);
  const removeMacro = useMacrosStore((s) => s.removeMacro);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [stepKind, setStepKind] = useState<MacroStep['kind']>('typografAllText');
  const [draftSteps, setDraftSteps] = useState<MacroStep[]>([]);

  const allMacros: MacroRecipe[] = [...customMacros, ...BUILT_IN_MACROS];

  const handleAddStep = () => {
    let step: MacroStep;
    if (stepKind === 'align') {
      step = { kind: 'align', mode: 'artboard_center' };
    } else if (stepKind === 'distribute') {
      step = { kind: 'distribute', axis: 'horizontal' };
    } else {
      step = { kind: stepKind };
    }
    setDraftSteps((prev) => [...prev, step]);
  };

  const handleSave = () => {
    if (!name.trim() || draftSteps.length === 0) return;
    addMacro({ name, description, steps: draftSteps });
    setName('');
    setDescription('');
    setDraftSteps([]);
    setCreating(false);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Свои действия (макросы)"
      icon={<Zap className="h-4 w-4 text-paper-accent" strokeWidth={1.75} />}
      size="lg"
      headerRight={
        !creating && (
          <Button variant="secondary" size="sm" onClick={() => setCreating(true)}>
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            Новое
          </Button>
        )
      }
      footer={
        <>
          <span />
          <Button variant="ghost" size="sm" onClick={onClose}>
            Закрыть
          </Button>
        </>
      }
    >
      {creating && (
        <div className="flex shrink-0 flex-col gap-2.5 rounded-xl border border-paper-accent/40 bg-[var(--bg-field)] p-3">
          <input
            type="text"
            aria-label="Название действия"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Название действия (например: Подготовить заголовок)"
            className="ui-focus-ring h-8 rounded-lg border border-paper-border bg-paper-panel px-2.5 text-[12px] text-paper-ink"
          />
          <input
            type="text"
            aria-label="Описание действия"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Короткое описание (необязательно)"
            className="ui-focus-ring h-8 rounded-lg border border-paper-border bg-paper-panel px-2.5 text-[12px] text-paper-ink"
          />
          <div className="flex items-center gap-2">
            <select
              aria-label="Тип шага макроса"
              value={stepKind}
              onChange={(e) => setStepKind(e.target.value as MacroStep['kind'])}
              className="ui-focus-ring h-8 flex-1 rounded-lg border border-paper-border bg-paper-panel px-2 text-[12px] text-paper-ink"
            >
              {(Object.keys(STEP_LABELS) as Array<MacroStep['kind']>).map((k) => (
                <option key={k} value={k}>
                  {STEP_LABELS[k]}
                </option>
              ))}
            </select>
            <Button variant="secondary" size="sm" onClick={handleAddStep}>
              Добавить шаг
            </Button>
          </div>
          {draftSteps.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {draftSteps.map((s, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-paper-panel px-2 py-0.5 text-[11px] text-paper-ink"
                >
                  <span>
                    {idx + 1}. {STEP_LABELS[s.kind]}
                  </span>
                  <button
                    type="button"
                    aria-label={`Удалить шаг ${idx + 1}`}
                    onClick={() =>
                      setDraftSteps((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="ml-0.5 rounded px-0.5 text-paper-muted hover:text-paper-danger"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setCreating(false);
                setDraftSteps([]);
              }}
            >
              Отмена
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!name.trim() || draftSteps.length === 0}
              onClick={handleSave}
            >
              Сохранить действие
            </Button>
          </div>
        </div>
      )}

      <div className="flex shrink-0 flex-col divide-y divide-[var(--border-subtle)] overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-chrome)]/50">
        {allMacros.map((macro) => (
          <div key={macro.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[12.5px] font-medium text-paper-ink">
                <span className="truncate">{macro.name}</span>
                {macro.builtIn && (
                  <span className="rounded bg-ui-control px-1.5 py-0.5 text-[10px] font-normal text-paper-muted">
                    Встроенное
                  </span>
                )}
              </div>
              {macro.description && (
                <div className="text-[11.5px] text-paper-muted">{macro.description}</div>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {!macro.builtIn && (
                <button
                  type="button"
                  title="Удалить действие"
                  onClick={() => removeMacro(macro.id)}
                  className="ui-focus-ring flex h-7 w-7 items-center justify-center rounded-lg text-paper-muted hover:bg-paper-danger/15 hover:text-paper-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  const res = runMacroRecipe(macro);
                  onExecuted?.(res.message);
                  onClose();
                }}
              >
                <Play className="h-3 w-3" strokeWidth={2} />
                Запустить
              </Button>
            </div>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
