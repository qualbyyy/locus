import {
  DEFAULT_EFFECT_PATCH as BASE_DEFAULT_EFFECT_PATCH,
  WARP_STYLES,
} from '../effectMeta';
import type {
  Effect3D,
  LayerEffects,
  WarpEffect,
  WarpStyle,
} from '../../../core/types';

export type EffectTarget =
  | { kind: 'warp'; initialWarpStyle?: WarpStyle }
  | { kind: 'zigzag' }
  | { kind: 'roughen' }
  | { kind: 'roundCorners' }
  | { kind: 'puckerBloat' }
  | { kind: 'tweak' }
  | { kind: 'scribble' }
  | { kind: 'liveTransform' }
  | { kind: 'liveOffset' }
  | { kind: '3d-rotate' }
  | { kind: '3d-extrude' }
  | { kind: 'blur' }
  | { kind: 'motionBlur' }
  | { kind: 'dropShadow' }
  | { kind: 'innerShadow' }
  | { kind: 'outerGlow' }
  | { kind: 'innerGlow' }
  | { kind: 'feather' }
  | { kind: 'grain' }
  | { kind: 'posterize' }
  | { kind: 'duotone' }
  | { kind: 'colorAdjust' };

export type EffectSectionId =
  | 'warp'
  | 'distort'
  | 'liveTransform'
  | 'liveOffset'
  | 'effect3d'
  | 'blur'
  | 'motionBlur'
  | 'dropShadow'
  | 'innerShadow'
  | 'outerGlow'
  | 'innerGlow'
  | 'feather'
  | 'grain'
  | 'posterize'
  | 'duotone'
  | 'colorAdjust';

export const BLUR_PRESETS = [8, 24, 60, 120];
export const DEFAULT_EFFECT_PATCH = BASE_DEFAULT_EFFECT_PATCH;
export { WARP_STYLES };

export function effectKindToSection(kind: EffectTarget['kind']): EffectSectionId {
  switch (kind) {
    case 'warp':
      return 'warp';
    case 'zigzag':
    case 'roughen':
    case 'roundCorners':
    case 'puckerBloat':
    case 'tweak':
    case 'scribble':
      return 'distort';
    case 'liveTransform':
      return 'liveTransform';
    case 'liveOffset':
      return 'liveOffset';
    case '3d-rotate':
    case '3d-extrude':
      return 'effect3d';
    case 'blur':
      return 'blur';
    case 'motionBlur':
      return 'motionBlur';
    case 'dropShadow':
      return 'dropShadow';
    case 'innerShadow':
      return 'innerShadow';
    case 'innerGlow':
      return 'innerGlow';
    case 'feather':
      return 'feather';
    case 'grain':
      return 'grain';
    case 'posterize':
      return 'posterize';
    case 'duotone':
      return 'duotone';
    case 'colorAdjust':
      return 'colorAdjust';
    case 'outerGlow':
      return 'outerGlow';
  }
}

export function isVectorEffectKind(kind: EffectTarget['kind']): boolean {
  return (
    kind !== 'blur' &&
    kind !== 'motionBlur' &&
    kind !== 'dropShadow' &&
    kind !== 'innerShadow' &&
    kind !== 'outerGlow' &&
    kind !== 'innerGlow' &&
    kind !== 'feather' &&
    kind !== 'grain' &&
    kind !== 'posterize' &&
    kind !== 'duotone' &&
    kind !== 'colorAdjust'
  );
}

export function getEffectTitle(target: EffectTarget): string {
  switch (target.kind) {
    case 'warp':
      return 'Деформация (Warp)';
    case 'zigzag':
      return 'Зигзаг (Zig Zag)';
    case 'roughen':
      return 'Загрубление (Roughen)';
    case 'roundCorners':
      return 'Скругление углов';
    case 'puckerBloat':
      return 'Втягивание и раздувание';
    case 'tweak':
      return 'Живой сдвиг (Tweak)';
    case 'scribble':
      return 'Штриховка (Scribble)';
    case 'liveTransform':
      return 'Повтор-трансформация';
    case 'liveOffset':
      return 'Живой сдвиг контура';
    case '3d-rotate':
      return '3D Поворот';
    case '3d-extrude':
      return '3D Выдавливание';
    case 'blur':
      return 'Размытие по Гауссу';
    case 'motionBlur':
      return 'Размытие в движении';
    case 'dropShadow':
      return 'Падающая тень';
    case 'innerShadow':
      return 'Внутренняя тень';
    case 'outerGlow':
      return 'Внешнее свечение';
    case 'innerGlow':
      return 'Внутреннее свечение';
    case 'feather':
      return 'Растушёвка (Feather)';
    case 'grain':
      return 'Зерно (Grain)';
    case 'posterize':
      return 'Постеризация';
    case 'duotone':
      return 'Дуотон (Duotone)';
    case 'colorAdjust':
      return 'Цветокоррекция';
  }
}

