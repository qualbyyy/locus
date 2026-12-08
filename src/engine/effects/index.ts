import { clamp, computeSubPathsBBox, degToRad } from '../../core/math';
import { getPrimaryColor } from '../../core/paint';
import type {
  ColorAdjustEffect,
  LayerEffects,
  LiveOffsetEffect,
  LiveTransformEffect,
  PathLayer,
  Point2D,
  SubPath,
} from '../../core/types';
import { parseColorToRgba } from '../../export/pathData';
import { computeLocalOffsetSubPaths } from '../booleans';
import { apply3DEffect, type ExtrudeFace } from './effects3d';
import { applyDistortToSubPaths, applyWarpToSubPaths } from './warp';

export type { ExtrudeFace } from './effects3d';
export { apply3DEffect } from './effects3d';
export { applyDistortToSubPaths, applyWarpToSubPaths } from './warp';

export function hasVectorEffects(effects?: LayerEffects): boolean {
  if (!effects) return false;
  return Boolean(
    effects.warp ||
      effects.distort ||
      effects.effect3d ||
      (effects.liveTransform && effects.liveTransform.copies > 0) ||
      (effects.liveOffset && Math.abs(effects.liveOffset.distance) > 0.05)
  );
}

export function hasActiveColorAdjust(ca?: ColorAdjustEffect): boolean {
  if (!ca) return false;
  return (
    Math.abs(ca.brightness) > 0.5 ||
    Math.abs(ca.contrast) > 0.5 ||
    Math.abs(ca.saturate) > 0.5 ||
    Math.abs(ca.hue) > 0.5
  );
}

export function hasRasterEffects(effects?: LayerEffects): boolean {
  if (!effects) return false;
  return Boolean(
    (effects.blur && effects.blur > 0.1) ||
      (effects.motionBlur && effects.motionBlur.amount > 0.1) ||
      effects.dropShadow ||
      effects.innerShadow ||
      effects.outerGlow ||
      effects.innerGlow ||
      (effects.feather && effects.feather.radius > 0.1) ||
      (effects.grain && effects.grain.intensity > 0.5) ||
      (effects.posterize && effects.posterize.levels >= 2 && effects.posterize.levels < 16) ||
      (effects.duotone && effects.duotone.intensity > 0.01) ||
      hasActiveColorAdjust(effects.colorAdjust)
  );
}

export function hasAnyEffects(effects?: LayerEffects): boolean {
  return hasVectorEffects(effects) || hasRasterEffects(effects);
}

export function applyLiveOffsetToSubPaths(
  subpaths: SubPath[],
  fillRule: PathLayer['fillRule'],
  liveOffset: LiveOffsetEffect
): SubPath[] {
  if (Math.abs(liveOffset.distance) <= 0.05) return subpaths;
  const offset = computeLocalOffsetSubPaths(
    subpaths,
    fillRule,
    liveOffset.distance,
    liveOffset.join
  );
  if (!offset) return subpaths;
  return liveOffset.keepOriginal ? [...subpaths, ...offset] : offset;
}

