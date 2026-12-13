export type ArrowKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

export function isArrowKey(key: string): key is ArrowKey {
  return (
    key === 'ArrowUp' ||
    key === 'ArrowDown' ||
    key === 'ArrowLeft' ||
    key === 'ArrowRight'
  );
}

export interface ArrowHoldState {
  key: ArrowKey | null;
  shiftKey: boolean;
  startTime: number;
  lastTime: number;
}

export function createArrowHoldState(): ArrowHoldState {
  return {
    key: null,
    shiftKey: false,
    startTime: 0,
    lastTime: 0,
  };
}

export function resetArrowHoldState(state: ArrowHoldState): void {
  state.key = null;
  state.shiftKey = false;
  state.startTime = 0;
  state.lastTime = 0;
}

const RAMP_DELAY_MS = 220;
const RAMP_DURATION_MS = 1800;
const MAX_HOLD_GAP_MS = 500;

/**
 * Вычисляет шаг сдвига слоя при нажатии/удержании клавиши-стрелки.
 * Одиночное нажатие и первые 220 мс сохраняют точный базовый шаг (1×),
 * затем плавная квадратичная кривая ускоряет шаг до 12× (или 6× с Shift).
 */
export function computeAcceleratedArrowStep(
  state: ArrowHoldState,
  params: {
    key: ArrowKey;
    shiftKey: boolean;
    repeat: boolean;
    baseStep: number;
    now: number;
  }
): number {
  const { key, shiftKey, repeat, baseStep, now } = params;
  const safeBase = Number.isFinite(baseStep) && baseStep > 0 ? baseStep : 1;
  const gap = now - state.lastTime;
  const isContinuousHold =
    repeat &&
    state.key === key &&
    state.shiftKey === shiftKey &&
    state.startTime > 0 &&
    gap >= 0 &&
    gap <= MAX_HOLD_GAP_MS;

  if (!isContinuousHold) {
    state.key = key;
    state.shiftKey = shiftKey;
    state.startTime = now;
    state.lastTime = now;
    return safeBase;
  }

  state.lastTime = now;
  const elapsed = Math.max(0, now - state.startTime);
  if (elapsed <= RAMP_DELAY_MS) {
    return safeBase;
  }

  const maxMultiplier = shiftKey ? 6 : 12;
  const t = Math.min(1, (elapsed - RAMP_DELAY_MS) / RAMP_DURATION_MS);
  const multiplier = 1 + (maxMultiplier - 1) * t * t;
  const scaled = safeBase * multiplier;
  return safeBase >= 1
    ? Math.max(safeBase, Math.round(scaled))
    : Number(scaled.toFixed(2));
}
