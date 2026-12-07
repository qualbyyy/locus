import { describe, expect, it } from 'vitest';
import { isBlockedWebViewport } from '../src/ui/WebMobileGate';

describe('isBlockedWebViewport', () => {
  it('allows standard desktop viewport', () => {
    expect(
      isBlockedWebViewport({
        width: 1280,
        height: 800,
        coarsePointer: false,
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
      })
    ).toBe(false);
  });

  it('blocks narrow desktop viewport (< 960px)', () => {
    expect(
      isBlockedWebViewport({
        width: 800,
        height: 800,
        coarsePointer: false,
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
      })
    ).toBe(true);
  });

  it('blocks short viewport (< 520px)', () => {
    expect(
      isBlockedWebViewport({
        width: 1280,
        height: 480,
        coarsePointer: false,
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
      })
    ).toBe(true);
  });

  it('blocks coarse-pointer touch viewport under 1024px', () => {
    expect(
      isBlockedWebViewport({
        width: 980,
        height: 700,
        coarsePointer: true,
        userAgent: 'Mozilla/5.0 (Linux; Android 15)',
      })
    ).toBe(true);
  });
});
