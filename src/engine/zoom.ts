export function isCanvasZoomWheel(
  event: Pick<WheelEvent, 'ctrlKey' | 'metaKey'>
): boolean {
  return event.ctrlKey || event.metaKey;
}

export function getWheelZoomFactor(deltaY: number, wheelZoomSpeed: number): number {
  const safeDelta = Number.isFinite(deltaY) ? Math.max(-1000, Math.min(1000, deltaY)) : 0;
  const safeSpeed = Number.isFinite(wheelZoomSpeed)
    ? Math.max(0.1, Math.min(4, wheelZoomSpeed))
    : 1;
  return Math.exp(-safeDelta * 0.01 * safeSpeed);
}

export type CanvasWheelEventLike = Pick<
  WheelEvent,
  'ctrlKey' | 'metaKey' | 'deltaX' | 'deltaY' | 'deltaMode'
> & { altKey?: boolean };

export interface WheelGestureState {
  lastTouchpadPanAt: number;
}

export function createWheelGestureState(): WheelGestureState {
  return { lastTouchpadPanAt: 0 };
}

export type CanvasWheelAction =
  | { kind: 'zoom'; deltaY: number; source: 'pinch' | 'mouse-wheel' }
  | { kind: 'pan'; dx: number; dy: number }
  | { kind: 'ignore' };

const TOUCHPAD_PAN_INERTIA_MS = 220;
// WebKitGTK/Linux дискретный щелчок мыши часто равен ±40 или ±53.33 px (deltaMode=0, deltaX=0),
// а Chromium/Windows — ±100..±120 px. Порог 36 px отличает колесо мыши от мелкого вертикального свайпа тачпада.
const MOUSE_WHEEL_MIN_PIXEL_DELTA = 36;

/**
 * Приводит дельту одного щелчка колёсика мыши к мелкому плавному шагу зума (~6–11% при speed=1),
 * одинаково комфортному в Linux WebKitGTK (40–53px), Firefox (3 lines = 48px) и Windows/Chromium (100–120px).
 */
export function scaleMouseWheelDelta(normY: number): number {
  if (!Number.isFinite(normY) || normY === 0) return 0;
  const sign = Math.sign(normY);
  const abs = Math.abs(normY);
  const scaled = abs <= 60 ? abs * 0.14 : 8.4 + (abs - 60) * 0.04;
  return sign * Math.min(scaled, 28);
}

/**
 * Один кадр плавной интерполяции масштаба в логарифмическом пространстве
 * (одинаковая воспринимаемая скорость при приближении и отдалении).
 */
export function stepSmoothZoom(
  currentZoom: number,
  targetZoom: number,
  dtMs: number
): { zoom: number; done: boolean } {
  if (
    !Number.isFinite(currentZoom) ||
    !Number.isFinite(targetZoom) ||
    currentZoom <= 0 ||
    targetZoom <= 0
  ) {
    return { zoom: targetZoom, done: true };
  }
  const logCur = Math.log(currentZoom);
  const logTarget = Math.log(targetZoom);
  const diff = logTarget - logCur;
  if (Math.abs(diff) < 0.0015) {
    return { zoom: targetZoom, done: true };
  }
  const safeDt = Math.max(4, Math.min(48, Number.isFinite(dtMs) ? dtMs : 16));
  const alpha = 1 - Math.exp(-safeDt / 42);
  return { zoom: Math.exp(logCur + diff * alpha), done: false };
}

/** Безопасно переводит изменение scale pinch-жеста в множитель зума одного шага. */
export function pinchScaleToZoomFactor(prevScale: number, nextScale: number): number {
  if (!Number.isFinite(prevScale) || !Number.isFinite(nextScale) || prevScale <= 0.01 || nextScale <= 0.01) {
    return 1;
  }
  const ratio = nextScale / prevScale;
  return Math.max(0.5, Math.min(2, ratio));
}

function normalizeWheelDelta(delta: number, deltaMode: number): number {
  if (!Number.isFinite(delta) || delta === 0) return 0;
  if (deltaMode === 1) return delta * 16; // DOM_DELTA_LINE
  if (deltaMode === 2) return delta * 120; // DOM_DELTA_PAGE
  return delta;
}

/**
 * Определяет, является ли событие `wheel` без Ctrl/Meta/Alt жестом панорамирования
 * двумя пальцами на тачпаде или прокруткой колёсика мыши.
 *
 * Признаки тачпада:
 * - `deltaMode === 0` (пиксельный режим) И одно из:
 *   - ненулевой `deltaX` (горизонтальная компонента),
 *   - продолжение активной инерции панорамирования (< 220 мс после предыдущего pan),
 *   - малый по модулю вертикальный шаг `deltaY` (< 36 px).
 */
export function isTouchpadPanWheel(
  event: CanvasWheelEventLike,
  state?: WheelGestureState,
  now = 0
): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (event.deltaMode !== 0) return false;

  const dx = Number.isFinite(event.deltaX) ? event.deltaX : 0;
  const dy = Number.isFinite(event.deltaY) ? event.deltaY : 0;
  if (dx === 0 && dy === 0) return false;

  if (Math.abs(dx) > 0.01) return true;

  if (
    state &&
    state.lastTouchpadPanAt > 0 &&
    now >= state.lastTouchpadPanAt &&
    now - state.lastTouchpadPanAt <= TOUCHPAD_PAN_INERTIA_MS
  ) {
    return true;
  }

  if (Math.abs(dy) < MOUSE_WHEEL_MIN_PIXEL_DELTA) return true;

  return false;
}

/**
 * Единая маршрутизация `wheel`-событий холста:
 * - `ctrlKey`/`metaKey`/`altKey` + колесо или pinch-to-zoom → плавный зум к курсору;
 * - свайп двумя пальцами на тачпаде (`deltaX`/`deltaY`) → плавное панорамирование;
 * - обычное колёсико мыши (без модификаторов) → плавный зум всего холста к курсору мелкими шагами.
 */
export function classifyCanvasWheelEvent(
  event: CanvasWheelEventLike,
  state?: WheelGestureState,
  now = 0
): CanvasWheelAction {
  const normX = normalizeWheelDelta(event.deltaX, event.deltaMode);
  const normY = normalizeWheelDelta(event.deltaY, event.deltaMode);

  if (isCanvasZoomWheel(event) || event.altKey) {
    if (normY === 0) return { kind: 'ignore' };
    if (state) state.lastTouchpadPanAt = 0;
    const isLikelyMouseCtrlWheel =
      event.deltaMode !== 0 ||
      (Math.abs(event.deltaX) <= 0.01 &&
        Math.abs(normY) >= MOUSE_WHEEL_MIN_PIXEL_DELTA);
    if (isLikelyMouseCtrlWheel) {
      return {
        kind: 'zoom',
        deltaY: scaleMouseWheelDelta(normY),
        source: 'mouse-wheel',
      };
    }
    const isAltOnly = Boolean(event.altKey) && !isCanvasZoomWheel(event);
    return {
      kind: 'zoom',
      deltaY: isAltOnly ? normY * 0.25 : normY,
      source: isAltOnly ? 'mouse-wheel' : 'pinch',
    };
  }

  if (isTouchpadPanWheel(event, state, now)) {
    if (state && now > 0) {
      state.lastTouchpadPanAt = now;
    }
    return {
      kind: 'pan',
      dx: -normX,
      dy: -normY,
    };
  }

  if (normY === 0) return { kind: 'ignore' };
  return {
    kind: 'zoom',
    deltaY: scaleMouseWheelDelta(normY),
    source: 'mouse-wheel',
  };
}
