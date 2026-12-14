export function roundStepped(value: number, min: number, step: number): number {
  const stepped = min + Math.round((value - min) / step) * step;
  return Number(stepped.toFixed(step < 1 ? 6 : 0));
}
