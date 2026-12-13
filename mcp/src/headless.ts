import { ensureHeadlessEnv } from './headlessEnv';

let dispatchFn:
  | ((method: string, params: unknown) => Promise<Record<string, unknown>>)
  | null = null;

export async function callHeadless(
  method: string,
  params: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
  await ensureHeadlessEnv();
  if (!dispatchFn) {
    const mod = await import('../../src/mcp/bridgeDispatch');
    dispatchFn = mod.dispatchMcpMethod;
  }
  return dispatchFn(method, params);
}
