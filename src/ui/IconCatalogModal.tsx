import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { addLayers } from '../core/commands';
import { useEditorStore } from '../core/store';
import { parseSvgToLayers } from '../export/importSvg';
import {
  buildCatalogIconSvg,
  LUCIDE_ICON_CATALOG,
  type CatalogIconEntry,
} from './iconCatalog';
import { Dialog } from './primitives/Dialog';
import { Button } from './primitives/Button';

interface IconCatalogModalProps {
  onClose: () => void;
  onNotice: (msg: string) => void;
}

export function IconCatalogModal({ onClose, onNotice }: IconCatalogModalProps) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(LUCIDE_ICON_CATALOG[0].id);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return LUCIDE_ICON_CATALOG;
    return LUCIDE_ICON_CATALOG.filter(
      (item) =>
        item.ru.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.id.includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
    );
  }, [query]);

  const activeEntry =
    filtered.find((i) => i.id === selectedId) ?? filtered[0] ?? null;

  const insertIcon = async (entry: CatalogIconEntry) => {
    if (busy) return;
    setBusy(true);
    try {
      const svg = buildCatalogIconSvg(entry, 64);
      const parsed = await parseSvgToLayers(svg);
      if (parsed.layers.length === 0) {
        onNotice('Не удалось вставить иконку');
        return;
      }
      const st = useEditorStore.getState();
      const ab =
        st.scene.artboards?.find((a) => a.id === st.activeArtboardId) ??
        st.scene.artboards?.[0];
      const targetX = ab ? ab.x + ab.width / 2 : st.scene.width / 2;
      const targetY = ab ? ab.y + ab.height / 2 : st.scene.height / 2;
      const offsetX = targetX - parsed.sourceWidth / 2;
      const offsetY = targetY - parsed.sourceHeight / 2;
      const shifted = parsed.layers.map((layer) => ({
        ...layer,
        name: entry.ru,
        x: layer.x + offsetX,
        y: layer.y + offsetY,
      }));
      addLayers(shifted);
      onNotice(`Вставлена иконка «${entry.ru}»`);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      title="Каталог иконок"
      size="lg"
      onClose={onClose}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          <span className="text-[11px] text-paper-muted">
            {activeEntry ? `${activeEntry.ru} (${activeEntry.name})` : 'Ничего не найдено'}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={onClose}>
              Отмена
            </Button>
            <Button
              variant="primary"
              disabled={!activeEntry || busy}
              onClick={() => activeEntry && void insertIcon(activeEntry)}
            >
              Вставить
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-paper-muted"
            strokeWidth={1.8}
          />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && activeEntry) {
                e.preventDefault();
                void insertIcon(activeEntry);
              }
            }}
            placeholder="Поиск по-русски или по-английски (стрелка, сердце, mail...)"
            className="h-9 w-full rounded-lg border border-ui-border bg-ui-control pr-3 pl-9 text-[13px] text-paper-ink placeholder:text-paper-muted/70 outline-none focus:border-sky-400"
          />
        </div>

        <div className="grid max-h-[340px] grid-cols-4 gap-2 overflow-y-auto pr-1 sm:grid-cols-6">
          {filtered.map((entry) => {
            const isSelected = activeEntry?.id === entry.id;
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => setSelectedId(entry.id)}
                onDoubleClick={() => void insertIcon(entry)}
                title={`${entry.ru} (${entry.name})`}
                className={`flex flex-col items-center gap-1.5 rounded-lg border p-2.5 transition-colors ${
                  isSelected
                    ? 'border-sky-400 bg-sky-500/15 text-paper-ink'
                    : 'border-ui-border bg-ui-control/50 text-paper-muted hover:border-ui-border-strong hover:text-paper-ink'
                }`}
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-6 w-6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  dangerouslySetInnerHTML={{ __html: entry.body }}
                />
                <span className="w-full truncate text-center text-[10px] leading-tight">
                  {entry.ru}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </Dialog>
  );
}
