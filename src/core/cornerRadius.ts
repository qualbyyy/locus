import type { LayerEffects, PathLayer } from './types';

export type BlockingDistortKind = Exclude<
  NonNullable<LayerEffects['distort']>['kind'],
  'roundCorners'
>;

export interface PathCornerRadiusState {
  radius: number;
  blockedBy?: BlockingDistortKind;
}

/**
 * Читает текущий неразрушающий радиус скругления углов (`roundCorners`) у векторного слоя.
 * Если на слое уже активен другой distort-эффект, сообщает об этом через `blockedBy`.
 */
export function getPathCornerRadius(layer: PathLayer): PathCornerRadiusState {
  const distort = layer.effects?.distort;
  if (!distort) return { radius: 0 };
  if (distort.kind === 'roundCorners') {
    return { radius: Math.max(0, distort.radius) };
  }
  return { radius: 0, blockedBy: distort.kind };
}

/**
 * Возвращает патч для `PathLayer` с новым радиусом `roundCorners`.
 * При `radius <= 0` снимает `roundCorners` и очищает пустой `effects`, сохраняя прочие эффекты.
 * Если активен другой distort-эффект (`zigzag`, `roughen`, `puckerBloat`), не перезаписывает его молча.
 */
export function applyPathCornerRadius(
  layer: PathLayer,
  radius: number
): Partial<PathLayer> {
  const state = getPathCornerRadius(layer);
  if (state.blockedBy) {
    return {};
  }

  const nextRadius = Number.isFinite(radius) ? Math.max(0, Math.round(radius)) : 0;
  const currentEffects = layer.effects;

  if (nextRadius <= 0) {
    if (!currentEffects?.distort || currentEffects.distort.kind !== 'roundCorners') {
      return {};
    }
    const restEffects: LayerEffects = { ...currentEffects };
    delete restEffects.distort;
    const hasRemaining = Object.values(restEffects).some((v) => v !== undefined);
    return { effects: hasRemaining ? restEffects : undefined };
  }

  return {
    effects: {
      ...(currentEffects ?? {}),
      distort: { kind: 'roundCorners', radius: nextRadius },
    },
  };
}

/**
 * Определяет, нужно ли показывать живые ручки скругления углов в углах `PathLayer` на холсте.
 * Скрывает ручки на заблокированных, открытых путях, слоях с другим distort-эффектом
 * и полностью гладких фигурах (например, эллипсах), где нет острых углов.
 */
export function canShowPathCornerHandles(layer: PathLayer): boolean {
  if (layer.locked || layer.subpaths.length === 0) return false;
  const { radius, blockedBy } = getPathCornerRadius(layer);
  if (blockedBy) return false;

  const hasClosedSubpath = layer.subpaths.some(
    (sp) => sp.closed && sp.anchors.length >= 3
  );
  if (!hasClosedSubpath) return false;

  if (radius > 0) return true;

  const EPS = 1e-3;
  return layer.subpaths.some(
    (sp) =>
      sp.closed &&
      sp.anchors.length >= 3 &&
      sp.anchors.some(
        (a) =>
          Math.hypot(a.handleIn.x, a.handleIn.y) < EPS &&
          Math.hypot(a.handleOut.x, a.handleOut.y) < EPS
      )
  );
}
