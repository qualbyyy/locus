import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Crosshair, Search, X } from 'lucide-react';
import {
  findTextLayersInScene,
  replaceTextInLayers,
} from '../core/commands';
import { useEditorStore } from '../core/store';
import type { Scene } from '../core/types';
import { useReviewStore } from '../education/reviewStore';

interface FindReplacePanelProps {
  isOpen: boolean;
  scene: Scene;
  onClose: () => void;
  onFocusLayer: (layerId: string) => void;
  onNotice: (message: string) => void;
}

export function FindReplacePanel({
  isOpen,
  scene,
  onClose,
  onFocusLayer,
  onNotice,
}: FindReplacePanelProps) {
  const isReadOnly = useReviewStore((s) => s.isReviewReadOnly);
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const queryInputRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    requestAnimationFrame(() => {
      queryInputRef.current?.focus();
      queryInputRef.current?.select();
    });
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen]);

  const matches = useMemo(
    () => findTextLayersInScene(scene, query, { caseSensitive, wholeWord }),
    [caseSensitive, query, scene, wholeWord]
  );

  const totalOccurrences = useMemo(
    () => matches.reduce((sum, item) => sum + item.matchCount, 0),
    [matches]
  );

  useEffect(() => {
    setActiveIndex((prev) => {
      if (matches.length === 0) return 0;
      return prev >= matches.length ? 0 : prev;
    });
  }, [matches.length]);

  if (!isOpen) return null;

  const currentMatch = matches[activeIndex] ?? null;

  const selectMatchAt = (index: number, focus = false) => {
    if (matches.length === 0) return;
    const normalized = ((index % matches.length) + matches.length) % matches.length;
    setActiveIndex(normalized);
    const target = matches[normalized];
    if (target) {
      useEditorStore.getState().setSelectedIds([target.layerId]);
      useEditorStore.getState().setSelectedNode(null);
      if (focus) onFocusLayer(target.layerId);
    }
  };

  const handleReplaceCurrent = () => {
    if (isReadOnly || !query || !currentMatch) return;
    if (currentMatch.locked) {
      onNotice(`Слой «${currentMatch.layerName}» заблокирован`);
      return;
    }
    const { replacements } = replaceTextInLayers(query, replacement, {
      caseSensitive,
      wholeWord,
      layerIds: [currentMatch.layerId],
    });
    if (replacements > 0) {
      onNotice(`Заменено вхождений: ${replacements}`);
      if (matches.length > 1) {
        selectMatchAt(activeIndex + 1, false);
      }
    }
  };

  const handleReplaceAll = () => {
    if (isReadOnly || !query || matches.length === 0) return;
    const { layersChanged, replacements } = replaceTextInLayers(query, replacement, {
      caseSensitive,
      wholeWord,
    });
    if (replacements > 0) {
      onNotice(`Заменено: ${replacements} (слоёв: ${layersChanged})`);
    } else {
      onNotice('Нет доступных для замены слоёв (возможно, они заблокированы)');
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Поиск и замена текста"
      className="animate-rise fixed top-14 right-4 z-40 flex w-80 flex-col gap-2.5 rounded-2xl border border-ui-border-soft bg-paper-panel p-3 text-paper-ink ui-surface-shadow"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Search className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
          <span className="text-[12px] font-semibold">Поиск и замена текста</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть поиск"
          title="Закрыть (Esc)"
          className="flex h-6 w-6 items-center justify-center rounded-lg text-paper-muted hover:bg-ui-control hover:text-paper-ink"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
        </button>
      </div>

      <div className="flex items-center gap-1">
        <input
          ref={queryInputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              selectMatchAt(e.shiftKey ? activeIndex - 1 : activeIndex + 1, true);
            }
          }}
          placeholder="Найти на всех артбордах…"
          className="ui-field h-7 min-w-0 flex-1 rounded-lg px-2 text-[12px] text-paper-ink outline-none"
        />
        <button
          type="button"
          onClick={() => setCaseSensitive((v) => !v)}
          title="Учитывать регистр"
          aria-pressed={caseSensitive}
          className={`h-7 rounded-lg border px-1.5 font-display text-[11px] font-medium transition-colors ${
            caseSensitive
              ? 'border-paper-accent bg-paper-accent/15 text-paper-ink'
              : 'border-paper-border bg-ui-control text-paper-muted hover:text-paper-ink'
          }`}
        >
          Аа
        </button>
        <button
          type="button"
          onClick={() => setWholeWord((v) => !v)}
          title="Слово целиком"
          aria-pressed={wholeWord}
          className={`h-7 rounded-lg border px-1.5 text-[10.5px] font-medium transition-colors ${
            wholeWord
              ? 'border-paper-accent bg-paper-accent/15 text-paper-ink'
              : 'border-paper-border bg-ui-control text-paper-muted hover:text-paper-ink'
          }`}
        >
          Слово
        </button>
      </div>

      <div className="flex items-center justify-between gap-1 text-[11px] text-paper-muted">
        <span className="truncate">
          {!query
            ? 'Введите текст для поиска'
            : matches.length === 0
              ? 'Совпадений нет'
              : `${activeIndex + 1} / ${matches.length} сл. · ${totalOccurrences} совп.`}
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            disabled={matches.length === 0}
            onClick={() => selectMatchAt(activeIndex - 1, true)}
            title="Предыдущий слой (Shift+Enter)"
            aria-label="Предыдущий слой"
            className="flex h-6 w-6 items-center justify-center rounded-md text-paper-muted hover:bg-ui-control hover:text-paper-ink disabled:opacity-35"
          >
            <ArrowUp className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            disabled={matches.length === 0}
            onClick={() => selectMatchAt(activeIndex + 1, true)}
            title="Следующий слой (Enter)"
            aria-label="Следующий слой"
            className="flex h-6 w-6 items-center justify-center rounded-md text-paper-muted hover:bg-ui-control hover:text-paper-ink disabled:opacity-35"
          >
            <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            disabled={!currentMatch}
            onClick={() => currentMatch && selectMatchAt(activeIndex, true)}
            title="Перейти к слою"
            aria-label="Перейти к слою"
            className="flex h-6 w-6 items-center justify-center rounded-md text-paper-muted hover:bg-ui-control hover:text-paper-ink disabled:opacity-35"
          >
            <Crosshair className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {currentMatch && (
        <div className="rounded-lg border border-paper-border bg-paper-bg/60 px-2 py-1 text-[10.5px] text-paper-muted">
          <span className="font-medium text-paper-ink">{currentMatch.layerName}:</span>{' '}
          <span className="line-clamp-1">{currentMatch.content}</span>
        </div>
      )}

      <input
        type="text"
        value={replacement}
        onChange={(e) => setReplacement(e.target.value)}
        placeholder="Заменить на…"
        className="ui-field h-7 rounded-lg px-2 text-[12px] text-paper-ink outline-none"
      />

      <div className="flex items-center justify-end gap-1.5">
        <button
          type="button"
          disabled={isReadOnly || !query || !currentMatch}
          onClick={handleReplaceCurrent}
          className="h-7 rounded-lg border border-paper-border bg-ui-control px-2.5 text-[11.5px] font-medium text-paper-ink hover:bg-paper-hover disabled:opacity-40"
        >
          Заменить
        </button>
        <button
          type="button"
          disabled={isReadOnly || !query || matches.length === 0}
          onClick={handleReplaceAll}
          className="ui-cta h-7 rounded-lg px-2.5 text-[11.5px] font-medium hover:opacity-90 disabled:opacity-40"
        >
          Заменить все
        </button>
      </div>
    </div>
  );
}
