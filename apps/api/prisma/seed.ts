/* Seeds 4 OC cards and SYNTHETIC sessions. Every row written here has is_synthetic = true. */
import { existsSync, readFileSync } from 'node:fs';
import { Prisma, PrismaClient } from '@prisma/client';
import { demoConfig, onceKey, variantFor, type Variant } from '@r2r/shared';
import { seedConfig } from './seed.config';

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const P = demoConfig.placeholderModelName;
export const SEED_CARDS = [
  {
    id: 'cyber-kitsune-01', title: 'Cyber Kitsune', creatorHandle: 'neonfox_demo', referralCode: 'KITSUNE-DEMO',
    imageUrl: '/ocs/cyber-kitsune-01.svg', modelName: P,
    loraStack: [{ name: 'NeonLineart (placeholder)', weight: 0.8 }, { name: 'FoxEars v2 (placeholder)', weight: 0.6 }, { name: 'HoloGlow (placeholder)', weight: 0.4 }],
    colorPalette: ['#0f172a', '#22d3ee', '#f0abfc', '#e2e8f0', '#312e81'],
    promptTags: '1girl, fox ears, silver hair, cyan eyes, holographic earpiece, cyberpunk city at night, upper body, looking at viewer',
    negativePrompt: 'blurry, extra fingers, watermark, text, lowres', estimatedCredits: 450, tags: 'Anime, Sci-Fi, Cyberpunk',
  },
  {
    id: 'starlit-witch-02', title: 'Starlit Witch', creatorHandle: 'moonquill_demo', referralCode: 'WITCH-DEMO',
    imageUrl: '/ocs/starlit-witch-02.svg', modelName: P,
    loraStack: [{ name: 'StarDust FX (placeholder)', weight: 0.7 }, { name: 'SoftPastel (placeholder)', weight: 0.5 }],
    colorPalette: ['#1e1033', '#4c1d95', '#fbbf24', '#c4b5fd', '#111827'],
    promptTags: '1girl, witch hat, long purple hair, golden eyes, starry night sky, floating sparkles, upper body, gentle smile',
    negativePrompt: 'blurry, deformed hands, watermark, text', estimatedCredits: 380, tags: 'Anime, Fantasy',
  },
  {
    id: 'mecha-pilot-03', title: 'Mecha Pilot Rin', creatorHandle: 'gearheart_demo', referralCode: 'MECHA-DEMO',
    imageUrl: '/ocs/mecha-pilot-03.svg', modelName: P,
    loraStack: [{ name: 'HardSurface Mech (placeholder)', weight: 0.9 }, { name: 'WarmRim Light (placeholder)', weight: 0.5 }, { name: 'Decal Pack (placeholder)', weight: 0.3 }],
    colorPalette: ['#1c1917', '#f97316', '#38bdf8', '#e5e7eb', '#7c2d12'],
    promptTags: '1girl, orange hair, pilot visor, white plugsuit, hangar background, dramatic rim light, upper body',
    negativePrompt: 'blurry, extra limbs, watermark, text, lowres', estimatedCredits: 520, tags: 'Anime, Sci-Fi, Mecha',
  },
  {
    id: 'sakura-ronin-04', title: 'Sakura Ronin', creatorHandle: 'petalblade_demo', referralCode: 'SAKURA-DEMO',
    imageUrl: '/ocs/sakura-ronin-04.svg', modelName: P,
    loraStack: [{ name: 'InkWash Edge (placeholder)', weight: 0.6 }, { name: 'Petal Storm (placeholder)', weight: 0.7 }],
    colorPalette: ['#1f0a14', '#831843', '#f9a8d4', '#fbcfe8', '#111827'],
    promptTags: '1girl, long black hair, pink eyes, crimson kimono, cherry blossom petals, hair ornament, upper body, calm expression',
    negativePrompt: 'blurry, bad anatomy, watermark, text', estimatedCredits: 400, tags: 'Anime, Fantasy, Samurai',
  },
];

export interface GalleryCard {
  id: string; title: string; creatorHandle: string; referralCode: string; imageUrl: string; modelName: string; generatedWithModel: string | null;
  loraStack: Array<{ name: string; weight: number }>; colorPalette: string[]; promptTags: string; negativePrompt: string; estimatedCredits: number; tags: string;
}

