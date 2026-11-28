import { beforeEach, describe, expect, it } from 'vitest';
import { FUNNEL_SQL } from '../src/metrics/funnel.sql';
import { GENERATE, makeHarness, newSession, prisma, resetDb, walkToSignup } from './helpers';

const TRACK = `mutation($i:TrackEventInput!){ trackEvent(input:$i){ deduplicated event{ id variant eventName } } }`;
const ASSIGN = `mutation($s:String!,$f:String){ assignVariant(experimentKey:"remix_card_v1", sessionId:$s, forceVariant:$f){ variant isForced } }`;
const METRICS = `{ growthMetrics(experimentKey:"remix_card_v1"){ sql excludedForcedSessions funnel{ variant exposed remixed signedUp activated } guardrails{ variant rateLimitedSessionShare } } }`;

beforeEach(resetDb);

describe('experiment assignment', () => {
  it('is sticky: repeated calls return the stored variant', async () => {
    const h = makeHarness();
    const s = newSession();
    const a = await h.gql<{ assignVariant: { variant: string } }>(ASSIGN, { s });
    for (let i = 0; i < 5; i++) {
      const b = await h.gql<{ assignVariant: { variant: string } }>(ASSIGN, { s });
      expect(b.data!.assignVariant.variant).toBe(a.data!.assignVariant.variant);
    }
    expect(await prisma.experimentAssignment.count()).toBe(1);
  });
});

describe('trackEvent', () => {
  it('is idempotent: same key → 1 row, second call deduplicated and not published', async () => {
    const h = makeHarness();
    const s = newSession();
    await h.gql(ASSIGN, { s });
    const input = { idempotencyKey: `${s}:card_viewed:cyber-kitsune-01`, sessionId: s, ocCardId: 'cyber-kitsune-01', eventName: 'card_viewed' };
    const first = await h.gql<{ trackEvent: { deduplicated: boolean } }>(TRACK, { i: input });
    const publishedAfterFirst = h.published.length;
    const second = await h.gql<{ trackEvent: { deduplicated: boolean } }>(TRACK, { i: input });
    expect(first.data!.trackEvent.deduplicated).toBe(false);
    expect(second.data!.trackEvent.deduplicated).toBe(true);
    expect(await prisma.funnelEvent.count({ where: { sessionId: s } })).toBe(1);
    expect(h.published.length).toBe(publishedAfterFirst);
  });

  it('stores the server-owned variant, ignoring a spoofed one', async () => {
    const h = makeHarness();
    const s = newSession();
    const a = await h.gql<{ assignVariant: { variant: string } }>(ASSIGN, { s });
    const real = a.data!.assignVariant.variant;
    const spoof = real === 'control_static' ? 'variant_remix_card' : 'control_static';
    const r = await h.gql<{ trackEvent: { event: { variant: string } } }>(TRACK, {
      i: { idempotencyKey: `${s}:card_viewed:x1`, sessionId: s, ocCardId: 'cyber-kitsune-01', eventName: 'card_viewed', variant: spoof },
    });
    expect(r.data!.trackEvent.event.variant).toBe(real);
  });

  it('rejects protected events from the client', async () => {
    const h = makeHarness();
    const s = newSession();
    await h.gql(ASSIGN, { s });
    for (const name of ['signup_attributed', 'first_gen_activated', 'remix_shared', 'generation_failed']) {
      const r = await h.gql(TRACK, { i: { idempotencyKey: `${s}:${name}:k`, sessionId: s, ocCardId: 'cyber-kitsune-01', eventName: name } });
      expect(r.errors?.[0]?.extensions?.code).toBe('FORBIDDEN_EVENT');
    }
    expect(await prisma.funnelEvent.count()).toBe(0);
  });

  it('rejects events for sessions with no assignment', async () => {
    const h = makeHarness();
    const s = newSession();
    const r = await h.gql(TRACK, { i: { idempotencyKey: `${s}:card_viewed:k`, sessionId: s, ocCardId: 'cyber-kitsune-01', eventName: 'card_viewed' } });
    expect(r.errors?.[0]?.extensions?.code).toBe('NO_ASSIGNMENT');
  });
});

