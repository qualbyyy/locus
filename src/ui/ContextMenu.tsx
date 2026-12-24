import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import type { ContextMenuActionId, ContextMenuItem } from '../core/contextMenu';

export interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onAction: (action: ContextMenuActionId) => void;
  onClose: () => void;
}

const VIEWPORT_MARGIN = 8;

export function ContextMenu({
  x,
  y,
  items,
  onAction,
  onClose,
}: ContextMenuProps): ReactElement {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState({ x, y });

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const rect = menu.getBoundingClientRect();
    const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - rect.width - VIEWPORT_MARGIN);
    const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - rect.height - VIEWPORT_MARGIN);
    setPosition({
      x: Math.min(Math.max(VIEWPORT_MARGIN, x), maxX),
      y: Math.min(Math.max(VIEWPORT_MARGIN, y), maxY),
    });
  }, [x, y, items.length]);

  useEffect(() => {
    const container = menuRef.current;
    const getItems = () =>
      container
        ? Array.from(
            container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
          )
        : [];
    const frameId = requestAnimationFrame(() => {
      getItems()[0]?.focus();
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (
        event.key === 'ArrowDown' ||
        event.key === 'ArrowUp' ||
        event.key === 'Home' ||
        event.key === 'End'
      ) {
        const btns = getItems();
        if (btns.length === 0) return;
        event.preventDefault();
        const activeIdx = btns.indexOf(document.activeElement as HTMLButtonElement);
        let nextIdx = 0;
        if (event.key === 'Home') {
          nextIdx = 0;
        } else if (event.key === 'End') {
          nextIdx = btns.length - 1;
        } else if (event.key === 'ArrowDown') {
          nextIdx = activeIdx >= 0 ? (activeIdx + 1) % btns.length : 0;
        } else {
          nextIdx = activeIdx > 0 ? activeIdx - 1 : btns.length - 1;
        }
        btns[nextIdx]?.focus();
      }
    };
    const handlePointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('pointerdown', handlePointerDown);
    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [onClose]);

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Контекстное меню"
      data-context-menu="true"
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      className="animate-menu-in fixed z-[70] min-w-52 rounded-xl border border-paper-border bg-paper-panel p-1 text-[12px] text-paper-ink ui-surface-shadow"
      style={{ left: position.x, top: position.y }}
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          aria-disabled={item.disabled || undefined}
          onClick={() => {
            if (item.disabled) return;
            onAction(item.id);
          }}
          className={`ui-focus-ring flex w-full items-center rounded-lg px-2.5 py-1.5 text-left transition-colors disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent ${
            item.separatorBefore ? 'mt-1 border-t border-paper-border pt-2' : ''
          } ${
            item.emphasis === 'accent'
              ? 'font-medium text-paper-accent hover:bg-paper-accent/10'
              : 'hover:bg-paper-hover'
          }`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
