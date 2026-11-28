import { beforeEach, describe, expect, it } from 'vitest';
import { GENERATE, makeHarness, newSession, prisma, resetDb, type Harness } from './helpers';

beforeEach(resetDb);

const SIGNUP = `mutation($u:String!,$p:String!,$s:String!,$c:ID,$r:String){ signUp(username:$u, password:$p, sessionId:$s, ocCardId:$c, referralCode:$r){ token user{ username sessionId creditBalance } } }`;
const SIGNIN = `mutation($u:String!,$p:String!){ signIn(username:$u, password:$p){ token user{ username sessionId } } }`;

async function cardVisitor(h: Harness, cardId = 'cyber-kitsune-01') {
  const s = newSession();
  await h.gql(`mutation($s:String!){ assignVariant(experimentKey:"remix_card_v1", sessionId:$s, forceVariant:"variant_remix_card"){ variant } }`, { s });
  for (const name of ['experiment_exposure', 'card_viewed', 'remix_clicked']) {
    await h.gql(`mutation($i:TrackEventInput!){ trackEvent(input:$i){ deduplicated } }`, { i: { idempotencyKey: `${s}:${name}:${cardId}`, sessionId: s, ocCardId: cardId, eventName: name } });
  }
  return s;
}

describe('username accounts', () => {
  it('signs up, stores a hashed password, and signs back in to the same session', async () => {
    const h = makeHarness();
    const s = await cardVisitor(h);
    const up = await h.gql<{ signUp: { token: string; user: { username: string; sessionId: string; creditBalance: number } } }>(SIGNUP, { u: 'pixel_fan', p: 'hunter22', s, c: 'cyber-kitsune-01' });
    expect(up.errors).toBeUndefined();
    expect(up.data!.signUp.user).toEqual({ username: 'pixel_fan', sessionId: s, creditBalance: 50_000 });
    const row = await prisma.user.findUniqueOrThrow({ where: { username: 'pixel_fan' } });
    expect(row.passwordHash).toMatch(/^scrypt\$/);
    expect(row.passwordHash).not.toContain('hunter22');
    expect(await prisma.funnelEvent.count({ where: { sessionId: s, eventName: 'signup_attributed' } })).toBe(1);

    const me = await h.gql<{ me: { username: string } | null }>(`{ me { username } }`, {}, up.data!.signUp.token);
    expect(me.data!.me?.username).toBe('pixel_fan');

    const bad = await h.gql(SIGNIN, { u: 'pixel_fan', p: 'nope-nope' });
    expect(bad.errors?.[0]?.extensions?.code).toBe('BAD_LOGIN');
    const ok = await h.gql<{ signIn: { user: { sessionId: string } } }>(SIGNIN, { u: 'PIXEL_FAN', p: 'hunter22' });
    expect(ok.data!.signIn.user.sessionId).toBe(s);
  });

  it('rejects duplicate usernames (case-insensitive) and short passwords', async () => {
    const h = makeHarness();
    await h.gql(SIGNUP, { u: 'pixel_fan', p: 'hunter22', s: newSession() });
    expect((await h.gql(SIGNUP, { u: 'Pixel_Fan', p: 'hunter22', s: newSession() })).errors?.[0]?.extensions?.code).toBe('USERNAME_TAKEN');
    expect((await h.gql(SIGNUP, { u: 'other', p: '123', s: newSession() })).errors?.[0]?.extensions?.code).toBe('BAD_INPUT');
  });

  it('a username account only generates while signed in', async () => {
    const h = makeHarness();
    const s = await cardVisitor(h);
    const up = await h.gql<{ signUp: { token: string } }>(SIGNUP, { u: 'pixel_fan', p: 'hunter22', s, c: 'cyber-kitsune-01' });
    const anon = await h.gql(GENERATE, { c: 'cyber-kitsune-01', s, p: null });
    expect(anon.errors?.[0]?.extensions?.code).toBe('AUTH_REQUIRED');
    const authed = await h.gql(GENERATE, { c: 'cyber-kitsune-01', s, p: null }, up.data!.signUp.token);
    expect(authed.errors).toBeUndefined();
  });
});

describe('sharing uses the real recipe', () => {
  it('copies the prompt, picked styles and palette that were actually used', async () => {
    const h = makeHarness();
    const s = await cardVisitor(h);
    const tok = (await h.gql<{ signUp: { token: string } }>(SIGNUP, { u: 'pixel_fan', p: 'hunter22', s, c: 'cyber-kitsune-01' })).data!.signUp.token;
    const gen = await h.gql<{ generateRemix: { generation: { jobId: string } } }>(
      `mutation($s:String!){ generateRemix(ocCardId:"cyber-kitsune-01", sessionId:$s, promptOverride:"1girl, pink hair, soft pastel colors, gentle diffused lighting", palette:["#fbcfe8","nothex"], styleIds:["soft-pastel","bogus"]){ generation{ jobId } } }`,
      { s }, tok,
    );
    expect(gen.errors).toBeUndefined();
    const job = await prisma.generationJob.findUniqueOrThrow({ where: { id: gen.data!.generateRemix.generation.jobId } });
    expect(job.styleIds).toEqual(['soft-pastel']);
    expect(job.palette).toEqual(['#fbcfe8']);

    const shared = await h.gql<{ shareRemix: { title: string; promptTags: string; loraStack: Array<{ name: string }>; colorPalette: string[]; tags: string[] } }>(
      `mutation($s:String!,$j:ID){ shareRemix(sessionId:$s, parentCardId:"cyber-kitsune-01", jobId:$j, title:"Pastel Kitsune"){ title promptTags loraStack{ name } colorPalette tags } }`,
      { s, j: job.id }, tok,
    );
    expect(shared.errors).toBeUndefined();
    const c = shared.data!.shareRemix;
    expect(c.title).toBe('Pastel Kitsune');
    expect(c.promptTags).toBe('1girl, pink hair, soft pastel colors, gentle diffused lighting');
    expect(c.loraStack.map((l) => l.name)).toEqual(['SoftPastel']);
    expect(c.colorPalette.length).toBeGreaterThan(0); // taken from the (1px test) image
    expect(c.tags).toEqual(['Anime', 'Sci-Fi', 'Cyberpunk']);

    const feed = await h.gql<{ feed: Array<{ title: string }> }>(`{ feed(limit:1){ title } }`);
    expect(feed.data!.feed[0]!.title).toBe('Pastel Kitsune');
    const acct = await h.gql<{ account: { account: { images: number; shares: number } } }>(`{ account(handle:"pixel_fan"){ account{ images shares } } }`);
    expect(acct.data!.account.account).toEqual({ images: 1, shares: 1 });
  });
});

describe('simple metrics', () => {
  it('overview counts accounts and the accounts list puts username accounts first', async () => {
    const h = makeHarness();
    await h.gql(SIGNUP, { u: 'pixel_fan', p: 'hunter22', s: await cardVisitor(h) });
    const o = await h.gql<{ overview: { visitors: number; registeredAccounts: number; verdict: string } }>(`{ overview { visitors registeredAccounts verdict } }`);
    expect(o.errors).toBeUndefined();
    expect(o.data!.overview.visitors).toBe(1);
    expect(o.data!.overview.registeredAccounts).toBe(1);
    const a = await h.gql<{ accounts: Array<{ handle: string; registered: boolean }> }>(`{ accounts { handle registered } }`);
    expect(a.data!.accounts[0]).toEqual({ handle: 'pixel_fan', registered: true });
  });
});