export function applyLiveTransformToSubPaths(
  subpaths: SubPath[],
  lt: LiveTransformEffect
): SubPath[] {
  const copies = clamp(Math.round(lt.copies), 0, 24);
  if (copies <= 0 || subpaths.length === 0) return subpaths;
  const bbox = computeSubPathsBBox(subpaths);
  const cx = bbox.x + bbox.width / 2;
  const cy = bbox.y + bbox.height / 2;
  const sxStep = clamp(lt.scaleX, 10, 400) / 100;
  const syStep = clamp(lt.scaleY, 10, 400) / 100;
  const radStep = degToRad(lt.rotate);

  const result: SubPath[] = subpaths.map((sp) => ({
    closed: sp.closed,
    anchors: sp.anchors.map((a) => ({
      x: a.x,
      y: a.y,
      handleIn: { x: a.handleIn.x, y: a.handleIn.y },
      handleOut: { x: a.handleOut.x, y: a.handleOut.y },
      smooth: a.smooth,
    })),
  }));

  for (let i = 1; i <= copies; i += 1) {
    const sx = Math.pow(sxStep, i);
    const sy = Math.pow(syStep, i);
    const angle = radStep * i;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const tx = lt.moveX * i;
    const ty = lt.moveY * i;

    const xformPt = (px: number, py: number): Point2D => {
      const lx = (px - cx) * sx;
      const ly = (py - cy) * sy;
      return {
        x: cx + lx * cos - ly * sin + tx,
        y: cy + lx * sin + ly * cos + ty,
      };
    };
    const xformVec = (vx: number, vy: number): Point2D => {
      const lx = vx * sx;
      const ly = vy * sy;
      return {
        x: lx * cos - ly * sin,
        y: lx * sin + ly * cos,
      };
    };

    for (const sp of subpaths) {
      result.push({
        closed: sp.closed,
        anchors: sp.anchors.map((a) => ({
          ...xformPt(a.x, a.y),
          handleIn: xformVec(a.handleIn.x, a.handleIn.y),
          handleOut: xformVec(a.handleOut.x, a.handleOut.y),
          smooth: a.smooth,
        })),
      });
    }
  }

  return result;
}

export function resolveEffectivePathGeometry(layer: PathLayer): {
  subpaths: SubPath[];
  extrudeFaces: ExtrudeFace[];
} {
  const eff = layer.effects;
  if (!eff || !hasVectorEffects(eff)) {
    return { subpaths: layer.subpaths, extrudeFaces: [] };
  }

  let subpaths = layer.subpaths;
  if (eff.liveOffset) {
    subpaths = applyLiveOffsetToSubPaths(subpaths, layer.fillRule, eff.liveOffset);
  }
  if (eff.distort) {
    subpaths = applyDistortToSubPaths(subpaths, eff.distort);
  }
  if (eff.warp) {
    subpaths = applyWarpToSubPaths(subpaths, eff.warp);
  }
  if (eff.liveTransform) {
    subpaths = applyLiveTransformToSubPaths(subpaths, eff.liveTransform);
  }
  let extrudeFaces: ExtrudeFace[] = [];
  if (eff.effect3d) {
    const baseFill = getPrimaryColor(layer.fill ?? layer.stroke?.color, '#da7756');
    const res = apply3DEffect(subpaths, eff.effect3d, baseFill);
    subpaths = res.front;
    extrudeFaces = res.faces;
  }

  return { subpaths, extrudeFaces };
}

export function colorWithOpacity(color: string, opacity: number): string {
  const rgba = parseColorToRgba(color);
  const a = clamp(opacity, 0, 1);
  if (!rgba) return `rgba(0, 0, 0, ${a.toFixed(3)})`;
  return `rgba(${Math.round(rgba[0])}, ${Math.round(rgba[1])}, ${Math.round(rgba[2])}, ${(rgba[3] * a).toFixed(3)})`;
}

export function getEffectsPadding(effects?: LayerEffects): number {
  if (!effects) return 0;
  const blurPad = (effects.blur ?? 0) * 3;
  const motionPad = effects.motionBlur ? effects.motionBlur.amount * 1.5 : 0;
  const shadowPad = effects.dropShadow
    ? effects.dropShadow.blur * 3 +
      Math.max(Math.abs(effects.dropShadow.offsetX), Math.abs(effects.dropShadow.offsetY))
    : 0;
  const glowPad = effects.outerGlow ? effects.outerGlow.blur * 3 : 0;
  const featherPad = effects.feather ? effects.feather.radius * 2 : 0;
  const innerGlowPad = effects.innerGlow ? effects.innerGlow.blur : 0;
  const pad = Math.ceil(
    Math.max(blurPad, motionPad, shadowPad, glowPad, featherPad, innerGlowPad)
  );
  return pad > 0 ? pad + 8 : 0;
}
