import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Plus, Sparkles, X } from 'lucide-react';
import { convertTextLayersToOutlines } from '../../core/commands';
import { mapLayerTree } from '../../core/layerTree';
import { pauseHistory, resumeHistory, useEditorStore } from '../../core/store';
import type {
  ColorAdjustEffect,
  DistortEffect,
  DropShadowEffect,
  DuotoneEffect,
  Effect3D,
  FeatherEffect,
  GrainEffect,
  InnerGlowEffect,
  Layer,
  LayerEffects,
  LiveOffsetEffect,
  LiveTransformEffect,
  MotionBlurEffect,
  OuterGlowEffect,
  PosterizeEffect,
  Scene,
} from '../../core/types';
import { hasActiveColorAdjust, hasVectorEffects } from '../../engine/effects';
import {
  BlurEffectFields,
  ColorAdjustEffectFields,
  DEFAULT_EFFECT_PATCH,
  DistortEffectFields,
  DuotoneEffectFields,
  Effect3DFields,
  type EffectFieldCallbacks,
  type EffectSectionId,
  type EffectTarget,
  effectKindToSection,
  FeatherEffectFields,
  GrainEffectFields,
  InnerGlowEffectFields,
  isVectorEffectKind,
  LiveOffsetEffectFields,
  LiveTransformEffectFields,
  MotionBlurEffectFields,
  OuterGlowEffectFields,
  PosterizeEffectFields,
  resolveEffectTargetPatch,
  ShadowEffectFields,
  WarpEffectFields,
} from './EffectControls';

export type { EffectSectionId, EffectTarget };
export { DEFAULT_EFFECT_PATCH, effectKindToSection };

interface AddMenuItem {
  kind: EffectTarget['kind'];
  label: string;
  vectorOnly?: boolean;
}

const ADD_MENU_CATEGORIES: Array<{
  title: string;
  items: AddMenuItem[];
}> = [
  {
    title: 'Размытие',
    items: [
      { kind: 'blur', label: 'Размытие по Гауссу' },
      { kind: 'motionBlur', label: 'Размытие в движении (Motion)' },
    ],
  },
  {
    title: 'Свет и тень',
    items: [
      { kind: 'dropShadow', label: 'Падающая тень' },
      { kind: 'innerShadow', label: 'Внутренняя тень' },
      { kind: 'outerGlow', label: 'Внешнее свечение' },
      { kind: 'innerGlow', label: 'Внутреннее свечение' },
      { kind: 'feather', label: 'Растушёвка (Feather)' },
    ],
  },
  {
    title: 'Деформация и форма',
    items: [
      { kind: 'warp', label: 'Деформация (Warp)', vectorOnly: true },
      { kind: 'zigzag', label: 'Зигзаг (Zig Zag)', vectorOnly: true },
      { kind: 'roughen', label: 'Загрубление (Roughen)', vectorOnly: true },
      { kind: 'roundCorners', label: 'Скругление углов', vectorOnly: true },
      { kind: 'puckerBloat', label: 'Втягивание и раздувание', vectorOnly: true },
      { kind: 'tweak', label: 'Живой сдвиг (Tweak)', vectorOnly: true },
      { kind: 'scribble', label: 'Штриховка (Scribble)', vectorOnly: true },
      { kind: 'liveTransform', label: 'Повтор-трансформация', vectorOnly: true },
      { kind: 'liveOffset', label: 'Живой сдвиг контура', vectorOnly: true },
    ],
  },
  {
    title: '3D и объём',
    items: [
      { kind: '3d-rotate', label: '3D Поворот', vectorOnly: true },
      { kind: '3d-extrude', label: '3D Выдавливание', vectorOnly: true },
    ],
  },
  {
    title: 'Цвет и стилизация',
    items: [
      { kind: 'colorAdjust', label: 'Цветокоррекция' },
      { kind: 'grain', label: 'Зерно (Grain)' },
      { kind: 'posterize', label: 'Постеризация' },
      { kind: 'duotone', label: 'Дуотон (Duotone)' },
    ],
  },
];

