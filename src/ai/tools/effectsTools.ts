import { updateLayerEffects, updateLayers } from '../../core/commands';
import { findLayerById } from '../../core/layerTree';
import { useEditorStore } from '../../core/store';
import type {
  DistortEffect,
  DropShadowEffect,
  Effect3D,
  GradientPaint,
  GradientStop,
  Layer,
  LayerEffects,
  MotionBlurEffect,
  OuterGlowEffect,
  WarpEffect,
  WarpStyle,
} from '../../core/types';
import {
  LAYER_IDS_SCHEMA,
  type ToolSpec,
  asRecord,
  fail,
  isLayerEffectivelyLocked,
  normalizeHexColor,
  optionalBoolean,
  optionalEnum,
  optionalNumber,
  readNumberValue,
  requiredEnum,
  requiredString,
  selectedOrGivenLayerIds,
} from './validation';

const WARP_STYLES: readonly WarpStyle[] = [
  'flag',
  'wave',
  'arc',
  'arch',
  'bulge',
  'fisheye',
  'twist',
  'squeeze',
  'rise',
];

function parseShadowEffect(raw: unknown, what: string): DropShadowEffect {
  const rec = asRecord(raw, what);
  const colorRaw = requiredString(rec, 'color', 32);
  const color = normalizeHexColor(colorRaw, `${what}.color`);
  return {
    color,
    opacity: optionalNumber(rec, 'opacity', 0, 1, 0.25),
    offsetX: optionalNumber(rec, 'offsetX', -500, 500, 0),
    offsetY: optionalNumber(rec, 'offsetY', -500, 500, 8),
    blur: optionalNumber(rec, 'blur', 0, 300, 20),
  };
}

function parseOuterGlow(raw: unknown): OuterGlowEffect {
  const rec = asRecord(raw, 'outerGlow');
  const colorRaw = requiredString(rec, 'color', 32);
  const color = normalizeHexColor(colorRaw, 'outerGlow.color');
  return {
    color,
    opacity: optionalNumber(rec, 'opacity', 0, 1, 0.6),
    blur: optionalNumber(rec, 'blur', 0, 300, 20),
  };
}

function parseMotionBlur(raw: unknown): MotionBlurEffect {
  const rec = asRecord(raw, 'motionBlur');
  return {
    amount: optionalNumber(rec, 'amount', 1, 100, 12),
    angle: optionalNumber(rec, 'angle', 0, 360, 0),
  };
}

function parseWarp(raw: unknown): WarpEffect {
  const rec = asRecord(raw, 'warp');
  return {
    style: requiredEnum(rec, 'style', WARP_STYLES),
    bend: optionalNumber(rec, 'bend', -100, 100, 30),
    distortH: optionalNumber(rec, 'distortH', -100, 100, 0),
    distortV: optionalNumber(rec, 'distortV', -100, 100, 0),
  };
}

function parseDistort(raw: unknown): DistortEffect {
  const rec = asRecord(raw, 'distort');
  const kind = requiredEnum(rec, 'kind', [
    'zigzag',
    'roughen',
    'roundCorners',
    'puckerBloat',
    'tweak',
    'scribble',
  ] as const);
  if (kind === 'zigzag') {
    return {
      kind,
      size: optionalNumber(rec, 'size', 0, 200, 10),
      ridges: optionalNumber(rec, 'ridges', 1, 50, 4),
      smooth: optionalBoolean(rec, 'smooth', true),
    };
  }
  if (kind === 'roughen') {
    return {
      kind,
      size: optionalNumber(rec, 'size', 0, 200, 8),
      detail: optionalNumber(rec, 'detail', 1, 30, 5),
      seed: optionalNumber(rec, 'seed', 0, 99999, 1),
    };
  }
  if (kind === 'roundCorners') {
    return {
      kind,
      radius: optionalNumber(rec, 'radius', 0, 500, 12),
    };
  }
  if (kind === 'tweak') {
    return {
      kind,
      amountX: optionalNumber(rec, 'amountX', -60, 60, 8),
      amountY: optionalNumber(rec, 'amountY', -60, 60, 8),
      seed: optionalNumber(rec, 'seed', 0, 99999, 1),
    };
  }
  if (kind === 'scribble') {
    return {
      kind,
      angle: optionalNumber(rec, 'angle', -180, 180, 35),
      spacing: optionalNumber(rec, 'spacing', 3, 40, 8),
      variation: optionalNumber(rec, 'variation', 0, 100, 35),
      seed: optionalNumber(rec, 'seed', 0, 99999, 1),
    };
  }
  return {
    kind: 'puckerBloat',
    amount: optionalNumber(rec, 'amount', -100, 100, 20),
  };
}

