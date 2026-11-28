/**
 * One-off: generate the starter gallery with real OpenRouter calls (costs real money, roughly $0.01 per image).
 *   npm run gen:gallery -w @r2r/api
 * Writes apps/web/public/gallery/<id>.jpg and prisma/gallery.json, then `npm run db:seed` loads them as example cards.
 * Images that already exist are skipped, so a re-run only fills gaps. Stops early if spend passes MAX_USD.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoConfig, styleById } from '@r2r/shared';
import { loadConfig } from '../src/config';
import { OpenRouterImageGenerator } from '../src/generation/openRouter';
import { STYLE_SUFFIX } from '../src/generation/prompt';
import { extractPalette } from '../src/share/palette';
import type { GalleryCard } from '../prisma/seed';

const MAX_USD = 0.6;
const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, '../../web/public/gallery');
const manifest = path.resolve(here, '../prisma/gallery.json');

// Original characters and scenes only (no existing franchises).
const ITEMS: Array<{ id: string; title: string; handle: string; tags: string; prompt: string; styles: string[]; ar?: string }> = [
  { id: 'g01-rooftop-dreamer', title: 'Rooftop Dreamer', handle: 'skyline_mika', tags: 'Anime, Slice of Life', prompt: '1girl, short teal hair, oversized hoodie, sitting on a city rooftop at dusk, headphones, wind in hair, warm sunset sky', styles: ['cinematic'] },
  { id: 'g02-ember-knight', title: 'Ember Knight', handle: 'forge_and_quill', tags: 'Fantasy, Anime', prompt: '1boy, knight in ornate crimson armor, flaming sword, embers in the air, ruined castle background, heroic pose', styles: ['dark-fantasy'], ar: '2:3' },
  { id: 'g03-tea-shop-cat', title: 'Tea Shop Familiar', handle: 'matcha_moth', tags: 'Anime, Cozy', prompt: '1girl, cat ears, apron, serving tea in a cozy wooden tea shop, steam, potted plants, soft morning light', styles: ['soft-pastel'] },
  { id: 'g04-neon-courier', title: 'Neon Courier', handle: 'gridrunner', tags: 'Sci-Fi, Cyberpunk', prompt: '1girl, cyberpunk courier on a hover bike, rain-soaked neon street, reflective jacket, motion blur', styles: ['neon-lineart', 'holo-glow'], ar: '3:2' },
  { id: 'g05-moon-library', title: 'Moonlit Library', handle: 'inkwell_owl', tags: 'Fantasy, Scenery', prompt: 'vast magical library at night, floating books, moonlight through tall arched windows, spiral staircases, no humans', styles: ['cinematic'], ar: '2:3' },
  { id: 'g06-mecha-sunrise', title: 'Titan at Sunrise', handle: 'gearheart_demo', tags: 'Sci-Fi, Mecha', prompt: 'giant white and orange mecha kneeling on a cliff at sunrise, tiny pilot standing on its hand, clouds below', styles: ['hardsurface-mech', 'warmrim-light'], ar: '3:2' },
  { id: 'g07-forest-spirit', title: 'Forest Spirit', handle: 'mossy_lantern', tags: 'Fantasy, Anime', prompt: '1girl, forest spirit with antlers and leaf dress, glowing fireflies, ancient mossy forest, mystical atmosphere', styles: ['watercolor'], ar: '2:3' },
  { id: 'g08-manga-duel', title: 'Rival Duel', handle: 'screentone_sora', tags: 'Manga, Action', prompt: 'two rival swordsmen clashing blades, dynamic action pose, speed lines, dramatic close up', styles: ['manga-screentone'] },
  { id: 'g09-manhwa-prince', title: 'The Exiled Prince', handle: 'webtoon_rei', tags: 'Manhwa, Fantasy', prompt: '1boy, silver haired prince in a dark royal coat, cold expression, palace balcony at night, falling snow', styles: ['manhwa-gloss'], ar: '2:3' },
  { id: 'g10-chibi-bakery', title: 'Chibi Bakery', handle: 'sugar_pixel', tags: 'Anime, Cute', prompt: 'three chibi bakers decorating a giant strawberry cake, flour clouds, pastel kitchen', styles: ['chibi', 'soft-pastel'] },
  { id: 'g11-star-witch', title: 'Comet Witch', handle: 'moonquill_demo', tags: 'Fantasy, Anime', prompt: 'young sorceress in a pointed hat flying on a broomstick through a starry night sky, long braided purple hair, glowing comet, quiet town far below', styles: ['stardust-fx'], ar: '3:2' },
  { id: 'g12-desert-nomad', title: 'Desert Nomad', handle: 'dune_sketch', tags: 'Fantasy, Adventure', prompt: '1girl, desert nomad with scarf and goggles, riding a large lizard mount, golden dunes, heat haze', styles: ['cinematic'], ar: '3:2' },
  { id: 'g13-ocean-city', title: 'Sunken City', handle: 'tidepool_art', tags: 'Scenery, Fantasy, Wallpaper', prompt: 'underwater ruined city, light rays from the surface, schools of glowing fish, coral covered towers, no humans', styles: ['cinematic'], ar: '16:9' },
  { id: 'g14-samurai-rain', title: 'Rain Ronin', handle: 'petalblade_demo', tags: 'Anime, Samurai', prompt: '1boy, wandering samurai with straw hat in heavy rain, katana, lantern lit village street at night', styles: ['inkwash-edge'], ar: '2:3' },
  { id: 'g15-space-cafe', title: 'Orbital Cafe', handle: 'gridrunner', tags: 'Sci-Fi, Cozy', prompt: '1girl, barista in a space station cafe, large window showing earth, floating coffee droplets, warm interior', styles: ['holo-glow'], ar: '3:2' },
  { id: 'g16-idol-stage', title: 'Encore', handle: 'stagelight_yui', tags: 'Anime, Idol', prompt: '1girl, idol singer on stage, sparkling frilly outfit, microphone, crowd glow sticks, confetti', styles: ['stardust-fx'] },
  { id: 'g17-dragon-rider', title: 'Sky Dragon Rider', handle: 'forge_and_quill', tags: 'Fantasy, Action', prompt: 'young rider on a huge azure dragon flying above the clouds, flowing cape, dramatic sky', styles: ['dark-fantasy'], ar: '3:2' },
  { id: 'g18-school-festival', title: 'Festival Night', handle: 'skyline_mika', tags: 'Anime, Slice of Life', prompt: 'two friends in yukata at a summer festival, fireworks overhead, paper lanterns, cotton candy', styles: ['soft-pastel'] },
  { id: 'g19-cyber-samurai', title: 'Chrome Samurai', handle: 'neonfox_demo', tags: 'Sci-Fi, Cyberpunk, Samurai', prompt: '1girl, cybernetic samurai with glowing katana, chrome armor plates, neon pagoda city at night', styles: ['neon-lineart', 'decal-pack'], ar: '2:3' },
  { id: 'g20-cozy-room', title: 'Rainy Day Room', handle: 'matcha_moth', tags: 'Cozy, Scenery, Wallpaper', prompt: 'cozy anime bedroom on a rainy day, desk with lamp and books, cat sleeping on the bed, rain on the window, no humans', styles: ['watercolor'], ar: '16:9' },
  { id: 'g21-alchemist', title: 'The Alchemist', handle: 'inkwell_owl', tags: 'Fantasy, Anime', prompt: '1girl, alchemist with round glasses mixing glowing potions, cluttered workshop, bubbling flasks', styles: ['cinematic'] },
  { id: 'g22-sky-islands', title: 'Sky Islands', handle: 'dune_sketch', tags: 'Scenery, Fantasy, Wallpaper', prompt: 'floating islands with waterfalls pouring into the sky, airships, bright blue sky, fluffy clouds, no humans', styles: ['cinematic'], ar: '16:9' },
  { id: 'g23-game-hero', title: 'Pixel Quest Hero', handle: 'sugar_pixel', tags: 'Gaming, Fantasy', prompt: 'game key art, young adventurer with oversized sword and backpack, treasure map, fantasy town behind', styles: ['cinematic'], ar: '2:3' },
  { id: 'g24-ad-sneaker', title: 'Sky Sneaker Ad', handle: 'studio_brightline', tags: 'Commercial, Anime', prompt: 'commercial poster, anime girl jumping mid-air wearing bright futuristic sneakers, bold color blocks, dynamic composition', styles: ['neon-lineart'], ar: '2:3' },
  { id: 'g25-snow-fox', title: 'Snow Fox Shrine', handle: 'neonfox_demo', tags: 'Anime, Fantasy', prompt: '1girl, fox girl shrine maiden in snow, red torii gate, white kimono, falling snowflakes, breath mist', styles: ['fox-ears', 'soft-pastel'], ar: '2:3' },
  { id: 'g26-detective', title: 'Midnight Detective', handle: 'screentone_sora', tags: 'Manga, Mystery', prompt: '1boy, detective in a trench coat under a streetlamp, foggy alley, holding a clue, noir mood', styles: ['manga-screentone'], ar: '2:3' },
  { id: 'g27-garden-tea', title: 'Garden Tea Party', handle: 'webtoon_rei', tags: 'Manhwa, Cozy', prompt: '1girl, noble lady at a garden tea party, roses, lace parasol, elegant dress, afternoon sun', styles: ['manhwa-gloss'] },
  { id: 'g28-mech-hangar', title: 'Hangar Bay 7', handle: 'gearheart_demo', tags: 'Sci-Fi, Mecha', prompt: '1girl, mechanic with wrench sitting on the shoulder of a parked mecha in a busy hangar, sparks, warning lights', styles: ['hardsurface-mech', 'decal-pack'], ar: '3:2' },
  { id: 'g29-aurora', title: 'Aurora Watch', handle: 'tidepool_art', tags: 'Scenery, Wallpaper', prompt: 'girl and her dog watching the aurora from a snowy hill, small cabin with warm light, stars, wide shot', styles: ['cinematic'], ar: '16:9' },
  { id: 'g30-petal-dancer', title: 'Petal Dancer', handle: 'petalblade_demo', tags: 'Anime, Fantasy', prompt: '1girl, dancer with flowing pink ribbons, cherry blossom petals swirling, spring park, graceful spin', styles: ['petal-storm'], ar: '2:3' },
];

const cfg = loadConfig({ openRouterTimeoutMs: 90_000 });
if (!cfg.openRouterApiKey) {
  console.error('OPENROUTER_API_KEY is not set in apps/api/.env.');
  process.exit(1);
}
if (process.env.CI) process.exit(1);
const gen = new OpenRouterImageGenerator(cfg, undefined, undefined, () => undefined);
mkdirSync(outDir, { recursive: true });
const existing: GalleryCard[] = existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : [];
const byId = new Map(existing.map((c) => [c.id, c]));
let spent = 0;
let made = 0;

async function one(item: (typeof ITEMS)[number], i: number) {
  const file = path.join(outDir, `${item.id}.jpg`);
  if (existsSync(file) && byId.has(item.id)) return;
  if (spent >= MAX_USD) return;
  const styleText = item.styles.map((id) => styleById(id)?.snippet).filter(Boolean).join(', ');
  const prompt = `${item.prompt}, ${styleText}, ${STYLE_SUFFIX}`;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const out = await gen.generate({ prompt, seed: 1000 + i, sessionId: 'gallery-seed', aspectRatio: item.ar ?? '1:1' });
      if (!/jpe?g/.test(out.mediaType)) console.warn(`  ${item.id}: got ${out.mediaType}, saving as .jpg anyway`);
      writeFileSync(file, out.imageBytes);
      spent += out.costUsd ?? 0.01;
      made++;
      byId.set(item.id, {
        id: item.id, title: item.title, creatorHandle: item.handle, referralCode: `GAL-${String(i + 1).padStart(2, '0')}`,
        imageUrl: `/gallery/${item.id}.jpg`, modelName: demoConfig.placeholderModelName, generatedWithModel: out.model,
        loraStack: item.styles.map((id, k) => ({ name: styleById(id)!.name, weight: Number((0.8 - k * 0.2).toFixed(2)) })),
        colorPalette: extractPalette(out.imageBytes, out.mediaType),
        promptTags: item.prompt, negativePrompt: 'blurry, extra fingers, watermark, text, lowres', estimatedCredits: 400 + (i % 5) * 30, tags: item.tags,
      });
      console.log(`  ✓ ${item.id} (${(out.latencyMs / 1000).toFixed(1)} s, $${(out.costUsd ?? 0).toFixed(4)}) total $${spent.toFixed(3)}`);
      return;
    } catch (e) {
      console.warn(`  ✗ ${item.id} attempt ${attempt}: ${(e as Error).message}`);
    }
  }
}

const queue = ITEMS.map((item, i) => () => one(item, i));
await Promise.all(Array.from({ length: 3 }, async () => {
  while (queue.length) await queue.shift()!();
}));
const ordered = ITEMS.map((it) => byId.get(it.id)).filter((c): c is GalleryCard => Boolean(c));
writeFileSync(manifest, JSON.stringify(ordered, null, 2) + '\n');
console.log(`Done: ${made} new images, ${ordered.length}/${ITEMS.length} in gallery.json, spent about $${spent.toFixed(3)}.`);
