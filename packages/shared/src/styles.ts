/**
 * Prompt styles shown as "LoRA" chips.
 * OpenRouter's hosted image models can't load real LoRA weights, so each chip is honest about what
 * it is: a named snippet of prompt text that gets added to the prompt box when you click it.
 * Names are fictional placeholders, not real PixAI LoRAs.
 */
export interface PromptStyle {
  id: string;
  name: string;
  snippet: string;
}

export const PROMPT_STYLES: readonly PromptStyle[] = [
  { id: 'neon-lineart', name: 'NeonLineart', snippet: 'glowing neon outlines, thin luminous line art' },
  { id: 'fox-ears', name: 'FoxEars v2', snippet: 'fluffy fox ears, fox tail' },
  { id: 'holo-glow', name: 'HoloGlow', snippet: 'holographic glow, iridescent light particles' },
  { id: 'stardust-fx', name: 'StarDust FX', snippet: 'sparkling stardust, floating star particles' },
  { id: 'soft-pastel', name: 'SoftPastel', snippet: 'soft pastel colors, gentle diffused lighting' },
  { id: 'hardsurface-mech', name: 'HardSurface Mech', snippet: 'detailed hard-surface mecha armor, panel lines' },
  { id: 'warmrim-light', name: 'WarmRim Light', snippet: 'warm rim lighting, strong backlight' },
  { id: 'decal-pack', name: 'Decal Pack', snippet: 'tech decals, warning stripes, serial numbers on armor' },
  { id: 'inkwash-edge', name: 'InkWash Edge', snippet: 'sumi-e ink wash edges, brush strokes' },
  { id: 'petal-storm', name: 'Petal Storm', snippet: 'swirling cherry blossom petals in the wind' },
  { id: 'manga-screentone', name: 'Manga Screentone', snippet: 'monochrome manga style, screentone shading, bold ink' },
  { id: 'manhwa-gloss', name: 'Manhwa Gloss', snippet: 'webtoon manhwa style, glossy soft shading, clean digital color' },
  { id: 'watercolor', name: 'Watercolor Bloom', snippet: 'watercolor painting, paper texture, color bleeding' },
  { id: 'cinematic', name: 'Cinematic Depth', snippet: 'cinematic composition, shallow depth of field, volumetric light' },
  { id: 'chibi', name: 'Chibi Pop', snippet: 'chibi proportions, big head, cute simple shading' },
  { id: 'dark-fantasy', name: 'Dark Fantasy', snippet: 'dark fantasy atmosphere, dramatic shadows, ornate details' },
] as const;

const BY_ID = new Map(PROMPT_STYLES.map((s) => [s.id, s]));
const BY_NAME = new Map(PROMPT_STYLES.map((s) => [s.name.toLowerCase(), s]));

export function styleById(id: string): PromptStyle | undefined {
  return BY_ID.get(id);
}

/** Card LoRA stacks store display names like "NeonLineart (placeholder)". */
export function styleForLoraName(name: string): PromptStyle | undefined {
  return BY_NAME.get(name.replace(/\(placeholder\)/i, '').trim().toLowerCase());
}

/** Small named-colour table so palettes can be described in words (image models don't read hex well). */
const NAMED: Array<[string, [number, number, number]]> = [
  ['black', [17, 17, 17]], ['charcoal', [55, 55, 60]], ['grey', [128, 128, 128]], ['silver', [200, 200, 205]], ['white', [245, 245, 245]],
  ['navy', [20, 30, 80]], ['blue', [40, 90, 220]], ['sky blue', [120, 190, 240]], ['cyan', [34, 211, 238]], ['teal', [20, 140, 140]],
  ['green', [40, 160, 70]], ['mint', [160, 230, 190]], ['olive', [110, 120, 40]], ['lime', [170, 220, 50]],
  ['yellow', [250, 220, 50]], ['gold', [230, 180, 40]], ['orange', [245, 130, 30]], ['brown', [120, 70, 35]], ['beige', [225, 205, 170]],
  ['red', [210, 35, 45]], ['crimson', [150, 20, 50]], ['pink', [245, 150, 190]], ['magenta', [210, 50, 170]], ['lavender', [195, 180, 250]],
  ['purple', [110, 50, 180]], ['deep violet', [50, 20, 90]],
];

export function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1]!;
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function colorName(hex: string): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  let best = NAMED[0]!;
  let bestD = Infinity;
  for (const entry of NAMED) {
    const [r, g, b] = entry[1];
    const d = (r - rgb[0]) ** 2 + (g - rgb[1]) ** 2 + (b - rgb[2]) ** 2;
    if (d < bestD) {
      bestD = d;
      best = entry;
    }
  }
  return best[0];
}

/** "color palette: cyan, deep violet and pink" (deduplicated names). */
export function describePalette(hexes: readonly string[]): string {
  const names = [...new Set(hexes.map(colorName))];
  if (!names.length) return '';
  const list = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `color palette of ${list}`;
}

export const HEX_RE = /^#[0-9a-f]{6}$/i;
