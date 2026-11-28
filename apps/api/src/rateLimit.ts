/**
 * In-memory sliding-window limiter keyed by "<bucket>:<ip>". Fine for one server instance (the demo runs one);
 * a multi-instance deploy would need a shared store such as Redis.
 */
export class IpRateLimiter {
  private hits = new Map<string, number[]>();
  private sweeps = 0;
  constructor(private now: () => number = () => Date.now()) {}

  /** Records a hit and returns true if it is allowed; returns false (without recording) when over the limit. */
  allow(bucket: string, ip: string, max: number, windowMs: number): boolean {
    const t = this.now();
    const key = `${bucket}:${ip}`;
    const recent = (this.hits.get(key) ?? []).filter((x) => t - x < windowMs);
    if (recent.length >= max) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(t);
    this.hits.set(key, recent);
    if (++this.sweeps % 500 === 0) this.sweep(t);
    return true;
  }

  private sweep(t: number) {
    for (const [k, v] of this.hits) if (!v.some((x) => t - x < 3_600_000)) this.hits.delete(k);
  }
}

/** Client IP: first X-Forwarded-For hop when behind a trusted proxy, else the socket address. */
export function clientIp(request: Request, socketIp: string | undefined, trustProxy: boolean): string {
  if (trustProxy) {
    const xff = request.headers.get('x-forwarded-for');
    const first = xff?.split(',')[0]?.trim();
    if (first) return first;
  }
  return socketIp ?? 'unknown';
}
