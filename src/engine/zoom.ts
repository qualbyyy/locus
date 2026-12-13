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
>;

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
const MOUSE_WHEEL_MIN_PIXEL_DELTA = 96;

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
 * Определяет, является ли событие `wheel` без Ctrl/Meta жестом панорамирования
 * двумя пальцами на тачпаде или прокруткой дискретного колёсика мыши.
 *
 * Признаки тачпада:
 * - `deltaMode === 0` (пиксельный режим) И одно из:
 *   - ненулевой `deltaX` (горизонтальная компонента),
 *   - дробные значения `deltaX` или `deltaY`,
 *   - малый по модулю `deltaY` (< 48 px),
 *   - либо продолжение активной инерции панорамирования (< 140 мс после предыдущего pan).
 */
export function isTouchpadPanWheel(
  event: CanvasWheelEventLike,
  state?: WheelGestureState,
  now = 0
): boolean {
  if (event.ctrlKey || event.metaKey) return false;
  if (event.deltaMode !== 0) return false;

  const dx = Number.isFinite(event.deltaX) ? event.deltaX : 0;
  const dy = Number.isFinite(event.deltaY) ? event.deltaY : 0;
  if (dx === 0 && dy === 0) return false;

  if (Math.abs(dx) > 0.01) return true;
  if (!Number.isInteger(dx) || !Number.isInteger(dy)) return true;
  if (Math.abs(dy) < MOUSE_WHEEL_MIN_PIXEL_DELTA) return true;

  if (
    state &&
    state.lastTouchpadPanAt > 0 &&
    now >= state.lastTouchpadPanAt &&
    now - state.lastTouchpadPanAt <= TOUCHPAD_PAN_INERTIA_MS
  ) {
    return true;
  }

  return false;
}

/**
 * Единая маршрутизация `wheel`-событий холста (как в Figma + привычный зум колёсиком мыши):
 * - `ctrlKey`/`metaKey` (включая pinch-to-zoom на тачпаде) → плавный зум к курсору;
 * - свайп двумя пальцами на тачпаде (`deltaX`/`deltaY`) → плавное панорамирование;
 * - обычное колёсико мыши → зум к курсору с комфортным шагом.
 */
export function classifyCanvasWheelEvent(
  event: CanvasWheelEventLike,
  state?: WheelGestureState,
  now = 0
): CanvasWheelAction {
  const normX = normalizeWheelDelta(event.deltaX, event.deltaMode);
  const normY = normalizeWheelDelta(event.deltaY, event.deltaMode);

  if (isCanvasZoomWheel(event)) {
    if (normY === 0) return { kind: 'ignore' };
    if (state) state.lastTouchpadPanAt = 0;
    const isLikelyMouseCtrlWheel =
      event.deltaMode !== 0 ||
      (Math.abs(event.deltaX) <= 0.01 &&
        Number.isInteger(event.deltaY) &&
        Math.abs(event.deltaY) >= MOUSE_WHEEL_MIN_PIXEL_DELTA);
    // Дискретный щелчок мыши (100..120px) масштабируем мягко (~1.25× за щелчок),
    // а мелкие pinch-дельты тачпада передаём напрямую для плавного отклика.
    const effectiveDeltaY = isLikelyMouseCtrlWheel ? normY * 0.25 : normY;
    return {
      kind: 'zoom',
      deltaY: effectiveDeltaY,
      source: isLikelyMouseCtrlWheel ? 'mouse-wheel' : 'pinch',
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
    deltaY: normY * 0.25,
    source: 'mouse-wheel',
  };
}