describe('funnel order', () => {
  it('mockSignup without a prior click fails', async () => {
    const h = makeHarness();
    const s = newSession();
    await h.gql(ASSIGN, { s });
    const r = await h.gql(`mutation($s:String!){ mockSignup(sessionId:$s, handle:"abc", ocCardId:"cyber-kitsune-01"){ handle } }`, { s });
    expect(r.errors?.[0]?.extensions?.code).toBe('FUNNEL_ORDER');
  });

  it('generateRemix without a DemoAccount fails and makes no provider call', async () => {
    const h = makeHarness();
    const s = newSession();
    await h.gql(ASSIGN, { s });
    const r = await h.gql(GENERATE, { c: 'cyber-kitsune-01', s });
    expect(r.errors?.[0]?.extensions?.code).toBe('SIGNUP_REQUIRED');
    expect(h.calls.length).toBe(0);
  });
});

describe('growthMetrics', () => {
  it('excludes forced sessions: 5 forced activations leave counts unchanged, excludedForcedSessions +5', async () => {
    const h = makeHarness({ maxGenerationsPerSession: 100, maxSessionSpendUsd: 100, globalBudgetUsd: 100 });
    await walkToSignup(h); // one normal session (signed up, not activated)
    const before = await h.gql<{ growthMetrics: { excludedForcedSessions: number; funnel: Array<Record<string, number>> } }>(METRICS);
    for (let i = 0; i < 5; i++) {
      const { sessionId } = await walkToSignup(h, { force: 'variant_remix_card' });
      const g = await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId });
      expect(g.errors).toBeUndefined();
    }
    const after = await h.gql<{ growthMetrics: { excludedForcedSessions: number; funnel: Array<Record<string, number>> } }>(METRICS);
    expect(after.data!.growthMetrics.funnel).toEqual(before.data!.growthMetrics.funnel);
    expect(after.data!.growthMetrics.excludedForcedSessions).toBe(before.data!.growthMetrics.excludedForcedSessions + 5);
  });

  it('returns byte-identical SQL to the executed constant', async () => {
    const h = makeHarness();
    const r = await h.gql<{ growthMetrics: { sql: string } }>(METRICS);
    expect(r.data!.growthMetrics.sql).toBe(FUNNEL_SQL);
    expect(Buffer.from(r.data!.growthMetrics.sql).equals(Buffer.from(FUNNEL_SQL))).toBe(true);
  });

  it('counts steps per session, in order', async () => {
    const h = makeHarness({ maxGenerationsPerSession: 100, maxSessionSpendUsd: 100, globalBudgetUsd: 100 });
    const { sessionId } = await walkToSignup(h);
    await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId });
    await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId }); // second success: still one activation
    const r = await h.gql<{ growthMetrics: { funnel: Array<{ exposed: number; remixed: number; signedUp: number; activated: number }> } }>(METRICS);
    const total = r.data!.growthMetrics.funnel.reduce((a, f) => ({ exposed: a.exposed + f.exposed, activated: a.activated + f.activated, signedUp: a.signedUp + f.signedUp, remixed: a.remixed + f.remixed }), { exposed: 0, activated: 0, signedUp: 0, remixed: 0 });
    expect(total).toEqual({ exposed: 1, remixed: 1, signedUp: 1, activated: 1 });
  });
});

describe('shareRemix', () => {
  it('creates a child card with a new referral code and logs remix_shared once per job', async () => {
    const h = makeHarness();
    const { sessionId } = await walkToSignup(h);
    await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId });
    const q = `mutation($s:String!){ shareRemix(sessionId:$s, parentCardId:"cyber-kitsune-01"){ id parentCardId referralCode imageUrl generatedWithModel } }`;
    const a = await h.gql<{ shareRemix: { id: string; parentCardId: string; referralCode: string; imageUrl: string; generatedWithModel: string } }>(q, { s: sessionId });
    const b = await h.gql<{ shareRemix: { id: string } }>(q, { s: sessionId });
    expect(a.data!.shareRemix.parentCardId).toBe('cyber-kitsune-01');
    expect(a.data!.shareRemix.referralCode).toMatch(/^R2R-/);
    expect(a.data!.shareRemix.imageUrl).toMatch(/^\/generated\//);
    expect(b.data!.shareRemix.id).toBe(a.data!.shareRemix.id);
    expect(await prisma.funnelEvent.count({ where: { sessionId, eventName: 'remix_shared' } })).toBe(1);
  });
});