function parseEffect3D(raw: unknown): Effect3D {
  const rec = asRecord(raw, 'effect3d');
  return {
    kind: optionalEnum(rec, 'kind', ['rotate', 'extrude'] as const) ?? 'extrude',
    rotateX: optionalNumber(rec, 'rotateX', -75, 75, 15),
    rotateY: optionalNumber(rec, 'rotateY', -75, 75, -15),
    rotateZ: optionalNumber(rec, 'rotateZ', -180, 180, 0),
    perspective: optionalNumber(rec, 'perspective', 0, 100, 40),
    depth: optionalNumber(rec, 'depth', 0, 120, 24),
    shade: optionalNumber(rec, 'shade', 0, 1, 0.5),
  };
}

function setEffectsTool(args: Record<string, unknown>): Record<string, unknown> {
  const requestedIds = selectedOrGivenLayerIds(args);
  const sceneLayers = useEditorStore.getState().scene.layers;
  const ids = requestedIds.filter((id) => !isLayerEffectivelyLocked(sceneLayers, id));
  if (ids.length === 0) {
    fail('Нельзя менять эффекты у заблокированных слоёв: снимите замок вручную');
  }
  const clear = optionalBoolean(args, 'clear', false);
  if (clear) {
    updateLayerEffects(ids, null);
    return {
      updated: ids.length,
      summary: `Эффекты очищены (${ids.length})`,
    };
  }

  const patch: Partial<LayerEffects> = {};
  let hasField = false;

  if (args.dropShadow !== undefined) {
    hasField = true;
    patch.dropShadow =
      args.dropShadow === null
        ? undefined
        : parseShadowEffect(args.dropShadow, 'dropShadow');
  }
  if (args.innerShadow !== undefined) {
    hasField = true;
    patch.innerShadow =
      args.innerShadow === null
        ? undefined
        : parseShadowEffect(args.innerShadow, 'innerShadow');
  }
  if (args.outerGlow !== undefined) {
    hasField = true;
    patch.outerGlow =
      args.outerGlow === null ? undefined : parseOuterGlow(args.outerGlow);
  }
  if (args.blur !== undefined) {
    hasField = true;
    patch.blur =
      args.blur === null ? undefined : optionalNumber(args, 'blur', 0, 150, 8);
  }
  if (args.motionBlur !== undefined) {
    hasField = true;
    patch.motionBlur =
      args.motionBlur === null ? undefined : parseMotionBlur(args.motionBlur);
  }
  if (args.warp !== undefined) {
    hasField = true;
    patch.warp = args.warp === null ? undefined : parseWarp(args.warp);
  }
  if (args.distort !== undefined) {
    hasField = true;
    patch.distort =
      args.distort === null ? undefined : parseDistort(args.distort);
  }
  if (args.effect3d !== undefined) {
    hasField = true;
    patch.effect3d =
      args.effect3d === null ? undefined : parseEffect3D(args.effect3d);
  }
  if (args.colorAdjust !== undefined) {
    hasField = true;
    if (args.colorAdjust === null) {
      patch.colorAdjust = undefined;
    } else {
      const rec = asRecord(args.colorAdjust, 'colorAdjust');
      patch.colorAdjust = {
        brightness: optionalNumber(rec, 'brightness', -100, 100, 0),
        contrast: optionalNumber(rec, 'contrast', -100, 100, 0),
        saturate: optionalNumber(rec, 'saturate', -100, 100, 0),
        hue: optionalNumber(rec, 'hue', -180, 180, 0),
      };
    }
  }
  if (args.liveTransform !== undefined) {
    hasField = true;
    if (args.liveTransform === null) {
      patch.liveTransform = undefined;
    } else {
      const rec = asRecord(args.liveTransform, 'liveTransform');
      patch.liveTransform = {
        copies: Math.round(optionalNumber(rec, 'copies', 1, 24, 4)),
        moveX: optionalNumber(rec, 'moveX', -500, 500, 16),
        moveY: optionalNumber(rec, 'moveY', -500, 500, 16),
        scaleX: optionalNumber(rec, 'scaleX', 25, 200, 95),
        scaleY: optionalNumber(rec, 'scaleY', 25, 200, 95),
        rotate: optionalNumber(rec, 'rotate', -180, 180, 0),
      };
    }
  }
  if (args.liveOffset !== undefined) {
    hasField = true;
    if (args.liveOffset === null) {
      patch.liveOffset = undefined;
    } else {
      const rec = asRecord(args.liveOffset, 'liveOffset');
      patch.liveOffset = {
        distance: optionalNumber(rec, 'distance', -80, 80, 8),
        join: optionalEnum(rec, 'join', ['miter', 'round', 'bevel'] as const) ?? 'round',
        keepOriginal: optionalBoolean(rec, 'keepOriginal', false),
      };
    }
  }
  if (args.innerGlow !== undefined) {
    hasField = true;
    if (args.innerGlow === null) {
      patch.innerGlow = undefined;
    } else {
      const rec = asRecord(args.innerGlow, 'innerGlow');
      patch.innerGlow = {
        color: normalizeHexColor(requiredString(rec, 'color', 32), 'innerGlow.color'),
        opacity: optionalNumber(rec, 'opacity', 0, 1, 0.65),
        blur: optionalNumber(rec, 'blur', 0, 100, 12),
        source: optionalEnum(rec, 'source', ['edge', 'center'] as const) ?? 'edge',
      };
    }
  }
  if (args.feather !== undefined) {
    hasField = true;
    if (args.feather === null) {
      patch.feather = undefined;
    } else {
      const rec = asRecord(args.feather, 'feather');
      patch.feather = { radius: optionalNumber(rec, 'radius', 0, 80, 8) };
    }
  }
  if (args.grain !== undefined) {
    hasField = true;
    if (args.grain === null) {
      patch.grain = undefined;
    } else {
      const rec = asRecord(args.grain, 'grain');
      patch.grain = {
        intensity: optionalNumber(rec, 'intensity', 0, 100, 28),
        size: optionalNumber(rec, 'size', 1, 6, 2),
        monochrome: optionalBoolean(rec, 'monochrome', true),
        seed: optionalNumber(rec, 'seed', 0, 99999, 1),
      };
    }
  }
  if (args.posterize !== undefined) {
    hasField = true;
    if (args.posterize === null) {
      patch.posterize = undefined;
    } else {
      const rec = asRecord(args.posterize, 'posterize');
      patch.posterize = { levels: Math.round(optionalNumber(rec, 'levels', 2, 16, 5)) };
    }
  }
  if (args.duotone !== undefined) {
    hasField = true;
    if (args.duotone === null) {
      patch.duotone = undefined;
    } else {
      const rec = asRecord(args.duotone, 'duotone');
      patch.duotone = {
        shadowColor: normalizeHexColor(requiredString(rec, 'shadowColor', 32), 'duotone.shadowColor'),
        highlightColor: normalizeHexColor(requiredString(rec, 'highlightColor', 32), 'duotone.highlightColor'),
        intensity: optionalNumber(rec, 'intensity', 0, 1, 1),
      };
    }
  }

  if (!hasField) {
    fail('Укажите хотя бы один эффект или clear: true');
  }

  updateLayerEffects(ids, patch);
  return {
    updated: ids.length,
    summary: `Эффекты обновлены (${ids.length})`,
  };
}

