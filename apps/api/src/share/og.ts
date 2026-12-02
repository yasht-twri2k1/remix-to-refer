import { readFile } from 'node:fs/promises';
import path from 'node:path';
import satori from 'satori';
import { Resvg } from '@resvg/resvg-js';
import type { OcCard } from '@prisma/client';

type Node = { type: string; props: Record<string, unknown> & { children?: unknown } };
const h = (type: string, style: Record<string, unknown>, children?: unknown, extra: Record<string, unknown> = {}): Node => ({
  type, props: { style, children, ...extra },
});

class Lru<V> {
  private map = new Map<string, V>();
  constructor(private max: number) {}
  get(k: string): V | undefined {
    const v = this.map.get(k);
    if (v !== undefined) { this.map.delete(k); this.map.set(k, v); }
    return v;
  }
  set(k: string, v: V) {
    this.map.delete(k);
    this.map.set(k, v);
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
  }
}

export class OgRenderer {
  private cache = new Lru<Buffer>(200);
  private fonts: Promise<Array<{ name: string; data: Buffer; weight: 400 | 700 | 800; style: 'normal' }>>;

  constructor(private fontDir: string, private publicDir: string, private storageDir: string) {
    this.fonts = Promise.all(
      ([400, 700, 800] as const).map(async (w) => ({ name: 'Inter', data: await readFile(path.join(fontDir, `inter-latin-${w}-normal.woff`)), weight: w, style: 'normal' as const })),
    );
  }

  /** Resolve the card's art to a PNG data URI (SVG art is rasterised first so satori embeds it reliably). */
  private async artDataUri(card: OcCard): Promise<string | null> {
    try {
      if (card.imageUrl.startsWith('/generated/')) {
        const file = path.join(this.storageDir, path.basename(card.imageUrl));
        const buf = await readFile(file);
        const mt = buf[0] === 0xff ? 'image/jpeg' : buf.subarray(0, 4).toString() === 'RIFF' ? 'image/webp' : 'image/png';
        if (mt === 'image/webp') return null; // satori can't decode webp
        return `data:${mt};base64,${buf.toString('base64')}`;
      }
      if (card.imageUrl.startsWith('/ocs/')) {
        const svg = await readFile(path.join(this.publicDir, 'ocs', path.basename(card.imageUrl)));
        const png = new Resvg(svg, { fitTo: { mode: 'width', value: 560 } }).render().asPng();
        return `data:image/png;base64,${Buffer.from(png).toString('base64')}`;
      }
    } catch {
      return null;
    }
    return null;
  }

  async render(card: OcCard): Promise<Buffer> {
    const key = `${card.id}:${card.updatedAt.getTime()}`;
    const hit = this.cache.get(key);
    if (hit) return hit;

    const art = await this.artDataUri(card);
    const palette = (Array.isArray(card.colorPalette) ? card.colorPalette : []).filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c)).slice(0, 6);
    const loras = (Array.isArray(card.loraStack) ? card.loraStack : []) as Array<{ name?: string }>;
    const title = card.title.length > 60 ? `${card.title.slice(0, 57)}…` : card.title;

    const tree = h('div', { width: 1200, height: 630, display: 'flex', background: '#0B0D14', fontFamily: 'Inter', color: '#E8EAF2', padding: 40, gap: 40 }, [
      h('div', { width: 550, height: 550, display: 'flex', borderRadius: 28, overflow: 'hidden', background: '#141824', border: '2px solid #2A3045' },
        art ? h('img', { width: 550, height: 550, objectFit: 'cover' }, undefined, { src: art, width: 550, height: 550 })
            : h('div', { display: 'flex', margin: 'auto', fontSize: 28, color: '#6B7280' }, 'Artwork unavailable')),
      h('div', { display: 'flex', flexDirection: 'column', width: 530, height: 550, justifyContent: 'space-between' }, [
        h('div', { display: 'flex', flexDirection: 'column', gap: 16 }, [
          h('div', { display: 'flex', fontSize: 22, color: '#22D3EE', fontWeight: 700, letterSpacing: 2 }, card.parentCardId ? 'SHARED REMIX' : 'OC RECIPE CARD'),
          h('div', { display: 'flex', fontSize: 50, fontWeight: 800, lineHeight: 1.1 }, title),
          h('div', { display: 'flex', fontSize: 28, color: '#A78BFA' }, `@${card.creatorHandle}`),
          h('div', { display: 'flex', fontSize: 22, color: '#9CA3AF' }, `${loras.length} style${loras.length === 1 ? '' : 's'} · ${card.estimatedCredits} credits (placeholder)`),
          h('div', { display: 'flex', gap: 12, marginTop: 8 }, palette.map((c) => h('div', { width: 56, height: 56, borderRadius: 14, background: c, border: '2px solid #2A3045' }))),
        ]),
        h('div', { display: 'flex', alignItems: 'center', justifyContent: 'space-between' }, [
          h('div', { display: 'flex', background: '#7C3AED', color: 'white', fontSize: 30, fontWeight: 800, padding: '16px 28px', borderRadius: 18 }, 'Remix this OC'),
          h('div', { display: 'flex', fontSize: 18, color: '#6B7280' }, 'Invite-only beta'),
        ]),
      ]),
    ]);

    const svg = await satori(tree as unknown as Parameters<typeof satori>[0], { width: 1200, height: 630, fonts: await this.fonts });
    const png = Buffer.from(new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } }).render().asPng());
    this.cache.set(key, png);
    return png;
  }
}
