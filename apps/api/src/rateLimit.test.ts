import { describe, expect, it } from 'vitest';
import { clientIp, IpRateLimiter } from './rateLimit';

describe('IpRateLimiter', () => {
  it('allows max hits per window per ip, then frees up', () => {
    let t = 0;
    const l = new IpRateLimiter(() => t);
    expect([1, 2, 3].map(() => l.allow('g', '1.1.1.1', 2, 1000))).toEqual([true, true, false]);
    expect(l.allow('g', '2.2.2.2', 2, 1000)).toBe(true);
    t = 1001;
    expect(l.allow('g', '1.1.1.1', 2, 1000)).toBe(true);
  });
  it('uses X-Forwarded-For only behind a trusted proxy', () => {
    const r = new Request('http://x', { headers: { 'x-forwarded-for': '9.9.9.9, 10.0.0.1' } });
    expect(clientIp(r, '10.0.0.1', true)).toBe('9.9.9.9');
    expect(clientIp(r, '10.0.0.1', false)).toBe('10.0.0.1');
  });
});
