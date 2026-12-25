import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
}

export function Select({
  value,
  options,
  onChange,
  className = '',
  ariaLabel,
  disabled,
  size = 'sm',
  onHoverOption,
}: {
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  onHoverOption?: (value: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const currentIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value)
  );
  const [activeIndex, setActiveIndex] = useState(currentIndex);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listboxRef = useRef<HTMLDivElement | null>(null);
  const [menuPos, setMenuPos] = useState<{
    left: number;
    top: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const onHoverRef = useRef(onHoverOption);
  onHoverRef.current = onHoverOption;
  const wasOpenRef = useRef(false);
  const selected = options[currentIndex];

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) {
      setMenuPos(null);
      return;
    }
    const updatePos = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      const spaceAbove = rect.top - 8;
      const estimatedH = Math.min(224, options.length * 28 + 8);
      const openAbove = spaceBelow < Math.min(140, estimatedH) && spaceAbove > spaceBelow;
      const maxHeight = Math.max(96, Math.min(224, openAbove ? spaceAbove : spaceBelow));
      const top = openAbove
        ? Math.max(8, rect.top - Math.min(estimatedH, maxHeight) - 4)
        : rect.bottom + 4;
      setMenuPos({
        left: Math.max(8, Math.min(rect.left, window.innerWidth - rect.width - 8)),
        top,
        width: rect.width,
        maxHeight,
      });
    };
    updatePos();
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', updatePos, true);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', updatePos, true);
    };
  }, [open, options.length]);

  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        onHoverRef.current?.(null);
      }
      return;
    }
    wasOpenRef.current = true;
    setActiveIndex(currentIndex);
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        !rootRef.current?.contains(target) &&
        !listboxRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation?.();
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleEscape, true);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleEscape, true);
    };
  }, [open, currentIndex]);

  useEffect(
    () => () => {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        onHoverRef.current?.(null);
      }
    },
    []
  );

  const commit = useCallback(
    (index: number) => {
      const option = options[index];
      if (!option) return;
      onChange(option.value);
      setOpen(false);
    },
    [onChange, options]
  );

  const handleKeyDown = (event: ReactKeyboardEvent) => {
    if (disabled) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      if (!open) {
        setOpen(true);
        setActiveIndex(currentIndex);
        return;
      }
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((index) => {
        const next = index + delta;
        if (next < 0) return options.length - 1;
        if (next >= options.length) return 0;
        return next;
      });
      return;
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      if (open) {
        commit(activeIndex);
      } else {
        setOpen(true);
      }
      return;
    }
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (event.key === 'Home' && open) {
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex(0);
    }
    if (event.key === 'End' && open) {
      event.preventDefault();
      event.stopPropagation();
      setActiveIndex(options.length - 1);
    }
  };

  useEffect(() => {
    if (!open) return;
    const list = listboxRef.current;
    if (!list) return;
    const items = list.querySelectorAll<HTMLElement>('[role="option"]');
    items[activeIndex]?.scrollIntoView?.({ block: 'nearest' });
  }, [open, activeIndex]);

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        className={`flex w-full items-center justify-between gap-2 rounded-lg border bg-ui-control text-left text-paper-ink transition-colors hover:bg-paper-hover focus:border-paper-accent focus:outline-none disabled:cursor-default disabled:opacity-50 ${
          size === 'md'
            ? 'h-9 border-paper-border px-3 text-[13px]'
            : 'h-7 border-transparent px-2.5 text-[12px]'
        }`}
      >
        <span className="truncate">{selected?.label ?? '—'}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-paper-muted transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          strokeWidth={1.75}
        />
      </button>

      {open &&
        menuPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={listboxRef}
            role="listbox"
            aria-label={ariaLabel}
            onMouseLeave={() => onHoverOption?.(null)}
            style={{
              left: menuPos.left,
              top: menuPos.top,
              width: menuPos.width,
              maxHeight: menuPos.maxHeight,
              zIndex: 60,
            }}
            className="animate-menu-in fixed overflow-y-auto rounded-xl border border-paper-border bg-paper-panel py-1 ui-surface-shadow"
          >
            {options.map((option, index) => {
              const active = option.value === value;
              const highlighted = index === activeIndex;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onMouseEnter={() => {
                    setActiveIndex(index);
                    onHoverOption?.(option.value);
                  }}
                  onClick={() => {
                    onHoverOption?.(null);
                    commit(index);
                  }}
                  className={`flex h-7 w-full items-center justify-between gap-2 px-2.5 text-left text-[12px] ${
                    highlighted ? 'bg-paper-hover' : ''
                  } ${active ? 'font-medium text-paper-ink' : 'text-paper-ink'}`}
                >
                  <span className="truncate">{option.label}</span>
                  {active && (
                    <Check className="h-3.5 w-3.5 shrink-0 text-paper-accent" strokeWidth={2} />
                  )}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </div>
  );
}