/** prisma/gallery.json is written by scripts/seed-images.ts. Missing file = no starter gallery. */
export function loadGallery(): GalleryCard[] {
  const file = new URL('./gallery.json', import.meta.url);
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as GalleryCard[]) : [];
}

async function main() {
  const prisma = new PrismaClient();
  const rand = mulberry32(seedConfig.prngSeed);
  const between = (min: number, max: number) => min + (max - min) * rand();
  // Reproducible UUID-shaped ids from the seeded PRNG (so the whole seed is deterministic).
  const prngUuid = () => {
    const hex = Array.from({ length: 32 }, () => Math.floor(rand() * 16).toString(16)).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`;
  };
  let counter = 0;
  const uniq = () => `${++counter}`;
  const key = demoConfig.experimentKey;

  // Wipe synthetic rows only; live clicks stay.
  await prisma.$transaction([
    prisma.funnelEvent.deleteMany({ where: { isSynthetic: true } }),
    prisma.generationJob.deleteMany({ where: { isSynthetic: true } }),
    prisma.demoAccount.deleteMany({ where: { isSynthetic: true } }),
    prisma.experimentAssignment.deleteMany({ where: { isSynthetic: true } }),
    prisma.ocCard.deleteMany({ where: { isSynthetic: true, parentCardId: { not: null } } }),
  ]);
  // The 4 experiment cards sit below the starter gallery in the newest-first feed.
  const seedAt = new Date(Date.now() - 14 * 86_400_000);
  for (const c of SEED_CARDS) {
    await prisma.ocCard.upsert({ where: { id: c.id }, create: { ...c, isSynthetic: true, createdAt: seedAt }, update: { ...c, isSynthetic: true, createdAt: seedAt } });
  }
  // Starter gallery: real generated images made once by scripts/seed-images.ts (example cards, flagged synthetic).
  const gallery = loadGallery();
  for (const [i, c] of gallery.entries()) {
    const createdAt = new Date(Date.now() - (gallery.length - i) * 3_600_000);
    await prisma.ocCard.upsert({ where: { id: c.id }, create: { ...c, isSynthetic: true, createdAt }, update: { ...c, isSynthetic: true } });
  }

  const now = Date.now();
  const start = now - seedConfig.days * 86_400_000;
  const assignments: Prisma.ExperimentAssignmentCreateManyInput[] = [];
  const events: Prisma.FunnelEventCreateManyInput[] = [];
  const accounts: Prisma.DemoAccountCreateManyInput[] = [];
  const jobs: Prisma.GenerationJobCreateManyInput[] = [];
  const sharedCards: Array<{ code: string; createdAt: Date }> = [];
  const cardsToCreate: Prisma.OcCardCreateManyInput[] = [];

  const sessions = Array.from({ length: seedConfig.sessions }, () => ({ id: `syn-${prngUuid()}`, t0: start + rand() * (now - start - 3_600_000) }))
    .sort((a, b) => a.t0 - b.t0);

  let spamLeft = seedConfig.spamSessions;
  for (const s of sessions) {
    const variant: Variant = variantFor(key, s.id);
    const p = seedConfig.steps[variant];
    const card = SEED_CARDS[Math.floor(rand() * SEED_CARDS.length)]!;
    let t = s.t0;
    const at = (deltaMs: number) => new Date((t += deltaMs));
    const ev = (eventName: string, createdAt: Date, extra: Partial<Prisma.FunnelEventCreateManyInput> = {}) =>
      events.push({
        idempotencyKey: extra.idempotencyKey ?? `${s.id}:${eventName}:${uniq()}`, sessionId: s.id, ocCardId: card.id,
        experimentKey: key, variant, eventName, isForced: false, isSynthetic: true, createdAt, ...extra,
      });

    assignments.push({ sessionId: s.id, experimentKey: key, variant, isSynthetic: true, assignedAt: new Date(t) });
    ev('experiment_exposure', at(0), { idempotencyKey: onceKey(s.id, 'experiment_exposure', card.id) });
    if (rand() > p.view) continue;
    ev('card_viewed', at(400), { idempotencyKey: onceKey(s.id, 'card_viewed', card.id) });
    if (rand() > p.remix) continue;
    ev('remix_clicked', at(between(4_000, 60_000)), {
      idempotencyKey: onceKey(s.id, 'remix_clicked', card.id),
      properties: variant === 'control_static' ? { cta: 'static_signup' } : { cta: 'remix_this_oc' },
    });
    if (rand() > p.signup) continue; // clicked, never signed up
    const signupAt = at(between(20_000, 300_000));
    const eligible = sharedCards.filter((c) => c.createdAt.getTime() < signupAt.getTime());
    const referred = eligible.length > 0 && rand() < seedConfig.referredSignupRate ? eligible[Math.floor(rand() * eligible.length)]! : null;
    accounts.push({ sessionId: s.id, handle: `synthetic_${s.id.slice(4, 10)}`, referredByCode: referred?.code ?? null, creditBalance: demoConfig.signupBonusCredits, isSynthetic: true, createdAt: signupAt });
    ev('signup_attributed', signupAt, { idempotencyKey: onceKey(s.id, 'signup_attributed', 'any'), referralCode: referred?.code ?? null });

    const job = (status: string, createdAt: Date, extra: Partial<Prisma.GenerationJobCreateManyInput> = {}) =>
      jobs.push({
        sessionId: s.id, ocCardId: card.id, variant, isSynthetic: true, model: 'synthetic (no provider call)', status,
        promptHash: 'synthetic', createdAt, ...extra,
      });

    if (spamLeft > 0 && rand() < 0.2) {
      spamLeft--;
      for (let i = 0; i < 14; i++) job(i < 5 ? 'failed' : 'rate_limited', at(20_000), i < 5 ? { errorCode: 'server_502', latencyMs: Math.round(between(3000, 9000)) } : { errorCode: 'rate_limited' });
      continue;
    }
    if (rand() < seedConfig.generationFailureRate) {
      const ts = at(between(10_000, 60_000));
      job('timed_out', ts, { errorCode: 'timeout', latencyMs: 45_000 });
      ev('generation_failed', ts, { properties: { errorCode: 'timeout' } });
    }
    if (rand() > p.activate) continue;
    const genAt = at(between(10_000, 120_000));
    const cost = between(seedConfig.syntheticCostUsd.min, seedConfig.syntheticCostUsd.max);
    job('succeeded', genAt, { costUsd: new Prisma.Decimal(cost.toFixed(6)), latencyMs: Math.round(between(seedConfig.syntheticLatencyMs.min, seedConfig.syntheticLatencyMs.max)), creditsCharged: card.estimatedCredits });
    accounts[accounts.length - 1]!.creditBalance = demoConfig.signupBonusCredits - card.estimatedCredits;
    ev('first_gen_activated', genAt, { idempotencyKey: onceKey(s.id, 'first_gen_activated', 'any'), creditsUsed: card.estimatedCredits });
    if (rand() > p.share) continue;
    const shareAt = at(between(30_000, 600_000));
    const code = `SYN-${s.id.slice(4, 12).toUpperCase()}`;
    cardsToCreate.push({
      ...card, id: `${card.id}-syn-${s.id.slice(4, 12)}`, title: `${card.title} (synthetic remix)`, creatorHandle: `synthetic_${s.id.slice(4, 10)}`,
      creatorSessionId: s.id, referralCode: code, parentCardId: card.id, isSynthetic: true, createdAt: shareAt, updatedAt: shareAt,
    });
    sharedCards.push({ code, createdAt: shareAt });
    ev('remix_shared', shareAt, { referralCode: code, properties: { cardId: `${card.id}-syn-${s.id.slice(4, 12)}` } });
  }

  await prisma.experimentAssignment.createMany({ data: assignments });
  await prisma.ocCard.createMany({ data: cardsToCreate });
  await prisma.demoAccount.createMany({ data: accounts });
  await prisma.funnelEvent.createMany({ data: events });
  await prisma.generationJob.createMany({ data: jobs });
  console.log(`Seeded ${SEED_CARDS.length + gallery.length} cards and ${assignments.length} SYNTHETIC sessions (${events.length} events, ${jobs.length} generation jobs, ${cardsToCreate.length} shared remix cards).`);
  await prisma.$disconnect();
}

if (process.argv[1] && /seed\.ts$/.test(process.argv[1])) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