function setGradientTool(args: Record<string, unknown>): Record<string, unknown> {
  const ids = selectedOrGivenLayerIds(args);
  const target = optionalEnum(args, 'target', ['fill', 'stroke'] as const) ?? 'fill';
  const kind = optionalEnum(args, 'kind', ['linear', 'radial'] as const) ?? 'linear';
  if (!Array.isArray(args.stops) || args.stops.length < 2) {
    fail('stops: нужно минимум 2 точки градиента');
  }
  if (args.stops.length > 12) {
    fail('stops: не больше 12 точек');
  }

  const stops: GradientStop[] = args.stops
    .map((item, idx) => {
      const rec = asRecord(item, `stops[${idx}]`);
      const colorRaw = requiredString(rec, 'color', 32);
      const color = normalizeHexColor(colorRaw, `stops[${idx}].color`);
      const offset = readNumberValue(rec.offset, `stops[${idx}].offset`, 0, 1);
      const opacity =
        rec.opacity !== undefined
          ? readNumberValue(rec.opacity, `stops[${idx}].opacity`, 0, 1)
          : undefined;
      return {
        offset,
        color,
        ...(opacity !== undefined && opacity < 1 ? { opacity } : {}),
      };
    })
    .sort((a, b) => a.offset - b.offset);

  let start = { x: 0, y: 0.5 };
  let end = { x: 1, y: 0.5 };

  if (args.start !== undefined || args.end !== undefined) {
    if (args.start !== undefined) {
      const s = asRecord(args.start, 'start');
      start = {
        x: readNumberValue(s.x, 'start.x', -2, 3),
        y: readNumberValue(s.y, 'start.y', -2, 3),
      };
    }
    if (args.end !== undefined) {
      const e = asRecord(args.end, 'end');
      end = {
        x: readNumberValue(e.x, 'end.x', -2, 3),
        y: readNumberValue(e.y, 'end.y', -2, 3),
      };
    }
  } else if (kind === 'radial') {
    start = { x: 0.5, y: 0.5 };
    end = { x: 1, y: 0.5 };
  } else {
    const angle = optionalNumber(args, 'angle', -3600, 3600, 90);
    const rad = (angle * Math.PI) / 180;
    const dx = Math.cos(rad) * 0.5;
    const dy = Math.sin(rad) * 0.5;
    start = { x: 0.5 - dx, y: 0.5 - dy };
    end = { x: 0.5 + dx, y: 0.5 + dy };
  }

  const gradient: GradientPaint = { kind, stops, start, end };
  const strokeWidth = optionalNumber(args, 'strokeWidth', 0.5, 200, 2);

  const scene = useEditorStore.getState().scene;
  const supported = ids.filter((id) => {
    const l = findLayerById(scene.layers, id);
    if (!l || isLayerEffectivelyLocked(scene.layers, id)) return false;
    if (target === 'stroke') {
      return l.type === 'path' || l.type === 'frame' || l.type === 'text';
    }
    return l.type === 'path' || l.type === 'frame' || l.type === 'text';
  });
  if (supported.length === 0) {
    fail('Нет подходящих разблокированных слоёв для градиента');
  }

  updateLayers(supported, (layer: Layer): Layer => {
    if (target === 'fill') {
      if (layer.type === 'path' || layer.type === 'frame' || layer.type === 'text') {
        return { ...layer, fill: gradient };
      }
      return layer;
    }
    if (layer.type === 'path' || layer.type === 'frame' || layer.type === 'text') {
      return {
        ...layer,
        stroke: layer.stroke
          ? { ...layer.stroke, color: gradient }
          : { color: gradient, width: strokeWidth },
      };
    }
    return layer;
  });

  return {
    updated: supported.length,
    kind,
    target,
    summary: `Назначен ${kind === 'linear' ? 'линейный' : 'радиальный'} градиент (${supported.length})`,
  };
}

