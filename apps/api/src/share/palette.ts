import { Resvg } from '@resvg/resvg-js';

/**
 * Pull the dominant colours out of a generated image, so a shared remix shows the palette that is
 * actually in the picture (not the parent card's). resvg decodes the JPEG/PNG for us, so no extra
 * image library is needed.
 */
export function extractPalette(imageBytes: Buffer, mediaType: string, count = 5): string[] {
  const size = 48;
  const b64 = imageBytes.toString('base64');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${size}" height="${size}">` +
    `<image width="${size}" height="${size}" preserveAspectRatio="none" xlink:href="data:${mediaType};base64,${b64}"/></svg>`;
  let px: Buffer;
  try {
    px = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().pixels;
  } catch {
    return [];
  }
  // 4 bits per channel buckets, averaged.
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (let i = 0; i + 3 < px.length; i += 4) {
    if (px[i + 3]! < 128) continue;
    const r = px[i]!, g = px[i + 1]!, b = px[i + 2]!;
    const k = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const e = buckets.get(k) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++; e.r += r; e.g += g; e.b += b;
    buckets.set(k, e);
  }
  const sorted = [...buckets.values()].map((e) => ({ n: e.n, rgb: [e.r / e.n, e.g / e.n, e.b / e.n] as const })).sort((a, b) => b.n - a.n);
  const picked: Array<readonly [number, number, number]> = [];
  for (const c of sorted) {
    if (picked.every((p) => (p[0] - c.rgb[0]) ** 2 + (p[1] - c.rgb[1]) ** 2 + (p[2] - c.rgb[2]) ** 2 > 45 ** 2)) picked.push(c.rgb);
    if (picked.length >= count) break;
  }
  const hex = (v: number) => Math.round(v).toString(16).padStart(2, '0');
  return picked.map(([r, g, b]) => `#${hex(r)}${hex(g)}${hex(b)}`);
}
