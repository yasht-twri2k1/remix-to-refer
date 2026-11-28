import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { bucketFor, fnv1a32, variantFor } from './hash';

describe('fnv1a32', () => {
  it('matches published FNV-1a 32-bit test vectors', () => {
    expect(fnv1a32('')).toBe(0x811c9dc5);
    expect(fnv1a32('a')).toBe(0xe40c292c);
    expect(fnv1a32('foobar')).toBe(0xbf9cf968);
  });
});

describe('variant assignment', () => {
  it('is deterministic for the same session (1,000 calls)', () => {
    const sid = randomUUID();
    const first = variantFor('remix_card_v1', sid);
    for (let i = 0; i < 1000; i++) expect(variantFor('remix_card_v1', sid)).toBe(first);
  });

  it('splits 100,000 random UUIDs 50/50 within ±1%', () => {
    let control = 0;
    const n = 100_000;
    for (let i = 0; i < n; i++) if (variantFor('remix_card_v1', randomUUID()) === 'control_static') control++;
    expect(Math.abs(control / n - 0.5)).toBeLessThan(0.01);
  });

  it('re-buckets roughly half the users under a different experiment key', () => {
    let moved = 0;
    const n = 20_000;
    for (let i = 0; i < n; i++) {
      const sid = randomUUID();
      if (variantFor('remix_card_v1', sid) !== variantFor('remix_card_v2', sid)) moved++;
    }
    expect(Math.abs(moved / n - 0.5)).toBeLessThan(0.02);
  });

  it('produces buckets in [0, 100)', () => {
    for (let i = 0; i < 1000; i++) {
      const b = bucketFor('k', randomUUID());
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThan(100);
    }
  });
});
