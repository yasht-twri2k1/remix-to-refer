import { beforeEach, describe, expect, it } from 'vitest';
import { makeHarness, prisma, resetDb } from './helpers';
import { SEED_CARDS } from '../prisma/seed';

beforeEach(resetDb);

describe('share previews', () => {
  it('/remix/:id injects card-specific OG + Twitter tags for any user agent', async () => {
    const h = makeHarness();
    for (const ua of ['Discordbot/2.0', 'Mozilla/5.0']) {
      const res = await h.app.request('/remix/cyber-kitsune-01', { headers: { 'user-agent': ua } });
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('public, max-age=300');
      const html = await res.text();
      expect(html).toContain('<meta property="og:title" content="Cyber Kitsune · Remix this OC">');
      expect(html).toContain('<meta property="og:image" content="http://localhost:4000/og/cyber-kitsune-01.png">');
      expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
      expect(html).toContain('noindex');
    }
  });

  it('unknown id → real 404', async () => {
    const h = makeHarness();
    expect((await h.app.request('/remix/does-not-exist')).status).toBe(404);
    expect((await h.app.request('/og/does-not-exist.png')).status).toBe(404);
  });

  it('escapes user-controlled values (XSS)', async () => {
    const h = makeHarness();
    const base = SEED_CARDS[0]!;
    await prisma.ocCard.create({ data: { ...base, id: 'xss-card', referralCode: 'XSS', title: '<script>alert(1)</script>', creatorHandle: '"><img src=x onerror=alert(1)>' } });
    const html = await (await h.app.request('/remix/xss-card')).text();
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('/og/:id.png renders a 1200×630 PNG with immutable caching', async () => {
    const h = makeHarness();
    const res = await h.app.request('/og/cyber-kitsune-01.png');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('cache-control')).toBe('public, max-age=86400, immutable');
    const buf = Buffer.from(await res.arrayBuffer());
    expect(buf.subarray(1, 4).toString()).toBe('PNG');
    expect(buf.readUInt32BE(16)).toBe(1200);
    expect(buf.readUInt32BE(20)).toBe(630);
  });
});