function EffectCard({
  title,
  badge,
  expanded,
  onToggle,
  onRemove,
  children,
}: {
  title: string;
  badge?: string;
  expanded: boolean;
  onToggle: () => void;
  onRemove: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-paper-border bg-paper-bg">
      <div className="flex items-center justify-between gap-1 px-2 py-1">
        <button
          type="button"
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-center gap-1 text-left text-[11px] font-medium text-paper-ink hover:text-paper-accent"
        >
          {expanded ? (
            <ChevronDown className="h-3 w-3 shrink-0 text-paper-muted" strokeWidth={1.75} />
          ) : (
            <ChevronRight className="h-3 w-3 shrink-0 text-paper-muted" strokeWidth={1.75} />
          )}
          <span className="truncate">{title}</span>
          {badge && (
            <span className="ml-auto shrink-0 font-display text-[10px] font-normal text-paper-muted">
              {badge}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={onRemove}
          title="Удалить эффект"
          aria-label={`Удалить ${title}`}
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-lg text-paper-muted hover:text-paper-danger"
        >
          <X className="h-3 w-3" strokeWidth={1.75} />
        </button>
      </div>
      {expanded && (
        <div className="flex flex-col gap-2 border-t border-paper-border/70 px-2.5 py-2">
          {children}
        </div>
      )}
    </div>
  );
}

export interface InspectorEffectsProps {
  layers: Layer[];
  focusedEffect: EffectTarget | null;
  onConsumeFocus: () => void;
  onUpdateEffects: (layerIds: string[], patch: Partial<LayerEffects> | null) => void;
  onExpandAppearance?: (layerIds: string[]) => void;
}

export function InspectorEffects({
  layers,
  focusedEffect,
  onConsumeFocus,
  onUpdateEffects,
  onExpandAppearance,
}: InspectorEffectsProps) {
  const layerIds = useMemo(() => layers.map((l) => l.id), [layers]);
  const primary = layers[0];
  const effects = primary?.effects;
  const hasPath = layers.some((l) => l.type === 'path');

  const [menuOpen, setMenuOpen] = useState(false);
  const [expanded, setExpanded] = useState<Partial<Record<EffectSectionId, boolean>>>({});
  const menuRef = useRef<HTMLDivElement | null>(null);

  const dragStateRef = useRef<{
    baseScene: Scene;
    lastLiveScene: Scene;
    documentSessionId: number;
    ids: string[];
    latestPatch: Partial<LayerEffects> | null;
  } | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [menuOpen]);

  const applyEffectTarget = useCallback(
    (target: EffectTarget) => {
      if (layerIds.length === 0) return;
      const section = effectKindToSection(target.kind);
      setExpanded((prev) => ({ ...prev, [section]: true }));
      const patch = resolveEffectTargetPatch(target, effects);

      if (isVectorEffectKind(target.kind) && !hasPath && layers.some((l) => l.type === 'text')) {
        void convertTextLayersToOutlines(layerIds).then((converted) => {
          if (converted.length > 0) {
            onUpdateEffects(
              converted.map((c) => c.id),
              patch
            );
          }
        });
        return;
      }

      onUpdateEffects(layerIds, patch);
    },
    [effects, hasPath, layerIds, layers, onUpdateEffects]
  );

  useEffect(() => {
    if (!focusedEffect || layerIds.length === 0) return;
    applyEffectTarget(focusedEffect);
    onConsumeFocus();
  }, [applyEffectTarget, focusedEffect, layerIds.length, onConsumeFocus]);

  const beginLiveDrag = useCallback(() => {
    if (dragStateRef.current || layerIds.length === 0) return;
    const st = useEditorStore.getState();
    pauseHistory();
    dragStateRef.current = {
      baseScene: st.scene,
      lastLiveScene: st.scene,
      documentSessionId: st.documentSessionId,
      ids: [...layerIds],
      latestPatch: null,
    };
  }, [layerIds]);

  const applyLivePatch = useCallback(
    (patch: Partial<LayerEffects>) => {
      const active = dragStateRef.current;
      if (!active) {
        onUpdateEffects(layerIds, patch);
        return;
      }
      const current = useEditorStore.getState();
      if (
        current.documentSessionId !== active.documentSessionId ||
        current.scene !== active.lastLiveScene
      ) {
        dragStateRef.current = null;
        resumeHistory();
        return;
      }
      active.latestPatch = patch;
      const idSet = new Set(active.ids);
      useEditorStore.setState((state) => ({
        scene: {
          ...state.scene,
          layers: mapLayerTree(state.scene.layers, (layer) => {
            if (!idSet.has(layer.id)) return layer;
            return { ...layer, effects: { ...(layer.effects ?? {}), ...patch } };
          }),
        },
        isDirty: true,
      }));
      active.lastLiveScene = useEditorStore.getState().scene;
    },
    [layerIds, onUpdateEffects]
  );

  const commitLiveDrag = useCallback(() => {
    const active = dragStateRef.current;
    if (!active) return;
    dragStateRef.current = null;
    const state = useEditorStore.getState();
    const isUninterrupted =
      state.documentSessionId === active.documentSessionId &&
      state.scene === active.lastLiveScene;
    if (isUninterrupted && active.latestPatch) {
      useEditorStore.setState({ scene: active.baseScene });
    }
    resumeHistory();
    if (isUninterrupted && active.latestPatch) {
      onUpdateEffects(active.ids, active.latestPatch);
    }
  }, [onUpdateEffects]);

  const commitLiveDragRef = useRef(commitLiveDrag);
  commitLiveDragRef.current = commitLiveDrag;

  // Commit or abort live drag safely if unmounted mid-drag
  useEffect(() => {
    return () => {
      commitLiveDragRef.current();
    };
  }, []);

  const fieldCallbacks: EffectFieldCallbacks = useMemo(
    () => ({
      onCommit: (patch) => onUpdateEffects(layerIds, patch),
      onBeginDrag: beginLiveDrag,
      onLiveChange: applyLivePatch,
      onEndDrag: commitLiveDrag,
    }),
    [applyLivePatch, beginLiveDrag, commitLiveDrag, layerIds, onUpdateEffects]
  );

  const toggleSection = (sec: EffectSectionId) => {
    setExpanded((prev) => ({ ...prev, [sec]: !prev[sec] }));
  };

  const canUseVectorEffects = hasPath || layers.some((l) => l.type === 'text');

  const isAvailableItem = (item: AddMenuItem): boolean => {
    if (item.vectorOnly && !canUseVectorEffects) return false;
    if (item.kind === 'warp') return !effects?.warp;
    if (
      item.kind === 'zigzag' ||
      item.kind === 'roughen' ||
      item.kind === 'roundCorners' ||
      item.kind === 'puckerBloat' ||
      item.kind === 'tweak' ||
      item.kind === 'scribble'
    ) {
      return effects?.distort?.kind !== item.kind;
    }
    if (item.kind === 'liveTransform') return !effects?.liveTransform;
    if (item.kind === 'liveOffset') return !effects?.liveOffset;
    if (item.kind === '3d-rotate') return effects?.effect3d?.kind !== 'rotate';
    if (item.kind === '3d-extrude') return effects?.effect3d?.kind !== 'extrude';
    if (item.kind === 'blur') return !(effects?.blur !== undefined && effects.blur > 0);
    if (item.kind === 'motionBlur') return !effects?.motionBlur;
    if (item.kind === 'dropShadow') return !effects?.dropShadow;
    if (item.kind === 'innerShadow') return !effects?.innerShadow;
    if (item.kind === 'innerGlow') return !effects?.innerGlow;
    if (item.kind === 'feather') return !effects?.feather;
    if (item.kind === 'grain') return !effects?.grain;
    if (item.kind === 'posterize') return !effects?.posterize;
    if (item.kind === 'duotone') return !effects?.duotone;
    if (item.kind === 'colorAdjust') return !effects?.colorAdjust;
    return !effects?.outerGlow;
  };

  const availableCategories = ADD_MENU_CATEGORIES.map((category) => ({
    ...category,
    items: category.items.filter(isAvailableItem),
  })).filter((category) => category.items.length > 0);
  const hasAvailableItems = availableCategories.length > 0;

  const hasAny = Boolean(
    effects &&
      (effects.warp ||
        effects.distort ||
        effects.liveTransform ||
        effects.liveOffset ||
        effects.effect3d ||
        (effects.blur !== undefined && effects.blur > 0) ||
        effects.motionBlur ||
        effects.dropShadow ||
        effects.innerShadow ||
        effects.outerGlow ||
        effects.innerGlow ||
        effects.feather ||
        effects.grain ||
        effects.posterize ||
        effects.duotone ||
        effects.colorAdjust)
  );

  const warp = effects?.warp;
  const distort: DistortEffect | undefined = effects?.distort;
  const liveTransform: LiveTransformEffect | undefined = effects?.liveTransform;
  const liveOffset: LiveOffsetEffect | undefined = effects?.liveOffset;
  const effect3d: Effect3D | undefined = effects?.effect3d;
  const blurVal = effects?.blur !== undefined && effects.blur > 0 ? effects.blur : null;
  const motionBlur: MotionBlurEffect | undefined = effects?.motionBlur;
  const dropShadow: DropShadowEffect | undefined = effects?.dropShadow;
  const innerShadow: DropShadowEffect | undefined = effects?.innerShadow;
  const outerGlow: OuterGlowEffect | undefined = effects?.outerGlow;
  const innerGlow: InnerGlowEffect | undefined = effects?.innerGlow;
  const feather: FeatherEffect | undefined = effects?.feather;
  const grain: GrainEffect | undefined = effects?.grain;
  const posterize: PosterizeEffect | undefined = effects?.posterize;
  const duotone: DuotoneEffect | undefined = effects?.duotone;
  const colorAdjust: ColorAdjustEffect | undefined = effects?.colorAdjust;

  return (
    <div
      data-tour="inspector.effects"
      className="flex flex-col gap-1.5 border-t border-paper-border pt-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-paper-muted">Эффекты</span>
        <div className="flex items-center gap-2">
          {hasAny && (
            <button
              type="button"
              onClick={() => onUpdateEffects(layerIds, null)}
              className="text-[11px] text-paper-muted hover:text-paper-danger"
            >
              Очистить
            </button>
          )}
          <div ref={menuRef} className="relative">
            <button
              type="button"
              disabled={!hasAvailableItems}
              onClick={() => setMenuOpen((prev) => !prev)}
              className="flex h-5 items-center gap-0.5 rounded-lg border border-paper-border bg-paper-bg px-1.5 text-[11px] text-paper-ink hover:bg-paper-hover disabled:opacity-40"
            >
              <Plus className="h-3 w-3 text-paper-accent" strokeWidth={1.75} />
              <span>Добавить</span>
            </button>
            {menuOpen && hasAvailableItems && (
              <div className="absolute right-0 top-full z-30 mt-1 max-h-72 w-56 overflow-y-auto rounded-lg border border-paper-border bg-paper-panel py-1">
                {availableCategories.map((category, idx) => (
                  <div
                    key={category.title}
                    className={idx > 0 ? 'mt-1 border-t border-paper-border/60 pt-1' : ''}
                  >
                    <div className="px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-paper-muted">
                      {category.title}
                    </div>
                    {category.items.map((item) => (
                      <button
                        key={item.kind}
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          applyEffectTarget(
                            item.kind === 'warp' ? { kind: 'warp' } : { kind: item.kind }
                          );
                        }}
                        className="flex w-full items-center px-2.5 py-1 text-left text-[11px] text-paper-ink hover:bg-paper-hover"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {hasAny && (
        <div className="flex flex-col gap-1">
          {warp && (
            <EffectCard
              title="Деформация (Warp)"
              badge={`${warp.bend}%`}
              expanded={Boolean(expanded.warp)}
              onToggle={() => toggleSection('warp')}
              onRemove={() => onUpdateEffects(layerIds, { warp: undefined })}
            >
              <WarpEffectFields warp={warp} callbacks={fieldCallbacks} />
            </EffectCard>
          )}

          {distort && (
            <EffectCard
              title={
                distort.kind === 'zigzag'
                  ? 'Зигзаг (Zig Zag)'
                  : distort.kind === 'roughen'
                    ? 'Загрубление'
                    : distort.kind === 'puckerBloat'
                      ? 'Втягивание и раздувание'
                      : distort.kind === 'tweak'
                        ? 'Живой сдвиг (Tweak)'
                        : distort.kind === 'scribble'
                          ? 'Штриховка (Scribble)'
                          : 'Скругление углов'
              }
              badge={
                distort.kind === 'roundCorners'
                  ? `${distort.radius} px`
                  : distort.kind === 'puckerBloat'
                    ? `${distort.amount}%`
                    : distort.kind === 'tweak'
                      ? `${distort.amountX}×${distort.amountY}`
                      : distort.kind === 'scribble'
                        ? `${distort.spacing} px`
                        : `${distort.size} px`
              }
              expanded={Boolean(expanded.distort)}
              onToggle={() => toggleSection('distort')}
              onRemove={() => onUpdateEffects(layerIds, { distort: undefined })}
            >
              <DistortEffectFields distort={distort} callbacks={fieldCallbacks} />
            </EffectCard>
          )}

          {liveTransform && (
            <EffectCard
              title="Повтор-трансформация"
              badge={`×${liveTransform.copies}`}
              expanded={Boolean(expanded.liveTransform)}
              onToggle={() => toggleSection('liveTransform')}
              onRemove={() => onUpdateEffects(layerIds, { liveTransform: undefined })}
            >
              <LiveTransformEffectFields
                liveTransform={liveTransform}
                callbacks={fieldCallbacks}
              />
            </EffectCard>
          )}

          {liveOffset && (
            <EffectCard
              title="Живой сдвиг контура"
              badge={`${liveOffset.distance} px`}
              expanded={Boolean(expanded.liveOffset)}
              onToggle={() => toggleSection('liveOffset')}
              onRemove={() => onUpdateEffects(layerIds, { liveOffset: undefined })}
            >
              <LiveOffsetEffectFields
                liveOffset={liveOffset}
                callbacks={fieldCallbacks}
              />
            </EffectCard>
          )}

          {effect3d && (
            <EffectCard
              title={effect3d.kind === 'extrude' ? '3D Выдавливание' : '3D Поворот'}
              badge={`${effect3d.rotateX}° / ${effect3d.rotateY}°`}
              expanded={Boolean(expanded.effect3d)}
              onToggle={() => toggleSection('effect3d')}
              onRemove={() => onUpdateEffects(layerIds, { effect3d: undefined })}
            >
              <Effect3DFields effect3d={effect3d} callbacks={fieldCallbacks} />
            </EffectCard>
          )}

          {blurVal !== null && (
            <EffectCard
              title="Размытие по Гауссу"
              badge={`${blurVal} px`}
              expanded={Boolean(expanded.blur)}
              onToggle={() => toggleSection('blur')}
              onRemove={() => onUpdateEffects(layerIds, { blur: undefined })}
            >
              <BlurEffectFields blur={blurVal} callbacks={fieldCallbacks} />
            </EffectCard>
          )}

          {motionBlur && (
            <EffectCard
              title="Размытие в движении"
              badge={`${motionBlur.amount} px`}
              expanded={Boolean(expanded.motionBlur)}
              onToggle={() => toggleSection('motionBlur')}
              onRemove={() => onUpdateEffects(layerIds, { motionBlur: undefined })}
            >
              <MotionBlurEffectFields motionBlur={motionBlur} callbacks={fieldCallbacks} />
            </EffectCard>
          )}

          {dropShadow && (
            <EffectCard
              title="Падающая тень"
              badge={`${dropShadow.blur} px`}
              expanded={Boolean(expanded.dropShadow)}
              onToggle={() => toggleSection('dropShadow')}
              onRemove={() => onUpdateEffects(layerIds, { dropShadow: undefined })}
            >
              <ShadowEffectFields
                shadow={dropShadow}
                onCommit={(next) => onUpdateEffects(layerIds, { dropShadow: next })}
                onBeginDrag={beginLiveDrag}
                onLiveChange={(next) => applyLivePatch({ dropShadow: next })}
                onEndDrag={commitLiveDrag}
              />
            </EffectCard>
          )}

          {innerShadow && (
            <EffectCard
              title="Внутренняя тень"
              badge={`${innerShadow.blur} px`}
              expanded={Boolean(expanded.innerShadow)}
              onToggle={() => toggleSection('innerShadow')}
              onRemove={() => onUpdateEffects(layerIds, { innerShadow: undefined })}
            >
              <ShadowEffectFields
                shadow={innerShadow}
                onCommit={(next) => onUpdateEffects(layerIds, { innerShadow: next })}
                onBeginDrag={beginLiveDrag}
                onLiveChange={(next) => applyLivePatch({ innerShadow: next })}
                onEndDrag={commitLiveDrag}
              />
            </EffectCard>
          )}

          {outerGlow && (
            <EffectCard
              title="Внешнее свечение"
              badge={`${outerGlow.blur} px`}
              expanded={Boolean(expanded.outerGlow)}
              onToggle={() => toggleSection('outerGlow')}
              onRemove={() => onUpdateEffects(layerIds, { outerGlow: undefined })}
            >
              <OuterGlowEffectFields outerGlow={outerGlow} callbacks={fieldCallbacks} />
            </EffectCard>
          )}

          {innerGlow && (
            <EffectCard
              title="Внутреннее свечение"
              badge={`${innerGlow.blur} px`}
              expanded={Boolean(expanded.innerGlow)}
              onToggle={() => toggleSection('innerGlow')}
              onRemove={() => onUpdateEffects(layerIds, { innerGlow: undefined })}
            >
              <InnerGlowEffectFields innerGlow={innerGlow} callbacks={fieldCallbacks} />
            </EffectCard>
          )}

          {feather && (
            <EffectCard
              title="Растушёвка (Feather)"
              badge={`${feather.radius} px`}
              expanded={Boolean(expanded.feather)}
              onToggle={() => toggleSection('feather')}
              onRemove={() => onUpdateEffects(layerIds, { feather: undefined })}
            >
              <FeatherEffectFields feather={feather} callbacks={fieldCallbacks} />
            </EffectCard>
          )}

          {grain && (
            <EffectCard
              title="Зерно (Grain)"
              badge={`${grain.intensity}%`}
              expanded={Boolean(expanded.grain)}
              onToggle={() => toggleSection('grain')}
              onRemove={() => onUpdateEffects(layerIds, { grain: undefined })}
            >
              <GrainEffectFields grain={grain} callbacks={fieldCallbacks} />
            </EffectCard>
          )}

          {posterize && (
            <EffectCard
              title="Постеризация"
              badge={`${posterize.levels} ур.`}
              expanded={Boolean(expanded.posterize)}
              onToggle={() => toggleSection('posterize')}
              onRemove={() => onUpdateEffects(layerIds, { posterize: undefined })}
            >
              <PosterizeEffectFields posterize={posterize} callbacks={fieldCallbacks} />
            </EffectCard>
          )}

          {duotone && (
            <EffectCard
              title="Дуотон (Duotone)"
              badge={`${Math.round(duotone.intensity * 100)}%`}
              expanded={Boolean(expanded.duotone)}
              onToggle={() => toggleSection('duotone')}
              onRemove={() => onUpdateEffects(layerIds, { duotone: undefined })}
            >
              <DuotoneEffectFields duotone={duotone} callbacks={fieldCallbacks} />
            </EffectCard>
          )}

          {colorAdjust && (
            <EffectCard
              title="Цветокоррекция"
              badge={hasActiveColorAdjust(colorAdjust) ? 'Активно' : '0'}
              expanded={Boolean(expanded.colorAdjust)}
              onToggle={() => toggleSection('colorAdjust')}
              onRemove={() => onUpdateEffects(layerIds, { colorAdjust: undefined })}
            >
              <ColorAdjustEffectFields colorAdjust={colorAdjust} callbacks={fieldCallbacks} />
            </EffectCard>
          )}
        </div>
      )}

      {onExpandAppearance &&
        layers.some((l) => l.type === 'path' && hasVectorEffects(l.effects)) && (
          <button
            type="button"
            onClick={() => onExpandAppearance(layerIds)}
            className="flex h-7 items-center justify-center gap-1.5 rounded-lg border border-paper-border bg-paper-bg text-[12px] text-paper-ink hover:bg-paper-hover"
          >
            <Sparkles className="h-3.5 w-3.5 text-paper-accent" strokeWidth={1.75} />
            <span>Разобрать оформление</span>
          </button>
        )}
    </div>
  );
}