/** Возвращает начальный патч эффекта с учётом уже имеющихся настроек на слое. */
export function resolveEffectTargetPatch(
  target: EffectTarget,
  effects?: LayerEffects
): Partial<LayerEffects> {
  if (target.kind === 'warp') {
    const base = effects?.warp ?? (DEFAULT_EFFECT_PATCH.warp.warp as WarpEffect);
    return {
      warp: {
        ...base,
        style: target.initialWarpStyle ?? base.style,
      },
    };
  }
  if (
    target.kind === 'zigzag' ||
    target.kind === 'roughen' ||
    target.kind === 'roundCorners' ||
    target.kind === 'puckerBloat' ||
    target.kind === 'tweak' ||
    target.kind === 'scribble'
  ) {
    return effects?.distort?.kind === target.kind
      ? { distort: effects.distort }
      : DEFAULT_EFFECT_PATCH[target.kind];
  }
  if (target.kind === 'liveTransform') {
    return effects?.liveTransform
      ? { liveTransform: effects.liveTransform }
      : DEFAULT_EFFECT_PATCH.liveTransform;
  }
  if (target.kind === 'liveOffset') {
    return effects?.liveOffset
      ? { liveOffset: effects.liveOffset }
      : DEFAULT_EFFECT_PATCH.liveOffset;
  }
  if (target.kind === '3d-rotate' || target.kind === '3d-extrude') {
    const def = DEFAULT_EFFECT_PATCH[target.kind].effect3d as Effect3D;
    return {
      effect3d: effects?.effect3d ? { ...effects.effect3d, kind: def.kind } : def,
    };
  }
  if (target.kind === 'blur') {
    return effects?.blur !== undefined && effects.blur > 0
      ? { blur: effects.blur }
      : DEFAULT_EFFECT_PATCH.blur;
  }
  if (target.kind === 'motionBlur') {
    return effects?.motionBlur
      ? { motionBlur: effects.motionBlur }
      : DEFAULT_EFFECT_PATCH.motionBlur;
  }
  if (target.kind === 'dropShadow') {
    return effects?.dropShadow
      ? { dropShadow: effects.dropShadow }
      : DEFAULT_EFFECT_PATCH.dropShadow;
  }
  if (target.kind === 'innerShadow') {
    return effects?.innerShadow
      ? { innerShadow: effects.innerShadow }
      : DEFAULT_EFFECT_PATCH.innerShadow;
  }
  if (target.kind === 'innerGlow') {
    return effects?.innerGlow
      ? { innerGlow: effects.innerGlow }
      : DEFAULT_EFFECT_PATCH.innerGlow;
  }
  if (target.kind === 'feather') {
    return effects?.feather
      ? { feather: effects.feather }
      : DEFAULT_EFFECT_PATCH.feather;
  }
  if (target.kind === 'grain') {
    return effects?.grain
      ? { grain: effects.grain }
      : DEFAULT_EFFECT_PATCH.grain;
  }
  if (target.kind === 'posterize') {
    return effects?.posterize
      ? { posterize: effects.posterize }
      : DEFAULT_EFFECT_PATCH.posterize;
  }
  if (target.kind === 'duotone') {
    return effects?.duotone
      ? { duotone: effects.duotone }
      : DEFAULT_EFFECT_PATCH.duotone;
  }
  if (target.kind === 'colorAdjust') {
    return effects?.colorAdjust
      ? { colorAdjust: effects.colorAdjust }
      : DEFAULT_EFFECT_PATCH.colorAdjust;
  }
  return effects?.outerGlow
    ? { outerGlow: effects.outerGlow }
    : DEFAULT_EFFECT_PATCH.outerGlow;
}

export interface EffectFieldCallbacks {
  onCommit: (patch: Partial<LayerEffects>) => void;
  onBeginDrag: () => void;
  onLiveChange: (patch: Partial<LayerEffects>) => void;
  onEndDrag: () => void;
}