export const EFFECTS_TOOLS: ToolSpec[] = [
  {
    label: 'Эффекты',
    handler: setEffectsTool,
    definition: {
      name: 'set_effects',
      description:
        'Добавить, обновить или очистить эффекты слоя: dropShadow, innerShadow, outerGlow, innerGlow, feather, grain, posterize, duotone, blur, motionBlur, warp, distort (zigzag/roughen/roundCorners/puckerBloat/tweak/scribble), liveTransform, liveOffset, effect3d, colorAdjust.',
      parameters: {
        type: 'object',
        properties: {
          layerIds: LAYER_IDS_SCHEMA,
          clear: { type: 'boolean', description: 'true — удалить все эффекты со слоёв' },
          dropShadow: {
            type: 'object',
            description: 'Тень (null чтобы убрать)',
            properties: {
              color: { type: 'string', description: 'hex #rrggbb' },
              opacity: { type: 'number', description: '0..1 (рекомендуется 0.14..0.28)' },
              offsetX: { type: 'number' },
              offsetY: { type: 'number' },
              blur: { type: 'number', description: 'px, 0..300' },
            },
            required: ['color'],
          },
          innerShadow: {
            type: 'object',
            description: 'Внутренняя тень (null чтобы убрать)',
            properties: {
              color: { type: 'string' },
              opacity: { type: 'number' },
              offsetX: { type: 'number' },
              offsetY: { type: 'number' },
              blur: { type: 'number' },
            },
            required: ['color'],
          },
          outerGlow: {
            type: 'object',
            description: 'Внешнее свечение (null чтобы убрать)',
            properties: {
              color: { type: 'string' },
              opacity: { type: 'number' },
              blur: { type: 'number' },
            },
            required: ['color'],
          },
          blur: { type: 'number', description: 'Размытие по Гауссу, 0..150 px' },
          motionBlur: {
            type: 'object',
            properties: {
              amount: { type: 'number', description: '1..100 px' },
              angle: { type: 'number', description: '0..360 deg' },
            },
          },
          warp: {
            type: 'object',
            properties: {
              style: { type: 'string', enum: [...WARP_STYLES] },
              bend: { type: 'number', description: '-100..100' },
              distortH: { type: 'number', description: '-100..100' },
              distortV: { type: 'number', description: '-100..100' },
            },
            required: ['style'],
          },
          distort: {
            type: 'object',
            properties: {
              kind: {
                type: 'string',
                enum: ['zigzag', 'roughen', 'roundCorners', 'puckerBloat'],
              },
              size: { type: 'number' },
              ridges: { type: 'number' },
              detail: { type: 'number' },
              radius: { type: 'number' },
              amount: { type: 'number' },
            },
            required: ['kind'],
          },
          effect3d: {
            type: 'object',
            properties: {
              kind: { type: 'string', enum: ['rotate', 'extrude'] },
              rotateX: { type: 'number' },
              rotateY: { type: 'number' },
              rotateZ: { type: 'number' },
              perspective: { type: 'number' },
              depth: { type: 'number' },
              shade: { type: 'number' },
            },
          },
          colorAdjust: {
            type: 'object',
            properties: {
              brightness: { type: 'number', description: '-100..100' },
              contrast: { type: 'number', description: '-100..100' },
              saturate: { type: 'number', description: '-100..100' },
              hue: { type: 'number', description: '-180..180' },
            },
          },
          liveTransform: { type: 'object', description: 'Повтор-трансформация: copies, moveX, moveY, scaleX, scaleY, rotate' },
          liveOffset: { type: 'object', description: 'Живой сдвиг контура: distance, join, keepOriginal' },
          innerGlow: { type: 'object', description: 'Внутреннее свечение: color, opacity, blur, source (edge|center)' },
          feather: { type: 'object', description: 'Растушёвка краёв: radius (0..80)' },
          grain: { type: 'object', description: 'Зерно/шум: intensity (0..100), size (1..6), monochrome' },
          posterize: { type: 'object', description: 'Постеризация: levels (2..16)' },
          duotone: { type: 'object', description: 'Дуотон: shadowColor, highlightColor, intensity (0..1)' },
        },
      },
    },
  },
  {
    label: 'Градиент',
    handler: setGradientTool,
    definition: {
      name: 'set_gradient',
      description:
        'Назначить линейный или радиальный градиент на заливку (fill) или обводку (stroke) слоёв.',
      parameters: {
        type: 'object',
        properties: {
          layerIds: LAYER_IDS_SCHEMA,
          target: { type: 'string', enum: ['fill', 'stroke'] },
          kind: { type: 'string', enum: ['linear', 'radial'] },
          angle: {
            type: 'number',
            description: 'Угол линейного градиента в градусах (0 — слева направо, 90 — сверху вниз)',
          },
          strokeWidth: {
            type: 'number',
            description: 'Толщина обводки, если у слоя её ещё не было',
          },
          stops: {
            type: 'array',
            description: 'Минимум 2 остановки градиента',
            items: {
              type: 'object',
              properties: {
                offset: { type: 'number', description: '0..1' },
                color: { type: 'string', description: 'hex #rrggbb' },
                opacity: { type: 'number', description: '0..1' },
              },
              required: ['offset', 'color'],
            },
          },
        },
        required: ['stops'],
      },
    },
  },
];
