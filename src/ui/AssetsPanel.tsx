import { useMemo, useState } from 'react';
import {
  Component,
  Image as ImageIcon,
  MapPin,
  Palette,
  Plus,
  Search,
  Trash2,
  Type,
} from 'lucide-react';
import { ReviewPinsPanel } from './ReviewPinsPanel';
import { getAllAssets } from '../core/assets';
import {
  applyColorStyleToLayers,
  applyTextStyle,
  createColorStyle,
  createImageLayer,
  createInstance,
  createTextStyle,
  deleteColorStyle,
  deleteTextStyle,
} from '../core/commands';
import { findLayerById, flattenLayers } from '../core/layerTree';
import { getPrimaryColor, gradientToCss, isGradientPaint } from '../core/paint';
import { useEditorStore } from '../core/store';
import type { FrameLayer, Scene } from '../core/types';

interface AssetsPanelProps {
  scene: Scene;
  selectedIds: string[];
  onSelectMaster: (masterId: string) => void;
  onNotice: (msg: string) => void;
}

export function AssetsPanel({
  scene,
  selectedIds,
  onSelectMaster,
  onNotice,
}: AssetsPanelProps) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();

  const masterComponents = useMemo(
    () =>
      flattenLayers(scene.layers).filter(
        (l): l is FrameLayer => l.type === 'frame' && Boolean(l.isComponent)
      ),
    [scene.layers]
  );

  const filteredComponents = useMemo(
    () =>
      q
        ? masterComponents.filter((c) => c.name.toLowerCase().includes(q))
        : masterComponents,
    [masterComponents, q]
  );

  const projectAssets = useMemo(() => {
    const list = getAllAssets();
    return q ? list.filter((a) => a.name.toLowerCase().includes(q)) : list;
  }, [scene.layers, q]);

  const colorStyles = useMemo(() => {
    const list = scene.colorStyles ?? [];
    return q ? list.filter((s) => s.name.toLowerCase().includes(q)) : list;
  }, [scene.colorStyles, q]);

  const textStyles = useMemo(() => {
    const list = scene.textStyles ?? [];
    return q ? list.filter((s) => s.name.toLowerCase().includes(q)) : list;
  }, [scene.textStyles, q]);

  const firstSelected = useMemo(
    () => (selectedIds.length > 0 ? findLayerById(scene.layers, selectedIds[0]) : null),
    [scene.layers, selectedIds]
  );

  const handleAddColorStyle = () => {
    const paint =
      firstSelected &&
      (firstSelected.type === 'path' ||
        firstSelected.type === 'frame' ||
        firstSelected.type === 'text') &&
      firstSelected.fill
        ? firstSelected.fill
        : '#2563eb';
    const created = createColorStyle(
      `Цвет ${(scene.colorStyles?.length ?? 0) + 1}`,
      paint
    );
    onNotice(`Создан стиль цвета «${created.name}»`);
  };

  const handleAddTextStyle = () => {
    if (!firstSelected || firstSelected.type !== 'text') {
      onNotice('Выберите текстовый слой, чтобы сохранить стиль текста');
      return;
    }
    const created = createTextStyle(
      `Стиль ${(scene.textStyles?.length ?? 0) + 1}`,
      firstSelected.id
    );
    onNotice(`Создан стиль текста «${created.name}»`);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-ui-border-soft p-2">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-paper-muted"
            strokeWidth={1.8}
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск по ассетам..."
            className="h-7 w-full rounded-md border border-ui-border bg-ui-control pr-2 pl-7 text-[12px] text-paper-ink placeholder:text-paper-muted/70 outline-none focus:border-sky-400"
          />
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-2.5">
        {/* Компоненты */}
        <section className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-paper-muted">
              <Component className="h-3.5 w-3.5 text-purple-400" strokeWidth={1.8} />
              Компоненты ({filteredComponents.length})
            </span>
          </div>
          {filteredComponents.length === 0 ? (
            <p className="rounded-lg bg-ui-control/40 px-2.5 py-2 text-[11px] text-paper-muted/80">
              {masterComponents.length === 0
                ? 'Выберите фрейм и нажмите Ctrl+Alt+K'
                : 'Ничего не найдено'}
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              {filteredComponents.map((comp) => (
                <div
                  key={comp.id}
                  className="flex items-center justify-between gap-1.5 rounded-lg bg-ui-control/70 px-2 py-1.5"
                >
                  <button
                    type="button"
                    onClick={() => onSelectMaster(comp.id)}
                    title="Перейти к мастер-компоненту"
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left hover:text-sky-400"
                  >
                    <Component className="h-3 w-3 shrink-0 text-purple-400" strokeWidth={2} />
                    <span className="truncate text-[12px] font-medium text-paper-ink">
                      {comp.name}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      createInstance(comp.id);
                      onNotice(`Вставлен экземпляр «${comp.name}»`);
                    }}
                    className="shrink-0 rounded-md ui-cta px-2 py-0.5 text-[10px] font-medium hover:opacity-90"
                  >
                    Вставить
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Изображения */}
        <section className="flex flex-col gap-1.5 border-t border-ui-border-soft pt-2.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-paper-muted">
              <ImageIcon className="h-3.5 w-3.5" strokeWidth={1.8} />
              Изображения ({projectAssets.length})
            </span>
          </div>
          {projectAssets.length === 0 ? (
            <p className="rounded-lg bg-ui-control/40 px-2.5 py-2 text-[11px] text-paper-muted/80">
              Перетащите PNG/JPG на холст
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-1.5">
              {projectAssets.map((asset) => (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => {
                    const st = useEditorStore.getState();
                    const ab =
                      st.scene.artboards?.find((a) => a.id === st.activeArtboardId) ??
                      st.scene.artboards?.[0];
                    const cx = ab ? ab.x + ab.width / 2 : st.scene.width / 2;
                    const cy = ab ? ab.y + ab.height / 2 : st.scene.height / 2;
                    const maxDim = 360;
                    const scale = Math.min(
                      1,
                      maxDim / Math.max(asset.naturalWidth || 1, asset.naturalHeight || 1)
                    );
                    createImageLayer({
                      assetId: asset.id,
                      name: asset.name,
                      x: cx,
                      y: cy,
                      width: Math.max(16, Math.round(asset.naturalWidth * scale)),
                      height: Math.max(16, Math.round(asset.naturalHeight * scale)),
                    });
                    onNotice(`Вставлено изображение «${asset.name}»`);
                  }}
                  title={`Вставить «${asset.name}» (${asset.naturalWidth}×${asset.naturalHeight})`}
                  className="group flex flex-col overflow-hidden rounded-lg border border-ui-border bg-ui-control/60 text-left hover:border-sky-400"
                >
                  <div className="flex h-14 w-full items-center justify-center overflow-hidden bg-black/20">
                    <img
                      src={asset.objectUrl}
                      alt={asset.name}
                      className="h-full w-full object-contain"
                    />
                  </div>
                  <span className="truncate px-1.5 py-1 text-[10px] text-paper-ink">
                    {asset.name}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Стили цвета */}
        <section className="flex flex-col gap-1.5 border-t border-ui-border-soft pt-2.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-paper-muted">
              <Palette className="h-3.5 w-3.5" strokeWidth={1.8} />
              Стили цвета ({colorStyles.length})
            </span>
            <button
              type="button"
              onClick={handleAddColorStyle}
              title="Создать стиль цвета из выбранного слоя"
              className="flex h-5 w-5 items-center justify-center rounded-md bg-ui-control text-paper-accent hover:bg-paper-hover"
            >
              <Plus className="h-3 w-3" strokeWidth={2} />
            </button>
          </div>
          {colorStyles.length === 0 ? (
            <p className="rounded-lg bg-ui-control/40 px-2.5 py-2 text-[11px] text-paper-muted/80">
              Нажмите +, чтобы сохранить заливку как стиль
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              {colorStyles.map((style) => {
                const bg = isGradientPaint(style.paint)
                  ? gradientToCss(style.paint)
                  : getPrimaryColor(style.paint);
                return (
                  <div
                    key={style.id}
                    className="flex items-center justify-between gap-1.5 rounded-lg bg-ui-control/60 px-2 py-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedIds.length === 0) {
                          onNotice('Выберите слой для применения стиля');
                          return;
                        }
                        const count = applyColorStyleToLayers(selectedIds, style.id, 'fill');
                        onNotice(
                          count > 0
                            ? `Стиль «${style.name}» применён (${count})`
                            : 'Выбранный слой не поддерживает заливку'
                        );
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <span
                        className="h-4 w-4 shrink-0 rounded-full border border-white/20"
                        style={{ background: bg }}
                      />
                      <span className="truncate text-[12px] text-paper-ink">
                        {style.name}
                      </span>
                    </button>
                    <button
                      type="button"
                      title="Удалить стиль цвета"
                      onClick={() => {
                        deleteColorStyle(style.id);
                        onNotice(`Стиль «${style.name}» удалён`);
                      }}
                      className="text-paper-muted hover:text-paper-danger"
                    >
                      <Trash2 className="h-3 w-3" strokeWidth={1.8} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Стили текста */}
        <section className="flex flex-col gap-1.5 border-t border-ui-border-soft pt-2.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-paper-muted">
              <Type className="h-3.5 w-3.5" strokeWidth={1.8} />
              Стили текста ({textStyles.length})
            </span>
            <button
              type="button"
              onClick={handleAddTextStyle}
              title="Создать стиль текста из выбранного текстового слоя"
              className="flex h-5 w-5 items-center justify-center rounded-md bg-ui-control text-paper-accent hover:bg-paper-hover"
            >
              <Plus className="h-3 w-3" strokeWidth={2} />
            </button>
          </div>
          {textStyles.length === 0 ? (
            <p className="rounded-lg bg-ui-control/40 px-2.5 py-2 text-[11px] text-paper-muted/80">
              Выберите текст и нажмите +
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              {textStyles.map((ts) => (
                <div
                  key={ts.id}
                  className="flex items-center justify-between gap-1.5 rounded-lg bg-ui-control/60 px-2 py-1.5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (!firstSelected || firstSelected.type !== 'text') {
                        onNotice('Выберите текстовый слой');
                        return;
                      }
                      applyTextStyle([firstSelected.id], ts.id);
                      onNotice(`Применён стиль «${ts.name}»`);
                    }}
                    className="flex min-w-0 flex-1 flex-col text-left"
                  >
                    <span className="truncate text-[12px] font-medium text-paper-ink">
                      {ts.name}
                    </span>
                    <span className="truncate text-[10px] text-paper-muted">
                      {ts.fontFamily} · {ts.fontSize}px · {ts.fontWeight}
                    </span>
                  </button>
                  <button
                    type="button"
                    title="Удалить стиль текста"
                    onClick={() => {
                      deleteTextStyle(ts.id);
                      onNotice(`Стиль «${ts.name}» удалён`);
                    }}
                    className="text-paper-muted hover:text-paper-danger"
                  >
                    <Trash2 className="h-3 w-3" strokeWidth={1.8} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Заметки на макете (универсальные пины) */}
        <section className="flex flex-col gap-1 border-t border-ui-border-soft pt-2.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-paper-muted">
              <MapPin className="h-3.5 w-3.5" strokeWidth={1.8} />
              Заметки ({scene.reviewPins?.length ?? 0})
            </span>
          </div>
          <div className="-mx-2.5">
            <ReviewPinsPanel />
          </div>
        </section>
      </div>
    </div>
  );
}
